import type { Core } from '@strapi/strapi';
import { logAiJob } from '../../ai/auto';
import { emitAdminPulse, emitToShop } from '../../realtime/socket';
import { getOps } from '../ops/settings';
import { sendWhatsAppTemplate, whatsappConfigured } from '../ops/whatsapp';
import { brevoConfigured, sendBrevoSms } from '../ops/brevo';
import { deliverTransactionalEmail } from '../ops/mail';
import { pushToShopOwner, pushToUser } from '../push-subscription/send';
import {
  absoluteMediaUrl,
  orderPaidBuyerTemplate,
  orderPaidStallTemplate,
  orderStatusBuyerTemplate,
  problemReportedStallTemplate,
} from '../ops/email-templates';

type MailMedia = { url?: string | null } | null | undefined;

export async function notifyShop(
  strapi: Core.Strapi,
  input: {
    shopId: string;
    kind?: 'new_order' | 'subscription_expiry' | 'manual' | 'shop_suspended';
    title: string;
    body: string;
    channel?: 'in_app' | 'sms' | 'email' | 'whatsapp';
    buyerName?: string;
    amountNaira?: number;
    orderCode?: string;
    orderDocumentId?: string;
    /** WhatsApp order template only after Paystack success or cash/transfer clear. */
    paymentConfirmed?: boolean;
  },
) {
  const row = await strapi.documents('api::notification.notification').create({
    data: {
      channel: input.channel || 'in_app',
      kind: input.kind || 'new_order',
      title: input.title,
      body: input.body,
      status: 'sent',
      sentAt: new Date().toISOString(),
      shop: input.shopId,
    },
  });
  emitToShop(input.shopId, 'notification:new', { notification: row, at: Date.now() });
  emitToShop(input.shopId, 'stall:refresh', { reason: input.kind || 'new_order', at: Date.now() });
  emitAdminPulse('notification');

  if ((input.channel || 'in_app') === 'in_app') {
    void pushToShopOwner(strapi, input.shopId, {
      title: input.title,
      body: input.body,
      url: (input.kind || 'new_order') === 'new_order' ? '/dashboard/orders' : '/dashboard/notifications',
      tag: input.orderCode ? `order-${input.orderCode}` : undefined,
    }).catch((err) => {
      strapi.log.warn(`Stall push skip: ${(err as Error)?.message || err}`);
    });
  }

  if ((input.kind || 'new_order') === 'new_order' && input.paymentConfirmed) {
    await maybePushPaidOrderBuyer(strapi, input).catch((err) => {
      strapi.log.warn(`Buyer paid push skip: ${(err as Error)?.message || err}`);
    });
    await maybeWhatsAppPaidOrder(strapi, input).catch((err) => {
      strapi.log.warn(`WhatsApp paid-order skip: ${(err as Error)?.message || err}`);
    });
    await maybeEmailPaidOrder(strapi, input).catch((err) => {
      strapi.log.warn(`Email paid-order skip: ${(err as Error)?.message || err}`);
    });
    await maybeSmsPaidOrder(strapi, input).catch((err) => {
      strapi.log.warn(`SMS paid-order skip: ${(err as Error)?.message || err}`);
    });
  }

  if (input.title === 'Problem reported' && input.orderDocumentId) {
    await notifySellerProblem(strapi, input).catch((err) => {
      strapi.log.warn(`Problem notice skip: ${(err as Error)?.message || err}`);
    });
  }

  return row;
}

function realEmail(value: unknown) {
  const email = String(value || '')
    .trim()
    .toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '';
  if (email.endsWith('@oja.local') || email.endsWith('@buyers.oja.local') || email.endsWith('@sellers.oja.local')) {
    return '';
  }
  return email;
}

async function loadOrderContacts(strapi: Core.Strapi, orderDocumentId?: string) {
  if (!orderDocumentId) return null;
  return (await strapi.documents('api::order.order').findOne({
    documentId: orderDocumentId,
    populate: {
      customer: { populate: ['avatar'] },
      shop: { populate: { owner: true, cover: true } },
    },
  })) as {
    buyerEmail?: string;
    pickupCode?: string;
    code?: string;
    buyerName?: string;
    customer?: {
      id?: number;
      email?: string;
      contactEmail?: string;
      phone?: string;
      avatar?: MailMedia;
    };
    shop?: {
      name?: string;
      cover?: MailMedia;
      owner?: { contactEmail?: string; email?: string; phone?: string };
    };
  } | null;
}

async function maybeEmailPaidOrder(
  strapi: Core.Strapi,
  input: {
    shopId: string;
    title: string;
    body: string;
    orderCode?: string;
    orderDocumentId?: string;
  },
) {
  const shop = await strapi.documents('api::shop.shop').findOne({
    documentId: input.shopId,
    populate: { owner: true },
  });
  const owner = shop?.owner as { contactEmail?: string; email?: string } | undefined;
  const sellerTo = realEmail(owner?.contactEmail) || realEmail(owner?.email);
  const order = await loadOrderContacts(strapi, input.orderDocumentId);
  const buyerTo =
    realEmail(order?.buyerEmail) || realEmail(order?.customer?.contactEmail) || realEmail(order?.customer?.email);
  const pickup = String(order?.pickupCode || '').trim();
  const code = String(input.orderCode || '').trim();
  const stallHero = absoluteMediaUrl(order?.shop?.cover);
  const studentHero = absoluteMediaUrl(order?.customer?.avatar);
  if (sellerTo) {
    // Stall “order placed” mail uses the student photo when available.
    const mail = orderPaidStallTemplate({
      title: input.title,
      body: input.body,
      orderCode: code,
      heroImageUrl: studentHero || stallHero || undefined,
    });
    await deliverTransactionalEmail(strapi, { to: sellerTo, ...mail });
  }
  if (buyerTo) {
    // Buyer payment mail is tied to the store cover.
    const mail = orderPaidBuyerTemplate({
      body: input.body,
      orderCode: code,
      pickupCode: pickup,
      heroImageUrl: stallHero || undefined,
    });
    await deliverTransactionalEmail(strapi, { to: buyerTo, ...mail });
  }
}

async function maybePushPaidOrderBuyer(
  strapi: Core.Strapi,
  input: { orderCode?: string; orderDocumentId?: string },
) {
  const order = await loadOrderContacts(strapi, input.orderDocumentId);
  const code = String(input.orderCode || order?.code || '').trim();
  await pushToUser(strapi, order?.customer?.id, {
    title: 'Payment received',
    body: `Order ${code} is paid. ${order?.shop?.name || 'The stall'} will start preparing it.`,
    url: '/orders',
    tag: code ? `order-${code}` : undefined,
  });
}

async function maybeSmsPaidOrder(
  strapi: Core.Strapi,
  input: {
    shopId: string;
    body: string;
    orderCode?: string;
    orderDocumentId?: string;
  },
) {
  if (!brevoConfigured()) return;
  const shop = await strapi.documents('api::shop.shop').findOne({
    documentId: input.shopId,
    populate: { owner: true },
  });
  const owner = shop?.owner as { phone?: string } | undefined;
  const order = await loadOrderContacts(strapi, input.orderDocumentId);
  const code = String(input.orderCode || order?.code || '').trim();
  const pickup = String(order?.pickupCode || '').trim();
  if (owner?.phone) {
    await sendBrevoSms({
      to: owner.phone,
      content: `Oja: paid order ${code || ''}. ${input.body}`.slice(0, 320),
      tag: 'order-paid-stall',
    });
  }
  if (order?.customer?.phone) {
    await sendBrevoSms({
      to: order.customer.phone,
      content: [
        `Oja: order ${code || ''} is paid.`,
        pickup ? `Pickup code ${pickup}.` : '',
        'Show the code at the stall.',
      ]
        .filter(Boolean)
        .join(' '),
      tag: 'order-paid-buyer',
    });
  }
}

async function notifySellerProblem(
  strapi: Core.Strapi,
  input: { shopId: string; title: string; body: string; orderDocumentId?: string },
) {
  const shop = await strapi.documents('api::shop.shop').findOne({
    documentId: input.shopId,
    populate: { owner: true },
  });
  const owner = shop?.owner as { contactEmail?: string; email?: string; phone?: string } | undefined;
  const sellerTo = realEmail(owner?.contactEmail) || realEmail(owner?.email);
  const order = await loadOrderContacts(strapi, input.orderDocumentId);
  const code = String(order?.code || '').trim();
  if (sellerTo) {
    const mail = problemReportedStallTemplate({
      body: input.body,
      orderCode: code,
      heroImageUrl: absoluteMediaUrl(order?.customer?.avatar) || absoluteMediaUrl(order?.shop?.cover) || undefined,
    });
    await deliverTransactionalEmail(strapi, { to: sellerTo, ...mail });
  }
  if (owner?.phone) {
    await sendBrevoSms({
      to: owner.phone,
      content: `Oja: problem reported${code ? ` on ${code}` : ''}. Open orders to review it.`,
      tag: 'order-problem',
    });
  }
}

const STATUS_COPY: Record<string, string> = {
  accepted: 'was accepted by the stall',
  preparing: 'is being prepared',
  ready: 'is ready for pickup',
  out_for_delivery: 'is with a campus runner — heading to you',
  delivered: 'was delivered',
  collected: 'was collected',
  cancelled: 'was cancelled',
  resolved: 'problem was marked resolved',
  refunded: 'was refunded',
};

export async function notifyOrderProgress(
  strapi: Core.Strapi,
  input: { orderDocumentId: string; status: string },
) {
  const copy = STATUS_COPY[input.status];
  if (!copy) return;
  const order = await loadOrderContacts(strapi, input.orderDocumentId);
  if (!order) return;
  const code = String(order.code || '').trim();
  const pickup = String(order.pickupCode || '').trim();
  await pushToUser(strapi, order.customer?.id, {
    title: `Order ${code}`.trim(),
    body: `Your order ${copy}.`,
    url: '/orders',
    tag: code ? `order-${code}` : undefined,
  }).catch((err) => {
    strapi.log.warn(`Order status push skip: ${(err as Error)?.message || err}`);
  });
  const buyerTo =
    realEmail(order.buyerEmail) || realEmail(order.customer?.contactEmail) || realEmail(order.customer?.email);
  if (buyerTo) {
    const mail = orderStatusBuyerTemplate({
      status: input.status,
      copy,
      orderCode: code,
      pickupCode: pickup,
      heroImageUrl: absoluteMediaUrl(order.shop?.cover) || undefined,
    });
    await deliverTransactionalEmail(strapi, { to: buyerTo, ...mail }).catch((err) => {
      strapi.log.warn(`Order status email skip: ${(err as Error)?.message || err}`);
    });
  }
  if (order.customer?.phone) {
    await sendBrevoSms({
      to: order.customer.phone,
      content: [
        `Oja: order ${code || ''} ${copy}.`,
        input.status === 'ready' && pickup ? `Pickup code ${pickup}.` : '',
      ]
        .filter(Boolean)
        .join(' '),
      tag: `order-${input.status}`,
    }).catch((err) => {
      strapi.log.warn(`Order status SMS skip: ${(err as Error)?.message || err}`);
    });
  }
}

async function claimWhatsAppPaidOrder(
  strapi: Core.Strapi,
  shopId: string,
  orderCode: string,
  title: string,
  body: string,
) {
  const code = String(orderCode || '').trim();
  if (!code || code === 'new') return null;

  const prior = await strapi.documents('api::notification.notification').findMany({
    filters: {
      channel: 'whatsapp',
      kind: 'new_order',
      shop: { documentId: shopId },
      body: { $containsi: code },
    },
    limit: 1,
  });
  if (prior.length) return null;

  // Claim first so Paystack verify + webhook racing only one Meta send.
  const claim = await strapi.documents('api::notification.notification').create({
    data: {
      channel: 'whatsapp',
      kind: 'new_order',
      title,
      body: `${body} (WhatsApp claim · ${code})`,
      status: 'queued',
      shop: shopId,
    },
  });

  const claims = await strapi.documents('api::notification.notification').findMany({
    filters: {
      channel: 'whatsapp',
      kind: 'new_order',
      shop: { documentId: shopId },
      body: { $containsi: code },
    },
    sort: 'createdAt:asc',
    limit: 5,
  });
  const winner = claims[0];
  if (!winner || winner.documentId !== claim.documentId) {
    strapi.log.info(`WhatsApp skipped for ${code}: lost claim race`);
    return null;
  }
  return claim;
}

async function maybeWhatsAppPaidOrder(
  strapi: Core.Strapi,
  input: {
    shopId: string;
    title: string;
    body: string;
    buyerName?: string;
    amountNaira?: number;
    orderCode?: string;
  },
) {
  if (!(await whatsappConfigured(strapi))) return;

  const code = String(input.orderCode || '').slice(0, 40) || 'new';
  const claim = await claimWhatsAppPaidOrder(
    strapi,
    input.shopId,
    code,
    input.title,
    input.body,
  );
  if (!claim) return;

  const shop = await strapi.documents('api::shop.shop').findOne({
    documentId: input.shopId,
    populate: { owner: true },
  });
  const owner = shop?.owner as { phone?: string; displayName?: string } | undefined;
  const phone = String(owner?.phone || '').trim();
  if (!phone) {
    strapi.log.info(`WhatsApp skipped for shop ${input.shopId}: no owner phone`);
    await strapi.documents('api::notification.notification').update({
      documentId: claim.documentId,
      data: { status: 'failed', body: `${input.body} (WhatsApp skipped · no owner phone · ${code})` },
    });
    return;
  }

  const ops = await getOps(strapi);
  const template = String(ops?.whatsappOrderTemplate || 'oja_order_paid').trim() || 'oja_order_paid';
  const language = String(ops?.whatsappTemplateLanguage || 'en').trim() || 'en';
  const stall = String(shop?.name || 'your stall').slice(0, 60);
  const buyer = String(input.buyerName || 'A buyer').slice(0, 60);
  const amount =
    input.amountNaira != null && Number.isFinite(Number(input.amountNaira))
      ? Math.round(Number(input.amountNaira)).toLocaleString('en-NG')
      : '—';

  // Meta: variables cannot start or end the body.
  // "New paid order on Oja for {{1}}. Buyer {{2}} paid NGN {{3}}. Ref {{4}}. Open the Oja app."
  try {
    const sent = await sendWhatsAppTemplate(strapi, {
      to: phone,
      template,
      language,
      bodyParams: [stall, buyer, amount, code],
    });

    await strapi.documents('api::notification.notification').update({
      documentId: claim.documentId,
      data: {
        status: 'sent',
        sentAt: new Date().toISOString(),
        body: `${input.body} (WhatsApp ${template} · ${code})`,
      },
    });

    const waFrom = String(sent.to || '').replace(/\D/g, '');
    if (waFrom) {
      await logAiJob(strapi, {
        jobType: 'whatsapp_ops_reply',
        message: `Order template → ${waFrom}`,
        channel: 'whatsapp',
        shopId: input.shopId,
        result: {
          agentId: 'pawpaw',
          status: 'done',
          title: 'WhatsApp order alert',
          summary: `Order ping → ${waFrom}`,
          output: {
            reply: `[template ${template}] ${stall} · ${buyer} · NGN ${amount} · ${code}`,
            waFrom,
            waOutMessageId: sent.messageId,
            manual: true,
            template,
            auto: false,
          },
        },
      }).catch(() => undefined);
    }
  } catch (err) {
    await strapi.documents('api::notification.notification').update({
      documentId: claim.documentId,
      data: {
        status: 'failed',
        body: `${input.body} (WhatsApp failed · ${code}: ${(err as Error)?.message || err})`,
      },
    });
    throw err;
  }
}
