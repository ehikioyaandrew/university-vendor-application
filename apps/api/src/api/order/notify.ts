import type { Core } from '@strapi/strapi';
import { emitToShop } from '../../realtime/socket';

export async function notifyShop(
  strapi: Core.Strapi,
  input: {
    shopId: string;
    kind?: 'new_order' | 'subscription_expiry' | 'manual' | 'shop_suspended';
    title: string;
    body: string;
    channel?: 'in_app' | 'sms' | 'email' | 'whatsapp';
  },
) {
  const row = await strapi.documents('api::notification.notification').create({
    data: {
      channel: input.channel || 'in_app',
      kind: input.kind || 'new_order',
      title: input.title,
      body: input.body,
      status: 'sent',
      sentAt: new Date().toISOString(),
      shop: input.shopId,
    },
  });
  emitToShop(input.shopId, 'notification:new', { notification: row, at: Date.now() });
  emitToShop(input.shopId, 'stall:refresh', { reason: input.kind || 'new_order', at: Date.now() });
  return row;
}
