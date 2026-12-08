import { factories, type Core } from '@strapi/strapi';
import { buildBook, type BookOrder, type SalesRange } from '../book';
import { autoOrderDeskJob } from '../../../ai/auto';
import { notifyShop } from '../notify';
import { emitOrderPulse } from '../../../realtime/socket';
import { consumeStock, loadSellableProduct, orderCode, productAvailable } from '../stock';
import { shopIsOpen } from '../../shop/open';
import { activateShopSubscription, normalizePaidPlan } from '../../shop/subscription';
import {
  computeBuyerCheckoutFee,
  getOps,
  initiatePayment,
  validSquadSignature,
  verifyPayment,
} from '../../ops/squad';
import {
  grossUpForPaystack,
  initiatePaystackPayment,
  planPaystackBuyerCharge,
  validPaystackSignature,
  verifyPaystackPayment,
} from '../../ops/paystack';
import { creditSquadSale } from '../../wallet-entry/ledger';

const FULFILLMENT = ['placed', 'accepted', 'preparing', 'ready', 'collected', 'cancelled'] as const;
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
  paymentMethod: 'squad' | 'paystack' = 'squad',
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
      paymentMethod,
      paidAt: new Date().toISOString(),
      squadRef: ref,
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
      await creditSquadSale(strapi, {
        shopDocumentId: order.shopId,
        orderDocumentId: order.documentId,
        sellerNet,
        orderCode: order.code,
        squadRef: ref,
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

/** @deprecated name kept for Squad call sites — uses markOrderGatewayPaid. */
async function markOrderSquadPaid(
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
  return markOrderGatewayPaid(strapi, order, ref, 'squad');
}

/** One payment ref can cover several stall orders from the same cart checkout. */
async function markAllOrdersSquadPaidByRef(
  strapi: Core.Strapi,
  ref: string,
  paymentMethod: 'squad' | 'paystack' = 'squad',
) {
  const orders = await strapi.documents('api::order.order').findMany({
    filters: { squadRef: ref },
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
      paymentMethod,
    );
    if (row) updated.push(row);
  }
  return updated;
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
      product: { populate: { shop: { populate: { university: true } }, image: true, category: true } },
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
    preferredCheckout: ops?.squadEnabled ? 'squad' : 'cash',
  };
}

const orderPopulate = {
  receipt: true,
  buyerAvatar: true,
  product: { populate: { image: true } },
  shop: true,
  customer: { populate: { avatar: true } },
  address: true,
  items: { populate: { product: { populate: { image: true } } } },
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

/** Squad return URL must identify which stall order was just paid (multi-shop cart). */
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
    const pay = body.pay === 'cash' ? 'cash' : 'squad';
    const squadEmail = String(body.email || user.email || '')
      .trim()
      .toLowerCase();
    if (pay === 'squad' && (!squadEmail || squadEmail.endsWith('@oja.local'))) {
      return ctx.badRequest('Enter a real email for the Squad receipt');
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
      const avatarId = await buyerAvatarId(strapi, user.id);
      const order = await strapi.documents('api::order.order').create({
        data: {
          code: orderCode(),
          buyerName: user.displayName || user.username,
          amount,
          quantity,
          status: 'owed',
          fulfillmentStatus: 'placed',
          fulfillment,
          note,
          shop: shopId,
          product: lines[0].productId,
          customer: user.documentId || user.id,
          ...(pay === 'squad' && squadEmail ? { buyerEmail: squadEmail } : {}),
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
    const pay =
      body.pay === 'cash'
        ? 'cash'
        : body.pay === 'squad'
          ? 'squad'
          : body.pay === 'paystack'
            ? 'paystack'
            : '';
    if (!pay) {
      return ctx.badRequest('Choose Pay with Paystack, Squad, or cash at pickup');
    }
    const squadEmail = String(body.email || user.email || '')
      .trim()
      .toLowerCase();
    if (
      (pay === 'squad' || pay === 'paystack') &&
      (!squadEmail || squadEmail.endsWith('@oja.local'))
    ) {
      return ctx.badRequest(
        pay === 'paystack'
          ? 'Enter a real email for the Paystack receipt'
          : 'Enter a real email for the Squad receipt',
      );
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
        const avatarId = await buyerAvatarId(strapi, user.id);
        const order = await strapi.documents('api::order.order').create({
          data: {
            code: orderCode(),
            buyerName: user.displayName || user.username,
            amount: addAmount,
            quantity: addQuantity,
            status: 'owed',
            fulfillmentStatus: 'placed',
            fulfillment,
            note,
            shop: shopId,
            product: lines[0].productId,
            customer: user.documentId || user.id,
            ...(pay === 'squad' && squadEmail ? { buyerEmail: squadEmail } : {}),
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

      // One Squad checkout for the whole cart; each stall order is credited after pay.
      if (pay === 'squad' && created.length) {
        try {
          const ops = await getOps(strapi);
          let itemTotalSum = 0;
          let checkoutFeeSum = 0;
          const feePlan: Array<{
            documentId: string;
            itemTotal: number;
            buyerFee: number;
            platformFee: number;
            feePaidBy: 'buyer' | 'seller';
          }> = [];

          for (const row of created) {
            const itemTotal = Number(row?.amount || 0);
            const buyerFee = computeBuyerCheckoutFee(itemTotal, ops);
            const feePaidBy: 'buyer' | 'seller' = buyerFee > 0 ? 'buyer' : 'seller';
            const platformFee =
              feePaidBy === 'buyer'
                ? buyerFee
                : Math.round(itemTotal * (Number(ops?.ojaFeePercent ?? 2.5) / 100));
            itemTotalSum += itemTotal;
            checkoutFeeSum += feePaidBy === 'buyer' ? buyerFee : 0;
            feePlan.push({
              documentId: row.documentId,
              itemTotal,
              buyerFee,
              platformFee,
              feePaidBy,
            });
          }

          const chargeAmount = itemTotalSum + checkoutFeeSum;
          const primaryId = created[0].documentId as string;
          const ref = `OJACART${String(user.id)}${Date.now().toString().slice(-10)}`.replace(
            /[^a-zA-Z0-9]/g,
            '',
          );
          const callbackUrl = withPaidCallback(String(body.callbackUrl || '').trim(), primaryId);
          // Multi-stall: collect on platform, then wallet-credit each shop. Single stall can use sub-merchant.
          const subMerchantId =
            created.length === 1 ? (created[0] as any)?.shop?.squadSubMerchantId || null : null;

          const started = await initiatePayment(strapi, {
            email: squadEmail,
            amountNaira: chargeAmount,
            customerName: created[0]?.buyerName || user.displayName || 'Oja buyer',
            transactionRef: ref,
            callbackUrl,
            subMerchantId,
            metadata: {
              orderIds: created.map((row) => row.documentId),
              stallCount: created.length,
              itemTotal: itemTotalSum,
              checkoutFee: checkoutFeeSum,
              feePaidBy: checkoutFeeSum > 0 ? 'buyer' : 'seller',
            },
          });
          const checkoutUrl =
            started.checkoutUrl ||
            String((started.raw as any)?.checkout_url || (started.raw as any)?.checkoutUrl || '');

          for (let i = 0; i < created.length; i += 1) {
            const plan = feePlan[i];
            const updated = await strapi.documents('api::order.order').update({
              documentId: plan.documentId,
              data: {
                squadRef: ref,
                squadCheckoutUrl: checkoutUrl,
                buyerEmail: squadEmail,
                platformFee: plan.platformFee,
                feePaidBy: plan.feePaidBy,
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
              checkoutFee: checkoutFeeSum,
              chargeTotal: chargeAmount,
            });
          }
        } catch (err: any) {
          strapi.log.warn(`Squad cart start failed: ${err?.message || err}`);
        }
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

          // One Paystack charge for the cart — gross-up on combined net (items + Oja fees).
          const desiredNet = itemTotalSum + ojaFeeSum;
          const cartPlan = grossUpForPaystack(desiredNet);
          chargeTotal = cartPlan.chargeNaira;
          paystackFeeSum = cartPlan.paystackFee;

          const primaryId = created[0].documentId as string;
          const ref = `OJAPAY${String(user.id)}${Date.now().toString().slice(-10)}`.replace(
            /[^a-zA-Z0-9]/g,
            '',
          );
          const callbackUrl = withPaidCallback(String(body.callbackUrl || '').trim(), primaryId);
          const subaccountCode =
            created.length === 1
              ? (created[0] as any)?.shop?.paystackSubaccountCode || null
              : null;
          // Main keeps Oja fee + Paystack fee from gross; after Paystack takes its cut, Oja nets ojaFeeSum.
          const mainChargeKobo = Math.round((ojaFeeSum + paystackFeeSum) * 100);

          const started = await initiatePaystackPayment(strapi, {
            email: squadEmail,
            amountNaira: chargeTotal,
            transactionRef: ref,
            callbackUrl,
            subaccountCode,
            mainChargeKobo: subaccountCode ? mainChargeKobo : null,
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
          const checkoutUrl = started.checkoutUrl || '';

          for (let i = 0; i < created.length; i += 1) {
            const plan = feePlan[i];
            const updated = await strapi.documents('api::order.order').update({
              documentId: plan.documentId,
              data: {
                squadRef: ref,
                squadCheckoutUrl: checkoutUrl,
                buyerEmail: squadEmail,
                platformFee: plan.ojaFee,
                feePaidBy: 'buyer',
                paymentMethod: 'paystack',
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

  async history(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const orders = await strapi.documents('api::order.order').findMany({
      filters: { customer: { id: user.id } },
      populate: orderPopulate,
      sort: 'createdAt:desc',
      limit: 500,
    });
    ctx.body = { data: orders };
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
    ctx.body = { data: orders };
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
      paymentMethod?: 'cash' | 'transfer' | 'squad' | null;
      paidAt?: string | null;
      fulfillmentStatus?: FulfillmentStatus | null;
      status?: string | null;
    };
    if (!saved || !shop || saved.shop?.documentId !== shop.documentId) return ctx.notFound();
    const body = ctx.request.body?.data ?? {};
    const data: {
      status?: 'owed' | 'paid' | 'collected' | 'cancelled';
      fulfillmentStatus?: FulfillmentStatus;
      paymentMethod?: 'cash' | 'transfer' | 'squad';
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
      if (!['cash', 'transfer', 'squad'].includes(body.paymentMethod)) {
        return ctx.badRequest('Payment is cash, transfer, or squad');
      }
      data.paymentMethod = body.paymentMethod;
    }
    if (!data.status && !data.paymentMethod && !data.fulfillmentStatus) {
      return ctx.badRequest('Nothing to update');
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
      });
    }

    emitOrderPulse({
      shopId: shop.documentId,
      buyerId,
      event: 'order:updated',
      order,
    });
    ctx.body = { data: order };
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
    if (!order || (!ownsShop && !ownsOrder)) {
      return ctx.notFound();
    }
    ctx.body = { data: order };
  },

  async payWithSquad(ctx) {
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
      return ctx.badRequest('Enter a real email for the Squad receipt');
    }
    const callbackUrl = withPaidCallback(String(body.callbackUrl || '').trim(), order.documentId);
    const ref = `OJA${order.documentId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 18)}${Date.now().toString().slice(-6)}`;
    try {
      const ops = await getOps(strapi);
      const itemTotal = Number(order.amount || 0);
      const buyerFee = computeBuyerCheckoutFee(itemTotal, ops);
      const feePaidBy = buyerFee > 0 ? 'buyer' : 'seller';
      const platformFee =
        feePaidBy === 'buyer'
          ? buyerFee
          : Math.round(itemTotal * (Number(ops?.ojaFeePercent ?? 2.5) / 100));
      const chargeAmount = itemTotal + (feePaidBy === 'buyer' ? buyerFee : 0);
      const started = await initiatePayment(strapi, {
        email,
        amountNaira: chargeAmount,
        customerName: order.buyerName || 'Oja buyer',
        transactionRef: ref,
        callbackUrl,
        subMerchantId: order.shop?.squadSubMerchantId || null,
        metadata: {
          orderId: order.documentId,
          shopId: order.shop?.documentId,
          product: order.product?.name,
          itemTotal,
          checkoutFee: feePaidBy === 'buyer' ? buyerFee : 0,
          feePaidBy,
        },
      });
      const checkoutUrl =
        started.checkoutUrl ||
        String((started.raw as any)?.checkout_url || (started.raw as any)?.checkoutUrl || '');
      const updated = await strapi.documents('api::order.order').update({
        documentId: order.documentId,
        data: {
          squadRef: ref,
          squadCheckoutUrl: checkoutUrl,
          buyerEmail: email,
          platformFee,
          feePaidBy,
        },
        populate: orderPopulate,
      });
      ctx.body = {
        data: updated,
        meta: {
          checkoutUrl,
          transactionRef: ref,
          publicKey: started.publicKey,
          feePercent: started.feePercent,
          itemTotal,
          checkoutFee: feePaidBy === 'buyer' ? buyerFee : 0,
          chargeTotal: chargeAmount,
          feePaidBy,
        },
      };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'Could not start Squad payment');
    }
  },

  async verifySquad(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const order = await strapi.documents('api::order.order').findOne({
      documentId: ctx.params.id,
      populate: { shop: true, customer: true },
    });
    if (!order) return ctx.notFound();
    const owns = order.customer?.id === user.id;
    const shopOwner = await ownedShop(strapi, user);
    const sellerOwns = Boolean(shopOwner && order.shop?.documentId === shopOwner.documentId);
    if (!owns && !sellerOwns) return ctx.forbidden();
    const ref = String(ctx.request.body?.data?.transactionRef || order.squadRef || '').trim();
    if (!ref) return ctx.badRequest('Missing Squad transaction reference');
    try {
      const verified = await verifyPayment(strapi, ref);
      const status = String(verified?.transaction_status || '').toLowerCase();
      if (status !== 'success') {
        return ctx.badRequest(`Squad status is ${verified?.transaction_status || 'unknown'}`);
      }
      // Same Squad ref may cover every stall order from one cart checkout.
      const batch = await markAllOrdersSquadPaidByRef(strapi, ref);
      const updated =
        batch.find((row: any) => row?.documentId === order.documentId) || batch[0] || order;
      ctx.body = { data: updated, meta: { verified, paidCount: batch.length } };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'Could not verify Squad payment');
    }
  },

  async squadWebhook(ctx) {
    const ops = await getOps(strapi);
    const raw = typeof ctx.request.body === 'string' ? ctx.request.body : JSON.stringify(ctx.request.body ?? {});
    const header = ctx.request.headers['x-squad-encrypted-body'] as string | undefined;
    if (!ops?.squadSecretKey || !validSquadSignature(ops.squadSecretKey, raw, header)) {
      return ctx.unauthorized('Invalid Squad signature');
    }
    const payload = typeof ctx.request.body === 'object' ? ctx.request.body : JSON.parse(raw);
    const body = payload?.Body || payload?.body || payload?.data || payload;
    const ref = String(body?.transaction_ref || body?.transactionRef || '').trim();
    const status = String(body?.transaction_status || body?.TransactionStatus || '').toLowerCase();
    if (!ref) {
      ctx.body = { ok: true };
      return;
    }
    if (status === 'success') {
      const batch = await markAllOrdersSquadPaidByRef(strapi, ref, 'squad');
      if (!batch.length) {
        const shops = await strapi.documents('api::shop.shop').findMany({
          filters: { subscriptionSquadRef: ref },
          limit: 1,
        });
        const shop = shops[0];
        if (shop && shop.subscriptionStatus !== 'active' && shop.subscriptionStatus !== 'waived') {
          await activateShopSubscription(strapi, shop, normalizePaidPlan(shop.subscriptionPlan), ref);
        }
      }
    }
    ctx.body = { ok: true };
  },

  async verifyPaystack(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const order = await strapi.documents('api::order.order').findOne({
      documentId: ctx.params.id,
      populate: orderPopulate,
    });
    if (!order) return ctx.notFound('Order not found');
    if ((order as any).customer?.id !== user.id && !ctx.state.isOjaAdmin) {
      return ctx.forbidden();
    }
    const ref = String((order as any).squadRef || ctx.request.body?.reference || '').trim();
    if (!ref) return ctx.badRequest('No Paystack reference on this order');
    try {
      const verified = await verifyPaystackPayment(strapi, ref);
      const status = String(verified?.status || '').toLowerCase();
      if (status !== 'success') {
        return ctx.badRequest('Payment not successful yet');
      }
      const batch = await markAllOrdersSquadPaidByRef(strapi, ref, 'paystack');
      const updated =
        batch.find((row: any) => row?.documentId === order.documentId) || batch[0] || order;
      ctx.body = { data: updated, meta: { verified, paidCount: batch.length } };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'Could not verify Paystack payment');
    }
  },

  async paystackWebhook(ctx) {
    const ops = await getOps(strapi);
    const raw =
      typeof ctx.request.body === 'string'
        ? ctx.request.body
        : (ctx.request as any).rawBody || JSON.stringify(ctx.request.body ?? {});
    const header = ctx.request.headers['x-paystack-signature'] as string | undefined;
    if (!ops?.paystackSecretKey || !validPaystackSignature(ops.paystackSecretKey, raw, header)) {
      return ctx.unauthorized('Invalid Paystack signature');
    }
    const payload = typeof ctx.request.body === 'object' ? ctx.request.body : JSON.parse(raw);
    const event = String(payload?.event || '');
    const data = payload?.data || {};
    const ref = String(data?.reference || '').trim();
    if (!ref) {
      ctx.body = { ok: true };
      return;
    }
    if (event === 'charge.success' || String(data?.status || '').toLowerCase() === 'success') {
      await markAllOrdersSquadPaidByRef(strapi, ref, 'paystack');
    }
    ctx.body = { ok: true };
  },
}));
