import { factories } from '@strapi/strapi';
import {
  autoHomepageIfStale,
  autoPendingStallJob,
  markPendingStallCashPaid,
  resolveHomepageShelf,
} from '../../../ai/auto';
import { emitShelfPulse, emitSitePulse } from '../../../realtime/socket';
import {
  createPaystackSubaccount,
  ensureShopSettlementAccount,
  initiatePaystackPayment,
  verifyPaystackPayment,
} from '../../ops/paystack';
import { markShopLive } from '../approve';
import { ensureShopMediaFolder, shopMediaPath } from '../media-folder';
import { SETUP_MS, opensAtFrom, shopIsOpen } from '../open';
import {
  activateShopSubscription,
  amountForPlan,
  endsAtForPlan,
  normalizePaidPlan,
  planPrices,
  shopNeedsSubscriptionPay,
} from '../subscription';

async function ownedShop(strapi: any, user: { id: number }, documentId?: string) {
  const shops = await strapi.documents('api::shop.shop').findMany({
    filters: { owner: { id: user.id } },
  });
  const shop = shops[0];
  if (!shop) return null;
  if (documentId && shop.documentId !== documentId) return null;
  return shop;
}

function publicStallTeaser(shop: Record<string, any>) {
  return {
    documentId: shop.documentId,
    name: shop.name,
    spot: shop.spot,
    opensAt: shop.opensAt ?? null,
    createdAt: shop.createdAt ?? null,
    status: shop.status ?? 'pending',
    cover: shop.cover ?? null,
    university: shop.university
      ? {
          documentId: shop.university.documentId,
          name: shop.university.name,
          slug: shop.university.slug,
          location: shop.university.location ?? null,
          countryCode: shop.university.countryCode ?? 'NG',
          currency: shop.university.currency ?? 'NGN',
          timezone: shop.university.timezone ?? 'Africa/Lagos',
          latitude: shop.university.latitude ?? null,
          longitude: shop.university.longitude ?? null,
        }
      : null,
  };
}

export default factories.createCoreController('api::shop.shop', ({ strapi }) => ({
  async find(ctx) {
    const current = ctx.query?.filters ?? {};
    ctx.query = {
      ...ctx.query,
      filters: {
        $and: [
          current,
          {
            $or: [{ status: { $eq: 'live' } }, { status: { $null: true } }],
          },
        ],
      },
    };
    return super.find(ctx);
  },

  /** Public landing shelf: Ada curates up to 4 live stalls + student reviews. */
  async homepage(ctx) {
    const shelf = await resolveHomepageShelf(strapi);
    ctx.body = { data: shelf };
  },

  /** Public teaser list: pending stalls students can anticipate on campus. */
  async incoming(ctx) {
    const universityId = String(ctx.query?.universityId || ctx.query?.campus || '').trim();
    const filters: Record<string, unknown> = { status: { $eq: 'pending' } };
    if (universityId) {
      filters.university = { documentId: { $eq: universityId } };
    }
    const shops = await strapi.documents('api::shop.shop').findMany({
      filters,
      sort: { createdAt: 'desc' },
      limit: 24,
      populate: { cover: true, university: true },
    });
    ctx.body = { data: (shops ?? []).map(publicStallTeaser) };
  },

  async findOne(ctx) {
    const shop = await strapi.documents('api::shop.shop').findOne({
      documentId: ctx.params.id,
      populate: {
        cover: true,
        university: true,
        products: { populate: { image: true, gallery: true, category: true } },
      },
    });
    // Legacy null status counts as live; pending/suspended stay private.
    if (!shop || (shop.status && shop.status !== 'live')) return ctx.notFound('Shop not found');
    ctx.body = { data: shop };
  },

  async create(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized('Log in before opening a shop');

    const existing = await strapi.documents('api::shop.shop').findMany({
      filters: { owner: { id: user.id } },
    });
    if (existing.length > 0) {
      return ctx.badRequest('You already have a shop');
    }

    const body = ctx.request.body?.data ?? {};
    const plan = normalizePaidPlan(body.subscriptionPlan);
    const shop = await strapi.documents('api::shop.shop').create({
      data: {
        name: body.name,
        spot: body.spot,
        university: body.university,
        owner: user.documentId,
        opensAt: opensAtFrom(),
        status: 'pending',
        // First semester is free. Renewal uses the plan chosen at signup.
        subscriptionPlan: plan,
        subscriptionStatus: 'active',
        subscriptionEndsAt: endsAtForPlan('semester'),
        firstTermFree: true,
        ...(body.cover ? { cover: body.cover } : {}),
      },
    });
    await autoPendingStallJob(strapi, {
      shopId: shop.documentId,
      shopName: shop.name || body.name || 'New stall',
    });
    void ensureShopMediaFolder(strapi, shop).catch((err: unknown) => {
      strapi.log.warn(`Shop media folder create failed: ${String((err as Error)?.message || err)}`);
    });
    const prices = await planPrices(strapi);
    ctx.body = {
      data: shop,
      meta: {
        needsSubscriptionPay: false,
        firstTermFree: true,
        plan,
        amountNaira: plan === 'yearly' ? prices.yearlyNaira : prices.semesterNaira,
      },
    };
  },

  async update(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user, ctx.params.id);
    if (!shop) return ctx.forbidden();

    const body = ctx.request.body?.data ?? {};
    const coverChanged = body.cover != null;
    const bankChanged =
      typeof body.bankCode === 'string' ||
      typeof body.accountNumber === 'string' ||
      typeof body.bankName === 'string' ||
      typeof body.accountName === 'string';
    const bankFieldsChanged =
      bankChanged &&
      ((typeof body.bankCode === 'string' && body.bankCode.trim() !== String(shop.bankCode || '')) ||
        (typeof body.accountNumber === 'string' &&
          body.accountNumber.trim() !== String(shop.accountNumber || '')) ||
        (typeof body.accountName === 'string' &&
          body.accountName.trim() !== String(shop.accountName || '')) ||
        (typeof body.bankName === 'string' && body.bankName.trim() !== String(shop.bankName || '')));

    const updated = await strapi.documents('api::shop.shop').update({
      documentId: shop.documentId,
      data: {
        ...(typeof body.name === 'string' && body.name.trim() ? { name: body.name.trim() } : {}),
        ...(typeof body.spot === 'string' && body.spot.trim() ? { spot: body.spot.trim() } : {}),
        ...(body.cover ? { cover: body.cover } : {}),
        ...(typeof body.bankName === 'string' ? { bankName: body.bankName.trim() } : {}),
        ...(typeof body.bankCode === 'string' ? { bankCode: body.bankCode.trim() } : {}),
        ...(typeof body.accountName === 'string' ? { accountName: body.accountName.trim() } : {}),
        ...(typeof body.accountNumber === 'string' ? { accountNumber: body.accountNumber.trim() } : {}),
        // New bank details invalidate prior KYC — vendor verifies once per account.
        ...(bankFieldsChanged
          ? {
              kycStatus: 'none' as const,
              kycVerifiedAt: undefined,
              kycBvnLast4: '',
              kycAccountMatched: false,
              kycProvider: '',
            }
          : {}),
      },
      populate: { cover: true, university: true, products: { populate: { image: true, gallery: true, category: true } } },
    });
    if (coverChanged) {
      // Let the market + Ada react: shelf refresh now, hero captions after curate.
      emitShelfPulse({ shopId: shop.documentId, reason: 'shop:cover' });
      emitSitePulse('shop:cover');
      void autoHomepageIfStale(strapi, true).catch((err: unknown) => {
        strapi.log.warn(`Ada homepage after cover failed: ${String((err as Error)?.message || err)}`);
      });
    }
    // Keep Media Library folder label in sync with stall name.
    if (updated?.documentId) {
      void ensureShopMediaFolder(strapi, {
        documentId: updated.documentId,
        name: updated.name,
      }).catch((err: unknown) => {
        strapi.log.warn(`Shop media folder sync failed: ${String((err as Error)?.message || err)}`);
      });
    }
    if (bankChanged && updated?.accountNumber && updated?.bankCode && updated?.kycStatus === 'verified') {
      try {
        await ensureShopSettlementAccount(strapi, updated, { refreshBank: !!shop.paystackSubaccountCode });
        const synced = await strapi.documents('api::shop.shop').findOne({
          documentId: updated.documentId,
          populate: { cover: true, university: true, products: { populate: { image: true, gallery: true, category: true } } },
        });
        ctx.body = { data: synced || updated };
        return;
      } catch (err: unknown) {
        strapi.log.warn(`Paystack settlement account sync failed: ${String((err as Error)?.message || err)}`);
      }
    }
    ctx.body = { data: updated };
  },

  /** One-time BVN ↔ bank match via Paystack. Re-run only if bank details change. */
  async verifyKyc(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.notFound('Open a stall first');
    if (!shop.accountNumber || !shop.bankCode) {
      return ctx.badRequest('Save bank code and account number first');
    }
    if (shop.kycStatus === 'verified') {
      const existing = await strapi.documents('api::shop.shop').findOne({
        documentId: shop.documentId,
        populate: { cover: true, university: true, products: { populate: { image: true, gallery: true, category: true } } },
      });
      ctx.body = { data: existing, meta: { alreadyVerified: true } };
      return;
    }

    const body = ctx.request.body?.data ?? ctx.request.body ?? {};
    const bvn = String(body.bvn || '').replace(/\D/g, '');
    if (!/^\d{11}$/.test(bvn)) return ctx.badRequest('Enter a valid 11-digit BVN');

    try {
      const { matchPaystackBvn, resolvePaystackAccount } = await import('../../ops/paystack');
      // Free account resolve helps catch typos before the paid BVN call.
      try {
        const resolved = await resolvePaystackAccount(strapi, {
          accountNumber: shop.accountNumber,
          bankCode: shop.bankCode,
        });
        if (resolved.accountName && shop.accountName) {
          const a = resolved.accountName.replace(/\s+/g, ' ').trim().toLowerCase();
          const b = String(shop.accountName).replace(/\s+/g, ' ').trim().toLowerCase();
          if (a && b && a !== b && !a.includes(b.split(' ')[0]) && !b.includes(a.split(' ')[0])) {
            strapi.log.warn(
              `KYC account name mismatch for shop ${shop.documentId}: saved="${shop.accountName}" resolved="${resolved.accountName}"`,
            );
          }
        }
      } catch (resolveErr: unknown) {
        strapi.log.warn(`Account resolve before KYC: ${String((resolveErr as Error)?.message || resolveErr)}`);
      }

      const nameParts = String(shop.accountName || user.displayName || user.username || '')
        .trim()
        .split(/\s+/);
      const result = await matchPaystackBvn(strapi, {
        bvn,
        accountNumber: shop.accountNumber,
        bankCode: shop.bankCode,
        firstName: nameParts[0],
        lastName: nameParts.length > 1 ? nameParts[nameParts.length - 1] : undefined,
      });

      if (!result.matched) {
        await strapi.documents('api::shop.shop').update({
          documentId: shop.documentId,
          data: {
            kycStatus: 'failed',
            kycAccountMatched: !!result.accountMatched,
            kycProvider: 'paystack',
            kycBvnLast4: result.bvnLast4,
          },
        });
        return ctx.badRequest(
          result.blacklisted
            ? 'This BVN cannot be verified. Contact Oja support.'
            : 'BVN did not match this bank account. Check the details and try again.',
        );
      }

      const updated = await strapi.documents('api::shop.shop').update({
        documentId: shop.documentId,
        data: {
          kycStatus: 'verified',
          kycVerifiedAt: new Date().toISOString(),
          kycAccountMatched: true,
          kycProvider: 'paystack',
          kycBvnLast4: result.bvnLast4,
        },
        populate: { cover: true, university: true, products: { populate: { image: true, gallery: true, category: true } } },
      });

      try {
        await ensureShopSettlementAccount(strapi, updated || shop, {
          refreshBank: !!(updated || shop).paystackSubaccountCode,
          skipKycCheck: true,
        });
      } catch (settleErr: unknown) {
        strapi.log.warn(`Settlement after KYC failed: ${String((settleErr as Error)?.message || settleErr)}`);
      }

      const fresh = await strapi.documents('api::shop.shop').findOne({
        documentId: shop.documentId,
        populate: { cover: true, university: true, products: { populate: { image: true, gallery: true, category: true } } },
      });
      ctx.body = { data: fresh || updated, meta: { verified: true } };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'Could not verify KYC with Paystack');
    }
  },

  /** Upload into this stall's Media Library folder (Home → Stalls → {shop}). */
  async uploadMedia(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.notFound('Open a stall first');

    const filesInput = ctx.request.files?.files;
    const empty =
      filesInput == null ||
      (Array.isArray(filesInput) ? filesInput.length === 0 : Number(filesInput.size || 0) === 0);
    if (empty) return ctx.badRequest('Files are empty');

    const folder = await ensureShopMediaFolder(strapi, shop);
    const list = Array.isArray(filesInput) ? filesInput : [filesInput];
    const fileInfo =
      list.length > 1
        ? list.map(() => ({
            folder: folder.id,
            alternativeText: String(shop.name || 'Stall photo'),
            caption: String(shop.name || ''),
          }))
        : {
            folder: folder.id,
            alternativeText: String(shop.name || 'Stall photo'),
            caption: String(shop.name || ''),
          };

    const uploaded = await strapi.plugin('upload').service('upload').upload({
      data: {
        fileInfo,
        path: shopMediaPath(shop),
      },
      files: list.length === 1 ? list[0] : list,
    });

    ctx.status = 201;
    ctx.body = uploaded;
  },

  async syncPaystack(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.notFound('Open a stall first');
    if (!shop.accountNumber || !shop.bankCode) {
      return ctx.badRequest('Save bank code and account number first');
    }
    const { getOps } = await import('../../ops/settings');
    const ops = await getOps(strapi);
    if (ops?.vendorKycRequired !== false && shop.kycStatus !== 'verified') {
      return ctx.badRequest('Verify your BVN (KYC) before linking Paystack settlement');
    }
    if (shop.paystackSubaccountCode) {
      const existing = await strapi.documents('api::shop.shop').findOne({
        documentId: shop.documentId,
        populate: { cover: true, university: true, products: { populate: { image: true, gallery: true, category: true } } },
      });
      ctx.body = { data: existing };
      return;
    }
    try {
      const code = await createPaystackSubaccount(strapi, {
        businessName: shop.name || shop.accountName || 'Oja stall',
        accountNumber: shop.accountNumber,
        bankCode: shop.bankCode,
        percentageCharge: 0,
      });
      if (!code) return ctx.badRequest('Paystack did not return a subaccount code');
      const updated = await strapi.documents('api::shop.shop').update({
        documentId: shop.documentId,
        data: { paystackSubaccountCode: code },
        populate: { cover: true, university: true, products: { populate: { image: true, gallery: true, category: true } } },
      });
      ctx.body = { data: updated };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'Could not create Paystack subaccount');
    }
  },

  async mine(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shops = await strapi.documents('api::shop.shop').findMany({
      filters: { owner: { id: user.id } },
      populate: { cover: true, university: true, products: { populate: { image: true, gallery: true, category: true } } },
    });
    let shop = shops[0] ?? null;
    if (
      shop &&
      shop.subscriptionStatus === 'active' &&
      shop.subscriptionEndsAt &&
      new Date(shop.subscriptionEndsAt).getTime() < Date.now()
    ) {
      const expired = await strapi.documents('api::shop.shop').update({
        documentId: shop.documentId,
        data: { subscriptionStatus: 'expired' },
        populate: { cover: true, university: true, products: { populate: { image: true, gallery: true, category: true } } },
      });
      if (expired) shop = expired;
    }
    ctx.body = { data: shop };
  },

  async goLive(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.notFound('Open a stall first');
    if (shopIsOpen(shop)) {
      const existing = await strapi.documents('api::shop.shop').findOne({
        documentId: shop.documentId,
        populate: { cover: true, university: true, products: { populate: { image: true, gallery: true, category: true } } },
      });
      const detail =
        existing?.status === 'live'
          ? 'Setup window already ended — stall is open on the market.'
          : 'Setup window already ended — still waiting for Oja approval before the market listing.';
      ctx.body = { data: existing, meta: { detail } };
      return;
    }
    const updated = await strapi.documents('api::shop.shop').update({
      documentId: shop.documentId,
      data: { opensAt: new Date().toISOString() },
      populate: { cover: true, university: true, products: { populate: { image: true, gallery: true, category: true } } },
    });
    if (!updated) return ctx.badRequest('Could not end setup early');
    const detail =
      updated.status === 'live'
        ? 'Setup ended early — stall can appear on the market now.'
        : 'Setup ended early. Oja still needs to Approve live before buyers see you on the market.';
    ctx.body = { data: updated, meta: { detail } };
  },

  async resetSetup(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.notFound('Open a stall first');
    const updated = await strapi.documents('api::shop.shop').update({
      documentId: shop.documentId,
      data: { opensAt: new Date(Date.now() + SETUP_MS).toISOString() },
      populate: { cover: true, university: true, products: { populate: { image: true, gallery: true, category: true } } },
    });
    ctx.body = { data: updated, meta: { detail: 'Reset to 24h setup window' } };
  },

  async notifications(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.notFound('Open a stall first');
    const rows = await strapi.documents('api::notification.notification').findMany({
      filters: { shop: { documentId: shop.documentId } },
      sort: { createdAt: 'desc' },
      limit: 50,
    });
    const unread = rows.filter((row) => !row.readAt).length;
    ctx.body = { data: rows, meta: { unread } };
  },

  async markNotificationsRead(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.notFound('Open a stall first');
    const id = String(ctx.request.body?.data?.id || '').trim();
    const filters: Record<string, unknown> = {
      shop: { documentId: shop.documentId },
    };
    if (id) filters.documentId = id;
    const rows = await strapi.documents('api::notification.notification').findMany({
      filters,
      limit: id ? 1 : 100,
    });
    const unread = rows.filter((row) => !row.readAt);
    const readAt = new Date().toISOString();
    for (const row of unread) {
      await strapi.documents('api::notification.notification').update({
        documentId: row.documentId,
        data: { readAt },
      });
    }
    ctx.body = { data: { marked: unread.length } };
  },

  async plans(ctx) {
    const prices = await planPrices(strapi);
    ctx.body = {
      data: {
        currency: prices.currency,
        plans: [
          {
            id: 'semester',
            label: 'Per semester',
            amountNaira: prices.semesterNaira,
            blurb: '₦5,000 clear per semester — keeps your stall live for the term.',
          },
          {
            id: 'yearly',
            label: 'Full year',
            amountNaira: prices.yearlyNaira,
            blurb: 'Two semesters in one go — a little less than paying twice.',
          },
        ],
      },
    };
  },

  async paySubscription(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.notFound('Open a stall first');
    if (shop.subscriptionStatus === 'waived') {
      return ctx.badRequest('This stall is on a waived plan — no payment needed');
    }

    const body = ctx.request.body?.data ?? {};
    const plan = normalizePaidPlan(body.plan || shop.subscriptionPlan);
    // Online plan pay is Paystack only ("squad" from old cached clients maps to it).
    const method = String(body.method || 'paystack').toLowerCase() === 'cash' ? 'cash' : 'paystack';
    const amountNaira = await amountForPlan(strapi, plan);
    if (amountNaira < 100) return ctx.badRequest('Stall plan price is not set yet');

    // Cash activates the plan but keeps status=pending until Oja approves.
    if (method === 'cash') {
      const ref = `OJACASH${shop.documentId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12)}${Date.now().toString().slice(-6)}`;
      const updated = await activateShopSubscription(strapi, shop, plan, ref);
      if (!updated) return ctx.badRequest('Could not activate cash plan');
      await markPendingStallCashPaid(strapi, {
        shopId: updated.documentId,
        shopName: updated.name || shop.name || 'Stall',
      });
      ctx.body = {
        data: updated,
        meta: {
          method: 'cash',
          transactionRef: ref,
          amountNaira,
          plan,
          needsSubscriptionPay: shopNeedsSubscriptionPay(updated),
          awaitingOjaApproval: updated.status !== 'live',
        },
      };
      return;
    }

    const email = String(body.email || user.contactEmail || user.email || '').trim().toLowerCase();
    if (!email || email.endsWith('@oja.local') || email.endsWith('@buyers.oja.local') || email.endsWith('@sellers.oja.local')) {
      return ctx.badRequest('Enter a real email for the Paystack receipt');
    }

    // Keep contact email on the seller so forgot-password can mail a code.
    if (!user.contactEmail || String(user.contactEmail).toLowerCase() !== email) {
      try {
        await strapi.db.query('plugin::users-permissions.user').update({
          where: { id: user.id },
          data: { contactEmail: email },
        });
      } catch (error: any) {
        strapi.log.warn(`Could not save seller contactEmail: ${error?.message || error}`);
      }
    }

    const callbackUrl = String(body.callbackUrl || '').trim() || undefined;
    const ref = `OJASUB${shop.documentId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)}${Date.now().toString().slice(-6)}`;
    try {
      const started = await initiatePaystackPayment(strapi, {
        email,
        amountNaira,
        transactionRef: ref,
        callbackUrl,
        metadata: {
          kind: 'shop_subscription',
          shopId: shop.documentId,
          plan,
          stall: shop.name || user.username || 'Oja seller',
        },
      });
      const checkoutUrl = started.checkoutUrl || '';
      const updated = await strapi.documents('api::shop.shop').update({
        documentId: shop.documentId,
        data: {
          subscriptionPlan: plan,
          subscriptionPayRef: ref,
        },
        populate: { cover: true, university: true, products: { populate: { image: true, gallery: true, category: true } } },
      });
      if (!updated) return ctx.badRequest('Could not start stall subscription payment');
      ctx.body = {
        data: updated,
        meta: {
          method: 'paystack',
          checkoutUrl,
          transactionRef: ref,
          publicKey: started.publicKey,
          amountNaira,
          plan,
          needsSubscriptionPay: shopNeedsSubscriptionPay(updated),
        },
      };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'Could not start stall subscription payment');
    }
  },

  async verifySubscription(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.notFound('Open a stall first');
    const body = ctx.request.body?.data ?? {};
    // subscriptionSquadRef is the legacy column for refs written before Paystack-only.
    const ref = String(
      body.transactionRef || shop.subscriptionPayRef || shop.subscriptionSquadRef || '',
    ).trim();
    if (!ref) return ctx.badRequest('Missing Paystack transaction reference');
    const plan = normalizePaidPlan(body.plan || shop.subscriptionPlan);
    try {
      const verified = await verifyPaystackPayment(strapi, ref);
      const status = String(verified?.status || '').toLowerCase();
      if (status !== 'success') {
        return ctx.badRequest(`Paystack status is ${verified?.status || 'unknown'}`);
      }
      const activated = await activateShopSubscription(strapi, shop, plan, ref);
      if (!activated) return ctx.badRequest('Could not activate subscription');
      // Verified Paystack payment is trusted — auto-approve onto the market.
      const updated =
        activated.status === 'live' ? activated : await markShopLive(strapi, activated, 'paystack');
      ctx.body = {
        data: updated,
        meta: { verified, plan, method: 'paystack', autoApproved: true },
      };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'Could not verify subscription payment');
    }
  },
}));
