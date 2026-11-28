import type { Core } from '@strapi/strapi';
import { getOps } from '../ops/squad';

export const DEFAULT_MONTHLY_PLAN_NAIRA = 5000;
export const DEFAULT_YEARLY_PLAN_NAIRA = 50000;

export type PaidPlan = 'monthly' | 'yearly';

export function normalizePaidPlan(raw: unknown): PaidPlan {
  return raw === 'yearly' ? 'yearly' : 'monthly';
}

export async function planPrices(strapi: Core.Strapi) {
  const ops = await getOps(strapi);
  const monthly = Math.max(0, Math.round(Number(ops?.monthlyPlanNaira ?? DEFAULT_MONTHLY_PLAN_NAIRA)));
  const yearly = Math.max(0, Math.round(Number(ops?.yearlyPlanNaira ?? DEFAULT_YEARLY_PLAN_NAIRA)));
  return {
    monthlyNaira: monthly || DEFAULT_MONTHLY_PLAN_NAIRA,
    yearlyNaira: yearly || DEFAULT_YEARLY_PLAN_NAIRA,
    currency: 'NGN' as const,
  };
}

export async function amountForPlan(strapi: Core.Strapi, plan: PaidPlan) {
  const prices = await planPrices(strapi);
  return plan === 'yearly' ? prices.yearlyNaira : prices.monthlyNaira;
}

export function endsAtForPlan(plan: PaidPlan, from = new Date()) {
  const end = new Date(from);
  if (plan === 'yearly') end.setFullYear(end.getFullYear() + 1);
  else end.setMonth(end.getMonth() + 1);
  return end.toISOString();
}

/** Extend from current end if still in the future; otherwise from now. */
export function renewEndsAt(plan: PaidPlan, currentEndsAt?: string | Date | null) {
  const now = Date.now();
  const current = currentEndsAt ? new Date(currentEndsAt).getTime() : 0;
  const base = Number.isFinite(current) && current > now ? new Date(current) : new Date();
  return endsAtForPlan(plan, base);
}

export function shopNeedsSubscriptionPay(shop?: {
  subscriptionPlan?: string | null;
  subscriptionStatus?: string | null;
} | null) {
  if (!shop) return false;
  if (shop.subscriptionStatus === 'waived') return false;
  if (shop.subscriptionPlan !== 'monthly' && shop.subscriptionPlan !== 'yearly') return false;
  return shop.subscriptionStatus === 'expired' || shop.subscriptionStatus === 'grace';
}

export async function activateShopSubscription(
  strapi: Core.Strapi,
  shop: { documentId: string; subscriptionEndsAt?: string | Date | null },
  plan: PaidPlan,
  squadRef?: string | null,
) {
  return strapi.documents('api::shop.shop').update({
    documentId: shop.documentId,
    data: {
      subscriptionPlan: plan,
      subscriptionStatus: 'active',
      subscriptionEndsAt: renewEndsAt(plan, shop.subscriptionEndsAt),
      ...(squadRef ? { subscriptionSquadRef: squadRef } : {}),
    },
    populate: { cover: true, university: true, products: { populate: { image: true, category: true } } },
  });
}
