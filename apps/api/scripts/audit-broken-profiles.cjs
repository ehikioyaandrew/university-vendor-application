/**
 * Audit (and optionally nudge) broken student / seller contact rows.
 *
 * A script cannot invent the correct email. It lists broken rows and, with
 * --apply, marks incomplete student profiles so onboarding asks them to fix
 * email / photo / campus.
 *
 * Usage (from apps/api, with DB env loaded):
 *   node scripts/audit-broken-profiles.cjs
 *   node scripts/audit-broken-profiles.cjs --apply
 *   node scripts/with-env.js .env.staging "node scripts/audit-broken-profiles.cjs"
 */
const apply = process.argv.includes('--apply');

function isRealEmail(value) {
  const email = String(value || '')
    .trim()
    .toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return false;
  return !(
    email.endsWith('@oja.local') ||
    email.endsWith('@buyers.oja.local') ||
    email.endsWith('@sellers.oja.local')
  );
}

function csvEscape(value) {
  const text = String(value ?? '');
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

async function main() {
  const { createStrapi, compileStrapi } = require('@strapi/strapi');
  const appContext = await compileStrapi();
  const app = await createStrapi(appContext).load();

  try {
    const customer = await app.db.query('plugin::users-permissions.role').findOne({
      where: { type: 'customer' },
    });

    const buyers = customer
      ? await app.db.query('plugin::users-permissions.user').findMany({
          where: { role: { id: customer.id } },
          populate: ['avatar', 'university'],
          limit: 10000,
        })
      : [];

    const sellers = await app.db.query('plugin::users-permissions.user').findMany({
      where: {
        $or: [
          { email: { $endsWith: '@sellers.oja.local' } },
          { username: { $startsWith: 'oja' } },
        ],
      },
      limit: 10000,
    });

    const shops = await app.documents('api::shop.shop').findMany({
      limit: 5000,
      populate: { owner: true },
    });

    const brokenBuyers = [];
    let buyersNudged = 0;

    for (const row of buyers) {
      const email = String(row.email || '').trim();
      const reasons = [];
      if (!isRealEmail(email)) reasons.push('bad_or_missing_email');
      if (!row.avatar) reasons.push('missing_photo');
      if (!row.university) reasons.push('missing_campus');
      if (!row.displayName || String(row.displayName).trim().length < 2) reasons.push('missing_name');
      if (!row.phone || String(row.phone).replace(/\D/g, '').length < 10) reasons.push('missing_phone');
      if (!reasons.length) continue;

      brokenBuyers.push({
        id: row.id,
        email,
        phone: row.phone || '',
        displayName: row.displayName || '',
        profileComplete: !!row.profileComplete,
        reasons: reasons.join('|'),
      });

      if (apply && row.profileComplete) {
        await app.db.query('plugin::users-permissions.user').update({
          where: { id: row.id },
          data: { profileComplete: false },
        });
        buyersNudged += 1;
      }
    }

    const brokenSellers = [];
    for (const row of sellers) {
      if (isRealEmail(row.contactEmail)) continue;
      if (String(row.email || '').includes('admin@oja.local')) continue;
      brokenSellers.push({
        id: row.id,
        email: row.email || '',
        contactEmail: row.contactEmail || '',
        phone: row.phone || '',
        displayName: row.displayName || '',
        reason: 'missing_contact_email',
      });
    }

    const brokenShops = [];
    for (const shop of shops) {
      if (String(shop.name || '').trim().length >= 2) continue;
      brokenShops.push({
        documentId: shop.documentId,
        name: shop.name || '',
        ownerId: shop.owner?.id || '',
        ownerPhone: shop.owner?.phone || '',
        reason: 'missing_store_name',
      });
    }

    console.log(`mode=${apply ? 'apply' : 'dry-run'}`);
    console.log(
      `buyers_broken=${brokenBuyers.length} buyers_nudged=${buyersNudged} sellers_missing_contact=${brokenSellers.length} shops_missing_name=${brokenShops.length}`,
    );
    console.log('');
    console.log('buyer_id,email,phone,displayName,profileComplete,reasons');
    for (const row of brokenBuyers) {
      console.log(
        [row.id, row.email, row.phone, row.displayName, row.profileComplete, row.reasons]
          .map(csvEscape)
          .join(','),
      );
    }
    console.log('');
    console.log('seller_id,email,contactEmail,phone,displayName,reason');
    for (const row of brokenSellers) {
      console.log(
        [row.id, row.email, row.contactEmail, row.phone, row.displayName, row.reason]
          .map(csvEscape)
          .join(','),
      );
    }
    console.log('');
    console.log('shop_documentId,name,ownerId,ownerPhone,reason');
    for (const row of brokenShops) {
      console.log(
        [row.documentId, row.name, row.ownerId, row.ownerPhone, row.reason].map(csvEscape).join(','),
      );
    }

    if (!apply) {
      console.log('');
      console.log('Dry-run only. Re-run with --apply to set profileComplete=false on broken buyers.');
      console.log('Wrong emails still need a real address from the person — the app will ask on next login.');
    }
  } finally {
    await app.destroy();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
