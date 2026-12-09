import type { Core } from '@strapi/strapi';

export async function getOps(strapi: Core.Strapi) {
  const rows = await strapi.documents('api::ops.ops').findMany({ limit: 1 });
  return rows[0] ?? null;
}

export const BUYER_FEE_DEFAULTS = {
  buyerFeeEnabled: true,
  buyerFeeFlatNaira: 30,
  /** Covers the Paystack gateway (~1.5%) with room for Oja on mid/large carts. */
  buyerFeePercent: 2,
  buyerFeeCapNaira: 500,
  /** Minimum Oja keep after the gateway on each stall fee. */
  buyerFeeMinNetNaira: 20,
} as const;

export async function ensureOps(strapi: Core.Strapi) {
  const existing = await getOps(strapi);
  if (!existing) {
    const created = await strapi.documents('api::ops.ops').create({
      data: {
        paystackEnabled: false,
        paystackMode: 'test',
        ojaFeePercent: 2.5,
        ...BUYER_FEE_DEFAULTS,
        monthlyPlanNaira: 5000,
        semesterPlanNaira: 5000,
        yearlyPlanNaira: 9000,
        paystackWebhookHint: '/api/payments/paystack/webhook',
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

export function publicSettings(ops: {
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
  /** SMS provider (Squad VAS) — messaging only, not used for payments. */
  squadMode?: string | null;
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
    paystackEnabled: !!ops?.paystackEnabled,
    paystackMode: ops?.paystackMode || 'test',
    paystackPublicKey: ops?.paystackPublicKey || '',
    paystackWebhookHint: ops?.paystackWebhookHint || '/api/payments/paystack/webhook',
    hasPaystackSecretKey: !!ops?.paystackSecretKey,
    /** Paystack is the only online checkout; cash at pickup otherwise. */
    preferredCheckout: ops?.paystackEnabled ? 'paystack' : 'cash',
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
    smsMode: ops?.squadMode || 'sandbox',
    hasSmsKey: !!ops?.squadSecretKey,
    smsEnabled: !!ops?.squadSmsEnabled,
    smsSenderId: ops?.squadSenderId || '',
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
