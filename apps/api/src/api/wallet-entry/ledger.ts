import type { Core } from '@strapi/strapi';
import {
  getOps,
  runnerMinWithdrawNaira,
  vendorMinWithdrawNaira,
} from '../ops/settings';
import { amountForPlan, normalizePaidPlan, type PaidPlan } from '../shop/subscription';

/** 'squad_sale' is history only — new gateway credits write 'paystack_sale'. */
export type WalletReason =
  | 'paystack_sale'
  | 'squad_sale'
  | 'plan_charge'
  | 'payout'
  | 'adjustment'
  | 'ai_pack'
  | 'delivery_fee';

type ShopRow = {
  documentId: string;
  id?: number;
  name?: string | null;
  subscriptionPlan?: string | null;
  subscriptionStatus?: string | null;
  keepPlanReserve?: boolean | null;
  bankName?: string | null;
  accountName?: string | null;
  accountNumber?: string | null;
  kycStatus?: string | null;
};

function money(n: unknown) {
  return Math.max(0, Math.round(Number(n) || 0));
}

export async function listEntries(strapi: Core.Strapi, shopDocumentId: string, limit = 40) {
  return strapi.documents('api::wallet-entry.wallet-entry').findMany({
    filters: { shop: { documentId: shopDocumentId } },
    sort: 'createdAt:desc',
    limit,
    populate: { order: true },
  });
}

export async function walletTotals(strapi: Core.Strapi, shopDocumentId: string) {
  const rows = await strapi.documents('api::wallet-entry.wallet-entry').findMany({
    filters: { shop: { documentId: shopDocumentId } },
    limit: 5000,
  });
  let credits = 0;
  let settledSales = 0;
  let debitsPosted = 0;
  let pendingPayouts = 0;
  for (const row of rows as any[]) {
    const amount = money(row.amount);
    if (row.status === 'cancelled') continue;
    if (row.direction === 'credit' && row.status === 'posted') {
      if (row.settlement === 'auto') settledSales += amount;
      else credits += amount;
    }
    if (row.direction === 'debit' && row.status === 'posted') debitsPosted += amount;
    if (row.direction === 'debit' && row.reason === 'payout' && row.status === 'pending') {
      pendingPayouts += amount;
    }
  }
  const balance = Math.max(0, credits - debitsPosted - pendingPayouts);
  return { credits, settledSales, debitsPosted, pendingPayouts, balance, entryCount: rows.length };
}

export async function nextPlanNaira(strapi: Core.Strapi, shop: ShopRow) {
  const plan = shop.subscriptionPlan;
  if (plan !== 'semester' && plan !== 'monthly' && plan !== 'yearly') return 0;
  if (shop.subscriptionStatus === 'waived') return 0;
  if (
    shop.subscriptionStatus === 'active' ||
    shop.subscriptionStatus === 'grace' ||
    shop.subscriptionStatus === 'expired'
  ) {
    return amountForPlan(strapi, normalizePaidPlan(plan) as PaidPlan);
  }
  return 0;
}

export async function planReserveNaira(strapi: Core.Strapi, shop: ShopRow) {
  if (!shop.keepPlanReserve) return 0;
  return nextPlanNaira(strapi, shop);
}

export async function walletSummary(strapi: Core.Strapi, shop: ShopRow) {
  const totals = await walletTotals(strapi, shop.documentId);
  const reservedForPlan = await planReserveNaira(strapi, shop);
  const nextPlan = await nextPlanNaira(strapi, shop);
  const available = Math.max(0, totals.balance - reservedForPlan);
  const entries = await listEntries(strapi, shop.documentId, 30);
  const bankReady = !!(shop.bankName && shop.accountName && shop.accountNumber);
  const ops = await getOps(strapi);
  const minWithdraw = vendorMinWithdrawNaira(ops);
  const kycVerified = shop.kycStatus === 'verified' || ops?.vendorKycRequired === false;
  return {
    balance: totals.balance,
    available,
    reservedForPlan,
    keepPlanReserve: !!shop.keepPlanReserve,
    nextPlanNaira: nextPlan,
    pendingPayouts: totals.pendingPayouts,
    credits: totals.credits,
    settledSales: totals.settledSales,
    minWithdrawNaira: minWithdraw,
    canWithdraw: available >= minWithdraw && bankReady && kycVerified && totals.pendingPayouts === 0,
    bankReady,
    kycVerified,
    kycStatus: shop.kycStatus || 'none',
    bankName: shop.bankName || null,
    accountName: shop.accountName || null,
    accountNumber: shop.accountNumber || null,
    subscriptionPlan: shop.subscriptionPlan || null,
    subscriptionStatus: shop.subscriptionStatus || null,
    entries: entries.map((row: any) => ({
      documentId: row.documentId,
      direction: row.direction,
      reason: row.reason,
      amount: money(row.amount),
      status: row.status,
      ref: row.ref || null,
      note: row.note || null,
      createdAt: row.createdAt,
      orderCode: row.order?.code || null,
      settlement: row.settlement === 'auto' ? 'auto' : 'held',
    })),
  };
}

export async function creditPaystackSale(
  strapi: Core.Strapi,
  input: {
    shopDocumentId: string;
    orderDocumentId: string;
    sellerNet: number;
    orderCode?: string | null;
    paymentRef?: string | null;
    settledAuto?: boolean;
  },
) {
  const net = money(input.sellerNet);
  if (net <= 0 || !input.shopDocumentId) return null;

  const existing = await strapi.documents('api::wallet-entry.wallet-entry').findMany({
    filters: {
      shop: { documentId: input.shopDocumentId },
      // Old rows were written as squad_sale — still counts as already credited.
      reason: { $in: ['paystack_sale', 'squad_sale'] },
      ref: input.orderDocumentId,
      status: 'posted',
    },
    limit: 1,
  });
  if (existing[0]) return existing[0];

  return strapi.documents('api::wallet-entry.wallet-entry').create({
    data: {
      direction: 'credit',
      reason: 'paystack_sale',
      amount: net,
      status: 'posted',
      settlement: input.settledAuto ? 'auto' : 'held',
      ref: input.orderDocumentId,
      note: input.settledAuto
        ? `Paystack sale${input.orderCode ? ` · ${input.orderCode}` : ''} · settles to your bank on the next working day`
        : `Paystack sale${input.orderCode ? ` · ${input.orderCode}` : ''}${input.paymentRef ? ` · ${input.paymentRef}` : ''}`,
      shop: input.shopDocumentId,
      order: input.orderDocumentId,
    },
  });
}

export async function requestPayout(
  strapi: Core.Strapi,
  shop: ShopRow,
  amountRaw: number,
  note?: string,
) {
  const amount = money(amountRaw);
  const ops = await getOps(strapi);
  const minWithdraw = vendorMinWithdrawNaira(ops);
  if (amount < minWithdraw) {
    throw new Error(`Minimum withdraw is ₦${minWithdraw.toLocaleString('en-NG')}`);
  }
  if (!shop.bankName || !shop.accountName || !shop.accountNumber) {
    throw new Error('Add bank details in Settings before requesting a payout');
  }

  const summary = await walletSummary(strapi, shop);
  if (amount > summary.available) {
    throw new Error(
      summary.reservedForPlan > 0
        ? `Only ₦${summary.available.toLocaleString('en-NG')} available — ₦${summary.reservedForPlan.toLocaleString('en-NG')} stays reserved for your stall plan`
        : `Only ₦${summary.available.toLocaleString('en-NG')} available to withdraw`,
    );
  }

  return strapi.documents('api::wallet-entry.wallet-entry').create({
    data: {
      direction: 'debit',
      reason: 'payout',
      amount,
      status: 'pending',
      ref: `payout-${Date.now().toString(36)}`,
      note:
        note?.trim() ||
        `Payout request → ${shop.bankName} · ${shop.accountName} · ${shop.accountNumber}`,
      shop: shop.documentId,
    },
  });
}

/** Debit wallet for stall plan when paying from balance (optional path). */
export async function chargePlanFromWallet(
  strapi: Core.Strapi,
  shop: ShopRow,
  plan: PaidPlan,
  amount: number,
) {
  const pay = money(amount);
  if (pay <= 0) throw new Error('Invalid plan amount');
  const totals = await walletTotals(strapi, shop.documentId);
  if (pay > totals.balance) throw new Error('Wallet balance is too low for this plan');

  return strapi.documents('api::wallet-entry.wallet-entry').create({
    data: {
      direction: 'debit',
      reason: 'plan_charge',
      amount: pay,
      status: 'posted',
      ref: `plan-${plan}-${Date.now().toString(36)}`,
      note: `Stall ${plan} plan charged from wallet`,
      shop: shop.documentId,
    },
  });
}

/** Release money still waiting on bank. Settled sales stay out of this path. */
export async function requestHeldRelease(strapi: Core.Strapi, shop: ShopRow) {
  if (!shop.bankName || !shop.accountName || !shop.accountNumber) {
    throw new Error('Add bank details in Settings before releasing money waiting on bank');
  }
  const ops = await getOps(strapi);
  if (ops?.vendorKycRequired !== false && (shop as { kycStatus?: string }).kycStatus !== 'verified') {
    throw new Error('Verify your BVN (KYC) in Settings before releasing money to your bank');
  }
  const summary = await walletSummary(strapi, shop);
  if (summary.pendingPayouts > 0) {
    throw new Error('A release is already waiting on Oja');
  }
  const amount = money(summary.available);
  if (amount < 1) throw new Error('No money is waiting on bank');
  const minWithdraw = summary.minWithdrawNaira;
  if (amount < minWithdraw) {
    throw new Error(
      `Minimum release is ₦${minWithdraw.toLocaleString('en-NG')} — you have ₦${amount.toLocaleString('en-NG')} waiting`,
    );
  }

  return strapi.documents('api::wallet-entry.wallet-entry').create({
    data: {
      direction: 'debit',
      reason: 'payout',
      amount,
      status: 'pending',
      settlement: 'held',
      ref: `release-${Date.now().toString(36)}`,
      note: `Release of money waiting on bank → ${shop.bankName} · ${shop.accountName} · ${shop.accountNumber}`,
      shop: shop.documentId,
    },
  });
}

/** Credit a campus runner after the buyer confirms the drop-off code. Idempotent by order ref.
 * `amount` is the runner share (after Oja’s cut of the delivery fee). */
export async function creditDeliveryFee(
  strapi: Core.Strapi,
  input: {
    runnerUserId: number;
    orderDocumentId: string;
    amount: number;
    orderCode?: string | null;
    deliveryFee?: number | null;
    ojaCutPercent?: number | null;
  },
) {
  const runnerShare = money(input.amount);
  if (runnerShare <= 0 || !input.runnerUserId) return null;

  const existing = await strapi.documents('api::wallet-entry.wallet-entry').findMany({
    filters: {
      reason: 'delivery_fee',
      ref: input.orderDocumentId,
      status: 'posted',
      runner: { id: input.runnerUserId },
    },
    limit: 1,
  });
  if (existing[0]) return existing[0];

  const fee = money(input.deliveryFee ?? runnerShare);
  const cut = Math.max(0, Math.round(Number(input.ojaCutPercent ?? 0)));
  const ojaKeep = Math.max(0, fee - runnerShare);

  return strapi.documents('api::wallet-entry.wallet-entry').create({
    data: {
      direction: 'credit',
      reason: 'delivery_fee',
      amount: runnerShare,
      status: 'posted',
      settlement: 'held',
      ref: input.orderDocumentId,
      note: `Campus delivery${input.orderCode ? ` · ${input.orderCode}` : ''} · fee ₦${fee.toLocaleString('en-NG')} · runner ₦${runnerShare.toLocaleString('en-NG')}${cut ? ` · Oja ${cut}% (₦${ojaKeep.toLocaleString('en-NG')})` : ''}`,
      runner: input.runnerUserId,
      order: input.orderDocumentId,
    },
  });
}

export async function runnerWalletTotals(strapi: Core.Strapi, runnerUserId: number) {
  const rows = await strapi.documents('api::wallet-entry.wallet-entry').findMany({
    filters: { runner: { id: runnerUserId } },
    limit: 5000,
  });
  let credits = 0;
  let debitsPosted = 0;
  let pendingPayouts = 0;
  let held = 0;
  for (const row of rows as any[]) {
    const amount = money(row.amount);
    if (row.status === 'cancelled') continue;
    if (row.direction === 'credit' && row.status === 'posted') {
      credits += amount;
      if (row.settlement !== 'auto') held += amount;
    }
    if (row.direction === 'debit' && row.status === 'posted') debitsPosted += amount;
    if (row.direction === 'debit' && row.reason === 'payout' && row.status === 'pending') {
      pendingPayouts += amount;
    }
  }
  const balance = Math.max(0, credits - debitsPosted - pendingPayouts);
  return { credits, debitsPosted, pendingPayouts, held, balance, available: balance, entryCount: rows.length };
}

export async function runnerWalletSummary(strapi: Core.Strapi, runnerUserId: number) {
  const totals = await runnerWalletTotals(strapi, runnerUserId);
  const entries = await strapi.documents('api::wallet-entry.wallet-entry').findMany({
    filters: { runner: { id: runnerUserId } },
    sort: 'createdAt:desc',
    limit: 30,
    populate: { order: true },
  });
  const ops = await getOps(strapi);
  const minWithdraw = runnerMinWithdrawNaira(ops);
  return {
    balance: totals.balance,
    available: totals.available,
    held: totals.held,
    pendingPayouts: totals.pendingPayouts,
    credits: totals.credits,
    minWithdrawNaira: minWithdraw,
    canWithdraw: totals.available >= minWithdraw && totals.pendingPayouts === 0,
    entries: (entries as any[]).map((row) => ({
      documentId: row.documentId,
      direction: row.direction,
      reason: row.reason,
      amount: money(row.amount),
      status: row.status,
      ref: row.ref || null,
      note: row.note || null,
      createdAt: row.createdAt,
      orderCode: row.order?.code || null,
      settlement: row.settlement === 'auto' ? 'auto' : 'held',
    })),
  };
}

/** Runner cash-out — pending until Oja pays. Requires bank details in the request. */
export async function requestRunnerPayout(
  strapi: Core.Strapi,
  input: {
    runnerUserId: number;
    amountRaw?: number;
    bankName: string;
    accountName: string;
    accountNumber: string;
  },
) {
  const bankName = String(input.bankName || '').trim();
  const accountName = String(input.accountName || '').trim();
  const accountNumber = String(input.accountNumber || '').replace(/\D/g, '');
  if (!bankName || !accountName || accountNumber.length < 10) {
    throw new Error('Add bank name, account name, and account number before withdrawing');
  }

  const summary = await runnerWalletSummary(strapi, input.runnerUserId);
  if (summary.pendingPayouts > 0) {
    throw new Error('A payout is already waiting on Oja');
  }
  const amount = money(input.amountRaw ?? summary.available);
  if (amount < summary.minWithdrawNaira) {
    throw new Error(
      `Minimum withdraw is ₦${summary.minWithdrawNaira.toLocaleString('en-NG')} — you have ₦${summary.available.toLocaleString('en-NG')}`,
    );
  }
  if (amount > summary.available) {
    throw new Error(`Only ₦${summary.available.toLocaleString('en-NG')} available to withdraw`);
  }

  return strapi.documents('api::wallet-entry.wallet-entry').create({
    data: {
      direction: 'debit',
      reason: 'payout',
      amount,
      status: 'pending',
      settlement: 'held',
      ref: `runner-payout-${Date.now().toString(36)}`,
      note: `Runner payout → ${bankName} · ${accountName} · ${accountNumber}`,
      runner: input.runnerUserId,
    },
  });
}

export async function settlePayout(
  strapi: Core.Strapi,
  entryDocumentId: string,
  decision: 'paid' | 'cancelled',
) {
  const row = await strapi.documents('api::wallet-entry.wallet-entry').findOne({
    documentId: entryDocumentId,
    populate: { shop: true },
  });
  if (!row || row.reason !== 'payout' || row.status !== 'pending') {
    throw new Error('Payout request not found or already settled');
  }
  return strapi.documents('api::wallet-entry.wallet-entry').update({
    documentId: entryDocumentId,
    data: {
      status: decision === 'paid' ? 'posted' : 'cancelled',
      note:
        decision === 'paid'
          ? `${row.note || 'Payout'} · marked paid by Oja`
          : `${row.note || 'Payout'} · cancelled by Oja`,
    },
  });
}
