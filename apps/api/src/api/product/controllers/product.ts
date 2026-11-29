import { factories } from '@strapi/strapi';
import { autoLowStockJob } from '../../../ai/auto';
import { emitShelfPulse } from '../../../realtime/socket';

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
        ],
      },
    };
    return super.find(ctx);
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

    const product = await strapi.documents('api::product.product').create({
      data: {
        name,
        price,
        description,
        unit,
        details,
        ...(hasStock ? { stock } : {}),
        lowStockAt,
        soldOut: hasStock && stock === 0,
        shop: shop.documentId,
        category: body.category,
        ...(body.image ? { image: body.image } : {}),
      },
    });
    const populated = await strapi.documents('api::product.product').findOne({
      documentId: product.documentId,
      populate: { image: true, shop: true, category: true },
    });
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
    ctx.body = { data: populated };
  },

  async update(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();

    const existing = await strapi.documents('api::product.product').findOne({
      documentId: ctx.params.id,
      populate: { shop: { populate: { owner: true } } },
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
    if (body.image) data.image = body.image;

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
    let populated = await strapi.documents('api::product.product').findOne({
      documentId: existing.documentId,
      populate: { image: true, shop: true, category: true },
    });
    // Safety net for stale soldOut flags left from older saves.
    if (populated && populated.stock != null && Number(populated.stock) > 0 && populated.soldOut) {
      populated = await strapi.documents('api::product.product').update({
        documentId: existing.documentId,
        data: { soldOut: false },
        populate: { image: true, shop: true, category: true },
      });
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
    const shopId = populated?.shop?.documentId || existing.shop?.documentId;
    emitShelfPulse({
      shopId,
      productId: existing.documentId,
      product: populated,
      reason: 'product:updated',
    });
    ctx.body = { data: populated };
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
