import type { Core } from '@strapi/strapi';
import { getOps } from '../ops/settings';

/** Clear campus price: ₦5,000 per semester (not monthly). */
export const DEFAULT_SEMESTER_PLAN_NAIRA = 5000;
/** Optional full-year (≈2 semesters) with a small discount. */
export const DEFAULT_YEARLY_PLAN_NAIRA = 9000;

/** ~5 months — typical Nigerian uni semester length for stall access. */
export const SEMESTER_LENGTH_MONTHS = 5;

export type PaidPlan = 'semester' | 'yearly';

export function normalizePaidPlan(raw: unknown): PaidPlan {
  if (raw === 'yearly') return 'yearly';
  // Legacy "monthly" stalls map to semester pricing/duration.
  return 'semester';
}

export async function planPrices(strapi: Core.Strapi) {
  const ops = await getOps(strapi);
  // monthlyPlanNaira column kept for DB compat — it now stores the semester price.
  const semester = Math.max(
    0,
    Math.round(Number((ops as any)?.semesterPlanNaira ?? ops?.monthlyPlanNaira ?? DEFAULT_SEMESTER_PLAN_NAIRA)),
  );
  const yearly = Math.max(0, Math.round(Number(ops?.yearlyPlanNaira ?? DEFAULT_YEARLY_PLAN_NAIRA)));
  return {
    semesterNaira: semester || DEFAULT_SEMESTER_PLAN_NAIRA,
    /** @deprecated use semesterNaira — kept for older clients */
    monthlyNaira: semester || DEFAULT_SEMESTER_PLAN_NAIRA,
    yearlyNaira: yearly || DEFAULT_YEARLY_PLAN_NAIRA,
    currency: 'NGN' as const,
  };
}

export async function amountForPlan(strapi: Core.Strapi, plan: PaidPlan) {
  const prices = await planPrices(strapi);
  return plan === 'yearly' ? prices.yearlyNaira : prices.semesterNaira;
}

export function endsAtForPlan(plan: PaidPlan, from = new Date()) {
  const end = new Date(from);
  if (plan === 'yearly') end.setFullYear(end.getFullYear() + 1);
  else end.setMonth(end.getMonth() + SEMESTER_LENGTH_MONTHS);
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
  subscriptionEndsAt?: string | Date | null;
} | null) {
  if (!shop) return false;
  if (shop.subscriptionStatus === 'waived') return false;
  const plan = shop.subscriptionPlan;
  if (plan !== 'semester' && plan !== 'monthly' && plan !== 'yearly') return false;
  if (shop.subscriptionStatus === 'expired' || shop.subscriptionStatus === 'grace') return true;
  return !!(
    shop.subscriptionStatus === 'active' &&
    shop.subscriptionEndsAt &&
    new Date(shop.subscriptionEndsAt).getTime() < Date.now()
  );
}

export async function activateShopSubscription(
  strapi: Core.Strapi,
  shop: { documentId: string; subscriptionEndsAt?: string | Date | null },
  plan: PaidPlan,
  payRef?: string | null,
) {
  return strapi.documents('api::shop.shop').update({
    documentId: shop.documentId,
    data: {
      subscriptionPlan: plan,
      subscriptionStatus: 'active',
      subscriptionEndsAt: renewEndsAt(plan, shop.subscriptionEndsAt),
      firstTermFree: false,
      ...(payRef ? { subscriptionPayRef: payRef } : {}),
    },
    populate: { cover: true, university: true, products: { populate: { image: true, category: true } } },
  });
}
