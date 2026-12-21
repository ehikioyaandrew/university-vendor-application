import type { Core } from '@strapi/strapi';
import webpush from 'web-push';

const UID = 'api::push-subscription.push-subscription';

export type PushMessage = {
  title: string;
  body: string;
  /** In-app path opened when the notification is tapped. */
  url?: string;
  /** Same tag replaces the previous notification on the device instead of stacking. */
  tag?: string;
};

let vapid: 'ready' | 'off' | null = null;

export function vapidPublicKey() {
  return String(process.env.VAPID_PUBLIC_KEY || '').trim();
}

export function pushConfigured(strapi?: Core.Strapi) {
  if (vapid) return vapid === 'ready';
  const publicKey = vapidPublicKey();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  if (!publicKey || !privateKey) {
    vapid = 'off';
    return false;
  }
  const subject = String(process.env.VAPID_SUBJECT || 'mailto:support@ojaoncampus.com').trim();
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapid = 'ready';
  } catch (err) {
    strapi?.log.warn(`Web push off: bad VAPID keys (${(err as Error)?.message || err})`);
    vapid = 'off';
  }
  return vapid === 'ready';
}

export async function pushToUser(
  strapi: Core.Strapi,
  userId: number | string | null | undefined,
  message: PushMessage,
) {
  if (userId == null || userId === '' || !pushConfigured(strapi)) return;
  const rows = await strapi.documents(UID).findMany({
    filters: { user: { id: Number(userId) } },
    sort: 'updatedAt:desc',
    limit: 10,
  });
  if (!rows.length) return;

  const payload = JSON.stringify({
    title: String(message.title || 'Oja').slice(0, 120),
    body: String(message.body || '').slice(0, 300),
    url: message.url || '/',
    tag: message.tag,
  });

  await Promise.all(
    rows.map(async (row) => {
      try {
        await webpush.sendNotification(
          { endpoint: String(row.endpoint), keys: { p256dh: String(row.p256dh), auth: String(row.auth) } },
          payload,
          { TTL: 60 * 60 * 24, urgency: 'high' },
        );
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // 404/410: the browser dropped this subscription for good.
        if (status === 404 || status === 410) {
          await strapi.documents(UID).delete({ documentId: row.documentId }).catch(() => undefined);
          return;
        }
        strapi.log.warn(`Push skip for user ${userId}: ${status || ''} ${(err as Error)?.message || err}`);
      }
    }),
  );
}

export async function pushToShopOwner(
  strapi: Core.Strapi,
  shopId: string | null | undefined,
  message: PushMessage,
) {
  if (!shopId || !pushConfigured(strapi)) return;
  const shop = await strapi.documents('api::shop.shop').findOne({
    documentId: shopId,
    populate: { owner: true },
  });
  await pushToUser(strapi, (shop?.owner as { id?: number } | undefined)?.id, message);
}
