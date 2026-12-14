import type { Core } from '@strapi/strapi';
import crypto from 'crypto';
import { BUYER_FEE_DEFAULTS, getOps } from './settings';

export type PaystackMode = 'test' | 'live';

/** Published local NGN card/bank pricing (confirm on your Paystack dashboard). */
export const PAYSTACK_FEE_PERCENT = 1.5;
export const PAYSTACK_FEE_FLAT_NAIRA = 100;
/** Flat ₦100 waived when the charged amount is under this. */
export const PAYSTACK_FLAT_WAIVE_UNDER_NAIRA = 2500;
export const PAYSTACK_FEE_CAP_NAIRA = 2000;

/**
 * Campus story for students: ~4% checkout fee on items =
 * Oja 2.5% (clear keep) + Paystack ~1.5% (gateway). Paystack’s real fee
 * (1.5% + ₦100 when applicable) is still paid by the student via gross-up
 * so it never eats Oja’s 2.5%.
 */
export const OJA_FEE_PERCENT_DEFAULT = 2.5;
export const PAYSTACK_SHARE_PERCENT = 1.5;
export const CAMPUS_FEE_PERCENT = OJA_FEE_PERCENT_DEFAULT + PAYSTACK_SHARE_PERCENT;

export function paystackBaseUrl() {
  return 'https://api.paystack.co';
}

/** Estimate Paystack’s cut on a charged NGN amount. */
export function estimatePaystackFee(chargeNaira: number) {
  const amount = Math.max(0, Number(chargeNaira) || 0);
  const flat = amount < PAYSTACK_FLAT_WAIVE_UNDER_NAIRA ? 0 : PAYSTACK_FEE_FLAT_NAIRA;
  const raw = Math.round(amount * (PAYSTACK_FEE_PERCENT / 100) + flat);
  return Math.min(PAYSTACK_FEE_CAP_NAIRA, Math.max(0, raw));
}

/**
 * Gross-up so after Paystack’s fee we still keep `desiredNetNaira`.
 * Student pays the extra; Oja + stall shares are calculated on the net.
 */
export function grossUpForPaystack(desiredNetNaira: number) {
  const net = Math.max(0, Math.round(Number(desiredNetNaira) || 0));
  if (net <= 0) return { chargeNaira: 0, paystackFee: 0 };

  let charge = net;
  for (let i = 0; i < 12; i += 1) {
    const fee = estimatePaystackFee(charge);
    const needed = net + fee;
    if (charge >= needed) {
      return { chargeNaira: charge, paystackFee: fee };
    }
    charge = needed;
  }
  const fee = estimatePaystackFee(charge);
  return { chargeNaira: net + fee, paystackFee: fee };
}

/**
 * Buyer-pays plan: stall keeps item total; Oja keeps ojaFeePercent (default 2.5%);
 * Paystack’s real fee is grossed into the student charge so Oja’s cut stays whole.
 * Framed to students as ~4% = 2.5% Oja + ~1.5% Paystack.
 */
export function planPaystackBuyerCharge(
  itemTotalNaira: number,
  ops?: { ojaFeePercent?: number | null } | null,
) {
  const itemTotal = Math.max(0, Math.round(Number(itemTotalNaira) || 0));
  const percent = Math.min(
    30,
    Math.max(0, Number(ops?.ojaFeePercent ?? OJA_FEE_PERCENT_DEFAULT)),
  );
  const ojaFee = Math.round(itemTotal * (percent / 100));
  // Net we must keep after gateway: stall items + Oja’s clear cut.
  const desiredNet = itemTotal + ojaFee;
  const { chargeNaira, paystackFee } = grossUpForPaystack(desiredNet);
  const campusFee = chargeNaira - itemTotal;
  return {
    itemTotal,
    ojaFee,
    paystackFee,
    campusFee,
    chargeNaira,
    feePaidBy: 'buyer' as const,
    ojaFeePercent: percent,
    paystackSharePercent: PAYSTACK_SHARE_PERCENT,
    campusFeePercent: percent + PAYSTACK_SHARE_PERCENT,
  };
}

/**
 * Flat + % buyer checkout fee (per stall order), raised if needed so Paystack's
 * own cut + a small Oja keep still fit. Used for the cart when Paystack is
 * not the active gateway and for legacy fee display.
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

  // Raise toward gateway cost + min Oja keep on the charged total (item + fee).
  for (let i = 0; i < 8; i += 1) {
    const gatewayCost = estimatePaystackFee(subtotal + fee);
    const needed = gatewayCost + minNet;
    if (fee >= needed) break;
    fee = needed;
  }

  // Soft cap can be exceeded only to cover Paystack; never above its own cap + keep.
  const hardMax = PAYSTACK_FEE_CAP_NAIRA + minNet;
  return Math.min(hardMax, Math.max(0, Math.round(fee)));
}

async function paystackFetch(
  strapi: Core.Strapi,
  path: string,
  init: RequestInit & { method?: string } = {},
) {
  const ops = await getOps(strapi);
  if (!ops?.paystackSecretKey) throw new Error('Add your Paystack secret key in Admin → Settings');
  if (!ops.paystackEnabled) throw new Error('Turn on Paystack in Admin → Settings');
  const response = await fetch(`${paystackBaseUrl()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${ops.paystackSecretKey}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const json = (await response.json().catch(() => ({}))) as {
    status?: boolean;
    message?: string;
    data?: Record<string, any>;
  };
  if (!response.ok || json?.status === false) {
    throw new Error(String(json?.message || `Paystack request failed (${response.status})`));
  }
  return json;
}

export async function refundPaystackPayment(strapi: Core.Strapi, transactionRef: string, amountKobo?: number) {
  return paystackFetch(strapi, '/refund', {
    method: 'POST',
    body: JSON.stringify({
      transaction: transactionRef,
      ...(amountKobo && amountKobo > 0 ? { amount: Math.round(amountKobo) } : {}),
    }),
  });
}

/** Create a stall settlement subaccount. percentage_charge is overridden per payment. */
export async function createPaystackSubaccount(
  strapi: Core.Strapi,
  input: {
    businessName: string;
    accountNumber: string;
    bankCode: string;
    percentageCharge?: number;
  },
) {
  const json = await paystackFetch(strapi, '/subaccount', {
    method: 'POST',
    body: JSON.stringify({
      business_name: input.businessName,
      settlement_bank: input.bankCode,
      account_number: input.accountNumber,
      percentage_charge: Number(input.percentageCharge ?? 0),
      settlement_schedule: 'auto',
    }),
  });
  return String(json?.data?.subaccount_code || '');
}

export async function updatePaystackSubaccount(
  strapi: Core.Strapi,
  code: string,
  input: {
    businessName: string;
    accountNumber: string;
    bankCode: string;
  },
) {
  await paystackFetch(strapi, `/subaccount/${encodeURIComponent(code)}`, {
    method: 'PUT',
    body: JSON.stringify({
      business_name: input.businessName,
      settlement_bank: input.bankCode,
      account_number: input.accountNumber,
      settlement_schedule: 'auto',
    }),
  });
}

type SettlementShop = {
  documentId: string;
  name?: string | null;
  accountName?: string | null;
  accountNumber?: string | null;
  bankCode?: string | null;
  paystackSubaccountCode?: string | null;
};

type SettlementShopWithKyc = SettlementShop & {
  kycStatus?: string | null;
};

async function vendorKycBlocksSettlement(strapi: Core.Strapi, shop: SettlementShopWithKyc) {
  const ops = await getOps(strapi);
  if (ops?.vendorKycRequired === false) return false;
  return shop.kycStatus !== 'verified';
}

/** Create the stall subaccount when bank details exist, so Paystack can settle sales to that bank. */
export async function ensureShopSettlementAccount(
  strapi: Core.Strapi,
  shop: SettlementShopWithKyc,
  opts?: { refreshBank?: boolean; skipKycCheck?: boolean },
) {
  const accountNumber = String(shop.accountNumber || '').trim();
  const bankCode = String(shop.bankCode || '').trim();
  if (!shop.documentId || !accountNumber || !bankCode) return shop.paystackSubaccountCode || null;

  if (!opts?.skipKycCheck && (await vendorKycBlocksSettlement(strapi, shop))) {
    // Keep selling on main account until KYC passes — do not create/update subaccount.
    return shop.paystackSubaccountCode || null;
  }

  const businessName = String(shop.name || shop.accountName || 'Oja stall');
  if (shop.paystackSubaccountCode) {
    if (opts?.refreshBank) {
      await updatePaystackSubaccount(strapi, shop.paystackSubaccountCode, {
        businessName,
        accountNumber,
        bankCode,
      });
    }
    return shop.paystackSubaccountCode;
  }

  const code = await createPaystackSubaccount(strapi, {
    businessName,
    accountNumber,
    bankCode,
    percentageCharge: 0,
  });
  if (!code) return null;
  await strapi.documents('api::shop.shop').update({
    documentId: shop.documentId,
    data: { paystackSubaccountCode: code },
  });
  shop.paystackSubaccountCode = code;
  return code;
}

/** Resolve Nigerian bank account name (free on Paystack). */
export async function resolvePaystackAccount(
  strapi: Core.Strapi,
  input: { accountNumber: string; bankCode: string },
) {
  const accountNumber = String(input.accountNumber || '').trim();
  const bankCode = String(input.bankCode || '').trim();
  if (!/^\d{10}$/.test(accountNumber) || !bankCode) {
    throw new Error('Account number and bank code are required');
  }
  const json = await paystackFetch(
    strapi,
    `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
    { method: 'GET' },
  );
  return {
    accountNumber: String(json?.data?.account_number || accountNumber),
    accountName: String(json?.data?.account_name || '').trim(),
    bankId: json?.data?.bank_id,
  };
}

/**
 * Match BVN to bank account (paid per call on Paystack — call once, store kycStatus).
 * Does not persist the full BVN.
 */
export async function matchPaystackBvn(
  strapi: Core.Strapi,
  input: {
    bvn: string;
    accountNumber: string;
    bankCode: string;
    firstName?: string;
    lastName?: string;
  },
) {
  const bvn = String(input.bvn || '').replace(/\D/g, '');
  if (!/^\d{11}$/.test(bvn)) throw new Error('BVN must be 11 digits');
  const accountNumber = String(input.accountNumber || '').trim();
  const bankCode = String(input.bankCode || '').trim();
  if (!accountNumber || !bankCode) throw new Error('Save bank details before KYC');

  const payload: Record<string, string> = {
    bvn,
    account_number: accountNumber,
    bank_code: bankCode,
  };
  if (input.firstName?.trim()) payload.first_name = input.firstName.trim();
  if (input.lastName?.trim()) payload.last_name = input.lastName.trim();

  const json = await paystackFetch(strapi, '/bvn/match', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = (json?.data || {}) as Record<string, unknown>;
  const accountOk = data.account_number === true;
  const blacklisted = data.is_blacklisted === true;
  return {
    matched: accountOk && !blacklisted,
    accountMatched: accountOk,
    blacklisted,
    firstNameMatched: data.first_name === true,
    lastNameMatched: data.last_name === true,
    bvnLast4: bvn.slice(-4),
    raw: data,
  };
}

export async function initiatePaystackPayment(
  strapi: Core.Strapi,
  input: {
    email: string;
    amountNaira: number;
    /** ISO currency — defaults NGN (Nigeria live today). */
    currency?: string;
    transactionRef: string;
    callbackUrl?: string;
    /** Stall subaccount — omit for multi-stall (platform collects, wallet credits). */
    subaccountCode?: string | null;
    /**
     * Kobo amount that stays on the main (Oja) account from the gross charge.
     * For buyer-pays: ojaFee + paystackFee so after Paystack deducts its fee from main,
     * Oja still nets ojaFee and the stall nets itemTotal.
     */
    mainChargeKobo?: number | null;
    /** Flat multi-stall split. Share is the stall amount in kobo. */
    split?: {
      type: 'flat';
      bearer_type: 'account';
      subaccounts: { subaccount: string; share: number }[];
    } | null;
    metadata?: Record<string, unknown>;
  },
) {
  const ops = await getOps(strapi);
  const currency = String(input.currency || 'NGN')
    .trim()
    .toUpperCase() || 'NGN';
  const body: Record<string, unknown> = {
    email: input.email,
    amount: Math.round(input.amountNaira * 100),
    currency,
    reference: input.transactionRef,
    metadata: input.metadata ?? {},
    channels: ['card', 'bank', 'ussd', 'bank_transfer'],
  };
  if (input.callbackUrl) body.callback_url = input.callbackUrl;
  if (input.split?.subaccounts?.length) {
    body.split = input.split;
  } else if (input.subaccountCode) {
    body.subaccount = input.subaccountCode;
    body.bearer = 'account';
    if (input.mainChargeKobo != null && input.mainChargeKobo > 0) {
      body.transaction_charge = Math.round(input.mainChargeKobo);
    }
  }

  const json = await paystackFetch(strapi, '/transaction/initialize', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return {
    checkoutUrl: String(json?.data?.authorization_url || ''),
    accessCode: String(json?.data?.access_code || ''),
    reference: String(json?.data?.reference || input.transactionRef),
    raw: json?.data,
    publicKey: ops?.paystackPublicKey || '',
  };
}

export async function verifyPaystackPayment(strapi: Core.Strapi, reference: string) {
  const json = await paystackFetch(strapi, `/transaction/verify/${encodeURIComponent(reference)}`, {
    method: 'GET',
  });
  return json?.data ?? null;
}

export function validPaystackSignature(secret: string, rawBody: string, header: string | undefined) {
  if (!secret || !header) return false;
  const hash = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  return hash === String(header);
}
