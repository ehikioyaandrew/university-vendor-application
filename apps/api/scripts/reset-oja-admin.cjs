/**
 * One-shot: ensure admin@oja.local exists with password from
 * OJA_ADMIN_PASSWORD (default oja-ops-unlock) and oja_admin role.
 *
 * Usage (from apps/api): node scripts/reset-oja-admin.cjs
 */
async function main() {
  const { createStrapi, compileStrapi } = require('@strapi/strapi');
  const email = 'admin@oja.local';
  const password = process.env.OJA_ADMIN_PASSWORD || 'oja-ops-unlock';

  const appContext = await compileStrapi();
  const app = await createStrapi(appContext).load();

  try {
    let role = await app.db.query('plugin::users-permissions.role').findOne({
      where: { type: 'oja_admin' },
    });
    if (!role) {
      role = await app.db.query('plugin::users-permissions.role').create({
        data: {
          name: 'Oja Admin',
          description: 'Platform super admin',
          type: 'oja_admin',
        },
      });
    }

    const existing = await app.db.query('plugin::users-permissions.user').findOne({
      where: { email },
    });

    if (existing) {
      await app.plugin('users-permissions').service('user').edit(existing.id, {
        password,
        confirmed: true,
        blocked: false,
        role: role.id,
      });
      console.log(`Updated password for ${email}`);
    } else {
      await app.plugin('users-permissions').service('user').add({
        username: 'ojaadmin',
        email,
        password,
        phone: '08030000999',
        displayName: 'Oja Admin',
        confirmed: true,
        provider: 'local',
        role: role.id,
      });
      console.log(`Created ${email}`);
    }
  } finally {
    await app.destroy();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
