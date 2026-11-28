import type { Core } from '@strapi/strapi';

type ProductRow = {
  documentId: string;
  name?: string | null;
  price?: number | null;
  soldOut?: boolean | null;
  stock?: number | null;
  shop?: { documentId?: string; status?: string | null; opensAt?: string | Date | null } | null;
};

export function productAvailable(product: ProductRow | null | undefined, quantity = 1) {
  if (!product || product.soldOut) return false;
  if (product.shop?.status && product.shop.status !== 'live') return false;
  if (product.stock == null) return quantity >= 1;
  return Number(product.stock) >= quantity;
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
  if (product.soldOut) throw new Error(`${product.name || 'Item'} is sold out`);
  if (product.stock == null) return product;

  const next = Number(product.stock) - quantity;
  if (next < 0) throw new Error(`Not enough stock for ${product.name || 'item'}`);
  return strapi.documents('api::product.product').update({
    documentId: productId,
    data: {
      stock: next,
      soldOut: next <= 0,
    },
  });
}

export function orderCode() {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `OJA-${stamp}-${rand}`;
}
