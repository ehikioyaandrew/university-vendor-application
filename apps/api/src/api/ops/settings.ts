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

/** Campus delivery fee + Oja cut + payout floors (tunable in Ops). */
export const DELIVERY_DEFAULTS = {
  /** Flat buyer delivery fee per campus run. */
  deliveryFeeNaira: 400,
  /** Stall item total must reach this before delivery is offered (else pickup only). */
  deliveryMinCartNaira: 1500,
  /** Oja share of the delivery fee; runner gets the rest. */
  ojaDeliveryCutPercent: 20,
  /** Stall wallet: don’t spam tiny releases. */
  vendorMinWithdrawNaira: 3000,
  /** Runner wallet: don’t spam tiny payouts. */
  runnerMinWithdrawNaira: 2500,
} as const;

export function deliveryFeeNaira(ops: { deliveryFeeNaira?: number | null } | null) {
  return Math.max(0, Math.round(Number(ops?.deliveryFeeNaira ?? DELIVERY_DEFAULTS.deliveryFeeNaira)));
}

export function deliveryMinCartNaira(ops: { deliveryMinCartNaira?: number | null } | null) {
  return Math.max(
    0,
    Math.round(Number(ops?.deliveryMinCartNaira ?? DELIVERY_DEFAULTS.deliveryMinCartNaira)),
  );
}

export function ojaDeliveryCutPercent(ops: { ojaDeliveryCutPercent?: number | null } | null) {
  return Math.max(
    0,
    Math.min(50, Math.round(Number(ops?.ojaDeliveryCutPercent ?? DELIVERY_DEFAULTS.ojaDeliveryCutPercent))),
  );
}

/** Runner take after Oja’s cut of the delivery fee. */
export function runnerDeliveryShare(feeNaira: number, cutPercent: number) {
  const fee = Math.max(0, Math.round(Number(feeNaira) || 0));
  const cut = Math.max(0, Math.min(50, Math.round(Number(cutPercent) || 0)));
  return Math.max(0, Math.round((fee * (100 - cut)) / 100));
}

export function vendorMinWithdrawNaira(ops: { vendorMinWithdrawNaira?: number | null } | null) {
  return Math.max(
    0,
    Math.round(Number(ops?.vendorMinWithdrawNaira ?? DELIVERY_DEFAULTS.vendorMinWithdrawNaira)),
  );
}

export function runnerMinWithdrawNaira(ops: { runnerMinWithdrawNaira?: number | null } | null) {
  return Math.max(
    0,
    Math.round(Number(ops?.runnerMinWithdrawNaira ?? DELIVERY_DEFAULTS.runnerMinWithdrawNaira)),
  );
}

export async function ensureOps(strapi: Core.Strapi) {
  const existing = await getOps(strapi);
  if (!existing) {
    const created = await strapi.documents('api::ops.ops').create({
      data: {
        paymentProvider: 'paystack',
        paystackEnabled: false,
        paystackMode: 'test',
        vendorKycRequired: true,
        ojaFeePercent: 2.5,
        ...BUYER_FEE_DEFAULTS,
        ...DELIVERY_DEFAULTS,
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
  paymentProvider?: string | null;
  paystackEnabled?: boolean | null;
  paystackMode?: string | null;
  paystackPublicKey?: string | null;
  paystackSecretKey?: string | null;
  paystackWebhookHint?: string | null;
  vendorKycRequired?: boolean | null;
  ojaFeePercent?: number | null;
  buyerFeeEnabled?: boolean | null;
  buyerFeeFlatNaira?: number | null;
  buyerFeePercent?: number | null;
  buyerFeeCapNaira?: number | null;
  buyerFeeMinNetNaira?: number | null;
  deliveryFeeNaira?: number | null;
  deliveryMinCartNaira?: number | null;
  ojaDeliveryCutPercent?: number | null;
  vendorMinWithdrawNaira?: number | null;
  runnerMinWithdrawNaira?: number | null;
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
    paymentProvider: ops?.paymentProvider || 'paystack',
    paystackEnabled: !!ops?.paystackEnabled,
    paystackMode: ops?.paystackMode || 'test',
    paystackPublicKey: ops?.paystackPublicKey || '',
    paystackWebhookHint: ops?.paystackWebhookHint || '/api/payments/paystack/webhook',
    hasPaystackSecretKey: !!ops?.paystackSecretKey,
    vendorKycRequired: ops?.vendorKycRequired !== false,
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
    deliveryFeeNaira: deliveryFeeNaira(ops),
    deliveryMinCartNaira: deliveryMinCartNaira(ops),
    ojaDeliveryCutPercent: ojaDeliveryCutPercent(ops),
    vendorMinWithdrawNaira: vendorMinWithdrawNaira(ops),
    runnerMinWithdrawNaira: runnerMinWithdrawNaira(ops),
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
