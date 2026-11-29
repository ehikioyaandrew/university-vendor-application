import { factories } from '@strapi/strapi';

export default factories.createCoreController('api::homepage-slide.homepage-slide', ({ strapi }) => ({
  async publicList(ctx) {
    const rows = await strapi.documents('api::homepage-slide.homepage-slide').findMany({
      filters: { active: { $eq: true } },
      populate: { image: true },
      sort: 'sortOrder:asc',
      limit: 12,
    });
    ctx.body = { data: rows };
  },
}));
