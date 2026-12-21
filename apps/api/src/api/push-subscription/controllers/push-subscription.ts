import { factories } from '@strapi/strapi';
import { pushConfigured, pushToUser, vapidPublicKey } from '../send';

const UID = 'api::push-subscription.push-subscription';

function readSubscription(body: any) {
  const raw = body?.data?.subscription || body?.subscription || body?.data || body || {};
  const endpoint = String(raw.endpoint || '').trim();
  const p256dh = String(raw.keys?.p256dh || '').trim();
  const auth = String(raw.keys?.auth || '').trim();
  if (!/^https:\/\/\S+$/.test(endpoint) || endpoint.length > 2000) return null;
  if (!p256dh || p256dh.length > 255 || !auth || auth.length > 255) return null;
  return { endpoint, p256dh, auth };
}

export default factories.createCoreController(UID, ({ strapi }) => ({
  async publicKey(ctx) {
    ctx.body = { data: { publicKey: pushConfigured(strapi) ? vapidPublicKey() : null } };
  },

  async subscribe(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized('Log in first');
    if (!pushConfigured(strapi)) return ctx.badRequest('Alerts are not switched on for Oja yet');
    const sub = readSubscription(ctx.request.body);
    if (!sub) return ctx.badRequest('Invalid push subscription');

    const userAgent = String(ctx.request.headers['user-agent'] || '').slice(0, 250);
    const existing = await strapi.documents(UID).findMany({
      filters: { endpoint: { $eq: sub.endpoint } },
      limit: 1,
    });
    if (existing[0]) {
      await strapi.documents(UID).update({
        documentId: existing[0].documentId,
        data: { ...sub, userAgent, user: user.id },
      });
    } else {
      await strapi.documents(UID).create({ data: { ...sub, userAgent, user: user.id } });
    }
    ctx.body = { data: { ok: true } };
  },

  async unsubscribe(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized('Log in first');
    const raw = ctx.request.body?.data || ctx.request.body || {};
    const endpoint = String(raw.endpoint || raw.subscription?.endpoint || '').trim();
    if (!endpoint) return ctx.badRequest('Missing endpoint');
    const rows = await strapi.documents(UID).findMany({
      filters: { endpoint: { $eq: endpoint }, user: { id: user.id } },
      limit: 5,
    });
    for (const row of rows) {
      await strapi.documents(UID).delete({ documentId: row.documentId });
    }
    ctx.body = { data: { ok: true } };
  },

  async test(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized('Log in first');
    if (!pushConfigured(strapi)) return ctx.badRequest('Alerts are not switched on for Oja yet');
    await pushToUser(strapi, user.id, {
      title: 'Oja alerts are on',
      body: 'You will get a ping here when an order moves.',
      url: '/',
      tag: 'oja-test',
    });
    ctx.body = { data: { ok: true } };
  },
}));
