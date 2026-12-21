import { factories, type Core } from '@strapi/strapi';
import { buildBook, type BookOrder, type SalesRange } from '../book';
import { autoOrderDeskJob } from '../../../ai/auto';
import { notifyOrderProgress, notifyShop } from '../notify';
import { emitOrderPulse } from '../../../realtime/socket';
import { consumeStock, loadSellableProduct, newPickupCode, orderCode, productAvailable } from '../stock';
import { refundPaystackPayment } from '../../ops/paystack';
import { shopIsOpen } from '../../shop/open';
import { activateShopSubscription, normalizePaidPlan } from '../../shop/subscription';
import { markShopLive } from '../../shop/approve';
import {
  deliveryFeeNaira,
  deliveryMinCartNaira,
  getOps,
  ojaDeliveryCutPercent,
  runnerDeliveryShare,
} from '../../ops/settings';
import {
  computeBuyerCheckoutFee,
  grossUpForPaystack,
  ensureShopSettlementAccount,
  initiatePaystackPayment,
  planPaystackBuyerCharge,
  validPaystackSignature,
  verifyPaystackPayment,
} from '../../ops/paystack';
import { currencyForCampus } from '../../ops/market';
import {
  creditDeliveryFee,
  creditPaystackSale,
  requestRunnerPayout,
  runnerWalletSummary,
} from '../../wallet-entry/ledger';

const FULFILLMENT = [
  'placed',
  'accepted',
  'preparing',
  'ready',
  'out_for_delivery',
  'delivered',
  'collected',
  'cancelled',
] as const;
type FulfillmentStatus = (typeof FULFILLMENT)[number];

async function markOrderGatewayPaid(
  strapi: Core.Strapi,
  order: {
    documentId: string;
    amount: number;
    code?: string | null;
    buyerName?: string | null;
    shopId?: string | null;
    buyerId?: number | string | null;
  },
  ref: string,
) {
  const existing = await strapi.documents('api::order.order').findOne({
    documentId: order.documentId,
  });
  if (!existing) return null;
  if (existing.status === 'paid' || existing.status === 'collected') return existing;

  const ops = await getOps(strapi);
  const feePaidBy = existing?.feePaidBy === 'buyer' ? 'buyer' : 'seller';
  const feePercent = Number(ops?.ojaFeePercent ?? 2.5);
  const platformFee =
    feePaidBy === 'buyer'
      ? Math.max(0, Number(existing?.platformFee ?? 0))
      : Math.round(Number(order.amount) * (feePercent / 100));
  const updated = await strapi.documents('api::order.order').update({
    documentId: order.documentId,
    data: {
      status: 'paid',
      paymentMethod: 'paystack',
      paidAt: new Date().toISOString(),
      paymentRef: ref,
      platformFee,
      feePaidBy,
    },
  });
  const sellerNet =
    feePaidBy === 'buyer'
      ? Math.max(0, Math.round(Number(order.amount) || 0))
      : Math.max(0, Math.round(Number(order.amount) || 0) - Math.round(Number(platformFee) || 0));
  if (order.shopId && sellerNet > 0) {
    try {
      await creditPaystackSale(strapi, {
        shopDocumentId: order.shopId,
        orderDocumentId: order.documentId,
        sellerNet,
        orderCode: order.code,
        paymentRef: ref,
        settledAuto: !!(existing as { paystackSplit?: boolean }).paystackSplit,
      });
    } catch (err) {
      strapi.log.warn(`Wallet credit failed for ${order.documentId}: ${(err as Error)?.message || err}`);
    }
  }
  if (order.shopId) {
    const label = order.code || order.documentId.slice(0, 8);
    await notifyShop(strapi, {
      shopId: order.shopId,
      kind: 'new_order',
      title: 'Order paid',
      body: `${order.buyerName || 'Buyer'} paid ₦${Number(order.amount).toLocaleString('en-NG')} · ${label} — start preparing`,
      buyerName: order.buyerName || 'Buyer',
      amountNaira: Number(order.amount) || 0,
      orderCode: label,
      paymentConfirmed: true,
      orderDocumentId: order.documentId,
    });
  }
  emitOrderPulse({
    shopId: order.shopId,
    buyerId: order.buyerId,
    event: 'order:paid',
    order: updated,
  });
  return updated;
}

/** One payment ref can cover several stall orders from the same cart checkout. */
async function markAllOrdersPaidByRef(strapi: Core.Strapi, ref: string) {
  const orders = await strapi.documents('api::order.order').findMany({
    // squadRef is the legacy column — older Paystack checkouts stored their ref there.
    filters: { $or: [{ paymentRef: ref }, { squadRef: ref }] },
    populate: { shop: true, customer: true },
    limit: 50,
  });
  const updated = [];
  for (const order of orders as any[]) {
    if (!order?.documentId) continue;
    if (order.status === 'paid' || order.status === 'collected') {
      updated.push(order);
      continue;
    }
    const row = await markOrderGatewayPaid(
      strapi,
      {
        documentId: order.documentId,
        amount: Number(order.amount || 0),
        code: order.code,
        buyerName: order.buyerName,
        shopId: order.shop?.documentId,
        buyerId: order.customer?.id,
      },
      ref,
    );
    if (row) updated.push(row);
  }
  return updated;
}

function withoutPickupCode(order: any) {
  if (!order || typeof order !== 'object') return order;
  const { pickupCode: _hidden, dropoffCode: _drop, ...rest } = order;
  return {
    ...rest,
    hasPickupCode: !!order.pickupCode,
    hasDropoffCode: !!order.dropoffCode,
  };
}

/** Codes by role: stall sees pickup, buyer sees dropoff, runner sees both. */
function orderForViewer(
  order: any,
  viewer: { kind: 'buyer' | 'seller' | 'runner' | 'other' },
) {
  if (!order || typeof order !== 'object') return order;
  const isDelivery = order.fulfillment === 'delivery';
  if (viewer.kind === 'runner') {
    return {
      ...order,
      hasPickupCode: !!order.pickupCode,
      hasDropoffCode: !!order.dropoffCode,
    };
  }
  if (viewer.kind === 'buyer') {
    if (!isDelivery) return order;
    const { pickupCode: _hidden, ...rest } = order;
    return {
      ...rest,
      hasPickupCode: !!order.pickupCode,
      hasDropoffCode: !!order.dropoffCode,
      dropoffCode: order.dropoffCode || null,
    };
  }
  if (viewer.kind === 'seller') {
    const { dropoffCode: _drop, ...rest } = withoutPickupCode(order);
    return {
      ...rest,
      pickupCode: order.pickupCode || undefined,
      hasPickupCode: !!order.pickupCode,
      hasDropoffCode: !!order.dropoffCode,
    };
  }
  return withoutPickupCode(order);
}

async function userCampusDocumentId(strapi: Core.Strapi, userId: number) {
  const row = await strapi.db.query('plugin::users-permissions.user').findOne({
    where: { id: userId },
    populate: ['university'],
  });
  return row?.university?.documentId || null;
}

async function deliveryCreatePatch(strapi: Core.Strapi, fulfillment: string) {
  if (fulfillment !== 'delivery') return {};
  const ops = await getOps(strapi);
  return {
    dropoffCode: newPickupCode(),
    deliveryFee: deliveryFeeNaira(ops),
  };
}

async function assertDeliveryMinCart(
  strapi: Core.Strapi,
  fulfillment: string,
  stallTotalNaira: number,
) {
  if (fulfillment !== 'delivery') return null;
  const ops = await getOps(strapi);
  const min = deliveryMinCartNaira(ops);
  const total = Math.max(0, Math.round(Number(stallTotalNaira) || 0));
  if (min > 0 && total < min) {
    return `Campus delivery needs a stall total of at least ₦${min.toLocaleString('en-NG')} (this order is ₦${total.toLocaleString('en-NG')}). Add more items, or choose pickup.`;
  }
  return null;
}

async function requireOjaAdmin(strapi: Core.Strapi, ctx: any) {
  const user = ctx.state.user;
  if (!user) {
    ctx.unauthorized();
    return null;
  }
  const full = await strapi.db.query('plugin::users-permissions.user').findOne({
    where: { id: user.id },
    populate: ['role'],
  });
  if (full?.role?.type !== 'oja_admin') {
    ctx.forbidden('Oja admin only');
    return null;
  }
  return full;
}

async function ownedShop(strapi: Core.Strapi, user: { id: number }) {
  const shops = await strapi.documents('api::shop.shop').findMany({
    filters: { owner: { id: user.id } },
  });
  return shops[0] ?? null;
}

async function cartRows(strapi: Core.Strapi, userId: number) {
  return strapi.documents('api::cart-item.cart-item').findMany({
    filters: { customer: { id: userId } },
    populate: {
      product: { populate: { shop: { populate: { university: true } }, image: true, gallery: true, category: true } },
    },
    sort: 'updatedAt:desc',
    limit: 100,
  });
}

/** Drop cart lines for products already ordered (Buy now must not leave them in cart). */
async function removeOrderedFromCart(strapi: Core.Strapi, userId: number, productIds: string[]) {
  const ids = [...new Set(productIds.map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length) return;
  const rows = await strapi.documents('api::cart-item.cart-item').findMany({
    filters: {
      customer: { id: userId },
      product: { documentId: { $in: ids } },
    },
    limit: 100,
  });
  for (const row of rows) {
    await strapi.documents('api::cart-item.cart-item').delete({ documentId: row.documentId });
  }
}

async function cartPayload(strapi: Core.Strapi, rows: any[]) {
  const items = rows.map((row) => ({
    documentId: row.documentId,
    quantity: row.quantity,
    product: row.product,
    lineTotal: Number(row.product?.price || 0) * Number(row.quantity || 1),
  }));
  const subtotal = items.reduce((sum, row) => sum + row.lineTotal, 0);
  const ops = await getOps(strapi);
  const byShop = new Map<string, number>();
  for (const row of items) {
    const shopId = String(row.product?.shop?.documentId || 'stall');
    byShop.set(shopId, (byShop.get(shopId) || 0) + row.lineTotal);
  }

  // Paystack preferred: student pays Oja % + Paystack fee (grossed up). Stall keeps item total.
  if (ops?.paystackEnabled) {
    let ojaFee = 0;
    for (const shopTotal of byShop.values()) {
      ojaFee += planPaystackBuyerCharge(shopTotal, ops).ojaFee;
    }
    const { chargeNaira, paystackFee } = grossUpForPaystack(subtotal + ojaFee);
    const plan = planPaystackBuyerCharge(subtotal, ops);
    return {
      items,
      subtotal,
      count: items.length,
      checkoutFee: chargeNaira - subtotal,
      ojaFee,
      paystackFee,
      total: chargeNaira,
      buyerFeeEnabled: true,
      feeModel: 'paystack_buyer',
      ojaFeePercent: plan.ojaFeePercent,
      paystackSharePercent: plan.paystackSharePercent,
      campusFeePercent: plan.campusFeePercent,
      stallOrders: byShop.size,
      preferredCheckout: 'paystack',
      deliveryFeeNaira: deliveryFeeNaira(ops),
      deliveryMinCartNaira: deliveryMinCartNaira(ops),
    };
  }

  let checkoutFee = 0;
  for (const shopTotal of byShop.values()) {
    checkoutFee += computeBuyerCheckoutFee(shopTotal, ops);
  }
  return {
    items,
    subtotal,
    count: items.length,
    checkoutFee,
    total: subtotal + checkoutFee,
    buyerFeeEnabled: ops?.buyerFeeEnabled !== false,
    buyerFeeFlatNaira: Math.max(0, Math.round(Number(ops?.buyerFeeFlatNaira ?? 30))),
    stallOrders: byShop.size,
    preferredCheckout: 'cash',
    deliveryFeeNaira: deliveryFeeNaira(ops),
    deliveryMinCartNaira: deliveryMinCartNaira(ops),
  };
}

const orderPopulate = {
  receipt: true,
  buyerAvatar: true,
  product: { populate: { image: true, gallery: true } },
  shop: { populate: { university: true } },
  customer: { populate: { avatar: true } },
  runner: true,
  address: true,
  items: { populate: { product: { populate: { image: true, gallery: true } } } },
} as any;

async function buyerAvatarId(strapi: any, userId: number | string) {
  const row = await strapi.db.query('plugin::users-permissions.user').findOne({
    where: { id: userId },
    populate: ['avatar'],
  });
  const avatar = row?.avatar;
  if (!avatar) return null;
  return avatar.id || null;
}

/** Paystack return URL must identify which stall order was just paid (multi-shop cart). */
function withPaidCallback(base: string, orderDocumentId: string) {
  const trimmed = String(base || '').trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    url.searchParams.set('paid', orderDocumentId);
    return url.toString();
  } catch {
    const join = trimmed.includes('?') ? '&' : '?';
    return `${trimmed}${join}paid=${encodeURIComponent(orderDocumentId)}`;
  }
}

/** Documents API sometimes drops the user relation — pin customer by numeric id. */
async function ensureOrderCustomer(strapi: Core.Strapi, orderDocumentId: string, userId: number) {
  const row = await strapi.documents('api::order.order').findOne({
    documentId: orderDocumentId,
    populate: { customer: true },
  });
  if (row?.customer?.id === userId) return;
  try {
    await strapi.db.query('api::order.order').update({
      where: { documentId: orderDocumentId },
      data: { customer: userId },
    });
  } catch (err) {
    strapi.log.warn(`Could not pin customer on ${orderDocumentId}: ${(err as Error)?.message || err}`);
  }
}

export default factories.createCoreController('api::order.order', ({ strapi }) => ({
  async create(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.badRequest('Open a shop before recording a sale');
    if (shop.status === 'suspended') return ctx.badRequest('This stall is suspended');
    if (shop.status === 'pending') return ctx.badRequest('Your stall is pending Oja approval');
    if (!shopIsOpen(shop)) return ctx.badRequest('Your stall opens when the countdown ends');

    const body = ctx.request.body?.data ?? {};
    const buyerName = String(body.buyerName ?? '').trim();
    if (buyerName.length < 2) return ctx.badRequest('Add the buyer name');
    const quantity = Number(body.quantity ?? 1);
    if (!Number.isInteger(quantity) || quantity < 1) return ctx.badRequest('Quantity starts at 1');

    let amount = Number(body.amount);
    let productId: string | undefined;
    let productName = 'Custom sale';
    if (body.product) {
      const product = await loadSellableProduct(strapi, body.product);
      if (!product || product.shop?.documentId !== shop.documentId) {
        return ctx.badRequest('That item is not on your stall');
      }
      if (!productAvailable(product, quantity)) return ctx.badRequest('Not enough stock');
      amount = Number(product.price) * quantity;
      productId = product.documentId;
      productName = product.name || 'Item';
    }
    if (!Number.isInteger(amount) || amount < 0) return ctx.badRequest('Amount is in whole naira');

    let paymentMethod: 'cash' | 'transfer' | undefined;
    if (body.paymentMethod) {
      if (body.paymentMethod !== 'cash' && body.paymentMethod !== 'transfer') {
        return ctx.badRequest('Payment is cash or transfer');
      }
      paymentMethod = body.paymentMethod;
    }

    try {
      if (productId) await consumeStock(strapi, productId, quantity);
      const order = await strapi.documents('api::order.order').create({
        data: {
          code: orderCode(),
          buyerName,
          amount,
          currency: currencyForCampus((shop as any)?.university),
          quantity,
          status: paymentMethod ? 'paid' : 'owed',
          fulfillmentStatus: paymentMethod ? 'collected' : 'placed',
          shop: shop.documentId,
          ...(productId ? { product: productId } : {}),
          ...(paymentMethod ? { paymentMethod, paidAt: new Date().toISOString() } : {}),
          ...(body.receipt ? { receipt: body.receipt } : {}),
        },
      });
      if (productId) {
        await strapi.documents('api::order-item.order-item').create({
          data: {
            name: productName,
            unitPrice: Math.round(amount / quantity),
            quantity,
            lineTotal: amount,
            product: productId,
            order: order.documentId,
          },
        });
      }
      const populated = await strapi.documents('api::order.order').findOne({
        documentId: order.documentId,
        populate: orderPopulate,
      });
      emitOrderPulse({
        shopId: shop.documentId,
        event: 'order:created',
        order: populated,
      });
      ctx.body = { data: populated };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'That sale was not saved');
    }
  },

  async place(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const body = ctx.request.body?.data ?? {};
    const fulfillment = body.fulfillment === 'delivery' ? 'delivery' : 'pickup';
    const pay = body.pay === 'cash' ? 'cash' : 'paystack';
    const payEmail = String(body.email || user.email || '')
      .trim()
      .toLowerCase();
    if (pay === 'paystack' && (!payEmail || payEmail.endsWith('@oja.local'))) {
      return ctx.badRequest('Enter a real email for the Paystack receipt');
    }
    if (fulfillment === 'delivery' && !body.address) {
      return ctx.badRequest('Add a delivery address before placing this order');
    }

    const linesInput: Array<{ product: string; quantity?: number }> = Array.isArray(body.items)
      ? body.items
      : body.product
        ? [{ product: body.product, quantity: body.quantity || 1 }]
        : [];
    if (!linesInput.length) return ctx.badRequest('Add at least one item');

    if (body.address) {
      const address = await strapi.documents('api::address.address').findOne({
        documentId: body.address,
        populate: { owner: true },
      });
      if (!address || address.owner?.id !== user.id) return ctx.forbidden('That address is not yours');
    }

    const resolved = [];
    for (const line of linesInput) {
      const qty = Math.max(1, Math.round(Number(line.quantity) || 1));
      const product = await loadSellableProduct(strapi, line.product);
      if (!productAvailable(product, qty) || !shopIsOpen(product?.shop as any)) {
        return ctx.badRequest(`${product?.name || 'An item'} is not available`);
      }
      resolved.push({ product: product!, quantity: qty });
    }

    const shopId = resolved[0].product.shop!.documentId!;
    if (resolved.some((row) => row.product.shop?.documentId !== shopId)) {
      return ctx.badRequest('Checkout one stall at a time, or use the cart');
    }

    const noteBase = String(body.note ?? '').trim();
    const note =
      pay === 'cash'
        ? [noteBase, 'Cash / transfer at pickup'].filter(Boolean).join(' · ')
        : noteBase;

    try {
      let amount = 0;
      let quantity = 0;
      const lines = resolved.map((row) => {
        const unitPrice = Number(row.product.price);
        const lineTotal = unitPrice * row.quantity;
        amount += lineTotal;
        quantity += row.quantity;
        return {
          productId: row.product.documentId,
          name: row.product.name || 'Item',
          unitPrice,
          quantity: row.quantity,
          lineTotal,
        };
      });

      // Each place/checkout is its own order — never fold into an older owed row.
      const deliveryBlocked = await assertDeliveryMinCart(strapi, fulfillment, amount);
      if (deliveryBlocked) return ctx.badRequest(deliveryBlocked);
      const avatarId = await buyerAvatarId(strapi, user.id);
      const deliveryPatch = await deliveryCreatePatch(strapi, fulfillment);
      const placeShop = await strapi.documents('api::shop.shop').findOne({
        documentId: shopId,
        populate: { university: true },
      });
      const order = await strapi.documents('api::order.order').create({
        data: {
          code: orderCode(),
          buyerName: user.displayName || user.username,
          amount,
          currency: currencyForCampus((placeShop as any)?.university),
          quantity,
          status: 'owed',
          fulfillmentStatus: 'placed',
          fulfillment,
          note,
          shop: shopId,
          product: lines[0].productId,
          customer: user.documentId || user.id,
          pickupCode: newPickupCode(),
          issueStatus: 'none',
          ...deliveryPatch,
          ...(pay === 'paystack' && payEmail ? { buyerEmail: payEmail } : {}),
          ...(avatarId ? { buyerAvatar: avatarId } : {}),
          ...(body.address ? { address: body.address } : {}),
        },
      });

      for (const line of lines) {
        await consumeStock(strapi, line.productId, line.quantity);
        await strapi.documents('api::order-item.order-item').create({
          data: {
            name: line.name,
            unitPrice: line.unitPrice,
            quantity: line.quantity,
            lineTotal: line.lineTotal,
            product: line.productId,
            order: order.documentId,
          },
        });
      }
      const orderDocumentId = order.documentId;
      const orderCodeLabel = order.code || 'new';

      await ensureOrderCustomer(strapi, orderDocumentId, user.id);

      // Buy now / direct place must clear matching cart lines so checkout can't double-order.
      await removeOrderedFromCart(
        strapi,
        user.id,
        lines.map((line) => line.productId),
      );

      await notifyShop(strapi, {
        shopId,
        kind: 'new_order',
        title: 'New order',
        body: `${user.displayName || user.username} ordered ₦${amount.toLocaleString('en-NG')} · ${quantity} item(s) · ${orderCodeLabel}`,
        buyerName: user.displayName || user.username || 'Buyer',
        amountNaira: amount,
        orderCode: orderCodeLabel,
      });
      await autoOrderDeskJob(strapi, {
        shopId,
        buyerName: user.displayName || user.username || 'Buyer',
        amount,
        quantity,
        code: orderCodeLabel,
      });

      const populated = await strapi.documents('api::order.order').findOne({
        documentId: orderDocumentId,
        populate: orderPopulate,
      });
      emitOrderPulse({
        shopId,
        buyerId: user.id,
        event: 'order:created',
        order: populated,
      });
      ctx.body = { data: populated };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'Could not place that order');
    }
  },

  async cart(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const rows = await cartRows(strapi, user.id);
    ctx.body = { data: await cartPayload(strapi, rows as any[]) };
  },

  async cartUpsert(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const body = ctx.request.body?.data ?? {};
    const productId = String(body.product || '').trim();
    const delta = Math.max(1, Math.round(Number(body.quantity) || 1));
    const mode = body.mode === 'add' ? 'add' : 'set';
    if (!productId) return ctx.badRequest('Pick an item');

    const existing = await strapi.documents('api::cart-item.cart-item').findMany({
      filters: { customer: { id: user.id }, product: { documentId: productId } },
      limit: 1,
    });
    const currentQty = existing[0] ? Math.max(0, Number(existing[0].quantity) || 0) : 0;
    const quantity = mode === 'add' ? currentQty + delta : delta;

    const product = await loadSellableProduct(strapi, productId);
    if (!shopIsOpen(product?.shop as any)) {
      return ctx.badRequest('That stall is not open for pickup yet');
    }
    if (!productAvailable(product, quantity)) {
      const onHand = product?.stock != null ? Number(product.stock) : null;
      if (onHand != null && onHand > 0 && quantity > onHand) {
        return ctx.badRequest(`Only ${onHand} left — pick a lower quantity`);
      }
      return ctx.badRequest(`${product?.name || 'That item'} is sold out`);
    }

    if (existing[0]) {
      await strapi.documents('api::cart-item.cart-item').update({
        documentId: existing[0].documentId,
        data: { quantity },
      });
    } else {
      await strapi.documents('api::cart-item.cart-item').create({
        data: { quantity, product: productId, customer: user.documentId },
      });
    }
    const rows = await cartRows(strapi, user.id);
    ctx.body = { data: await cartPayload(strapi, rows as any[]) };
  },

  async cartRemove(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const row = await strapi.documents('api::cart-item.cart-item').findOne({
      documentId: ctx.params.id,
      populate: { customer: true },
    });
    if (!row || row.customer?.id !== user.id) return ctx.notFound();
    await strapi.documents('api::cart-item.cart-item').delete({ documentId: row.documentId });
    const rows = await cartRows(strapi, user.id);
    ctx.body = { data: await cartPayload(strapi, rows as any[]) };
  },

  async cartClear(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const rows = await strapi.documents('api::cart-item.cart-item').findMany({
      filters: { customer: { id: user.id } },
      limit: 100,
    });
    for (const row of rows) {
      await strapi.documents('api::cart-item.cart-item').delete({ documentId: row.documentId });
    }
    ctx.body = { data: { items: [], subtotal: 0, count: 0 } };
  },

  async checkout(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const body = ctx.request.body?.data ?? {};
    const fulfillment = body.fulfillment === 'delivery' ? 'delivery' : 'pickup';
    // Online pay is Paystack only. Old cached clients may still send "squad" — treat as Paystack.
    const pay =
      body.pay === 'cash'
        ? 'cash'
        : body.pay === 'paystack' || body.pay === 'squad'
          ? 'paystack'
          : '';
    if (!pay) {
      return ctx.badRequest('Choose Pay with Paystack or cash at pickup');
    }
    const payEmail = String(body.email || user.email || '')
      .trim()
      .toLowerCase();
    if (pay === 'paystack' && (!payEmail || payEmail.endsWith('@oja.local'))) {
      return ctx.badRequest('Enter a real email for the Paystack receipt');
    }
    if (fulfillment === 'delivery' && !body.address) {
      return ctx.badRequest('Add a delivery address before placing this order');
    }
    if (body.address) {
      const address = await strapi.documents('api::address.address').findOne({
        documentId: body.address,
        populate: { owner: true },
      });
      if (!address || address.owner?.id !== user.id) return ctx.forbidden('That address is not yours');
    }

    const rows = (await cartRows(strapi, user.id)) as any[];
    if (!rows.length) return ctx.badRequest('Your cart is empty');

    // One cart line per product (sum qty) so the same item never splits into two orders.
    const byProduct = new Map<string, any>();
    for (const row of rows) {
      const productId = String(row.product?.documentId || '');
      if (!productId) continue;
      const prev = byProduct.get(productId);
      if (prev) {
        prev.quantity = Number(prev.quantity || 0) + Number(row.quantity || 0);
      } else {
        byProduct.set(productId, { ...row, quantity: Number(row.quantity || 0) });
      }
    }
    const mergedRows = [...byProduct.values()];

    const byShop = new Map<string, any[]>();
    for (const row of mergedRows) {
      if (!shopIsOpen(row.product?.shop)) {
        return ctx.badRequest(`${row.product?.shop?.name || 'That stall'} is not open for pickup yet`);
      }
      if (!productAvailable(row.product, row.quantity)) {
        const onHand = row.product?.stock != null ? Number(row.product.stock) : null;
        if (onHand != null && onHand > 0 && Number(row.quantity) > onHand) {
          return ctx.badRequest(
            `Only ${onHand} left for ${row.product?.name || 'this item'} — lower the cart quantity`,
          );
        }
        return ctx.badRequest(`${row.product?.name || 'An item'} is sold out`);
      }
      const shopId = String(row.product?.shop?.documentId || '');
      if (!shopId) return ctx.badRequest(`${row.product?.name || 'An item'} has no stall`);
      const list = byShop.get(shopId) || [];
      list.push(row);
      byShop.set(shopId, list);
    }

    const noteBase = String(body.note || '').trim();
    const note =
      pay === 'cash'
        ? [noteBase, 'Cash / transfer at pickup'].filter(Boolean).join(' · ')
        : noteBase;

    const created: any[] = [];
    const payments: Array<{
      orderId: string;
      orderIds: string[];
      checkoutUrl: string;
      transactionRef: string;
      checkoutFee: number;
      chargeTotal: number;
    }> = [];

    try {
      for (const [shopId, shopRows] of byShop) {
        let addAmount = 0;
        let addQuantity = 0;
        const lines = shopRows.map((row: any) => {
          const unitPrice = Number(row.product.price);
          const qty = Number(row.quantity);
          const lineTotal = unitPrice * qty;
          addAmount += lineTotal;
          addQuantity += qty;
          return {
            productId: row.product.documentId as string,
            name: row.product.name as string,
            unitPrice,
            quantity: qty,
            lineTotal,
          };
        });

        // Always a fresh order per stall for this checkout — never merge with older owed rows.
        const deliveryBlocked = await assertDeliveryMinCart(strapi, fulfillment, addAmount);
        if (deliveryBlocked) return ctx.badRequest(deliveryBlocked);
        const avatarId = await buyerAvatarId(strapi, user.id);
        const deliveryPatch = await deliveryCreatePatch(strapi, fulfillment);
        const cartShop = await strapi.documents('api::shop.shop').findOne({
          documentId: shopId,
          populate: { university: true },
        });
        const order = await strapi.documents('api::order.order').create({
          data: {
            code: orderCode(),
            buyerName: user.displayName || user.username,
            amount: addAmount,
            currency: currencyForCampus((cartShop as any)?.university),
            quantity: addQuantity,
            status: 'owed',
            fulfillmentStatus: 'placed',
            fulfillment,
            note,
            shop: shopId,
            product: lines[0].productId,
            customer: user.documentId || user.id,
            pickupCode: newPickupCode(),
            issueStatus: 'none',
            ...deliveryPatch,
            ...(pay === 'paystack' && payEmail ? { buyerEmail: payEmail } : {}),
            ...(avatarId ? { buyerAvatar: avatarId } : {}),
            ...(body.address ? { address: body.address } : {}),
          },
        });

        for (const line of lines) {
          await consumeStock(strapi, line.productId, line.quantity);
          await strapi.documents('api::order-item.order-item').create({
            data: {
              name: line.name,
              unitPrice: line.unitPrice,
              quantity: line.quantity,
              lineTotal: line.lineTotal,
              product: line.productId,
              order: order.documentId,
            },
          });
        }

        const orderDocumentId = order.documentId;
        const orderCodeLabel = order.code || 'new';
        await ensureOrderCustomer(strapi, orderDocumentId, user.id);

        await notifyShop(strapi, {
          shopId,
          kind: 'new_order',
          title: 'New order',
          body: `${user.displayName || user.username} ordered ₦${addAmount.toLocaleString('en-NG')} · ${addQuantity} item(s) · ${orderCodeLabel}`,
          buyerName: user.displayName || user.username || 'Buyer',
          amountNaira: addAmount,
          orderCode: orderCodeLabel,
        });
        await autoOrderDeskJob(strapi, {
          shopId,
          buyerName: user.displayName || user.username || 'Buyer',
          amount: addAmount,
          quantity: addQuantity,
          code: orderCodeLabel,
        });

        const populated = await strapi.documents('api::order.order').findOne({
          documentId: orderDocumentId,
          populate: orderPopulate,
        });

        emitOrderPulse({
          shopId,
          buyerId: user.id,
          event: 'order:created',
          order: populated,
        });
        created.push(populated);
      }

      // Paystack: student pays item + Oja % + Paystack fee (grossed up). Stall nets item total.
      if (pay === 'paystack' && created.length) {
        try {
          const ops = await getOps(strapi);
          let itemTotalSum = 0;
          let ojaFeeSum = 0;
          let paystackFeeSum = 0;
          let chargeTotal = 0;
          const feePlan: Array<{
            documentId: string;
            itemTotal: number;
            ojaFee: number;
            paystackFee: number;
            chargeNaira: number;
          }> = [];

          for (const row of created) {
            const itemTotal = Number(row?.amount || 0);
            const plan = planPaystackBuyerCharge(itemTotal, ops);
            itemTotalSum += plan.itemTotal;
            ojaFeeSum += plan.ojaFee;
            paystackFeeSum += plan.paystackFee;
            chargeTotal += plan.chargeNaira;
            feePlan.push({
              documentId: row.documentId,
              itemTotal: plan.itemTotal,
              ojaFee: plan.ojaFee,
              paystackFee: plan.paystackFee,
              chargeNaira: plan.chargeNaira,
            });
          }

          // One Paystack charge — items + campus fee + delivery fees (per stall order).
          const deliveryFeeSum = created.reduce(
            (sum, row) => sum + Math.max(0, Math.round(Number((row as any)?.deliveryFee || 0))),
            0,
          );
          const desiredNet = itemTotalSum + ojaFeeSum + deliveryFeeSum;
          const cartPlan = grossUpForPaystack(desiredNet);
          chargeTotal = cartPlan.chargeNaira;
          paystackFeeSum = cartPlan.paystackFee;

          const primaryId = created[0].documentId as string;
          const ref = `OJAPAY${String(user.id)}${Date.now().toString().slice(-10)}`.replace(
            /[^a-zA-Z0-9]/g,
            '',
          );
          const callbackUrl = withPaidCallback(String(body.callbackUrl || '').trim(), primaryId);
          const splitByCode = new Map<string, { subaccount: string; share: number; orderIds: string[] }>();
          for (const row of created) {
            const shop = (row as any)?.shop;
            let code: string | null = null;
            try {
              code = shop ? await ensureShopSettlementAccount(strapi, shop) : null;
            } catch (err: any) {
              strapi.log.warn(`Settlement account missing for order ${row.documentId}: ${err?.message || err}`);
            }
            const share = Math.max(0, Math.round(Number(row?.amount || 0))) * 100;
            if (code && share > 0) {
              const current = splitByCode.get(code) || { subaccount: code, share: 0, orderIds: [] };
              current.share += share;
              current.orderIds.push(row.documentId);
              splitByCode.set(code, current);
            }
          }
          const splitRows = [...splitByCode.values()];
          const splitOrderIds = new Set(splitRows.flatMap((row) => row.orderIds));
          const everyOrderSplits = created.every((row) => splitOrderIds.has(row.documentId));
          const useSingleSubaccount = everyOrderSplits && splitRows.length === 1;
          const useMultiSplit = splitRows.length > 1 || (splitRows.length === 1 && !useSingleSubaccount);
          const subaccountCode = useSingleSubaccount ? splitRows[0].subaccount : null;
          // Main keeps Oja fee + Paystack fee from gross; after Paystack takes its cut, Oja nets ojaFeeSum.
          const mainChargeKobo = Math.round((ojaFeeSum + paystackFeeSum) * 100);
          const splitShareKobo = splitRows.reduce((sum, row) => sum + row.share, 0);
          const multiSplit =
            useMultiSplit && splitShareKobo > 0 && splitShareKobo <= Math.round(chargeTotal * 100)
              ? {
                  type: 'flat' as const,
                  bearer_type: 'account' as const,
                  subaccounts: splitRows.map((row) => ({ subaccount: row.subaccount, share: row.share })),
                }
              : null;

          const checkoutCurrency =
            currencyForCampus((created[0] as any)?.shop?.university) ||
            String((created[0] as any)?.currency || 'NGN');
          let started;
          let splitApplied = false;
          try {
            started = await initiatePaystackPayment(strapi, {
              email: payEmail,
              amountNaira: chargeTotal,
              currency: checkoutCurrency,
              transactionRef: ref,
              callbackUrl,
              subaccountCode,
              mainChargeKobo: subaccountCode ? mainChargeKobo : null,
              split: multiSplit,
              metadata: {
                orderIds: created.map((row) => row.documentId),
                stallCount: created.length,
                itemTotal: itemTotalSum,
                ojaFee: ojaFeeSum,
                paystackFee: paystackFeeSum,
                feePaidBy: 'buyer',
                custom_fields: [
                  { display_name: 'Items', variable_name: 'items', value: String(itemTotalSum) },
                  { display_name: 'Oja fee', variable_name: 'oja_fee', value: String(ojaFeeSum) },
                  {
                    display_name: 'Paystack fee',
                    variable_name: 'paystack_fee',
                    value: String(paystackFeeSum),
                  },
                ],
              },
            });
            splitApplied = !!(subaccountCode || multiSplit);
          } catch (splitErr: any) {
            if (!subaccountCode && !multiSplit) throw splitErr;
            strapi.log.warn(`Paystack split start failed, holding sale on Oja: ${splitErr?.message || splitErr}`);
            started = await initiatePaystackPayment(strapi, {
              email: payEmail,
              amountNaira: chargeTotal,
              currency: checkoutCurrency,
              transactionRef: ref,
              callbackUrl,
              metadata: {
                orderIds: created.map((row) => row.documentId),
                stallCount: created.length,
                itemTotal: itemTotalSum,
                ojaFee: ojaFeeSum,
                paystackFee: paystackFeeSum,
                feePaidBy: 'buyer',
              },
            });
            splitApplied = false;
          }
          const checkoutUrl = started.checkoutUrl || '';

          for (let i = 0; i < created.length; i += 1) {
            const plan = feePlan[i];
            const updated = await strapi.documents('api::order.order').update({
              documentId: plan.documentId,
              data: {
                paymentRef: ref,
                paymentCheckoutUrl: checkoutUrl,
                buyerEmail: payEmail,
                platformFee: plan.ojaFee,
                feePaidBy: 'buyer',
                paymentMethod: 'paystack',
                paystackSplit: splitApplied && splitOrderIds.has(plan.documentId),
              },
              populate: orderPopulate,
            });
            created[i] = updated;
          }

          if (checkoutUrl) {
            payments.push({
              orderId: primaryId,
              orderIds: created.map((row) => row.documentId),
              checkoutUrl,
              transactionRef: ref,
              checkoutFee: ojaFeeSum + paystackFeeSum,
              chargeTotal,
            });
          }
        } catch (err: any) {
          strapi.log.warn(`Paystack cart start failed: ${err?.message || err}`);
        }
      }

      for (const row of rows) {
        await strapi.documents('api::cart-item.cart-item').delete({ documentId: row.documentId });
      }
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'Checkout failed');
    }

    ctx.body = {
      data: created,
      meta: {
        pay,
        payments,
      },
    };
  },

  async reportIssue(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const order = (await strapi.documents('api::order.order').findOne({
      documentId: ctx.params.id,
      populate: { customer: true, shop: true },
    })) as any;
    if (!order || order.customer?.id !== user.id) return ctx.notFound();
    if (order.status === 'cancelled') return ctx.badRequest('This order was cancelled');
    if (order.status !== 'paid' && order.status !== 'collected') {
      return ctx.badRequest('Report a problem after the order is paid');
    }
    if (order.issueStatus === 'open' || order.issueStatus === 'refunded') {
      return ctx.badRequest('This order already has a problem report');
    }
    const body = ctx.request.body?.data ?? {};
    const reason = String(body.reason || '').trim().slice(0, 40);
    const note = String(body.note || '').trim().slice(0, 500);
    if (!['missing', 'wrong', 'not_handed', 'other'].includes(reason)) {
      return ctx.badRequest('Choose missing, wrong, not handed over, or other');
    }
    const updated = await strapi.documents('api::order.order').update({
      documentId: order.documentId,
      data: {
        issueStatus: 'open',
        issueReason: reason,
        issueNote: note,
        issueReportedAt: new Date().toISOString(),
      },
      populate: orderPopulate,
    });
    if (order.shop?.documentId) {
      await notifyShop(strapi, {
        shopId: order.shop.documentId,
        kind: 'new_order',
        title: 'Problem reported',
        body: `${order.buyerName || 'Buyer'} reported a problem on ${order.code || 'an order'}`,
        orderDocumentId: order.documentId,
      });
    }
    ctx.body = { data: updated };
  },

  async resolveIssue(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    const order = (await strapi.documents('api::order.order').findOne({
      documentId: ctx.params.id,
      populate: { shop: true },
    })) as any;
    if (!order || !shop || order.shop?.documentId !== shop.documentId) return ctx.notFound();
    if (order.issueStatus !== 'open') return ctx.badRequest('No open problem on this order');
    const updated = await strapi.documents('api::order.order').update({
      documentId: order.documentId,
      data: { issueStatus: 'resolved' },
      populate: orderPopulate,
    });
    await notifyOrderProgress(strapi, { orderDocumentId: order.documentId, status: 'resolved' }).catch((err) => {
      strapi.log.warn(`Resolved notice skip: ${(err as Error)?.message || err}`);
    });
    ctx.body = { data: withoutPickupCode(updated) };
  },

  async adminIssues(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const rows = await strapi.documents('api::order.order').findMany({
      filters: { issueStatus: { $in: ['open', 'resolved'] } },
      populate: { shop: true, customer: true },
      sort: 'issueReportedAt:desc',
      limit: 100,
    });
    ctx.body = { data: rows };
  },

  async adminResolveIssue(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const order = (await strapi.documents('api::order.order').findOne({
      documentId: ctx.params.id,
    })) as any;
    if (!order) return ctx.notFound();
    if (order.issueStatus !== 'open') return ctx.badRequest('No open problem on this order');
    const updated = await strapi.documents('api::order.order').update({
      documentId: order.documentId,
      data: { issueStatus: 'resolved' },
      populate: { shop: true },
    });
    await notifyOrderProgress(strapi, { orderDocumentId: order.documentId, status: 'resolved' }).catch((err) => {
      strapi.log.warn(`Resolved notice skip: ${(err as Error)?.message || err}`);
    });
    ctx.body = { data: updated };
  },

  async adminRefund(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const order = (await strapi.documents('api::order.order').findOne({
      documentId: ctx.params.id,
      populate: { shop: true },
    })) as any;
    if (!order) return ctx.notFound();
    if (order.issueStatus === 'refunded') return ctx.badRequest('This order is already refunded');
    if (order.status !== 'paid' && order.status !== 'collected') {
      return ctx.badRequest('Only a paid order can be refunded');
    }
    if (order.paymentMethod === 'paystack' || order.paymentMethod === 'squad') {
      const ref = String(order.paymentRef || order.squadRef || '').trim();
      if (!ref) return ctx.badRequest('This payment has no Paystack reference');
      const amountKobo = Math.max(
        100,
        Math.round((Number(order.amount || 0) + Number(order.platformFee || 0)) * 100),
      );
      try {
        await refundPaystackPayment(strapi, ref, amountKobo);
      } catch (err) {
        return ctx.badRequest((err as Error)?.message || 'Paystack could not refund this order');
      }
    }
    const shopId = order.shop?.documentId;
    if (shopId) {
      const credits = await strapi.documents('api::wallet-entry.wallet-entry').findMany({
        filters: {
          shop: { documentId: shopId },
          ref: order.documentId,
          reason: { $in: ['paystack_sale', 'squad_sale'] },
          status: 'posted',
        },
        limit: 1,
      });
      const credit = credits[0] as { amount?: number; settlement?: string } | undefined;
      const already = await strapi.documents('api::wallet-entry.wallet-entry').findMany({
        filters: { shop: { documentId: shopId }, ref: `refund-${order.documentId}` },
        limit: 1,
      });
      if (credit && credit.settlement !== 'auto' && !already.length && Number(credit.amount) > 0) {
        await strapi.documents('api::wallet-entry.wallet-entry').create({
          data: {
            direction: 'debit',
            reason: 'adjustment',
            amount: Math.round(Number(credit.amount)),
            status: 'posted',
            settlement: 'held',
            ref: `refund-${order.documentId}`,
            note: `Refund for ${order.code || order.documentId}`,
            shop: shopId,
            order: order.documentId,
          },
        });
      }
    }
    const updated = await strapi.documents('api::order.order').update({
      documentId: order.documentId,
      data: {
        issueStatus: 'refunded',
        status: 'cancelled',
        fulfillmentStatus: 'cancelled',
      },
      populate: { shop: true },
    });
    await notifyOrderProgress(strapi, { orderDocumentId: order.documentId, status: 'refunded' }).catch((err) => {
      strapi.log.warn(`Refund notice skip: ${(err as Error)?.message || err}`);
    });
    ctx.body = { data: updated };
  },

  async history(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const orders = await strapi.documents('api::order.order').findMany({
      filters: { customer: { id: user.id } },
      populate: orderPopulate,
      sort: 'createdAt:desc',
      limit: 500,
    });
    ctx.body = {
      data: (orders as any[]).map((row) => orderForViewer(row, { kind: 'buyer' })),
    };
  },

  async find(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) {
      ctx.body = { data: [] };
      return;
    }
    const orders = await strapi.documents('api::order.order').findMany({
      filters: { shop: { documentId: shop.documentId } },
      populate: orderPopulate,
      sort: 'createdAt:desc',
      limit: 500,
    });
    ctx.body = { data: orders.map((row) => withoutPickupCode(row)) };
  },

  async summary(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    const asked = ctx.query.range;
    const range: SalesRange = asked === 'week' || asked === 'month' ? asked : 'day';
    const ops = await getOps(strapi);
    const ojaFeePercent = Number(ops?.ojaFeePercent ?? 2.5);
    if (!shop) {
      ctx.body = { data: buildBook([], range, new Date(), { ojaFeePercent }) };
      return;
    }
    const orders = await strapi.documents('api::order.order').findMany({
      filters: { shop: { documentId: shop.documentId } },
      populate: { product: true, items: true },
      sort: 'createdAt:desc',
      limit: 500,
    });
    ctx.body = {
      data: buildBook(orders as unknown as BookOrder[], range, new Date(), { ojaFeePercent }),
    };
  },

  async update(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    const current = await strapi.documents('api::order.order').findOne({
      documentId: ctx.params.id,
      populate: { shop: true },
    });
    const saved = current as typeof current & {
      paymentMethod?: 'cash' | 'transfer' | 'squad' | 'paystack' | null;
      paidAt?: string | null;
      fulfillmentStatus?: FulfillmentStatus | null;
      status?: string | null;
      pickupCode?: string | null;
    };
    if (!saved || !shop || saved.shop?.documentId !== shop.documentId) return ctx.notFound();
    const body = ctx.request.body?.data ?? {};
    const data: {
      status?: 'owed' | 'paid' | 'collected' | 'cancelled';
      fulfillmentStatus?: FulfillmentStatus;
      paymentMethod?: 'cash' | 'transfer';
      paidAt?: string;
    } = {};

    if (body.status) {
      if (!['owed', 'paid', 'collected', 'cancelled'].includes(body.status)) {
        return ctx.badRequest('Unknown order status');
      }
      data.status = body.status;
      if (body.status === 'cancelled') data.fulfillmentStatus = 'cancelled';
      if (body.status === 'collected') data.fulfillmentStatus = 'collected';
    }
    if (body.fulfillmentStatus) {
      if (!FULFILLMENT.includes(body.fulfillmentStatus)) {
        return ctx.badRequest('Unknown fulfillment status');
      }
      data.fulfillmentStatus = body.fulfillmentStatus;
      if (body.fulfillmentStatus === 'cancelled') data.status = 'cancelled';
      if (body.fulfillmentStatus === 'collected') data.status = data.status || 'collected';
    }
    if (body.paymentMethod) {
      // Online (Paystack) payments are confirmed by Paystack verify/webhook, never marked by hand.
      if (!['cash', 'transfer'].includes(body.paymentMethod)) {
        return ctx.badRequest('Payment is cash or transfer');
      }
      data.paymentMethod = body.paymentMethod;
    }
    if (!data.status && !data.paymentMethod && !data.fulfillmentStatus) {
      return ctx.badRequest('Nothing to update');
    }

    const markingCollected = data.status === 'collected' || data.fulfillmentStatus === 'collected';
    if (markingCollected && (saved as { fulfillment?: string }).fulfillment === 'delivery') {
      return ctx.badRequest(
        'Campus delivery: enter the pickup code to hand off to the runner, then the buyer confirms drop-off',
      );
    }
    if (markingCollected && saved.pickupCode) {
      const given = String(body.pickupCode || '').replace(/\D/g, '');
      if (given !== String(saved.pickupCode)) {
        return ctx.badRequest(
          given
            ? 'That pickup code does not match this order. Check the code on the buyer’s Oja order.'
            : 'Enter the pickup code the buyer shows',
        );
      }
    }

    const status = data.status ?? saved.status;
    const method = data.paymentMethod ?? saved.paymentMethod;
    if ((status === 'paid' || status === 'collected') && !method) {
      return ctx.badRequest('Choose cash or transfer');
    }
    if ((status === 'paid' || status === 'collected') && !saved.paidAt) {
      data.paidAt = new Date().toISOString();
    }
    if (data.paymentMethod && status === 'owed') {
      data.status = 'paid';
      if (!data.paidAt && !saved.paidAt) data.paidAt = new Date().toISOString();
    }

    const wasUnpaid = saved.status === 'owed' || !saved.paidAt;
    const nextStatus = data.status ?? (data.paymentMethod && saved.status === 'owed' ? 'paid' : saved.status);
    const becamePaid =
      wasUnpaid &&
      (nextStatus === 'paid' || nextStatus === 'collected') &&
      Boolean(data.paymentMethod || saved.paymentMethod);

    const order = await strapi.documents('api::order.order').update({
      documentId: saved.documentId,
      data,
      populate: orderPopulate,
    });
    const buyerId = (order as { customer?: { id?: number } } | null)?.customer?.id;

    if (becamePaid) {
      const label = (order as { code?: string | null })?.code || saved.documentId.slice(0, 8);
      const amount = Number((order as { amount?: number })?.amount ?? (saved as { amount?: number }).amount ?? 0);
      const buyerName =
        (order as { buyerName?: string | null })?.buyerName ||
        (saved as { buyerName?: string | null }).buyerName ||
        'Buyer';
      const method = data.paymentMethod || saved.paymentMethod || 'cash';
      await notifyShop(strapi, {
        shopId: shop.documentId,
        kind: 'new_order',
        title: 'Order paid',
        body: `${buyerName} cleared ₦${amount.toLocaleString('en-NG')} · ${method} · ${label} — start preparing`,
        buyerName,
        amountNaira: amount,
        orderCode: label,
          paymentConfirmed: true,
        orderDocumentId: saved.documentId,
      });
    }

    const previousFulfillment = saved.fulfillmentStatus || 'placed';
    const nextFulfillment =
      (order as { fulfillmentStatus?: string | null }).fulfillmentStatus || previousFulfillment;
    const nextOrderStatus = (order as { status?: string | null }).status;
    if (nextFulfillment !== previousFulfillment && nextFulfillment !== 'placed') {
      await notifyOrderProgress(strapi, {
        orderDocumentId: saved.documentId,
        status: nextFulfillment,
      }).catch((err) => {
        strapi.log.warn(`Order status notice skip: ${(err as Error)?.message || err}`);
      });
    } else if (nextOrderStatus === 'cancelled' && saved.status !== 'cancelled') {
      await notifyOrderProgress(strapi, {
        orderDocumentId: saved.documentId,
        status: 'cancelled',
      }).catch((err) => {
        strapi.log.warn(`Order status notice skip: ${(err as Error)?.message || err}`);
      });
    }

    emitOrderPulse({
      shopId: shop.documentId,
      buyerId,
      event: 'order:updated',
      order: withoutPickupCode(order),
    });
    ctx.body = { data: withoutPickupCode(order) };
  },

  async findOne(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    const order = (await strapi.documents('api::order.order').findOne({
      documentId: ctx.params.id,
      populate: orderPopulate,
    })) as any;
    const ownsShop = Boolean(shop && order?.shop?.documentId === shop.documentId);
    const ownsOrder = order?.customer?.id === user.id;
    const isRunner = order?.runner?.id === user.id;
    if (!order || (!ownsShop && !ownsOrder && !isRunner)) {
      return ctx.notFound();
    }
    if (isRunner) {
      ctx.body = { data: orderForViewer(order, { kind: 'runner' }) };
      return;
    }
    if (ownsOrder) {
      ctx.body = { data: orderForViewer(order, { kind: 'buyer' }) };
      return;
    }
    ctx.body = { data: withoutPickupCode(order) };
  },

  /** Start Paystack for one order (buyer, or the seller taking an online payment for their own order). */
  async payWithPaystack(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const order = await strapi.documents('api::order.order').findOne({
      documentId: ctx.params.id,
      populate: { shop: true, customer: true, product: true },
    });
    if (!order) return ctx.notFound();
    const owns = order.customer?.id === user.id;
    const shopOwner = await ownedShop(strapi, user);
    const sellerOwns = Boolean(shopOwner && order.shop?.documentId === shopOwner.documentId);
    if (!owns && !sellerOwns) return ctx.forbidden();
    if (order.status === 'paid' || order.status === 'collected') {
      return ctx.badRequest('This order is already paid');
    }
    const body = ctx.request.body?.data ?? {};
    const email = String(body.email || order.buyerEmail || user.email || '')
      .trim()
      .toLowerCase();
    if (!email || email.endsWith('@oja.local')) {
      return ctx.badRequest('Enter a real email for the Paystack receipt');
    }
    const callbackUrl = withPaidCallback(String(body.callbackUrl || '').trim(), order.documentId);
    const ref = `OJAPAY${order.documentId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)}${Date.now().toString().slice(-6)}`;
    try {
      const ops = await getOps(strapi);
      const itemTotal = Number(order.amount || 0);
      // Student pays item + Oja % + Paystack fee (grossed up). Stall nets the item total.
      const plan = planPaystackBuyerCharge(itemTotal, ops);
      let subaccountCode: string | null = null;
      try {
        subaccountCode = order.shop ? await ensureShopSettlementAccount(strapi, order.shop as any) : null;
      } catch (err: any) {
        strapi.log.warn(`Settlement account missing for order ${order.documentId}: ${err?.message || err}`);
      }
      const payCurrency = currencyForCampus((order.shop as any)?.university) || String(order.currency || 'NGN');
      let started;
      let splitApplied = !!subaccountCode;
      try {
        started = await initiatePaystackPayment(strapi, {
          email,
          amountNaira: plan.chargeNaira,
          currency: payCurrency,
          transactionRef: ref,
          callbackUrl,
          subaccountCode,
          mainChargeKobo: subaccountCode ? Math.round((plan.ojaFee + plan.paystackFee) * 100) : null,
          metadata: {
            orderId: order.documentId,
            shopId: order.shop?.documentId,
            product: order.product?.name,
            itemTotal,
            ojaFee: plan.ojaFee,
            paystackFee: plan.paystackFee,
            feePaidBy: 'buyer',
          },
        });
      } catch (splitErr: any) {
        if (!subaccountCode) throw splitErr;
        strapi.log.warn(`Paystack split start failed, holding sale on Oja: ${splitErr?.message || splitErr}`);
        splitApplied = false;
        started = await initiatePaystackPayment(strapi, {
          email,
          amountNaira: plan.chargeNaira,
          currency: payCurrency,
          transactionRef: ref,
          callbackUrl,
          metadata: {
            orderId: order.documentId,
            shopId: order.shop?.documentId,
            product: order.product?.name,
            itemTotal,
            ojaFee: plan.ojaFee,
            paystackFee: plan.paystackFee,
            feePaidBy: 'buyer',
          },
        });
      }
      const checkoutUrl = started.checkoutUrl || '';
      const updated = await strapi.documents('api::order.order').update({
        documentId: order.documentId,
        data: {
          paymentRef: ref,
          paymentCheckoutUrl: checkoutUrl,
          buyerEmail: email,
          paystackSplit: splitApplied,
          platformFee: plan.ojaFee,
          feePaidBy: 'buyer',
          paymentMethod: 'paystack',
        },
        populate: orderPopulate,
      });
      ctx.body = {
        data: updated,
        meta: {
          checkoutUrl,
          transactionRef: ref,
          publicKey: started.publicKey,
          feePercent: plan.ojaFeePercent,
          itemTotal,
          checkoutFee: plan.campusFee,
          chargeTotal: plan.chargeNaira,
          feePaidBy: 'buyer',
        },
      };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'Could not start Paystack payment');
    }
  },

  async verifyPaystack(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const order = await strapi.documents('api::order.order').findOne({
      documentId: ctx.params.id,
      populate: orderPopulate,
    });
    if (!order) return ctx.notFound('Order not found');
    const shopOwner = await ownedShop(strapi, user);
    const owns = (order as any).customer?.id === user.id;
    const sellerOwns = Boolean(shopOwner && (order as any).shop?.documentId === shopOwner.documentId);
    if (!owns && !sellerOwns && !ctx.state.isOjaAdmin) {
      return ctx.forbidden();
    }
    const reqBody = ctx.request.body?.data ?? ctx.request.body ?? {};
    // squadRef is the legacy column — older Paystack checkouts stored their ref there.
    const ref = String(
      reqBody.transactionRef || reqBody.reference || (order as any).paymentRef || (order as any).squadRef || '',
    ).trim();
    if (!ref) return ctx.badRequest('No Paystack reference on this order');
    try {
      const verified = await verifyPaystackPayment(strapi, ref);
      const status = String(verified?.status || '').toLowerCase();
      if (status !== 'success') {
        return ctx.badRequest('Payment not successful yet');
      }
      // Same ref may cover every stall order from one cart checkout.
      const batch = await markAllOrdersPaidByRef(strapi, ref);
      const updated =
        batch.find((row: any) => row?.documentId === order.documentId) || batch[0] || order;
      ctx.body = { data: updated, meta: { verified, paidCount: batch.length } };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'Could not verify Paystack payment');
    }
  },

  async paystackWebhook(ctx) {
    const ops = await getOps(strapi);
    const parsed = ctx.request.body;
    // koa-body (includeUnparsed) keeps the exact bytes Paystack signed.
    const unparsed = parsed && typeof parsed === 'object' ? (parsed as any)[Symbol.for('unparsedBody')] : undefined;
    const raw =
      typeof parsed === 'string'
        ? parsed
        : typeof unparsed === 'string'
          ? unparsed
          : (ctx.request as any).rawBody || JSON.stringify(parsed ?? {});
    const header = ctx.request.headers['x-paystack-signature'] as string | undefined;
    if (!ops?.paystackSecretKey || !validPaystackSignature(ops.paystackSecretKey, raw, header)) {
      return ctx.unauthorized('Invalid Paystack signature');
    }
    const payload = typeof parsed === 'object' ? parsed : JSON.parse(raw);
    const event = String(payload?.event || '');
    const data = payload?.data || {};
    const ref = String(data?.reference || '').trim();
    if (!ref) {
      ctx.body = { ok: true };
      return;
    }
    if (event === 'charge.success' || String(data?.status || '').toLowerCase() === 'success') {
      const batch = await markAllOrdersPaidByRef(strapi, ref);
      if (!batch.length) {
        // Not an order ref — may be a stall plan payment.
        const shops = await strapi.documents('api::shop.shop').findMany({
          filters: { $or: [{ subscriptionPayRef: ref }, { subscriptionSquadRef: ref }] },
          limit: 1,
        });
        const shop = shops[0];
        if (shop && shop.subscriptionStatus !== 'active' && shop.subscriptionStatus !== 'waived') {
          const activated = await activateShopSubscription(
            strapi,
            shop,
            normalizePaidPlan(shop.subscriptionPlan),
            ref,
          );
          if (activated && activated.status !== 'live') {
            await markShopLive(strapi, activated, 'paystack');
          }
        }
      }
    }
    ctx.body = { ok: true };
  },

  /** Open campus delivery jobs — same university as the runner only. */
  async deliveryJobs(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const campusId = await userCampusDocumentId(strapi, user.id);
    if (!campusId) {
      return ctx.badRequest('Pick your campus before going online to deliver');
    }

    const rows = await strapi.documents('api::order.order').findMany({
      filters: {
        fulfillment: 'delivery',
        fulfillmentStatus: 'ready',
        status: { $in: ['paid', 'owed'] },
        runner: { id: { $null: true } },
        shop: { university: { documentId: campusId } },
      },
      populate: orderPopulate,
      sort: 'updatedAt:desc',
      limit: 40,
    });

    const ops = await getOps(strapi);
    const feeDefault = deliveryFeeNaira(ops);
    const cut = ojaDeliveryCutPercent(ops);
    ctx.body = {
      data: (rows as any[]).map((row) => withoutPickupCode(row)),
      meta: {
        campusId,
        feeDefault,
        ojaDeliveryCutPercent: cut,
        runnerShareDefault: runnerDeliveryShare(feeDefault, cut),
      },
    };
  },

  /** Active + recent runs claimed by this student runner. */
  async deliveryMine(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const rows = await strapi.documents('api::order.order').findMany({
      filters: { runner: { id: user.id } },
      populate: orderPopulate,
      sort: 'updatedAt:desc',
      limit: 40,
    });
    ctx.body = {
      data: (rows as any[]).map((row) => orderForViewer(row, { kind: 'runner' })),
    };
  },

  async deliveryWallet(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    ctx.body = { data: await runnerWalletSummary(strapi, user.id) };
  },

  async deliveryWithdraw(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const body = ctx.request.body?.data ?? ctx.request.body ?? {};
    try {
      const entry = await requestRunnerPayout(strapi, {
        runnerUserId: user.id,
        amountRaw: body.amount,
        bankName: String(body.bankName || ''),
        accountName: String(body.accountName || ''),
        accountNumber: String(body.accountNumber || ''),
      });
      ctx.body = {
        data: await runnerWalletSummary(strapi, user.id),
        meta: { requested: entry },
      };
    } catch (err) {
      return ctx.badRequest((err as Error)?.message || 'Could not request runner payout');
    }
  },

  async claimDelivery(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const campusId = await userCampusDocumentId(strapi, user.id);
    if (!campusId) {
      return ctx.badRequest('Pick your campus before claiming a run');
    }

    const order = (await strapi.documents('api::order.order').findOne({
      documentId: ctx.params.id,
      populate: orderPopulate,
    })) as any;
    if (!order || order.fulfillment !== 'delivery') return ctx.notFound('Delivery job not found');
    if (order.runner?.id) return ctx.badRequest('Another runner already claimed this job');
    if (order.fulfillmentStatus !== 'ready') {
      return ctx.badRequest('This order is not ready for a runner yet');
    }
    if (order.status === 'cancelled') return ctx.badRequest('This order was cancelled');
    if (order.customer?.id === user.id) {
      return ctx.badRequest('You cannot deliver your own order');
    }
    const shopCampus = order.shop?.university?.documentId;
    if (!shopCampus || shopCampus !== campusId) {
      return ctx.forbidden('Runs stay on your campus only');
    }

    await strapi.db.query('plugin::users-permissions.user').update({
      where: { id: user.id },
      data: { deliveryRunnerOptIn: true },
    });

    const ops = await getOps(strapi);
    const updated = await strapi.documents('api::order.order').update({
      documentId: order.documentId,
      data: {
        runner: user.id,
        runnerClaimedAt: new Date().toISOString(),
        ...(order.deliveryFee == null ? { deliveryFee: deliveryFeeNaira(ops) } : {}),
        ...(!order.dropoffCode ? { dropoffCode: newPickupCode() } : {}),
      },
      populate: orderPopulate,
    });

    const shopId = order.shop?.documentId;
    const buyerId = order.customer?.id;
    emitOrderPulse({
      shopId,
      buyerId,
      runnerId: user.id,
      event: 'order:updated',
      order: orderForViewer(updated, { kind: 'runner' }),
    });
    ctx.body = { data: orderForViewer(updated, { kind: 'runner' }) };
  },

  /** Stall confirms the runner pickup code → out for delivery. */
  async handoffToRunner(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.forbidden('Stall only');

    const order = (await strapi.documents('api::order.order').findOne({
      documentId: ctx.params.id,
      populate: orderPopulate,
    })) as any;
    if (!order || order.shop?.documentId !== shop.documentId) return ctx.notFound();
    if (order.fulfillment !== 'delivery') {
      return ctx.badRequest('This order is pickup, not campus delivery');
    }
    if (!order.runner?.id) return ctx.badRequest('No runner has claimed this job yet');
    if (order.fulfillmentStatus === 'out_for_delivery' || order.fulfillmentStatus === 'delivered') {
      return ctx.badRequest('Already handed to the runner');
    }
    if (order.fulfillmentStatus !== 'ready') {
      return ctx.badRequest('Mark the order ready before handing to a runner');
    }

    const body = ctx.request.body?.data ?? ctx.request.body ?? {};
    const given = String(body.pickupCode || '').replace(/\D/g, '');
    if (!order.pickupCode || given !== String(order.pickupCode)) {
      return ctx.badRequest('Enter the pickup code the runner shows');
    }

    const updated = await strapi.documents('api::order.order').update({
      documentId: order.documentId,
      data: {
        fulfillmentStatus: 'out_for_delivery',
        handedToRunnerAt: new Date().toISOString(),
      },
      populate: orderPopulate,
    });

    await notifyOrderProgress(strapi, {
      orderDocumentId: order.documentId,
      status: 'out_for_delivery',
    }).catch((err) => {
      strapi.log.warn(`Order status notice skip: ${(err as Error)?.message || err}`);
    });

    emitOrderPulse({
      shopId: shop.documentId,
      buyerId: order.customer?.id,
      runnerId: order.runner.id,
      event: 'order:updated',
      order: withoutPickupCode(updated),
    });
    ctx.body = { data: withoutPickupCode(updated) };
  },

  /** Buyer confirms the drop-off code → delivered + runner fee credited. */
  async confirmDropoff(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();

    const order = (await strapi.documents('api::order.order').findOne({
      documentId: ctx.params.id,
      populate: orderPopulate,
    })) as any;
    if (!order) return ctx.notFound();
    if (order.customer?.id !== user.id) return ctx.forbidden('Only the buyer can confirm drop-off');
    if (order.fulfillment !== 'delivery') {
      return ctx.badRequest('This order is not a campus delivery');
    }
    if (order.fulfillmentStatus === 'delivered' || order.status === 'collected') {
      ctx.body = { data: orderForViewer(order, { kind: 'buyer' }) };
      return;
    }
    if (order.fulfillmentStatus !== 'out_for_delivery') {
      return ctx.badRequest('Wait until the runner has picked up at the stall');
    }

    const body = ctx.request.body?.data ?? ctx.request.body ?? {};
    const given = String(body.dropoffCode || '').replace(/\D/g, '');
    if (!order.dropoffCode || given !== String(order.dropoffCode)) {
      return ctx.badRequest('Enter the drop-off code the runner shows');
    }

    const updated = await strapi.documents('api::order.order').update({
      documentId: order.documentId,
      data: {
        fulfillmentStatus: 'delivered',
        status: 'collected',
        deliveredAt: new Date().toISOString(),
        ...(!order.paidAt && order.paymentMethod
          ? { paidAt: new Date().toISOString() }
          : {}),
      },
      populate: orderPopulate,
    });

    const ops = await getOps(strapi);
    const fee = Math.max(0, Math.round(Number(order.deliveryFee ?? deliveryFeeNaira(ops))));
    const cut = ojaDeliveryCutPercent(ops);
    const runnerShare = runnerDeliveryShare(fee, cut);
    if (order.runner?.id && runnerShare > 0) {
      await creditDeliveryFee(strapi, {
        runnerUserId: order.runner.id,
        orderDocumentId: order.documentId,
        amount: runnerShare,
        orderCode: order.code,
        deliveryFee: fee,
        ojaCutPercent: cut,
      });
    }

    await notifyOrderProgress(strapi, {
      orderDocumentId: order.documentId,
      status: 'delivered',
    }).catch((err) => {
      strapi.log.warn(`Order status notice skip: ${(err as Error)?.message || err}`);
    });

    emitOrderPulse({
      shopId: order.shop?.documentId,
      buyerId: user.id,
      runnerId: order.runner?.id,
      event: 'order:updated',
      order: orderForViewer(updated, { kind: 'buyer' }),
    });
    ctx.body = { data: orderForViewer(updated, { kind: 'buyer' }) };
  },
}));