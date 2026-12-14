import { factories } from '@strapi/strapi';
import type { Core } from '@strapi/strapi';
import { buildBook, type SalesRange } from '../../order/book';
import { markShopLive } from '../../shop/approve';
import { SETUP_MS, shopIsOpen } from '../../shop/open';
import { emitAdminPulse, emitHeroPulse, emitSitePulse } from '../../../realtime/socket';
import { writeAudit } from '../audit';
import { ensureOps, publicSettings } from '../settings';
import { createSmsTemplate, sendInstantSms } from '../sms';
import {
  createPaystackSubaccount,
  estimatePaystackFee,
  PAYSTACK_FEE_CAP_NAIRA,
  PAYSTACK_FEE_PERCENT,
} from '../paystack';

/** Historical Squad rows only — rough gateway cost to show Oja's net on old sales. */
function legacySquadGatewayCost(chargedNaira: number) {
  return Math.min(1500, Math.round(Math.max(0, Number(chargedNaira) || 0) * 0.012));
}
import {
  sendWhatsAppTemplate,
  sendWhatsAppText,
  verifyWhatsAppWebhook,
  waMeLink,
} from '../whatsapp';
import { handleWhatsAppInbound } from '../../../ai/bode-whatsapp';
import { logAiJob } from '../../../ai/auto';
import { buildMessages, buildThreads, loadWhatsAppJobs } from '../whatsapp-chats';

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function singleMediaInput(value: unknown) {
  if (value == null || value === '') return undefined;
  return Array.isArray(value) ? value.slice(0, 1) : [value];
}

async function requireOjaAdmin(strapi: Core.Strapi, ctx: { state: { user?: { id: number } }; unauthorized: Function; forbidden: Function }) {
  const user = ctx.state.user;
  if (!user) {
    ctx.unauthorized('Log in as an Oja admin');
    return null;
  }
  const full = await strapi.db.query('plugin::users-permissions.user').findOne({
    where: { id: user.id },
    populate: ['role'],
  });
  if (full?.role?.type !== 'oja_admin') {
    ctx.forbidden('Oja admin only');
    return null;
  }
  return full;
}

function asRange(raw: unknown): SalesRange {
  if (raw === 'week' || raw === 'month') return raw;
  return 'day';
}

function shelfState(shop: {
  status?: string | null;
  opensAt?: string | Date | null;
  subscriptionStatus?: string | null;
}) {
  if (shop.status === 'suspended') return 'suspended';
  if (shop.status === 'pending') return 'pending';
  if (shop.subscriptionStatus === 'expired') return 'expired';
  if (!shopIsOpen(shop)) return 'opening';
  return 'live';
}

export default factories.createCoreController('api::ops.ops', ({ strapi }) => ({
  async overview(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const range = asRange(ctx.query?.range);
    const shops = await strapi.documents('api::shop.shop').findMany({
      populate: { university: true, owner: true },
      limit: 500,
    });
    const orders = await strapi.documents('api::order.order').findMany({
      populate: { product: true, shop: true },
      limit: 2000,
    });
    const book = buildBook(orders as any, range);
    const live = shops.filter((shop) => shelfState(shop) === 'live').length;
    const opening = shops.filter((shop) => shelfState(shop) === 'opening').length;
    const pending = shops.filter((shop) => shelfState(shop) === 'pending').length;
    const suspended = shops.filter((shop) => shelfState(shop) === 'suspended').length;
    const expiring = shops.filter((shop) => {
      if (!shop.subscriptionEndsAt || shop.subscriptionStatus === 'waived') return false;
      const end = new Date(shop.subscriptionEndsAt).getTime();
      const days = (end - Date.now()) / 86_400_000;
      return days >= 0 && days <= 7;
    }).length;

    ctx.body = {
      data: {
        range: book.range,
        label: book.label,
        span: book.span,
        shops: shops.length,
        live,
        opening,
        pending,
        suspended,
        expiring,
        made: book.made,
        cash: book.cash,
        transfer: book.transfer,
        unmarked: book.unmarked,
        owing: book.owing,
        salesCount: book.salesCount,
      },
    };
  },

  async shopsMoney(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const range = asRange(ctx.query?.range);
    const shops = await strapi.documents('api::shop.shop').findMany({
      populate: { university: true, owner: true },
      limit: 500,
    });
    const rows = [];
    for (const shop of shops) {
      const orders = await strapi.documents('api::order.order').findMany({
        filters: { shop: { documentId: shop.documentId } },
        populate: { product: true },
        limit: 1000,
      });
      const book = buildBook(orders as any, range);
      const last = book.sales[0]?.at ?? null;
      rows.push({
        documentId: shop.documentId,
        name: shop.name,
        spot: shop.spot,
        campus: shop.university?.name ?? '',
        ownerPhone: (shop.owner as { phone?: string } | undefined)?.phone ?? '',
        ownerName: (shop.owner as { displayName?: string; username?: string } | undefined)?.displayName
          || (shop.owner as { username?: string } | undefined)?.username
          || '',
        status: shop.status ?? 'live',
        shelf: shelfState(shop),
        createdAt: shop.createdAt ?? null,
        opensAt: shop.opensAt ?? null,
        subscriptionPlan: shop.subscriptionPlan ?? 'free',
        subscriptionStatus: shop.subscriptionStatus ?? 'waived',
        subscriptionEndsAt: shop.subscriptionEndsAt ?? null,
        made: book.made,
        cash: book.cash,
        transfer: book.transfer,
        unmarked: book.unmarked,
        owing: book.owing,
        salesCount: book.salesCount,
        lastSaleAt: last,
        bankName: shop.bankName ?? '',
        accountNumber: shop.accountNumber ?? '',
        paystackSubaccountCode: shop.paystackSubaccountCode ?? '',
        paystackReady: !!shop.paystackSubaccountCode,
      });
    }
    rows.sort((a, b) => b.made - a.made);
    ctx.body = { data: rows, meta: { range, count: rows.length } };
  },

  async setShopStatus(ctx) {
    const admin = await requireOjaAdmin(strapi, ctx);
    if (!admin) return;
    const id = ctx.params.id;
    const status = ctx.request.body?.data?.status;
    if (status !== 'live' && status !== 'suspended' && status !== 'pending') {
      return ctx.badRequest('Status is pending, live, or suspended');
    }
    const existing = await strapi.documents('api::shop.shop').findOne({ documentId: id });
    if (!existing) return ctx.notFound('Shop not found');

    // Approve live: clear countdown, notify seller, close Dayo pending escalation.
    if (status === 'live') {
      const updated = await markShopLive(strapi, existing, 'oja');
      await writeAudit(strapi, {
        action: 'shop.approve',
        detail: `${updated.name || existing.name || 'Stall'} set to live`,
        actor: admin,
        shop: updated,
      });
      emitSitePulse('admin:shop-live');
      emitAdminPulse('admin:shop-live');
      ctx.body = { data: updated };
      return;
    }

    const updated = await strapi.documents('api::shop.shop').update({
      documentId: id,
      data: { status },
      populate: { university: true, owner: true },
    });
    if (!updated) return ctx.notFound('Shop not found');
    if (status === 'suspended') {
      await strapi.documents('api::notification.notification').create({
        data: {
          channel: 'in_app',
          kind: 'shop_suspended',
          title: 'Stall suspended',
          body: `${updated.name} was suspended by Oja admin.`,
          status: 'sent',
          sentAt: new Date().toISOString(),
          shop: updated.documentId,
        },
      });
    }
    await writeAudit(strapi, {
      action: status === 'suspended' ? 'shop.suspend' : 'shop.pending',
      detail: `${updated.name} set to ${status}`,
      actor: admin,
      shop: updated,
    });
    emitSitePulse(`admin:shop-${status}`);
    emitAdminPulse(`admin:shop-${status}`);
    ctx.body = { data: updated };
  },

  async setSubscription(ctx) {
    const admin = await requireOjaAdmin(strapi, ctx);
    if (!admin) return;
    const id = ctx.params.id;
    const body = ctx.request.body?.data ?? {};
    const data: Record<string, unknown> = {};
    if (
      body.subscriptionPlan === 'free' ||
      body.subscriptionPlan === 'monthly' ||
      body.subscriptionPlan === 'yearly' ||
      body.subscriptionPlan === 'semester'
    ) {
      data.subscriptionPlan = body.subscriptionPlan === 'monthly' ? 'semester' : body.subscriptionPlan;
    }
    if (
      body.subscriptionStatus === 'active' ||
      body.subscriptionStatus === 'grace' ||
      body.subscriptionStatus === 'expired' ||
      body.subscriptionStatus === 'waived'
    ) {
      data.subscriptionStatus = body.subscriptionStatus;
    }
    if (typeof body.subscriptionEndsAt === 'string' && body.subscriptionEndsAt) {
      data.subscriptionEndsAt = body.subscriptionEndsAt;
    }
    if (!Object.keys(data).length) return ctx.badRequest('No subscription fields to update');
    const updated = await strapi.documents('api::shop.shop').update({
      documentId: id,
      data,
      populate: { university: true, owner: true },
    });
    await writeAudit(strapi, {
      action: 'shop.subscription',
      detail: JSON.stringify(data),
      actor: admin,
      shop: updated,
    });
    ctx.body = { data: updated };
  },

  async sendReminder(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const id = ctx.params.id;
    const shop = await strapi.documents('api::shop.shop').findOne({
      documentId: id,
      populate: { owner: true },
    });
    if (!shop) return ctx.notFound('Shop not found');

    const ends = shop.subscriptionEndsAt
      ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric' }).format(
          new Date(shop.subscriptionEndsAt),
        )
      : 'an open date';
    const owner = shop.owner as { displayName?: string; phone?: string } | undefined;
    const title = 'Subscription reminder';
    const body = `Hi ${owner?.displayName || shop.name}: your Oja stall plan ends on ${ends}. Renew to stay on the campus shelf.`;

    let channel: 'in_app' | 'sms' = 'in_app';
    let status: 'queued' | 'sent' | 'failed' = 'sent';
    let delivery: Record<string, unknown> = { delivery: 'logged' };
    const phone = owner?.phone;
    if (phone) {
      try {
        const sms = await sendInstantSms(strapi, [{ phone_number: phone, message: body }]);
        channel = 'sms';
        delivery = { delivery: 'sms', ...sms };
      } catch (error: any) {
        delivery = { delivery: 'logged', smsError: error?.message || 'SMS skipped' };
      }
    }

    const note = await strapi.documents('api::notification.notification').create({
      data: {
        channel,
        kind: 'subscription_expiry',
        title,
        body: delivery.smsError ? `${body} (SMS: ${delivery.smsError})` : body,
        status,
        sentAt: new Date().toISOString(),
        shop: shop.documentId,
      },
    });
    ctx.body = { data: note, meta: delivery };
  },

  async broadcastSms(ctx) {
    const admin = await requireOjaAdmin(strapi, ctx);
    if (!admin) return;
    const body = ctx.request.body?.data ?? {};
    const message = String(body.message ?? '').trim();
    if (message.length < 3) return ctx.badRequest('Write a message');
    if (message.length > 320) return ctx.badRequest('Keep the SMS under 320 characters (2 SMS units)');

    const audience = body.audience === 'expiring' || body.audience === 'campus' ? body.audience : 'all';
    const campusId = String(body.universityId || '').trim();

    const shops = await strapi.documents('api::shop.shop').findMany({
      populate: { owner: true, university: true },
      limit: 500,
    });

    let picked = shops;
    if (audience === 'campus') {
      if (!campusId) return ctx.badRequest('Pick a campus');
      picked = shops.filter((shop) => shop.university?.documentId === campusId);
    } else if (audience === 'expiring') {
      picked = shops.filter((shop) => {
        if (!shop.subscriptionEndsAt || shop.subscriptionStatus === 'waived') return false;
        const days = (new Date(shop.subscriptionEndsAt).getTime() - Date.now()) / 86_400_000;
        return days >= 0 && days <= 7;
      });
    }

    const messages = [];
    const shopIds: string[] = [];
    for (const shop of picked) {
      const phone = (shop.owner as { phone?: string } | undefined)?.phone;
      if (!phone) continue;
      messages.push({ phone_number: phone, message });
      shopIds.push(shop.documentId);
    }
    if (!messages.length) return ctx.badRequest('No seller phones in that audience yet');

    try {
      const sms = await sendInstantSms(strapi, messages);
      for (const shopId of shopIds) {
        await strapi.documents('api::notification.notification').create({
          data: {
            channel: 'sms',
            kind: 'manual',
            title: 'SMS broadcast',
            body: message,
            status: 'sent',
            sentAt: new Date().toISOString(),
            shop: shopId,
          },
        });
      }
      await writeAudit(strapi, {
        action: 'sms.broadcast',
        detail: `Broadcast to ${messages.length} · ${message.slice(0, 80)}`,
        actor: admin,
      });
      ctx.body = {
        data: {
          audience,
          recipients: messages.length,
          ...sms,
        },
      };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'Could not send SMS');
    }
  },

  async notifications(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const rows = await strapi.documents('api::notification.notification').findMany({
      populate: { shop: true },
      sort: { createdAt: 'desc' },
      limit: 100,
    });
    const unread = rows.filter((row) => !row.adminReadAt).length;
    ctx.body = { data: rows, meta: { unread } };
  },

  async markNotificationsRead(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const id = String(ctx.request.body?.data?.id || '').trim();
    const filters: Record<string, unknown> = {};
    if (id) filters.documentId = id;
    const rows = await strapi.documents('api::notification.notification').findMany({
      filters,
      limit: id ? 1 : 200,
    });
    const unread = rows.filter((row) => !row.adminReadAt);
    const adminReadAt = new Date().toISOString();
    for (const row of unread) {
      await strapi.documents('api::notification.notification').update({
        documentId: row.documentId,
        data: { adminReadAt },
      });
    }
    ctx.body = { data: { marked: unread.length } };
  },

  async settings(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const ops = await ensureOps(strapi);
    ctx.body = { data: publicSettings(ops) };
  },

  async saveSettings(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const body = ctx.request.body?.data ?? {};
    const ops = await ensureOps(strapi);
    const data: Record<string, unknown> = {};
    // SMS provider keys (messaging only — DB columns keep their historical squad* names).
    if (body.smsMode === 'sandbox' || body.smsMode === 'live') data.squadMode = body.smsMode;
    if (typeof body.smsSecretKey === 'string' && body.smsSecretKey.trim()) {
      data.squadSecretKey = body.smsSecretKey.trim();
    }
    if (typeof body.paystackEnabled === 'boolean') data.paystackEnabled = body.paystackEnabled;
    if (typeof body.vendorKycRequired === 'boolean') data.vendorKycRequired = body.vendorKycRequired;
    if (body.paymentProvider === 'paystack') data.paymentProvider = 'paystack';
    if (body.paystackMode === 'test' || body.paystackMode === 'live') data.paystackMode = body.paystackMode;
    if (typeof body.paystackPublicKey === 'string') data.paystackPublicKey = body.paystackPublicKey.trim();
    if (typeof body.paystackSecretKey === 'string' && body.paystackSecretKey.trim()) {
      data.paystackSecretKey = body.paystackSecretKey.trim();
    }
    if (body.ojaFeePercent != null && Number.isFinite(Number(body.ojaFeePercent))) {
      // Campus-friendly decimals (e.g. 2.5%) — clamp 0–30.
      data.ojaFeePercent = Math.min(30, Math.max(0, Math.round(Number(body.ojaFeePercent) * 100) / 100));
    }
    if (typeof body.buyerFeeEnabled === 'boolean') data.buyerFeeEnabled = body.buyerFeeEnabled;
    if (Number.isInteger(Number(body.buyerFeeFlatNaira))) {
      data.buyerFeeFlatNaira = Math.max(0, Math.round(Number(body.buyerFeeFlatNaira)));
    }
    if (Number.isInteger(Number(body.buyerFeePercent))) {
      data.buyerFeePercent = Math.min(30, Math.max(0, Number(body.buyerFeePercent)));
    }
    if (Number.isInteger(Number(body.buyerFeeCapNaira))) {
      data.buyerFeeCapNaira = Math.max(0, Math.round(Number(body.buyerFeeCapNaira)));
    }
    if (Number.isInteger(Number(body.buyerFeeMinNetNaira))) {
      data.buyerFeeMinNetNaira = Math.max(0, Math.round(Number(body.buyerFeeMinNetNaira)));
    }
    if (Number.isInteger(Number(body.deliveryFeeNaira))) {
      data.deliveryFeeNaira = Math.max(0, Math.round(Number(body.deliveryFeeNaira)));
    }
    if (Number.isInteger(Number(body.deliveryMinCartNaira))) {
      data.deliveryMinCartNaira = Math.max(0, Math.round(Number(body.deliveryMinCartNaira)));
    }
    if (Number.isInteger(Number(body.ojaDeliveryCutPercent))) {
      data.ojaDeliveryCutPercent = Math.min(50, Math.max(0, Math.round(Number(body.ojaDeliveryCutPercent))));
    }
    if (Number.isInteger(Number(body.vendorMinWithdrawNaira))) {
      data.vendorMinWithdrawNaira = Math.max(0, Math.round(Number(body.vendorMinWithdrawNaira)));
    }
    if (Number.isInteger(Number(body.runnerMinWithdrawNaira))) {
      data.runnerMinWithdrawNaira = Math.max(0, Math.round(Number(body.runnerMinWithdrawNaira)));
    }
    if (Number.isInteger(Number(body.semesterPlanNaira ?? body.monthlyPlanNaira))) {
      const semester = Math.max(0, Math.round(Number(body.semesterPlanNaira ?? body.monthlyPlanNaira)));
      data.semesterPlanNaira = semester;
      data.monthlyPlanNaira = semester; // legacy column mirrors semester price
    }
    if (Number.isInteger(Number(body.yearlyPlanNaira))) {
      data.yearlyPlanNaira = Math.max(0, Math.round(Number(body.yearlyPlanNaira)));
    }
    if (typeof body.note === 'string') data.note = body.note;
    if (typeof body.smsEnabled === 'boolean') data.squadSmsEnabled = body.smsEnabled;
    if (typeof body.smsSenderId === 'string') data.squadSenderId = body.smsSenderId.trim();
    if (typeof body.whatsappEnabled === 'boolean') data.whatsappEnabled = body.whatsappEnabled;
    if (typeof body.whatsappPhoneNumberId === 'string') {
      data.whatsappPhoneNumberId = body.whatsappPhoneNumberId.trim();
    }
    if (typeof body.whatsappBusinessAccountId === 'string') {
      data.whatsappBusinessAccountId = body.whatsappBusinessAccountId.trim();
    }
    if (typeof body.whatsappVerifyToken === 'string') {
      data.whatsappVerifyToken = body.whatsappVerifyToken.trim();
    }
    if (typeof body.whatsappAccessToken === 'string' && body.whatsappAccessToken.trim()) {
      data.whatsappAccessToken = body.whatsappAccessToken.trim();
    }
    if (typeof body.whatsappOrderTemplate === 'string') {
      data.whatsappOrderTemplate = body.whatsappOrderTemplate.trim() || 'oja_order_paid';
    }
    if (typeof body.whatsappTemplateLanguage === 'string') {
      data.whatsappTemplateLanguage = body.whatsappTemplateLanguage.trim() || 'en';
    }
    data.paystackWebhookHint = '/api/payments/paystack/webhook';

    const updated = await strapi.documents('api::ops.ops').update({
      documentId: ops.documentId,
      data,
    });
    ctx.body = { data: publicSettings(updated) };
  },

  /** Step-1 smoke test: session text, or approved template if template name is set. */
  async testWhatsApp(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const body = ctx.request.body?.data ?? {};
    const phone = String(body.phone || '').trim();
    const message = String(body.message || 'Oja WhatsApp test — control room is connected.').trim();
    const template = String(body.template || '').trim();
    if (!phone) return ctx.badRequest('Add a phone number to test');
    try {
      const result = template
        ? await sendWhatsAppTemplate(strapi, {
            to: phone,
            template,
            language: String(body.language || 'en'),
            bodyParams: Array.isArray(body.bodyParams) ? body.bodyParams.map(String) : undefined,
          })
        : await sendWhatsAppText(strapi, { to: phone, body: message });
      const waFrom = String(result.to || '').replace(/\D/g, '');
      const reply = template
        ? `[template ${template}] ${
            Array.isArray(body.bodyParams) && body.bodyParams.length
              ? body.bodyParams.map(String).join(' · ')
              : message
          }`
        : message;
      await logAiJob(strapi, {
        jobType: 'whatsapp_ops_reply',
        message: `Smoke test → ${waFrom}`,
        channel: 'whatsapp',
        result: {
          agentId: 'pawpaw',
          status: 'done',
          title: template ? 'WhatsApp smoke template' : 'WhatsApp smoke test',
          summary: `Smoke test sent → ${waFrom}`,
          output: {
            reply,
            waFrom,
            waOutMessageId: result.messageId,
            manual: true,
            smoke: true,
            template: template || undefined,
            auto: false,
          },
        },
      }).catch(() => undefined);
      ctx.body = {
        data: {
          ...result,
          waMe: waMeLink(phone, message),
        },
      };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'WhatsApp test failed');
    }
  },

  /** Bode + ops WhatsApp threads (from ai_jobs), chat-style for the control room. */
  async whatsappChats(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const jobs = await loadWhatsAppJobs(strapi);
    ctx.body = { data: buildThreads(jobs) };
  },

  async whatsappChat(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const waFrom = String(ctx.params.waFrom || '').replace(/\D/g, '');
    if (!waFrom) return ctx.badRequest('Missing WhatsApp number');
    const jobs = await loadWhatsAppJobs(strapi);
    const thread = buildThreads(jobs).find((row) => row.waFrom === waFrom) || {
      waFrom,
      contactName: '',
      preview: '',
      lastAt: '',
      messageCount: 0,
      failed: false,
    };
    ctx.body = {
      data: {
        thread,
        messages: buildMessages(jobs, waFrom),
      },
    };
  },

  /** Manual session reply from ops (same customer-care window as Bode). */
  async whatsappChatReply(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const waFrom = String(ctx.params.waFrom || '').replace(/\D/g, '');
    const body = ctx.request.body?.data ?? {};
    const message = String(body.message || '').trim().slice(0, 900);
    if (!waFrom) return ctx.badRequest('Missing WhatsApp number');
    if (!message) return ctx.badRequest('Type a reply');
    try {
      const sent = await sendWhatsAppText(strapi, { to: waFrom, body: message });
      await logAiJob(strapi, {
        jobType: 'whatsapp_ops_reply',
        message: `Ops reply → ${waFrom}`,
        channel: 'whatsapp',
        result: {
          agentId: 'pawpaw',
          status: 'done',
          title: 'Ops WhatsApp reply',
          summary: `You replied on WhatsApp → ${sent.to}`,
          output: {
            reply: message,
            waFrom,
            waOutMessageId: sent.messageId,
            manual: true,
            auto: false,
          },
        },
      });
      const jobs = await loadWhatsAppJobs(strapi);
      ctx.body = {
        data: {
          messageId: sent.messageId,
          to: sent.to,
          messages: buildMessages(jobs, waFrom),
        },
      };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'WhatsApp reply failed');
    }
  },

  async whatsappWebhookVerify(ctx) {
    const challenge = await verifyWhatsAppWebhook(strapi, ctx.query || {});
    if (!challenge) return ctx.forbidden('WhatsApp verify token mismatch');
    ctx.status = 200;
    ctx.body = challenge;
  },

  async whatsappWebhook(ctx) {
    const payload = ctx.request.body || {};
    // Ack fast — Meta retries if we linger. Bode replies in the background.
    ctx.body = { data: { ok: true } };
    setImmediate(() => {
      handleWhatsAppInbound(strapi, payload)
        .then((result) => {
          if (result.handled) {
            strapi.log.info(`Bode WhatsApp handled ${result.handled} message(s)`);
          }
        })
        .catch((err) => {
          strapi.log.warn(`Bode WhatsApp webhook error: ${(err as Error)?.message || err}`);
        });
    });
  },

  async homepageSlides(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const rows = await strapi.documents('api::homepage-slide.homepage-slide').findMany({
      populate: { image: true },
      sort: 'sortOrder:asc',
      limit: 50,
    });
    ctx.body = { data: rows };
  },

  async saveHomepageSlide(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const body = ctx.request.body?.data ?? {};
    const title = String(body.title ?? '').trim();
    if (title.length < 2) return ctx.badRequest('Slide title is required');
    const image = singleMediaInput(body.image);
    const data = {
      title,
      subtitle: String(body.subtitle ?? '').trim().slice(0, 180),
      ctaLabel: String(body.ctaLabel ?? '').trim().slice(0, 40),
      ctaHref: String(body.ctaHref ?? '').trim().slice(0, 120),
      imageUrl: String(body.imageUrl ?? '').trim().slice(0, 500),
      sortOrder: Math.max(0, Math.round(Number(body.sortOrder) || 0)),
      active: body.active !== false,
      managedByAda: false,
      ...(image ? { image } : {}),
    };

    if (body.documentId) {
      const updated = await strapi.documents('api::homepage-slide.homepage-slide').update({
        documentId: body.documentId,
        data,
        populate: { image: true },
      });
      emitHeroPulse('admin:hero');
      ctx.body = { data: updated };
      return;
    }

    const HERO_SLIDE_LIMIT = 4;
    const existing = await strapi.documents('api::homepage-slide.homepage-slide').findMany({
      sort: 'sortOrder:asc',
      limit: 50,
    });
    // Keep the carousel at 4: drop the oldest slots when admin adds a new slide.
    const overflow = existing.length + 1 - HERO_SLIDE_LIMIT;
    if (overflow > 0) {
      for (const row of existing.slice(0, overflow)) {
        await strapi.documents('api::homepage-slide.homepage-slide').delete({
          documentId: row.documentId,
        });
      }
    }

    const created = await strapi.documents('api::homepage-slide.homepage-slide').create({
      data,
      populate: { image: true },
    });
    emitHeroPulse('admin:hero');
    ctx.body = { data: created };
  },

  async deleteHomepageSlide(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    await strapi.documents('api::homepage-slide.homepage-slide').delete({ documentId: ctx.params.id });
    emitHeroPulse('admin:hero-delete');
    ctx.body = { data: { ok: true } };
  },

  async categories(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const rows = await strapi.documents('api::category.category').findMany({
      sort: { name: 'asc' },
      populate: { image: true } as any,
      limit: 200,
    });
    ctx.body = { data: rows };
  },

  async saveCategory(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const body = ctx.request.body?.data ?? {};
    const name = String(body.name ?? '').trim();
    if (name.length < 2) return ctx.badRequest('Category name is required');
    const slug = slugify(String(body.slug || name));
    const blurb = String(body.blurb ?? '').trim().slice(0, 120);
    const data: Record<string, unknown> = { name, slug, blurb };
    if (body.image) data.image = body.image;
    if (body.documentId) {
      const updated = await strapi.documents('api::category.category').update({
        documentId: body.documentId,
        data: data as any,
        populate: { image: true } as any,
      });
      emitSitePulse('admin:category');
      ctx.body = { data: updated };
      return;
    }
    const created = await strapi.documents('api::category.category').create({
      data: data as any,
      populate: { image: true } as any,
    });
    emitSitePulse('admin:category');
    ctx.body = { data: created };
  },

  async deleteCategory(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    await strapi.documents('api::category.category').delete({ documentId: ctx.params.id });
    emitSitePulse('admin:category-delete');
    ctx.body = { data: { ok: true } };
  },

  async universities(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const rows = await strapi.documents('api::university.university').findMany({
      sort: { name: 'asc' },
      limit: 200,
    });
    ctx.body = { data: rows };
  },

  async saveUniversity(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const body = ctx.request.body?.data ?? {};
    const name = String(body.name ?? '').trim();
    if (name.length < 2) return ctx.badRequest('University name is required');
    const location = String(body.location ?? '').trim();
    if (location.length < 2) return ctx.badRequest('Exact campus location is required');
    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      return ctx.badRequest('Latitude must be a number between -90 and 90');
    }
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      return ctx.badRequest('Longitude must be a number between -180 and 180');
    }
    const slug = slugify(String(body.slug || name));
    const data = { name, slug, location, latitude, longitude };
    if (body.documentId) {
      const updated = await strapi.documents('api::university.university').update({
        documentId: body.documentId,
        data,
      });
      emitSitePulse('admin:campus');
      emitAdminPulse('admin:campus');
      ctx.body = { data: updated };
      return;
    }
    const created = await strapi.documents('api::university.university').create({
      data,
    });
    emitSitePulse('admin:campus');
    emitAdminPulse('admin:campus');
    ctx.body = { data: created };
  },

  async deleteUniversity(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    await strapi.documents('api::university.university').delete({ documentId: ctx.params.id });
    emitSitePulse('admin:campus-delete');
    emitAdminPulse('admin:campus-delete');
    ctx.body = { data: { ok: true } };
  },

  /** Free OpenStreetMap Nominatim lookup — fill location + lat/lng from school name. */
  async geocodeCampus(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const q = String(ctx.query?.q ?? ctx.request.body?.q ?? '').trim();
    if (q.length < 3) return ctx.badRequest('School name is required to look up a place');

    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', `${q}, Nigeria`);
    url.searchParams.set('format', 'json');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('limit', '1');

    let payload: Array<{
      lat?: string;
      lon?: string;
      display_name?: string;
      address?: Record<string, string>;
    }> = [];
    try {
      const response = await fetch(url.toString(), {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'OjaCampusOps/1.0 (campus marketplace; pavlab)',
        },
      });
      if (!response.ok) {
        return ctx.badRequest('Location lookup failed — try again in a moment');
      }
      payload = (await response.json()) as typeof payload;
    } catch (err) {
      strapi.log.warn(`Nominatim geocode failed: ${String((err as Error)?.message || err)}`);
      return ctx.badRequest('Location lookup failed — check the school name or try again');
    }

    const hit = payload[0];
    if (!hit?.lat || !hit?.lon) {
      return ctx.badRequest('No place found for that school name — type location manually');
    }

    const address = hit.address || {};
    const location =
      [address.city, address.town, address.village, address.county, address.state]
        .filter(Boolean)
        .filter((part, i, all) => all.indexOf(part) === i)
        .slice(0, 3)
        .join(', ') ||
      String(hit.display_name || '')
        .split(',')
        .slice(0, 3)
        .map((part) => part.trim())
        .join(', ');

    ctx.body = {
      data: {
        location,
        latitude: Number(hit.lat),
        longitude: Number(hit.lon),
        label: hit.display_name || location,
      },
    };
  },

  async campusRequests(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const rows = await strapi.documents('api::campus-request.campus-request').findMany({
      sort: { createdAt: 'desc' },
      limit: 200,
    });
    ctx.body = { data: rows };
  },

  async setCampusRequestStatus(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const status = String(ctx.request.body?.data?.status ?? ctx.request.body?.status ?? '').trim();
    const allowed = ['open', 'contacted', 'onboarded', 'dismissed'] as const;
    if (!allowed.includes(status as (typeof allowed)[number])) {
      return ctx.badRequest('Status must be open, contacted, onboarded, or dismissed');
    }
    const updated = await strapi.documents('api::campus-request.campus-request').update({
      documentId: ctx.params.id,
      data: { status: status as (typeof allowed)[number] },
    });
    ctx.body = { data: updated };
  },

  async saveShopBank(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const body = ctx.request.body?.data ?? {};
    const updated = await strapi.documents('api::shop.shop').update({
      documentId: ctx.params.id,
      data: {
        bankName: String(body.bankName ?? '').trim(),
        bankCode: String(body.bankCode ?? '').trim(),
        accountName: String(body.accountName ?? '').trim(),
        accountNumber: String(body.accountNumber ?? '').trim(),
      },
      populate: { university: true, owner: true },
    });
    if (updated?.accountNumber && updated?.bankCode) {
      try {
        const { ensureShopSettlementAccount } = await import('../../ops/paystack');
        await ensureShopSettlementAccount(strapi, updated, { refreshBank: !!updated.paystackSubaccountCode });
      } catch (err: unknown) {
        strapi.log.warn(`Paystack settlement account sync failed: ${String((err as Error)?.message || err)}`);
      }
    }
    ctx.body = { data: updated };
  },

  async syncShopPaystack(ctx) {
    const admin = await requireOjaAdmin(strapi, ctx);
    if (!admin) return;
    const shop = await strapi.documents('api::shop.shop').findOne({ documentId: ctx.params.id });
    if (!shop) return ctx.notFound('Shop not found');
    if (!shop.accountNumber || !shop.bankCode) {
      return ctx.badRequest('Save bank name, code, account name and number first');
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
        populate: { university: true, owner: true },
      });
      await writeAudit(strapi, {
        action: 'shop.paystack_sync',
        detail: `Subaccount ${code}`,
        actor: admin,
        shop: updated,
      });
      ctx.body = { data: updated };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'Could not create Paystack subaccount');
    }
  },

  async feeLedger(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const range = asRange(ctx.query?.range);
    const ops = await ensureOps(strapi);
    const feePercent = Number(ops.ojaFeePercent ?? 2.5);
    const orders = await strapi.documents('api::order.order').findMany({
      filters: {
        // Old online sales were stored as 'squad' — still shown here.
        paymentMethod: { $in: ['paystack', 'squad'] },
        status: { $in: ['paid', 'collected'] },
      },
      populate: { shop: true, product: true },
      sort: { paidAt: 'desc' },
      limit: 1000,
    });
    const book = buildBook(orders as any, range);
    const from = new Date(book.from).getTime();
    const rows = [];
    let feeTotal = 0;
    let gatewayCostTotal = 0;
    let ojaNetTotal = 0;
    let volume = 0;
    for (const order of orders as any[]) {
      const when = new Date(order.paidAt || order.createdAt).getTime();
      if (when < from) continue;
      const amount = Number(order.amount || 0);
      const feePaidBy = order.feePaidBy === 'buyer' ? 'buyer' : 'seller';
      const platformFee = Number(
        order.platformFee ?? (feePaidBy === 'buyer' ? 0 : Math.round(amount * (feePercent / 100))),
      );
      // Paystack sales gross the gateway fee into the buyer charge, so Oja keeps the full platform fee.
      // Legacy Squad sales had Oja absorb the processor fee inside the platform fee.
      const gatewayCost =
        order.paymentMethod === 'squad'
          ? legacySquadGatewayCost(feePaidBy === 'buyer' ? amount + platformFee : amount)
          : 0;
      const ojaNet = Math.max(0, platformFee - gatewayCost);
      feeTotal += platformFee;
      gatewayCostTotal += gatewayCost;
      ojaNetTotal += ojaNet;
      volume += amount;
      rows.push({
        documentId: order.documentId,
        at: order.paidAt || order.createdAt,
        shopName: order.shop?.name || '',
        item: order.product?.name || 'Sale',
        buyerName: order.buyerName,
        amount,
        platformFee,
        gatewayCost,
        ojaNet,
        feePaidBy,
        paymentRef: order.paymentRef || order.squadRef || '',
      });
    }
    const buyerOn = ops.buyerFeeEnabled !== false;
    ctx.body = {
      data: {
        range: book.range,
        label: book.label,
        span: book.span,
        feePercent,
        volume,
        platformFee: feeTotal,
        gatewayCost: gatewayCostTotal,
        ojaNet: ojaNetTotal,
        salesCount: rows.length,
        allInFee: true,
        gatewayFeePercent: PAYSTACK_FEE_PERCENT,
        gatewayFeeCap: PAYSTACK_FEE_CAP_NAIRA,
        note: buyerOn
          ? `Students pay one campus fee at checkout (covers Paystack). This ledger is only Oja’s keep (${feePercent}%) — gateway cost here is ₦0 because the student already paid Paystack. Sellers keep the item total.`
          : `Sellers see one ${feePercent}% cut. Paystack’s ~${PAYSTACK_FEE_PERCENT}% (cap ₦${PAYSTACK_FEE_CAP_NAIRA}) is estimated as Oja’s cost inside that fee.`,
        rows,
      },
    };
  },

  async auditLogs(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const rows = await strapi.documents('api::audit-log.audit-log').findMany({
      populate: { shop: true },
      sort: { createdAt: 'desc' },
      limit: 200,
    });
    ctx.body = { data: rows };
  },

  async setShopOpen(ctx) {
    const admin = await requireOjaAdmin(strapi, ctx);
    if (!admin) return;
    const body = ctx.request.body?.data ?? {};
    const mode = body.mode;
    const shop = await strapi.documents('api::shop.shop').findOne({ documentId: ctx.params.id });
    if (!shop) return ctx.notFound('Shop not found');

    let opensAt: string | null = null;
    let detail = '';
    if (mode === 'force_live') {
      opensAt = new Date().toISOString();
      detail = 'Forced live now';
    } else if (mode === 'extend') {
      const days = Math.min(14, Math.max(1, Number(body.days) || 1));
      const base = shop.opensAt && new Date(shop.opensAt).getTime() > Date.now()
        ? new Date(shop.opensAt).getTime()
        : Date.now();
      opensAt = new Date(base + days * 86_400_000).toISOString();
      detail = `Countdown extended by ${days} day(s)`;
    } else if (mode === 'reset_setup') {
      opensAt = new Date(Date.now() + SETUP_MS).toISOString();
      detail = 'Reset to 24h setup window';
    } else {
      return ctx.badRequest('mode is force_live, extend, or reset_setup');
    }

    const updated = await strapi.documents('api::shop.shop').update({
      documentId: shop.documentId,
      data: { opensAt },
      populate: { university: true, owner: true },
    });
    await writeAudit(strapi, {
      action: `shop.${mode}`,
      detail,
      actor: admin,
      shop: updated,
    });
    ctx.body = { data: updated, meta: { detail } };
  },

  async peekShop(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const range = asRange(ctx.query?.range);
    const shop = await strapi.documents('api::shop.shop').findOne({
      documentId: ctx.params.id,
      populate: {
        university: true,
        owner: true,
        cover: true,
        products: { populate: { image: true, category: true } },
      },
    });
    if (!shop) return ctx.notFound('Shop not found');
    const orders = await strapi.documents('api::order.order').findMany({
      filters: { shop: { documentId: shop.documentId } },
      populate: { product: true, receipt: true },
      sort: { createdAt: 'desc' },
      limit: 100,
    });
    const book = buildBook(orders as any, range);
    ctx.body = {
      data: {
        shop: {
          ...shop,
          shelf: shelfState(shop),
          ownerPhone: (shop.owner as { phone?: string } | undefined)?.phone || '',
          ownerName:
            (shop.owner as { displayName?: string } | undefined)?.displayName ||
            (shop.owner as { username?: string } | undefined)?.username ||
            '',
        },
        book,
        recentOrders: orders.slice(0, 20),
        readOnly: true,
      },
    };
  },

  /** Ops can unlock a locked-out seller without SMS. */
  async resetSellerPassword(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const body = ctx.request.body?.data ?? ctx.request.body ?? {};
    const password = String(body.password ?? '').trim();
    if (password.length < 6) return ctx.badRequest('New password must be at least 6 characters');

    const shop = await strapi.documents('api::shop.shop').findOne({
      documentId: ctx.params.id,
      populate: { owner: true },
    });
    if (!shop) return ctx.notFound('Shop not found');
    const owner = shop.owner as { id?: number; email?: string } | undefined;
    if (!owner?.id) return ctx.badRequest('That stall has no owner account');

    await strapi.plugin('users-permissions').service('user').edit(owner.id, {
      password,
      resetPasswordToken: null,
    });
    ctx.body = {
      data: {
        ok: true,
        ownerEmail: owner.email || null,
        message: 'Seller password updated. They can sign in on the seller door now.',
      },
    };
  },

  async smsTemplates(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const rows = await strapi.documents('api::sms-template.sms-template').findMany({
      sort: { createdAt: 'desc' },
      limit: 100,
    });
    ctx.body = { data: rows };
  },

  async saveSmsTemplate(ctx) {
    const admin = await requireOjaAdmin(strapi, ctx);
    if (!admin) return;
    const body = ctx.request.body?.data ?? {};
    const name = String(body.name ?? '').trim();
    const message = String(body.message ?? '').trim();
    const description = String(body.description ?? name).trim();
    if (name.length < 2 || message.length < 3) return ctx.badRequest('Name and message are required');

    // Column keeps its historical name (squadTemplateId) — it is the SMS provider's template id.
    let providerTemplateId = '';
    try {
      providerTemplateId = await createSmsTemplate(strapi, { name, description, message });
    } catch {
      // Keep local template even if the SMS template API is unavailable.
    }

    let saved;
    if (body.documentId) {
      saved = await strapi.documents('api::sms-template.sms-template').update({
        documentId: body.documentId,
        data: {
          name,
          description,
          message,
          ...(providerTemplateId ? { squadTemplateId: providerTemplateId } : {}),
        },
      });
    } else {
      saved = await strapi.documents('api::sms-template.sms-template').create({
        data: { name, description, message, squadTemplateId: providerTemplateId },
      });
    }
    await writeAudit(strapi, {
      action: 'sms.template_save',
      detail: name,
      actor: admin,
    });
    ctx.body = {
      data: saved,
      meta: {
        syncedToProvider: !!providerTemplateId,
        hint: providerTemplateId
          ? 'Saved locally and with the SMS provider.'
          : 'Saved on Oja. SMS template sync skipped or failed — broadcast still works.',
      },
    };
  },

  async deleteSmsTemplate(ctx) {
    const admin = await requireOjaAdmin(strapi, ctx);
    if (!admin) return;
    await strapi.documents('api::sms-template.sms-template').delete({ documentId: ctx.params.id });
    await writeAudit(strapi, { action: 'sms.template_delete', detail: ctx.params.id, actor: admin });
    ctx.body = { data: { ok: true } };
  },

  async sendCampaign(ctx) {
    const admin = await requireOjaAdmin(strapi, ctx);
    if (!admin) return;
    const body = ctx.request.body?.data ?? {};
    let message = String(body.message ?? '').trim();
    if (body.templateId) {
      const template = await strapi.documents('api::sms-template.sms-template').findOne({
        documentId: body.templateId,
      });
      if (!template) return ctx.badRequest('Template not found');
      message = String(template.message || message).trim();
    }
    if (message.length < 3) return ctx.badRequest('Write a message or pick a template');
    if (message.length > 320) return ctx.badRequest('Keep under 320 characters');

    const audience = body.audience === 'expiring' || body.audience === 'campus' ? body.audience : 'all';
    const campusId = String(body.universityId || '').trim();
    const shops = await strapi.documents('api::shop.shop').findMany({
      populate: { owner: true, university: true },
      limit: 500,
    });

    let picked = shops;
    if (audience === 'campus') {
      if (!campusId) return ctx.badRequest('Pick a campus');
      picked = shops.filter((shop) => shop.university?.documentId === campusId);
    } else if (audience === 'expiring') {
      picked = shops.filter((shop) => {
        if (!shop.subscriptionEndsAt || shop.subscriptionStatus === 'waived') return false;
        const days = (new Date(shop.subscriptionEndsAt).getTime() - Date.now()) / 86_400_000;
        return days >= 0 && days <= 7;
      });
    }

    const messages = [];
    const shopIds: string[] = [];
    for (const shop of picked) {
      const phone = (shop.owner as { phone?: string } | undefined)?.phone;
      if (!phone) continue;
      messages.push({ phone_number: phone, message });
      shopIds.push(shop.documentId);
    }
    if (!messages.length) return ctx.badRequest('No seller phones in that audience yet');

    try {
      const sms = await sendInstantSms(strapi, messages);
      for (const shopId of shopIds) {
        await strapi.documents('api::notification.notification').create({
          data: {
            channel: 'sms',
            kind: 'manual',
            title: 'SMS campaign',
            body: message,
            status: 'sent',
            sentAt: new Date().toISOString(),
            shop: shopId,
          },
        });
      }
      await writeAudit(strapi, {
        action: 'sms.campaign',
        detail: `Campaign to ${messages.length} · ${message.slice(0, 80)}`,
        actor: admin,
      });
      ctx.body = {
        data: {
          audience,
          recipients: messages.length,
          ...sms,
        },
      };
    } catch (error: any) {
      return ctx.badRequest(error?.message || 'Could not send SMS');
    }
  },
}));
