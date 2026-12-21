import { factories } from '@strapi/strapi';
import type { Core } from '@strapi/strapi';
import { emitToShop, emitToUser } from '../../../realtime/socket';
import { pushToUser } from '../../push-subscription/send';

async function loadOrder(strapi: Core.Strapi, documentId: string) {
  return strapi.documents('api::order.order').findOne({
    documentId,
    populate: {
      customer: true,
      shop: { populate: { owner: true } },
    },
  });
}

async function ownedShop(strapi: Core.Strapi, userId: number) {
  const shops = await strapi.documents('api::shop.shop').findMany({
    filters: { owner: { id: userId } },
    limit: 1,
  });
  return shops[0] ?? null;
}

function canAccessOrder(order: any, userId: number) {
  if (!order) return false;
  if (order.customer?.id === userId) return true;
  if (order.shop?.owner?.id === userId) return true;
  return false;
}

function publicMessage(row: any) {
  return {
    documentId: row.documentId,
    body: row.body,
    senderRole: row.senderRole,
    createdAt: row.createdAt,
    author: row.author
      ? {
          id: row.author.id,
          displayName: row.author.displayName || row.author.username || null,
        }
      : null,
  };
}

export default factories.createCoreController('api::order-message.order-message', ({ strapi }) => ({
  async listForOrder(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized('Log in first');
    const order = await loadOrder(strapi, ctx.params.id);
    if (!order) return ctx.notFound('Order not found');
    if (!canAccessOrder(order, user.id)) return ctx.forbidden('Not your order');

    const rows = await strapi.documents('api::order-message.order-message').findMany({
      filters: { order: { documentId: order.documentId } },
      populate: { author: true },
      sort: 'createdAt:asc',
      limit: 200,
    });
    ctx.body = { data: (rows as any[]).map(publicMessage) };
  },

  async postForOrder(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized('Log in first');
    const body = String(
      ctx.request.body?.data?.body ||
        ctx.request.body?.body ||
        ctx.request.body?.message ||
        '',
    ).trim();
    if (body.length < 1 || body.length > 2000) {
      return ctx.badRequest('Message must be 1–2000 characters');
    }
    const order = await loadOrder(strapi, ctx.params.id);
    if (!order) return ctx.notFound('Order not found');
    if (!canAccessOrder(order, user.id)) return ctx.forbidden('Not your order');

    const isBuyer = order.customer?.id === user.id;
    const senderRole = isBuyer ? 'buyer' : 'seller';
    const created = await strapi.documents('api::order-message.order-message').create({
      data: {
        body,
        senderRole,
        order: order.documentId,
        shop: order.shop?.documentId,
        author: user.id,
      },
      populate: { author: true },
    });

    const payload = {
      order,
      orderId: order.documentId,
      message: publicMessage(created),
      at: Date.now(),
    };
    if (order.customer?.id) emitToUser(order.customer.id, 'order:updated', payload);
    if (order.shop?.documentId) emitToShop(order.shop.documentId, 'order:updated', payload);

    const code = String(order.code || '').trim();
    const pushed = isBuyer
      ? pushToUser(strapi, order.shop?.owner?.id, {
          title: `${order.buyerName || 'Buyer'} · ${code || 'order chat'}`,
          body,
          url: '/dashboard/messages',
          tag: `chat-${order.documentId}`,
        })
      : pushToUser(strapi, order.customer?.id, {
          title: `${order.shop?.name || 'Stall'} · ${code || 'order chat'}`,
          body,
          url: `/orders/${order.documentId}/chat`,
          tag: `chat-${order.documentId}`,
        });
    void pushed.catch((err) => {
      strapi.log.warn(`Chat push skip: ${(err as Error)?.message || err}`);
    });

    ctx.body = { data: publicMessage(created) };
  },

  async stallInbox(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized('Log in first');
    const shop = await ownedShop(strapi, user.id);
    if (!shop) return ctx.badRequest('Open a stall first');

    const rows = await strapi.documents('api::order-message.order-message').findMany({
      filters: { shop: { documentId: shop.documentId } },
      populate: {
        author: true,
        order: { fields: ['documentId', 'code', 'buyerName'] },
      },
      sort: 'createdAt:desc',
      limit: 80,
    });

    const byOrder = new Map<string, any>();
    for (const row of rows as any[]) {
      const orderId = row.order?.documentId;
      if (!orderId || byOrder.has(orderId)) continue;
      byOrder.set(orderId, {
        orderId,
        orderCode: row.order?.code || null,
        buyerName: row.order?.buyerName || row.author?.displayName || 'Student',
        lastBody: row.body,
        lastAt: row.createdAt,
        senderRole: row.senderRole,
      });
    }
    ctx.body = { data: [...byOrder.values()] };
  },
}));
