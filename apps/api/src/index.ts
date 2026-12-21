import type { Core } from '@strapi/strapi';
import { initRealtime } from './realtime/socket';

const publicActions = [
  'api::university.university.find',
  'api::university.university.findOne',
  'api::shop.shop.find',
  'api::shop.shop.findOne',
  'api::shop.shop.homepage',
  'api::shop.shop.incoming',
  'api::shop.shop.plans',
  'api::product.product.find',
  'api::product.product.findOne',
  'api::review.review.find',
  'api::review.review.findOne',
  'api::category.category.find',
  'api::category.category.findOne',
  'api::homepage-slide.homepage-slide.publicList',
  'api::campus-request.campus-request.submit',
  'api::ai-job.ai-job.askBode',
  // Meta Cloud API callbacks (auth: false on routes; allow list for safety)
  'api::ops.ops.whatsappWebhook',
  'api::ops.ops.whatsappWebhookVerify',
  'api::push-subscription.push-subscription.publicKey',
];

const pushActions = [
  'api::push-subscription.push-subscription.publicKey',
  'api::push-subscription.push-subscription.subscribe',
  'api::push-subscription.push-subscription.unsubscribe',
  'api::push-subscription.push-subscription.test',
];

const customerActions = [
  'api::address.address.create',
  'api::address.address.find',
  'api::address.address.findOne',
  'api::address.address.update',
  'api::address.address.delete',
  'api::order.order.place',
  'api::order.order.history',
  'api::order.order.findOne',
  'api::order.order.cart',
  'api::order.order.cartUpsert',
  'api::order.order.cartRemove',
  'api::order.order.cartClear',
  'api::order.order.checkout',
  'api::order.order.reportIssue',
  'api::order.order.payWithPaystack',
  'api::order.order.verifyPaystack',
  'api::order.order.deliveryJobs',
  'api::order.order.deliveryMine',
  'api::order.order.deliveryWallet',
  'api::order.order.deliveryWithdraw',
  'api::order.order.claimDelivery',
  'api::order.order.confirmDropoff',
  'api::order-message.order-message.listForOrder',
  'api::order-message.order-message.postForOrder',
  'api::review.review.create',
  'api::review.review.find',
  'api::review.review.findOne',
  'api::ai-job.ai-job.submitFeedback',
  'api::ai-job.ai-job.askBode',
  'api::product.product.find',
  'api::product.product.findOne',
  'api::shop.shop.find',
  'api::shop.shop.findOne',
  'api::shop.shop.homepage',
  'api::shop.shop.incoming',
  'api::shop.shop.plans',
  'api::university.university.find',
  'api::university.university.findOne',
  'api::category.category.find',
  'api::category.category.findOne',
  'plugin::upload.content-api.upload',
  'plugin::upload.content-api.find',
  'plugin::upload.content-api.findOne',
];

const sellerActions = [
  'api::shop.shop.create',
  'api::shop.shop.find',
  'api::shop.shop.findOne',
  'api::shop.shop.mine',
  'api::shop.shop.syncPaystack',
  'api::shop.shop.verifyKyc',
  'api::shop.shop.goLive',
  'api::shop.shop.resetSetup',
  'api::shop.shop.notifications',
  'api::shop.shop.plans',
  'api::shop.shop.paySubscription',
  'api::shop.shop.verifySubscription',
  'api::shop.shop.uploadMedia',
  'api::wallet-entry.wallet-entry.mine',
  'api::wallet-entry.wallet-entry.requestWithdraw',
  'api::wallet-entry.wallet-entry.payPlanFromWallet',
  'api::wallet-entry.wallet-entry.setPlanReserve',
  'api::wallet-entry.wallet-entry.releaseHeld',
  'api::order.order.resolveIssue',
  'api::ai-job.ai-job.draftListing',
  'api::ai-job.ai-job.submitFeedback',
  'api::product.product.create',
  'api::product.product.find',
  'api::product.product.findOne',
  'api::product.product.update',
  'api::product.product.delete',
  'api::shop.shop.update',
  'api::order.order.create',
  'api::order.order.find',
  'api::order.order.findOne',
  'api::order.order.update',
  'api::order.order.summary',
  'api::order.order.payWithPaystack',
  'api::order.order.verifyPaystack',
  'api::order.order.handoffToRunner',
  'api::order.order.deliveryJobs',
  'api::order.order.deliveryMine',
  'api::order.order.deliveryWallet',
  'api::order.order.deliveryWithdraw',
  'api::order.order.claimDelivery',
  'api::order.order.confirmDropoff',
  // Sellers can also buy / leave feedback with the same account.
  'api::order.order.place',
  'api::order.order.history',
  'api::order.order.cart',
  'api::order.order.cartUpsert',
  'api::order.order.cartRemove',
  'api::order.order.cartClear',
  'api::order.order.checkout',
  'api::order.order.reportIssue',
  'api::order-message.order-message.listForOrder',
  'api::order-message.order-message.postForOrder',
  'api::order-message.order-message.stallInbox',
  'api::review.review.create',
  'api::review.review.find',
  'api::review.review.findOne',
  'api::university.university.find',
  'api::university.university.findOne',
  'api::category.category.find',
  'api::category.category.findOne',
  'api::ai-job.ai-job.askBode',
  'plugin::upload.content-api.upload',
  'plugin::upload.content-api.find',
  'plugin::upload.content-api.findOne',
];

const ojaAdminActions = [
  'api::ops.ops.overview',
  'api::ops.ops.shopsMoney',
  'api::wallet-entry.wallet-entry.adminPending',
  'api::wallet-entry.wallet-entry.adminSettle',
  'api::order.order.adminIssues',
  'api::order.order.adminRefund',
  'api::order.order.adminResolveIssue',
  'api::ops.ops.setShopStatus',
  'api::ops.ops.setSubscription',
  'api::ops.ops.sendReminder',
  'api::ops.ops.notifications',
  'api::ops.ops.markNotificationsRead',
  'api::ops.ops.testWhatsApp',
  'api::ops.ops.whatsappChats',
  'api::ops.ops.whatsappChat',
  'api::ops.ops.whatsappChatReply',
  'api::ops.ops.broadcastSms',
  'api::ops.ops.settings',
  'api::ops.ops.saveSettings',
  'api::ops.ops.categories',
  'api::ops.ops.saveCategory',
  'api::ops.ops.deleteCategory',
  'api::ops.ops.universities',
  'api::ops.ops.saveUniversity',
  'api::ops.ops.deleteUniversity',
  'api::ops.ops.geocodeCampus',
  'api::ops.ops.campusRequests',
  'api::ops.ops.setCampusRequestStatus',
  'api::ops.ops.homepageSlides',
  'api::ops.ops.saveHomepageSlide',
  'api::ops.ops.deleteHomepageSlide',
  'api::ops.ops.saveShopBank',
  'api::ops.ops.syncShopPaystack',
  'api::ops.ops.feeLedger',
  'api::ops.ops.auditLogs',
  'api::ops.ops.setShopOpen',
  'api::ops.ops.peekShop',
  'api::ops.ops.resetSellerPassword',
  'api::ops.ops.smsTemplates',
  'api::ops.ops.saveSmsTemplate',
  'api::ops.ops.deleteSmsTemplate',
  'api::ops.ops.sendCampaign',
  'api::ai-job.ai-job.crew',
  'api::ai-job.ai-job.jobs',
  'api::ai-job.ai-job.tickets',
  'api::ai-job.ai-job.run',
  'api::ai-job.ai-job.decideTicket',
  'api::shop.shop.find',
  'api::shop.shop.findOne',
  'api::university.university.find',
  'api::category.category.find',
  'plugin::upload.content-api.upload',
  'plugin::upload.content-api.find',
  'plugin::upload.content-api.findOne',
];

const seedSlides = [
  {
    title: 'Campus stalls. One market.',
    subtitle: 'Food, fashion, gadgets and more from student vendors — collect on campus.',
    imageUrl: '/hero/market-fruit.jpg',
    ctaLabel: 'Browse the market',
    ctaHref: '/market',
    sortOrder: 0,
    active: true,
  },
  {
    title: 'Grill smoke & campus heat.',
    subtitle: 'Find the stall with the line — then skip the guesswork.',
    imageUrl: '/hero/street-grill.jpg',
    ctaLabel: 'See stalls',
    ctaHref: '/market',
    sortOrder: 1,
    active: true,
  },
  {
    title: 'Meet at the spot.',
    subtitle: 'Pickup near the gate, hostel, or senate — sellers set the place.',
    imageUrl: '/hero/campus-crowd.jpg',
    ctaLabel: 'Open your stall',
    ctaHref: '/signup',
    sortOrder: 2,
    active: true,
  },
  {
    title: 'Fresh from the aisle.',
    subtitle: 'Drinks, chops, wigs, chargers — whatever your campus is selling today.',
    imageUrl: '/hero/fresh-produce.jpg',
    ctaLabel: 'Shop now',
    ctaHref: '/market',
    sortOrder: 3,
    active: true,
  },
];

async function allow(app: Core.Strapi, roleType: string, actions: string[]) {
  const role = await app.db.query('plugin::users-permissions.role').findOne({
    where: { type: roleType },
  });
  if (!role) return;

  for (const action of actions) {
    const existing = await app.db.query('plugin::users-permissions.permission').findOne({
      where: { action, role: role.id },
    });
    if (!existing) {
      await app.db.query('plugin::users-permissions.permission').create({
        data: { action, role: role.id },
      });
    }
  }
}

export default {
  register() {},

  async bootstrap({ strapi }: { strapi: Core.Strapi }) {
    initRealtime(strapi);

    // Campuses and categories are admin-managed only — no hardcoded seeds.

    const slideCount = await strapi.documents('api::homepage-slide.homepage-slide').findMany({ limit: 1 });
    if (slideCount.length === 0) {
      for (const slide of seedSlides) {
        await strapi.documents('api::homepage-slide.homepage-slide').create({ data: slide });
      }
    }

    const customer = await strapi.db.query('plugin::users-permissions.role').findOne({
      where: { type: 'customer' },
    });
    if (!customer) {
      await strapi.db.query('plugin::users-permissions.role').create({
        data: {
          name: 'Customer',
          description: 'Buyers who order, save a delivery address, and leave a rating',
          type: 'customer',
        },
      });
    }

    let ojaAdmin = await strapi.db.query('plugin::users-permissions.role').findOne({
      where: { type: 'oja_admin' },
    });
    if (!ojaAdmin) {
      ojaAdmin = await strapi.db.query('plugin::users-permissions.role').create({
        data: {
          name: 'Oja Admin',
          description: 'Platform super admin for shops money, suspensions, and subscriptions',
          type: 'oja_admin',
        },
      });
    }

    await allow(strapi, 'public', [
      ...publicActions,
      'api::order.order.paystackWebhook',
    ]);
    await allow(strapi, 'authenticated', [...sellerActions, ...pushActions]);
    await allow(strapi, 'customer', [...customerActions, ...pushActions]);
    await allow(strapi, 'oja_admin', [...ojaAdminActions, ...pushActions]);

    // Social login (Google / Facebook) — enabled only when secrets exist.
    try {
      const web = String(process.env.WEB_URL || '').replace(/\/$/, '');
      const api = String(process.env.PUBLIC_URL || '').replace(/\/$/, '');
      const googleOn = !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
      const facebookOn = !!(process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET);
      if (api && (googleOn || facebookOn)) {
        const grant = (await strapi
          .store({ type: 'plugin', name: 'users-permissions', key: 'grant' })
          .get()) as Record<string, unknown> | null;
        const next = {
          ...(grant || {}),
          google: {
            enabled: googleOn,
            icon: 'google',
            key: process.env.GOOGLE_CLIENT_ID || '',
            secret: process.env.GOOGLE_CLIENT_SECRET || '',
            callback: `${api}/api/connect/google/callback`,
            scope: ['email', 'profile'],
            redirectUri: web ? `${web}/auth/callback` : undefined,
          },
          facebook: {
            enabled: facebookOn,
            icon: 'facebook',
            key: process.env.FACEBOOK_APP_ID || '',
            secret: process.env.FACEBOOK_APP_SECRET || '',
            callback: `${api}/api/connect/facebook/callback`,
            scope: ['email'],
            redirectUri: web ? `${web}/auth/callback` : undefined,
          },
        };
        await strapi.store({ type: 'plugin', name: 'users-permissions', key: 'grant' }).set({ value: next });
        strapi.log.info(
          `Social auth: google=${googleOn ? 'on' : 'off'} facebook=${facebookOn ? 'on' : 'off'}`,
        );
      }
    } catch (err) {
      strapi.log.warn(`Social auth grant bootstrap skipped: ${(err as Error)?.message || err}`);
    }

    // Backfill shops created before status existed so the market can list them.
    const legacyShops = await strapi.documents('api::shop.shop').findMany({
      filters: { status: { $null: true } },
      limit: 500,
    });
    for (const shop of legacyShops) {
      await strapi.documents('api::shop.shop').update({
        documentId: shop.documentId,
        data: { status: 'live' },
      });
    }
    if (legacyShops.length) {
      strapi.log.info(`Backfilled status=live on ${legacyShops.length} shop(s) with null status`);
    }

    // /ops (Angular) uses users-permissions admin@oja.local — NOT Strapi panel /admin.
    const adminEmail = 'admin@oja.local';
    const adminPassword = process.env.OJA_ADMIN_PASSWORD || 'OjaRoom2026';
    if (!process.env.OJA_ADMIN_PASSWORD && process.env.NODE_ENV === 'production') {
      strapi.log.warn(
        'OJA_ADMIN_PASSWORD is not set — /ops admin is using the default password. Set it on this server and restart.',
      );
    }
    const existingAdmin = await strapi.db.query('plugin::users-permissions.user').findOne({
      where: { email: adminEmail },
      populate: ['role'],
    });
    if (!existingAdmin && ojaAdmin) {
      await strapi.plugin('users-permissions').service('user').add({
        username: 'ojaadmin',
        email: adminEmail,
        password: adminPassword,
        phone: '08030000999',
        displayName: 'Oja Admin',
        confirmed: true,
        provider: 'local',
        role: ojaAdmin.id,
      });
      strapi.log.info('Seeded Oja admin login admin@oja.local (set OJA_ADMIN_PASSWORD to change it)');
    } else if (existingAdmin) {
      const patch: Record<string, unknown> = {
        password: adminPassword,
        confirmed: true,
        blocked: false,
      };
      if (ojaAdmin && existingAdmin.role?.id !== ojaAdmin.id) patch.role = ojaAdmin.id;
      await strapi.plugin('users-permissions').service('user').edit(existingAdmin.id, patch);
      strapi.log.info(
        `Synced ops admin admin@oja.local password (${process.env.OJA_ADMIN_PASSWORD ? 'from OJA_ADMIN_PASSWORD' : 'default OjaRoom2026'})`,
      );
    }
  },
};
