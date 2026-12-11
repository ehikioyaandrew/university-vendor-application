import type { Core } from '@strapi/strapi';
import { emitShelfPulse } from '../../realtime/socket';

type ProductRow = {
  documentId: string;
  name?: string | null;
  price?: number | null;
  soldOut?: boolean | null;
  stock?: number | null;
  dailyQuantity?: number | null;
  dailySold?: number | null;
  dailySoldOn?: string | null;
  readyInMinutes?: number | null;
  shop?: {
    documentId?: string;
    status?: string | null;
    opensAt?: string | Date | null;
    subscriptionStatus?: string | null;
    subscriptionEndsAt?: string | Date | null;
  } | null;
};

export function todayKey(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export function dailyLeft(product: ProductRow | null | undefined, now = new Date()) {
  if (!product || product.dailyQuantity == null) return null;
  const limit = Math.max(0, Math.round(Number(product.dailyQuantity) || 0));
  const sold = product.dailySoldOn === todayKey(now) ? Math.max(0, Math.round(Number(product.dailySold) || 0)) : 0;
  return Math.max(0, limit - sold);
}

export function productAvailable(product: ProductRow | null | undefined, quantity = 1) {
  if (!product) return false;
  if (product.shop?.status && product.shop.status !== 'live') return false;
  if (product.shop?.subscriptionStatus === 'expired') return false;
  if (
    product.shop?.subscriptionStatus !== 'waived' &&
    product.shop?.subscriptionEndsAt &&
    new Date(product.shop.subscriptionEndsAt).getTime() < Date.now()
  ) {
    return false;
  }
  const leftToday = dailyLeft(product);
  if (leftToday != null && leftToday < quantity) return false;
  // Tracked stock wins over a stale soldOut flag after restock.
  if (product.stock != null) return Number(product.stock) >= quantity;
  return !product.soldOut && quantity >= 1;
}

export function withDailyLeft<T extends ProductRow>(product: T) {
  return { ...product, dailyLeft: dailyLeft(product) };
}

export async function loadSellableProduct(strapi: Core.Strapi, productId: string) {
  return strapi.documents('api::product.product').findOne({
    documentId: productId,
    populate: { shop: true, image: true, category: true },
  }) as Promise<ProductRow | null>;
}

/** Decrement stock when tracked; marks soldOut at 0. */
export async function consumeStock(strapi: Core.Strapi, productId: string, quantity: number) {
  const product = await strapi.documents('api::product.product').findOne({ documentId: productId });
  if (!product) throw new Error('Item not found');
  const qty = Math.max(1, Math.round(Number(quantity) || 1));
  const leftToday = dailyLeft(product as ProductRow);
  if (leftToday != null && leftToday < qty) {
    throw new Error(
      leftToday <= 0
        ? `${product.name || 'Item'} is finished for today`
        : `Only ${leftToday} left today for ${product.name || 'this item'}`,
    );
  }
  const day = todayKey();
  const soldToday = (product as ProductRow).dailySoldOn === day ? Math.max(0, Number((product as ProductRow).dailySold) || 0) : 0;
  const dailyPatch =
    (product as ProductRow).dailyQuantity != null
      ? { dailySold: soldToday + qty, dailySoldOn: day }
      : {};

  // Tracked stock wins over a stale soldOut flag (same rule as productAvailable).
  if (product.stock != null) {
    const onHand = Number(product.stock);
    if (onHand < qty) {
      throw new Error(
        onHand <= 0
          ? `${product.name || 'Item'} is sold out`
          : `Only ${onHand} left for ${product.name || 'this item'} — lower the quantity`,
      );
    }
    const next = onHand - qty;
    const updated = await strapi.documents('api::product.product').update({
      documentId: productId,
      data: {
        stock: next,
        soldOut: next <= 0,
        ...dailyPatch,
      },
      populate: { shop: true },
    });
    emitShelfPulse({
      shopId: (updated as { shop?: { documentId?: string } } | null)?.shop?.documentId,
      productId,
      product: updated,
      reason: next <= 0 ? 'product:sold_out' : 'product:stock',
    });
    return updated;
  }

  if (product.soldOut) throw new Error(`${product.name || 'Item'} is sold out`);
  if ((product as ProductRow).dailyQuantity != null) {
    return strapi.documents('api::product.product').update({
      documentId: productId,
      data: dailyPatch,
    });
  }
  return product;
}

export function newPickupCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function orderCode() {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `OJA-${stamp}-${rand}`;
}
