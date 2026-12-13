import type { Core } from '@strapi/strapi';
import { Server, type Socket } from 'socket.io';

let io: Server | null = null;

type SocketAuth = {
  userId?: number;
  shopId?: string;
  role?: string;
  guest?: boolean;
};

function corsOrigins() {
  const raw = `${process.env.CORS_ORIGIN || 'http://localhost:4200'},http://localhost:4200,http://127.0.0.1:4200`;
  return [
    ...new Set(
      raw
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  ];
}

function shopRoom(shopId: string) {
  return `shop:${shopId}`;
}

function userRoom(userId: number | string) {
  return `user:${userId}`;
}

/** Public market shelf — Ada's campus view. Guests + signed-in users join. */
export const MARKET_ROOM = 'market';

async function resolveAuth(strapi: Core.Strapi, token: string): Promise<SocketAuth | null> {
  try {
    const payload = await strapi.plugin('users-permissions').service('jwt').verify(token);
    const userId = Number(payload?.id);
    if (!Number.isFinite(userId)) return null;

    const full = await strapi.db.query('plugin::users-permissions.user').findOne({
      where: { id: userId },
      populate: ['role'],
    });
    if (!full) return null;

    const shops = await strapi.documents('api::shop.shop').findMany({
      filters: { owner: { id: userId } },
      limit: 1,
    });

    return {
      userId,
      shopId: shops[0]?.documentId,
      role: full.role?.type,
    };
  } catch {
    return null;
  }
}

/** Attach Socket.IO to Strapi's HTTP server. Safe to call once from bootstrap. */
export function initRealtime(strapi: Core.Strapi) {
  if (io) return io;

  const httpServer = strapi.server?.httpServer;
  if (!httpServer) {
    strapi.log.warn('Realtime: HTTP server missing — sockets skipped');
    return null;
  }

  io = new Server(httpServer, {
    // Under /api so staging CloudFront (/api* → EC2) forwards it.
    path: '/api/socket.io',
    cors: {
      origin: corsOrigins(),
      methods: ['GET', 'POST'],
      credentials: true,
    },
    // Polling first so CloudFront/proxies without WS upgrade still work.
    transports: ['polling', 'websocket'],
  });

  io.use(async (socket, next) => {
    const token = String(socket.handshake.auth?.token || socket.handshake.query?.token || '').trim();
    if (!token) {
      // Browse market without login — Ada shelf pulses only.
      (socket.data as { auth: SocketAuth }).auth = { guest: true };
      return next();
    }
    const auth = await resolveAuth(strapi, token);
    if (!auth) return next(new Error('unauthorized'));
    (socket.data as { auth: SocketAuth }).auth = auth;
    next();
  });

  io.on('connection', (socket: Socket) => {
    const auth = (socket.data as { auth?: SocketAuth }).auth;
    if (!auth) {
      socket.disconnect(true);
      return;
    }

    void socket.join(MARKET_ROOM);
    if (auth.userId) void socket.join(userRoom(auth.userId));
    if (auth.shopId) void socket.join(shopRoom(auth.shopId));
    if (auth.role === 'oja_admin') void socket.join('admin');

    socket.emit('realtime:ready', {
      shopId: auth.shopId || null,
      userId: auth.userId || null,
      guest: !!auth.guest,
    });
  });

  strapi.log.info('Realtime: Socket.IO listening on /api/socket.io');
  return io;
}

export function emitToShop(shopId: string | null | undefined, event: string, payload: unknown) {
  if (!io || !shopId) return;
  io.to(shopRoom(shopId)).emit(event, payload);
}

export function emitToUser(userId: number | string | null | undefined, event: string, payload: unknown) {
  if (!io || userId == null || userId === '') return;
  io.to(userRoom(userId)).emit(event, payload);
}

export function emitToMarket(event: string, payload: unknown) {
  if (!io) return;
  io.to(MARKET_ROOM).emit(event, payload);
}

export function emitOrderPulse(input: {
  shopId?: string | null;
  buyerId?: number | string | null;
  runnerId?: number | string | null;
  event: 'order:created' | 'order:updated' | 'order:paid';
  order?: unknown;
}) {
  const body = { order: input.order, at: Date.now() };
  emitToShop(input.shopId, input.event, body);
  emitToUser(input.buyerId, input.event, body);
  emitToUser(input.runnerId, input.event, body);
  if (input.shopId) emitToShop(input.shopId, 'stall:refresh', { reason: input.event, at: Date.now() });
  // Control room money / peek tables stay live.
  emitAdminPulse(input.event);
}

/** Ada market shelf: stock, sold-out, new items — everyone browsing refreshes. */
export function emitShelfPulse(input: {
  shopId?: string | null;
  reason: string;
  productId?: string | null;
  product?: unknown;
}) {
  const body = {
    shopId: input.shopId || null,
    productId: input.productId || null,
    product: input.product,
    reason: input.reason,
    at: Date.now(),
  };
  emitToMarket('shelf:refresh', body);
  emitToShop(input.shopId, 'shelf:refresh', body);
  emitToShop(input.shopId, 'stall:refresh', { reason: input.reason, at: body.at });
}

/** Landing hero carousel — Ada or admin changed slides. */
export function emitHeroPulse(reason = 'hero:refresh') {
  const body = { reason, at: Date.now() };
  emitToMarket('hero:refresh', body);
  if (io) io.to('admin').emit('hero:refresh', body);
}

/** Broad campus UI refresh (categories, stalls shelf, etc.). */
export function emitSitePulse(reason = 'site:refresh') {
  const body = { reason, at: Date.now() };
  emitToMarket('site:refresh', body);
  emitToMarket('shelf:refresh', body);
  if (io) io.to('admin').emit('admin:refresh', body);
}

/** Control-room only pulse (money tables, notifications lists). */
export function emitAdminPulse(reason = 'admin:refresh') {
  if (!io) return;
  io.to('admin').emit('admin:refresh', { reason, at: Date.now() });
}
