import type { Core } from '@strapi/strapi';
import { autoApprovedStallJob } from '../../ai/auto';
import { emitAdminPulse, emitSitePulse } from '../../realtime/socket';
import { pushToUser } from '../push-subscription/send';
import { shopIsOpen } from './open';

/** Put a stall on the market shelf (status=live) and clear remaining setup countdown. */
export async function markShopLive(
  strapi: Core.Strapi,
  shop: { documentId: string; name?: string | null; opensAt?: string | Date | null; status?: string | null },
  how: 'oja' | 'paystack',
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
  if (!updated) {
    throw new Error('Could not update shop to live');
  }

  const name = updated.name || shop.name || 'Stall';
  const body =
    how === 'paystack'
      ? `${name} is live after Paystack plan payment.`
      : `${name} is approved and can sell on the campus market.`;
  await strapi.documents('api::notification.notification').create({
    data: {
      channel: 'in_app',
      kind: 'manual',
      title: 'Stall approved',
      body,
      status: 'sent',
      sentAt: new Date().toISOString(),
      shop: updated.documentId,
    },
  });
  void pushToUser(strapi, (updated.owner as { id?: number } | undefined)?.id, {
    title: 'Stall approved',
    body,
    url: '/dashboard',
  }).catch(() => undefined);

  await autoApprovedStallJob(strapi, {
    shopId: updated.documentId,
    shopName: name,
    how,
  });

  // Market + control room pick up the new live stall (Ada also re-curates hero).
  emitSitePulse(`shop-live:${how}`);
  emitAdminPulse(`shop-live:${how}`);

  return updated;
}
