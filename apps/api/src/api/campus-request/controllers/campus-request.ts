import { factories } from '@strapi/strapi';

function normalizeEmail(raw: unknown) {
  return String(raw ?? '')
    .trim()
    .toLowerCase();
}

function normalizeIntent(raw: unknown): 'buy' | 'sell' | 'both' {
  if (raw === 'sell' || raw === 'both') return raw;
  return 'buy';
}

export default factories.createCoreController('api::campus-request.campus-request', ({ strapi }) => ({
  async submit(ctx) {
    const body = ctx.request.body?.data ?? ctx.request.body ?? {};
    const schoolName = String(body.schoolName ?? '').trim();
    const cityOrState = String(body.cityOrState ?? '').trim();
    const email = normalizeEmail(body.email);
    const intent = normalizeIntent(body.intent);
    const note = String(body.note ?? '').trim().slice(0, 500);

    if (schoolName.length < 3) {
      return ctx.badRequest('School name is required');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return ctx.badRequest('A real email is required so we can reach you');
    }

    const created = await strapi.documents('api::campus-request.campus-request').create({
      data: {
        schoolName,
        ...(cityOrState ? { cityOrState } : {}),
        email,
        intent,
        status: 'open',
        ...(note ? { note } : {}),
      },
    });

    ctx.body = { data: created };
  },
}));
