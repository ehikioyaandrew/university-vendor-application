import { factories } from '@strapi/strapi';
import { notifyShop } from '../../order/notify';
import {
  chargePlanFromWallet,
  requestHeldRelease,
  settlePayout,
  walletSummary,
} from '../ledger';
import { activateShopSubscription, amountForPlan, normalizePaidPlan } from '../../shop/subscription';
import { markShopLive } from '../../shop/approve';

async function ownedShop(strapi: any, user: { id: number }) {
  const shops = await strapi.documents('api::shop.shop').findMany({
    filters: { owner: { id: user.id } },
    populate: { university: true },
  });
  return (shops[0] as any) ?? null;
}

export default factories.createCoreController('api::wallet-entry.wallet-entry', ({ strapi }) => ({
  async mine(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.notFound('Open a stall first');
    ctx.body = { data: await walletSummary(strapi, shop) };
  },

  async requestWithdraw(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.notFound('Open a stall first');
    return ctx.badRequest('Paystack settles sales to your bank on the next working day. A payout request is not needed.');
  },

  async releaseHeld(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.notFound('Open a stall first');
    try {
      const entry = await requestHeldRelease(strapi, shop);
      ctx.body = {
        data: await walletSummary(strapi, shop),
        meta: { requested: entry },
      };
    } catch (err) {
      return ctx.badRequest((err as Error)?.message || 'Could not release money waiting on bank');
    }
  },

  async setPlanReserve(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.notFound('Open a stall first');
    const body = ctx.request.body?.data ?? ctx.request.body ?? {};
    const keep = body.keep === true || body.keepPlanReserve === true;
    const updated = await strapi.documents('api::shop.shop').update({
      documentId: shop.documentId,
      data: { keepPlanReserve: keep },
    });
    ctx.body = { data: await walletSummary(strapi, { ...shop, ...(updated || {}), keepPlanReserve: keep }) };
  },

  async payPlanFromWallet(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.notFound('Open a stall first');
    const body = ctx.request.body?.data ?? ctx.request.body ?? {};
    const plan = normalizePaidPlan(body.plan || shop.subscriptionPlan || 'semester');
    const amount = await amountForPlan(strapi, plan);
    try {
      await chargePlanFromWallet(strapi, shop, plan, amount);
      let updated: any = await activateShopSubscription(strapi, shop, plan, null);
      if (shop.status === 'pending') {
        updated = await markShopLive(strapi, shop, 'oja');
      }
      ctx.body = {
        data: await walletSummary(strapi, updated || shop),
        meta: { shop: updated, plan, amount },
      };
    } catch (err) {
      return ctx.badRequest((err as Error)?.message || 'Could not pay plan from wallet');
    }
  },

  async adminPending(ctx) {
    const rows = await strapi.documents('api::wallet-entry.wallet-entry').findMany({
      filters: { reason: 'payout', status: 'pending' },
      sort: 'createdAt:asc',
      limit: 100,
      populate: { shop: true },
    });
    ctx.body = {
      data: (rows as any[]).map((row) => ({
        documentId: row.documentId,
        amount: row.amount,
        note: row.note,
        createdAt: row.createdAt,
        shop: row.shop
          ? {
              documentId: row.shop.documentId,
              name: row.shop.name,
              bankName: row.shop.bankName,
              accountName: row.shop.accountName,
              accountNumber: row.shop.accountNumber,
            }
          : null,
      })),
    };
  },

  async adminSettle(ctx) {
    const decision = ctx.request.body?.data?.decision === 'cancelled' ? 'cancelled' : 'paid';
    try {
      const updated = await settlePayout(strapi, ctx.params.id, decision);
      const shopRel = (updated as any)?.shop;
      const shopId =
        typeof shopRel === 'string'
          ? shopRel
          : shopRel?.documentId ||
            (
              await strapi.documents('api::wallet-entry.wallet-entry').findOne({
                documentId: ctx.params.id,
                populate: { shop: true },
              })
            )?.shop?.documentId;
      if (shopId && decision === 'paid') {
        await notifyShop(strapi, {
          shopId,
          kind: 'manual',
          title: 'Payout sent',
          body: `₦${Number((updated as any).amount).toLocaleString('en-NG')} marked paid to your bank.`,
        });
      }
      ctx.body = { data: updated };
    } catch (err) {
      return ctx.badRequest((err as Error)?.message || 'Could not settle payout');
    }
  },
}));
