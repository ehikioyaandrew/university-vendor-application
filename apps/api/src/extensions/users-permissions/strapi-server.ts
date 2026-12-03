// Plugin factories are untyped in the users-permissions package.
// @ts-nocheck
function publicUser(user, university = null) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    phone: user.phone || null,
    displayName: user.displayName || null,
    provider: user.provider || 'local',
    profileComplete: !!user.profileComplete,
    university: university
      ? {
          documentId: university.documentId,
          name: university.name,
          slug: university.slug,
        }
      : null,
    role: user.role
      ? typeof user.role === 'object'
        ? { type: user.role.type, name: user.role.name }
        : user.role
      : undefined,
  };
}

async function loadUniversity(strapi, userId) {
  const row = await strapi.db.query('plugin::users-permissions.user').findOne({
    where: { id: userId },
    populate: ['university', 'role'],
  });
  return row;
}

export default (plugin) => {
  const original = plugin.controllers.auth;

  plugin.controllers.auth = ({ strapi }) => {
    const auth = original({ strapi });

    auth.buyerRegister = async (ctx) => {
      const body = ctx.request.body ?? {};
      const digits = String(body.phone ?? '').replace(/\D/g, '');
      const name = String(body.name ?? '').trim();
      const password = String(body.password ?? '');
      if (digits.length < 10 || name.length < 2 || password.length < 6) {
        return ctx.badRequest('Phone, name, and a password of at least 6 characters are required');
      }

      const email = `${digits}@buyers.oja.local`;
      const taken = await strapi.db.query('plugin::users-permissions.user').findOne({ where: { email } });
      if (taken) return ctx.badRequest('That phone already has a buyer account');

      const role = await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'customer' } });
      if (!role) return ctx.internalServerError('Buyer role is not ready');

      const user = await strapi.plugin('users-permissions').service('user').add({
        username: `buyer${digits}`,
        email,
        password,
        phone: digits,
        displayName: name,
        confirmed: true,
        provider: 'local',
        profileComplete: false,
        role: role.id,
      });
      const jwt = strapi.plugin('users-permissions').service('jwt').issue({ id: user.id });
      ctx.body = {
        jwt,
        user: publicUser({ ...user, phone: digits, displayName: name, profileComplete: false, role }),
      };
    };

    auth.socialStatus = async (ctx) => {
      const google = !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
      const facebook = !!(process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET);
      ctx.body = {
        data: {
          google,
          facebook,
          connectBase: '/api/connect',
        },
      };
    };

    auth.buyerProfile = async (ctx) => {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const row = await loadUniversity(strapi, user.id);
      if (!row) return ctx.unauthorized();
      ctx.body = { data: publicUser(row, row.university) };
    };

    auth.updateBuyerProfile = async (ctx) => {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();

      const body = ctx.request.body?.data ?? ctx.request.body ?? {};
      const displayName = String(body.displayName ?? body.name ?? '').trim();
      const phoneRaw = body.phone != null ? String(body.phone).replace(/\D/g, '') : null;
      const universityId = String(body.university || body.universityId || '').trim();

      const patch = {};
      if (displayName.length >= 2) patch.displayName = displayName;
      if (phoneRaw && phoneRaw.length >= 10) patch.phone = phoneRaw;

      let university = null;
      if (universityId) {
        university = await strapi.documents('api::university.university').findOne({
          documentId: universityId,
        });
        if (!university) return ctx.badRequest('Pick a campus from the list');
        patch.university = university.id;
      }

      const current = await loadUniversity(strapi, user.id);
      if (!current) return ctx.unauthorized();

      const nextName = patch.displayName || current.displayName || '';
      const nextPhone = patch.phone || current.phone || '';
      const nextUni = university || current.university;
      const complete = nextName.length >= 2 && nextPhone.length >= 10 && !!nextUni;
      patch.profileComplete = complete;

      await strapi.db.query('plugin::users-permissions.user').update({
        where: { id: user.id },
        data: patch,
      });

      const refreshed = await loadUniversity(strapi, user.id);
      ctx.body = { data: publicUser(refreshed, refreshed?.university) };
    };

    const originalCallback = auth.callback;
    auth.callback = async (ctx) => {
      await originalCallback(ctx);
      if (ctx.status >= 400 || !ctx.body?.user?.id) return;

      const customer = await strapi.db.query('plugin::users-permissions.role').findOne({
        where: { type: 'customer' },
      });
      const row = await strapi.db.query('plugin::users-permissions.user').findOne({
        where: { id: ctx.body.user.id },
        populate: ['role', 'university'],
      });
      if (!row) return;

      const isSellerEmail = String(row.email || '').endsWith('@sellers.oja.local');
      const roleType = row.role?.type;
      // Social students usually land as "authenticated"; promote them to customer.
      if (customer && !isSellerEmail && roleType !== 'oja_admin' && roleType !== 'customer') {
        await strapi.db.query('plugin::users-permissions.user').update({
          where: { id: row.id },
          data: { role: customer.id },
        });
      }

      const refreshed = await loadUniversity(strapi, row.id);
      ctx.body = {
        jwt: ctx.body.jwt,
        user: publicUser(refreshed, refreshed?.university),
      };

      const web = String(process.env.WEB_URL || '').replace(/\/$/, '');
      const wantsRedirect = ctx.query?.redirect !== 'json' && web;
      if (wantsRedirect && ctx.body.jwt) {
        const next = encodeURIComponent(String(ctx.query?.next || '/account'));
        ctx.redirect(`${web}/auth/callback?jwt=${encodeURIComponent(ctx.body.jwt)}&next=${next}`);
      }
    };

    return auth;
  };

  plugin.routes['content-api'].routes.unshift(
    {
      method: 'POST',
      path: '/auth/buyer/register',
      handler: 'auth.buyerRegister',
      config: { prefix: '', auth: false },
    },
    {
      method: 'GET',
      path: '/auth/social-status',
      handler: 'auth.socialStatus',
      config: { prefix: '', auth: false },
    },
    {
      method: 'GET',
      path: '/auth/buyer/me',
      handler: 'auth.buyerProfile',
      config: { prefix: '' },
    },
    {
      method: 'PUT',
      path: '/auth/buyer/profile',
      handler: 'auth.updateBuyerProfile',
      config: { prefix: '' },
    },
  );

  return plugin;
};
