import { factories } from '@strapi/strapi';
import { autoLowStockJob } from '../../../ai/auto';
import { emitShelfPulse } from '../../../realtime/socket';
import { withDailyLeft } from '../../order/stock';

const productPopulate = {
  image: true,
  gallery: true,
  category: true,
  shop: { populate: { university: true, cover: true } },
} as const;

export default factories.createCoreController('api::product.product', ({ strapi }) => ({
  async find(ctx) {
    const now = new Date().toISOString();
    const current = ctx.query?.filters ?? {};
    ctx.query = {
      ...ctx.query,
      filters: {
        $and: [
          current,
          {
            $or: [{ shop: { opensAt: { $null: true } } }, { shop: { opensAt: { $lte: now } } }],
          },
          {
            // Legacy shops may have null status — treat as live. Pending/suspended stay hidden.
            $or: [
              { shop: { status: { $eq: 'live' } } },
              { shop: { status: { $null: true } } },
            ],
          },
          {
            $or: [
              { shop: { subscriptionStatus: { $null: true } } },
              { shop: { subscriptionStatus: { $ne: 'expired' } } },
            ],
          },
          {
            $or: [
              { shop: { subscriptionStatus: { $eq: 'waived' } } },
              { shop: { subscriptionEndsAt: { $null: true } } },
              { shop: { subscriptionEndsAt: { $gte: now } } },
            ],
          },
        ],
      },
      populate: {
        ...(typeof ctx.query?.populate === 'object' && ctx.query.populate ? ctx.query.populate : {}),
        image: true,
        gallery: true,
        category: true,
        shop: { populate: ['university'] },
      },
    };
    const response = (await super.find(ctx)) as { data?: any[] };
    if (Array.isArray(response?.data)) {
      response.data = response.data.map((row) => withShelfImage(withDailyLeft(row)));
    }
    return response;
  },

  async findOne(ctx) {
    const documentId = String(ctx.params.id || '');
    // Prefer full populate; fall back if gallery/compare fields are not migrated yet.
    let product =
      (await strapi.documents('api::product.product').findOne({
        documentId,
        populate: productPopulate as any,
      }).catch(() => null)) ||
      (await strapi.documents('api::product.product').findOne({
        documentId,
        populate: {
          image: true,
          category: true,
          shop: { populate: { university: true, cover: true } },
        } as any,
      }));
    if (!product) return ctx.notFound('Item not found');
    // Generated Strapi types lag schema (shop/category/gallery) — widen for runtime populate.
    const row = product as any;

    const shopId = row.shop?.documentId as string | undefined;
    let rating: { average: number; count: number } | null = null;
    let related: unknown[] = [];
    if (shopId) {
      const reviews = await strapi.documents('api::review.review').findMany({
        filters: { shop: { documentId: { $eq: shopId } } },
        fields: ['stars'],
        limit: 200,
      });
      if (reviews.length) {
        const sum = reviews.reduce((acc, r) => acc + Number(r.stars || 0), 0);
        rating = {
          average: Math.round((sum / reviews.length) * 10) / 10,
          count: reviews.length,
        };
      }

      const now = new Date().toISOString();
      const affinity =
        row.category?.documentId
          ? {
              $or: [
                { category: { documentId: { $eq: row.category.documentId } } },
                { shop: { documentId: { $eq: shopId } } },
              ],
            }
          : { shop: { documentId: { $eq: shopId } } };
      related = await strapi
        .documents('api::product.product')
        .findMany({
          filters: {
            documentId: { $ne: documentId },
            $and: [
              affinity,
              {
                $or: [{ shop: { opensAt: { $null: true } } }, { shop: { opensAt: { $lte: now } } }],
              },
              {
                $or: [
                  { shop: { status: { $eq: 'live' } } },
                  { shop: { status: { $null: true } } },
                ],
              },
            ],
          },
          populate: { image: true, category: true, shop: { populate: ['university'] } },
          limit: 8,
        })
        .catch(() => []);
    }

    ctx.body = {
      data: {
        ...withShelfImage(withDailyLeft(row)),
        rating,
        related: (related as any[]).map((item) => withShelfImage(withDailyLeft(item))),
      },
    };
  },

  async create(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();

    const shops = await strapi.documents('api::shop.shop').findMany({
      filters: { owner: { id: user.id } },
    });
    const shop = shops[0];
    if (!shop) return ctx.badRequest('Open a shop before adding items');

    const body = ctx.request.body?.data ?? {};
    if (!body.category) return ctx.badRequest('Choose a category');
    const name = String(body.name ?? '').trim();
    if (name.length < 2) return ctx.badRequest('Item name is required');
    const price = Math.max(0, Math.round(Number(body.price) || 0));
    const description = String(body.description ?? '').trim().slice(0, 2000);
    const unit = String(body.unit ?? '').trim().slice(0, 40);
    const details = normalizeDetails(body.details);
    const hasStock = !(body.stock === null || body.stock === undefined || body.stock === '');
    const stock = hasStock ? Math.max(0, Math.round(Number(body.stock) || 0)) : undefined;
    const lowStockAt =
      body.lowStockAt === undefined ? 3 : Math.max(0, Math.round(Number(body.lowStockAt) || 0));
    const dailyQuantity =
      body.dailyQuantity === null || body.dailyQuantity === undefined || body.dailyQuantity === ''
        ? undefined
        : Math.max(0, Math.round(Number(body.dailyQuantity) || 0));
    const readyInMinutes =
      body.readyInMinutes === null || body.readyInMinutes === undefined || body.readyInMinutes === ''
        ? undefined
        : Math.max(0, Math.round(Number(body.readyInMinutes) || 0));

    const compareAtPrice =
      body.compareAtPrice === null || body.compareAtPrice === undefined || body.compareAtPrice === ''
        ? undefined
        : Math.max(0, Math.round(Number(body.compareAtPrice) || 0));

    const product = await strapi.documents('api::product.product').create({
      data: {
        name,
        price,
        ...(compareAtPrice != null ? { compareAtPrice } : {}),
        description,
        unit,
        details,
        ...(hasStock ? { stock } : {}),
        lowStockAt,
        ...(dailyQuantity != null ? { dailyQuantity, dailySold: 0 } : {}),
        ...(readyInMinutes != null ? { readyInMinutes } : {}),
        soldOut: hasStock && stock === 0,
        shop: shop.documentId,
        category: body.category,
        ...(body.image || firstMediaId(body.gallery) ? { image: body.image || firstMediaId(body.gallery) } : {}),
        ...(body.gallery ? { gallery: body.gallery } : {}),
      },
    });
    const populated = (await strapi.documents('api::product.product').findOne({
      documentId: product.documentId,
      populate: productPopulate as any,
    })) as any;
    if (
      populated?.shop?.documentId &&
      populated.stock != null &&
      populated.stock > 0 &&
      populated.stock <= Number(populated.lowStockAt ?? 3)
    ) {
      await autoLowStockJob(strapi, {
        shopId: populated.shop.documentId,
        productName: populated.name || 'Item',
        stock: Number(populated.stock),
        lowStockAt: Number(populated.lowStockAt ?? 3),
      });
    }
    emitShelfPulse({
      shopId: shop.documentId,
      productId: populated?.documentId,
      product: populated,
      reason: 'product:created',
    });
    ctx.body = { data: withShelfImage(populated) };
  },

  async update(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();

    const existing = await strapi.documents('api::product.product').findOne({
      documentId: ctx.params.id,
      populate: { shop: { populate: { owner: true } }, image: true, gallery: true },
    });
    if (!existing) return ctx.notFound('Item not found');
    const ownerId = (existing.shop as { owner?: { id?: number } } | undefined)?.owner?.id;
    if (ownerId !== user.id) return ctx.forbidden('Not your item');

    const body = ctx.request.body?.data ?? {};
    const data: Record<string, unknown> = {};
    if (typeof body.name === 'string') {
      const name = body.name.trim();
      if (name.length < 2) return ctx.badRequest('Item name is required');
      data.name = name;
    }
    if (body.price !== undefined) data.price = Math.max(0, Math.round(Number(body.price) || 0));
    if (body.compareAtPrice === null || body.compareAtPrice === '') {
      data.compareAtPrice = null;
    } else if (body.compareAtPrice !== undefined) {
      data.compareAtPrice = Math.max(0, Math.round(Number(body.compareAtPrice) || 0));
    }
    if (typeof body.description === 'string') data.description = body.description.trim().slice(0, 2000);
    if (typeof body.unit === 'string') data.unit = body.unit.trim().slice(0, 40);
    if (body.details !== undefined) data.details = normalizeDetails(body.details);
    if (body.category) data.category = body.category;
    if (body.stock === null) {
      data.stock = null;
    } else if (body.stock !== undefined && body.stock !== '') {
      data.stock = Math.max(0, Math.round(Number(body.stock) || 0));
    }
    if (typeof body.soldOut === 'boolean') data.soldOut = body.soldOut;
    if (body.lowStockAt !== undefined && body.lowStockAt !== null && body.lowStockAt !== '') {
      data.lowStockAt = Math.max(0, Math.round(Number(body.lowStockAt) || 0));
    }
    if (body.dailyQuantity === null || body.dailyQuantity === '') data.dailyQuantity = null;
    else if (body.dailyQuantity !== undefined) {
      data.dailyQuantity = Math.max(0, Math.round(Number(body.dailyQuantity) || 0));
    }
    if (body.readyInMinutes === null || body.readyInMinutes === '') data.readyInMinutes = null;
    else if (body.readyInMinutes !== undefined) {
      data.readyInMinutes = Math.max(0, Math.round(Number(body.readyInMinutes) || 0));
    }
    if (body.image) data.image = body.image;
    if (body.gallery !== undefined) data.gallery = body.gallery;
    const currentImage = (existing as { image?: { id?: number } | null }).image;
    if (!data.image && !currentImage?.id) {
      const gallery = data.gallery !== undefined ? data.gallery : (existing as { gallery?: unknown }).gallery;
      const cover = firstMediaId(gallery);
      if (cover) data.image = cover;
    }

    // Stock is source of truth: any restock clears sold-out; 0 marks sold-out.
    const nextStock =
      data.stock !== undefined ? (data.stock as number | null) : (existing.stock as number | null | undefined);
    if (typeof nextStock === 'number') {
      data.soldOut = nextStock <= 0;
    }

    if (!Object.keys(data).length) return ctx.badRequest('Nothing to update');

    await strapi.documents('api::product.product').update({
      documentId: existing.documentId,
      data,
    });
    let populated = (await strapi.documents('api::product.product').findOne({
      documentId: existing.documentId,
      populate: productPopulate as any,
    })) as any;
    // Safety net for stale soldOut flags left from older saves.
    if (populated && populated.stock != null && Number(populated.stock) > 0 && populated.soldOut) {
      populated = (await strapi.documents('api::product.product').update({
        documentId: existing.documentId,
        data: { soldOut: false },
        populate: productPopulate as any,
      })) as any;
    }
    if (
      populated?.shop?.documentId &&
      populated.stock != null &&
      populated.stock > 0 &&
      populated.stock <= Number(populated.lowStockAt ?? 3)
    ) {
      await autoLowStockJob(strapi, {
        shopId: populated.shop.documentId,
        productName: populated.name || 'Item',
        stock: Number(populated.stock),
        lowStockAt: Number(populated.lowStockAt ?? 3),
      });
    }
    const shopId = populated?.shop?.documentId || (existing as any).shop?.documentId;
    emitShelfPulse({
      shopId,
      productId: existing.documentId,
      product: populated,
      reason: 'product:updated',
    });
    ctx.body = { data: withShelfImage(populated) };
  },

  async delete(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();

    const existing = await strapi.documents('api::product.product').findOne({
      documentId: ctx.params.id,
      populate: { shop: { populate: { owner: true } } },
    });
    if (!existing) return ctx.notFound('Item not found');
    const ownerId = (existing.shop as { owner?: { id?: number } } | undefined)?.owner?.id;
    if (ownerId !== user.id) return ctx.forbidden('Not your item');

    const shopId = existing.shop?.documentId;
    await strapi.documents('api::product.product').delete({ documentId: existing.documentId });
    emitShelfPulse({
      shopId,
      productId: existing.documentId,
      reason: 'product:deleted',
    });
    ctx.body = { data: { ok: true, documentId: existing.documentId } };
  },
}));

function firstMediaId(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
  if (Array.isArray(value) && value.length) return firstMediaId(value[0]);
  if (value && typeof value === 'object' && 'id' in value) {
    const id = Number((value as { id?: unknown }).id);
    return Number.isFinite(id) && id > 0 ? id : null;
  }
  return null;
}

function withShelfImage<T extends { image?: { url?: string } | null; gallery?: Array<{ url?: string }> | null }>(
  row: T | null | undefined,
) {
  if (!row) return row;
  if (row.image?.url) return row;
  const first = (row.gallery || []).find((shot) => shot?.url);
  if (!first) return row;
  return { ...row, image: first };
}

function normalizeDetails(raw: unknown): { label: string; value: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row) => ({
      label: String((row as { label?: string })?.label ?? '').trim().slice(0, 40),
      value: String((row as { value?: string })?.value ?? '').trim().slice(0, 120),
    }))
    .filter((row) => row.label && row.value)
    .slice(0, 8);
}
