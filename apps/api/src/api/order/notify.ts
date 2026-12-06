import type { Core } from '@strapi/strapi';
import { logAiJob } from '../../ai/auto';
import { emitAdminPulse, emitToShop } from '../../realtime/socket';
import { getOps } from '../ops/squad';
import { sendWhatsAppTemplate, whatsappConfigured } from '../ops/whatsapp';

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

  if ((input.kind || 'new_order') === 'new_order') {
    await maybeWhatsAppNewOrder(strapi, input).catch((err) => {
      strapi.log.warn(`WhatsApp new-order skip: ${(err as Error)?.message || err}`);
    });
  }

  return row;
}

async function maybeWhatsAppNewOrder(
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

  const shop = await strapi.documents('api::shop.shop').findOne({
    documentId: input.shopId,
    populate: { owner: true },
  });
  const owner = shop?.owner as { phone?: string; displayName?: string } | undefined;
  const phone = String(owner?.phone || '').trim();
  if (!phone) {
    strapi.log.info(`WhatsApp skipped for shop ${input.shopId}: no owner phone`);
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
  const code = String(input.orderCode || '').slice(0, 40) || 'new';

  // Meta: variables cannot start or end the body.
  // "New paid order on Oja for {{1}}. Buyer {{2}} paid NGN {{3}}. Ref {{4}}. Open the Oja app."
  const sent = await sendWhatsAppTemplate(strapi, {
    to: phone,
    template,
    language,
    bodyParams: [stall, buyer, amount, code],
  });

  await strapi.documents('api::notification.notification').create({
    data: {
      channel: 'whatsapp',
      kind: 'new_order',
      title: input.title,
      body: `${input.body} (WhatsApp ${template})`,
      status: 'sent',
      sentAt: new Date().toISOString(),
      shop: input.shopId,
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
}
