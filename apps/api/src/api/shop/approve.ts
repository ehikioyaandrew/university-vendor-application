import type { Core } from '@strapi/strapi';
import { autoApprovedStallJob } from '../../ai/auto';
import { shopIsOpen } from './open';

/** Put a stall on the market shelf (status=live) and clear remaining setup countdown. */
export async function markShopLive(
  strapi: Core.Strapi,
  shop: { documentId: string; name?: string | null; opensAt?: string | Date | null; status?: string | null },
  how: 'oja' | 'squad',
) {
  const data: Record<string, unknown> = { status: 'live' };
  if (!shopIsOpen(shop)) {
    data.opensAt = new Date().toISOString();
  }
  const updated = await strapi.documents('api::shop.shop').update({
    documentId: shop.documentId,
    data,
    populate: { cover: true, university: true, owner: true, products: { populate: { image: true, category: true } } },
  });

  await strapi.documents('api::notification.notification').create({
    data: {
      channel: 'in_app',
      kind: 'manual',
      title: 'Stall approved',
      body:
        how === 'squad'
          ? `${updated.name} is live after Squad plan payment.`
          : `${updated.name} is approved and can sell on the campus market.`,
      status: 'sent',
      sentAt: new Date().toISOString(),
      shop: updated.documentId,
    },
  });

  await autoApprovedStallJob(strapi, {
    shopId: updated.documentId,
    shopName: updated.name || shop.name || 'Stall',
    how,
  });

  return updated;
}
