import type { Core } from '@strapi/strapi';
import crypto from 'crypto';

export type SquadMode = 'sandbox' | 'live';

/** Published Squad local gateway rate used for Oja net estimates (confirm on your Squad account). */
export const SQUAD_PROCESSOR_FEE_PERCENT = 1.2;
export const SQUAD_PROCESSOR_FEE_CAP_NAIRA = 1500;

/** Estimate Squad's own cut on a local NGN checkout. Oja absorbs this inside the platform fee. */
export function estimateSquadProcessorFee(amountNaira: number) {
  const amount = Math.max(0, Number(amountNaira) || 0);
  const raw = Math.round(amount * (SQUAD_PROCESSOR_FEE_PERCENT / 100));
  return Math.min(SQUAD_PROCESSOR_FEE_CAP_NAIRA, raw);
}

export function squadBaseUrl(mode: SquadMode = 'sandbox') {
  return mode === 'live' ? 'https://api-d.squadco.com' : 'https://sandbox-api-d.squadco.com';
}

export async function getOps(strapi: Core.Strapi) {
  const rows = await strapi.documents('api::ops.ops').findMany({ limit: 1 });
  return rows[0] ?? null;
}

const BUYER_FEE_DEFAULTS = {
  buyerFeeEnabled: true,
  buyerFeeFlatNaira: 30,
  /** Covers Squad (~1.2%) with room for Oja on mid/large carts. */
  buyerFeePercent: 2,
  buyerFeeCapNaira: 500,
  /** Minimum Oja keep after Squad on each stall fee. */
  buyerFeeMinNetNaira: 20,
} as const;

export async function ensureOps(strapi: Core.Strapi) {
  const existing = await getOps(strapi);
  if (!existing) {
    const created = await strapi.documents('api::ops.ops').create({
      data: {
        squadEnabled: false,
        squadMode: 'sandbox',
        ojaFeePercent: 2.5,
        ...BUYER_FEE_DEFAULTS,
        monthlyPlanNaira: 5000,
        semesterPlanNaira: 5000,
        yearlyPlanNaira: 9000,
        squadWebhookHint: '/api/payments/squad/webhook',
      },
    });
    if (!created) throw new Error('Could not create ops settings');
    return created;
  }

  // Apply campus fee pack once when still on the old flat-only defaults.
  const flat = Number(existing.buyerFeeFlatNaira ?? 30);
  const percent = Number(existing.buyerFeePercent ?? 0);
  const cap = Number(existing.buyerFeeCapNaira ?? 500);
  const needsFeePack = existing.buyerFeeEnabled !== false && percent === 0 && flat === 30 && cap <= 500;
  if (needsFeePack) {
    const updated = await strapi.documents('api::ops.ops').update({
      documentId: existing.documentId,
      data: {
        buyerFeeFlatNaira: BUYER_FEE_DEFAULTS.buyerFeeFlatNaira,
        buyerFeePercent: BUYER_FEE_DEFAULTS.buyerFeePercent,
        buyerFeeCapNaira: BUYER_FEE_DEFAULTS.buyerFeeCapNaira,
        buyerFeeMinNetNaira: BUYER_FEE_DEFAULTS.buyerFeeMinNetNaira,
      },
    });
    if (!updated) throw new Error('Could not update ops fee pack');
    return updated;
  }
  return existing;
}

/**
 * Campus checkout fee paid by the buyer (per stall order).
 * flat + % of items, then raised if needed so Squad (~1.2%) + a small Oja keep
 * still fit — avoids ₦0 Oja net on mid carts (e.g. ₦4,500 with only ₦30 flat).
 */
export function computeBuyerCheckoutFee(
  subtotalNaira: number,
  ops?: {
    buyerFeeEnabled?: boolean | null;
    buyerFeeFlatNaira?: number | null;
    buyerFeePercent?: number | null;
    buyerFeeCapNaira?: number | null;
    buyerFeeMinNetNaira?: number | null;
  } | null,
) {
  if (!ops || ops.buyerFeeEnabled === false) return 0;
  const subtotal = Math.max(0, Number(subtotalNaira) || 0);
  const flat = Math.max(0, Math.round(Number(ops.buyerFeeFlatNaira ?? BUYER_FEE_DEFAULTS.buyerFeeFlatNaira)));
  const percent = Math.max(
    0,
    Math.min(30, Number(ops.buyerFeePercent ?? BUYER_FEE_DEFAULTS.buyerFeePercent)),
  );
  const softCap = Math.max(0, Math.round(Number(ops.buyerFeeCapNaira ?? BUYER_FEE_DEFAULTS.buyerFeeCapNaira)));
  const minNet = Math.max(
    0,
    Math.round(Number(ops.buyerFeeMinNetNaira ?? BUYER_FEE_DEFAULTS.buyerFeeMinNetNaira)),
  );

  let fee = flat + Math.round(subtotal * (percent / 100));
  if (softCap > 0) fee = Math.min(softCap, fee);

  // Raise toward Squad cost + min Oja keep on the charged total (item + fee).
  for (let i = 0; i < 8; i += 1) {
    const squadCost = estimateSquadProcessorFee(subtotal + fee);
    const needed = squadCost + minNet;
    if (fee >= needed) break;
    fee = needed;
  }

  // Soft cap can be exceeded only to cover Squad; never above Squad's own cap + keep.
  const hardMax = SQUAD_PROCESSOR_FEE_CAP_NAIRA + minNet;
  return Math.min(hardMax, Math.max(0, Math.round(fee)));
}

async function squadFetch(
  strapi: Core.Strapi,
  path: string,
  init: RequestInit & { method?: string } = {},
) {
  const ops = await getOps(strapi);
  if (!ops?.squadSecretKey) throw new Error('Add your Squad secret key in Admin → Settings');
  if (!ops.squadEnabled) throw new Error('Turn on Squad in Admin → Settings');
  const base = squadBaseUrl((ops.squadMode as SquadMode) || 'sandbox');
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${ops.squadSecretKey}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const json = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    message?: unknown;
    data?: Record<string, any>;
  };
  if (!response.ok || json?.success === false) {
    throw new Error(formatSquadMessage(json?.message, response.status));
  }
  return json;
}

/** Squad sometimes returns message as a string, sometimes as a nested object. */
function formatSquadMessage(message: unknown, status: number) {
  if (typeof message === 'string' && message.trim()) return message.trim();
  if (message && typeof message === 'object') {
    const row = message as Record<string, unknown>;
    const nested =
      row.message || row.error || row.msg || row.description || row.detail;
    if (typeof nested === 'string' && nested.trim()) return nested.trim();
    try {
      return JSON.stringify(message);
    } catch {
      /* ignore */
    }
  }
  return `Squad request failed (${status})`;
}

export async function createSubMerchant(
  strapi: Core.Strapi,
  input: {
    displayName: string;
    accountName: string;
    accountNumber: string;
    bankCode: string;
    bankName: string;
  },
) {
  const json = await squadFetch(strapi, '/merchant/create-sub-users', {
    method: 'POST',
    body: JSON.stringify({
      display_name: input.displayName,
      account_name: input.accountName,
      account_number: input.accountNumber,
      bank_code: input.bankCode,
      bank: input.bankName,
    }),
  });
  return String(json?.data?.account_id || '');
}

export async function initiatePayment(
  strapi: Core.Strapi,
  input: {
    email: string;
    amountNaira: number;
    customerName: string;
    transactionRef: string;
    callbackUrl?: string;
    subMerchantId?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  const ops = await getOps(strapi);
  const body: Record<string, unknown> = {
    email: input.email,
    amount: Math.round(input.amountNaira * 100),
    currency: 'NGN',
    initiate_type: 'inline',
    transaction_ref: input.transactionRef,
    customer_name: input.customerName,
    pass_charge: false,
    payment_channels: ['card', 'bank', 'ussd', 'transfer'],
    metadata: input.metadata ?? {},
  };
  if (input.callbackUrl) body.callback_url = input.callbackUrl;
  if (input.subMerchantId) body.sub_merchant_id = input.subMerchantId;

  const json = await squadFetch(strapi, '/transaction/initiate', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return {
    checkoutUrl: String(json?.data?.checkout_url || json?.data?.checkout_url || json?.data?.payment_url || ''),
    raw: json?.data,
    publicKey: ops?.squadPublicKey || '',
    feePercent: Number(ops?.ojaFeePercent ?? 2.5),
  };
}

export async function verifyPayment(strapi: Core.Strapi, transactionRef: string) {
  const json = await squadFetch(strapi, `/transaction/verify/${encodeURIComponent(transactionRef)}`, {
    method: 'GET',
  });
  return json?.data ?? null;
}

export function validSquadSignature(secret: string, rawBody: string, header: string | undefined) {
  if (!secret || !header) return false;
  const hash = crypto.createHmac('sha512', secret).update(rawBody).digest('hex').toUpperCase();
  return hash === String(header).toUpperCase();
}

export function normalizeNgPhone(raw: string) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) return digits;
  if (digits.length === 13 && digits.startsWith('234')) return `0${digits.slice(3)}`;
  if (digits.length === 10) return `0${digits}`;
  return digits;
}

/** Instant SMS via Squad VAS — also used for small bulk batches. ~₦5.41 per unit. */
export async function sendInstantSms(
  strapi: Core.Strapi,
  messages: Array<{ phone_number: string; message: string }>,
) {
  const ops = await getOps(strapi);
  if (!ops?.squadSmsEnabled) throw new Error('Turn on Squad SMS in Admin → Squad settings');
  const senderId = String(ops.squadSenderId || '').trim();
  if (!senderId) throw new Error('Add your Squad sender ID in Admin → Squad settings');
  const cleaned = messages
    .map((row) => ({
      phone_number: normalizeNgPhone(row.phone_number),
      message: String(row.message || '').trim(),
    }))
    .filter((row) => row.phone_number.length >= 10 && row.message.length > 0);
  if (!cleaned.length) throw new Error('No valid phone numbers to message');

  // Squad accepts a batch; chunk to keep payloads small.
  const chunks: typeof cleaned[] = [];
  for (let i = 0; i < cleaned.length; i += 40) chunks.push(cleaned.slice(i, i + 40));
  const results = [];
  for (const chunk of chunks) {
    const json = await squadFetch(strapi, '/sms/send/instant', {
      method: 'POST',
      body: JSON.stringify({ sender_id: senderId, messages: chunk }),
    });
    results.push(json?.data ?? json);
  }
  return { senderId, sent: cleaned.length, batches: results };
}

export async function createSquadSmsTemplate(
  strapi: Core.Strapi,
  input: { name: string; description: string; message: string },
) {
  const json = await squadFetch(strapi, '/sms/template', {
    method: 'POST',
    body: JSON.stringify({
      name: input.name,
      description: input.description || input.name,
      message: input.message,
    }),
  });
  return String(json?.data?.id || json?.data?.template_id || json?.data?._id || '');
}

export function publicSettings(ops: {
  squadEnabled?: boolean | null;
  squadMode?: string | null;
  squadPublicKey?: string | null;
  paystackEnabled?: boolean | null;
  paystackMode?: string | null;
  paystackPublicKey?: string | null;
  paystackSecretKey?: string | null;
  paystackWebhookHint?: string | null;
  ojaFeePercent?: number | null;
  buyerFeeEnabled?: boolean | null;
  buyerFeeFlatNaira?: number | null;
  buyerFeePercent?: number | null;
  buyerFeeCapNaira?: number | null;
  buyerFeeMinNetNaira?: number | null;
  monthlyPlanNaira?: number | null;
  semesterPlanNaira?: number | null;
  yearlyPlanNaira?: number | null;
  squadWebhookHint?: string | null;
  squadSecretKey?: string | null;
  squadSmsEnabled?: boolean | null;
  squadSenderId?: string | null;
  whatsappEnabled?: boolean | null;
  whatsappPhoneNumberId?: string | null;
  whatsappAccessToken?: string | null;
  whatsappBusinessAccountId?: string | null;
  whatsappVerifyToken?: string | null;
  whatsappOrderTemplate?: string | null;
  whatsappTemplateLanguage?: string | null;
} | null) {
  return {
    squadEnabled: !!ops?.squadEnabled,
    squadMode: ops?.squadMode || 'sandbox',
    squadPublicKey: ops?.squadPublicKey || '',
    paystackEnabled: !!ops?.paystackEnabled,
    paystackMode: ops?.paystackMode || 'test',
    paystackPublicKey: ops?.paystackPublicKey || '',
    paystackWebhookHint: ops?.paystackWebhookHint || '/api/payments/paystack/webhook',
    hasPaystackSecretKey: !!ops?.paystackSecretKey,
    /** Prefer Paystack card checkout when enabled; Squad remains available. */
    preferredCheckout: ops?.paystackEnabled ? 'paystack' : ops?.squadEnabled ? 'squad' : 'cash',
    ojaFeePercent: Number(ops?.ojaFeePercent ?? 2.5),
    buyerFeeEnabled: ops?.buyerFeeEnabled !== false,
    buyerFeeFlatNaira: Math.max(
      0,
      Math.round(Number(ops?.buyerFeeFlatNaira ?? BUYER_FEE_DEFAULTS.buyerFeeFlatNaira)),
    ),
    buyerFeePercent: Math.max(
      0,
      Math.min(30, Number(ops?.buyerFeePercent ?? BUYER_FEE_DEFAULTS.buyerFeePercent)),
    ),
    buyerFeeCapNaira: Math.max(
      0,
      Math.round(Number(ops?.buyerFeeCapNaira ?? BUYER_FEE_DEFAULTS.buyerFeeCapNaira)),
    ),
    buyerFeeMinNetNaira: Math.max(
      0,
      Math.round(Number(ops?.buyerFeeMinNetNaira ?? BUYER_FEE_DEFAULTS.buyerFeeMinNetNaira)),
    ),
    monthlyPlanNaira: Math.max(
      0,
      Math.round(Number((ops as any)?.semesterPlanNaira ?? ops?.monthlyPlanNaira ?? 5000)),
    ),
    semesterPlanNaira: Math.max(
      0,
      Math.round(Number((ops as any)?.semesterPlanNaira ?? ops?.monthlyPlanNaira ?? 5000)),
    ),
    yearlyPlanNaira: Math.max(0, Math.round(Number(ops?.yearlyPlanNaira ?? 9000))),
    squadWebhookHint: ops?.squadWebhookHint || '/api/payments/squad/webhook',
    hasSecretKey: !!ops?.squadSecretKey,
    squadSmsEnabled: !!ops?.squadSmsEnabled,
    squadSenderId: ops?.squadSenderId || '',
    whatsappEnabled: !!ops?.whatsappEnabled,
    whatsappPhoneNumberId: ops?.whatsappPhoneNumberId || '',
    whatsappBusinessAccountId: ops?.whatsappBusinessAccountId || '',
    whatsappVerifyToken: ops?.whatsappVerifyToken || '',
    whatsappOrderTemplate: ops?.whatsappOrderTemplate || 'oja_order_paid',
    whatsappTemplateLanguage: ops?.whatsappTemplateLanguage || 'en',
    whatsappWebhookHint: '/api/whatsapp/webhook',
    hasWhatsappToken: !!ops?.whatsappAccessToken,
  };
}
