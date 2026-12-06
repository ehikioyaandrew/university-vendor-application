import type { Core } from '@strapi/strapi';
import { sendWhatsAppText, whatsappConfigured } from '../api/ops/whatsapp';
import { logAiJob } from './auto';
import { runAiJob } from './run';

/** Recent WhatsApp message ids — avoid double-replies when Meta retries the webhook. */
const seenIds = new Map<string, number>();
const SEEN_TTL_MS = 60 * 60 * 1000;

function rememberMessage(id: string) {
  const now = Date.now();
  for (const [key, at] of seenIds) {
    if (now - at > SEEN_TTL_MS) seenIds.delete(key);
  }
  if (seenIds.has(id)) return false;
  seenIds.set(id, now);
  return true;
}

type WaInboundText = {
  from: string;
  id: string;
  text: string;
  contactName?: string;
};

/** Pull text messages out of a Meta Cloud API webhook body. */
export function parseWhatsAppInbound(body: unknown): WaInboundText[] {
  const root = body as {
    entry?: Array<{
      changes?: Array<{
        field?: string;
        value?: {
          contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>;
          messages?: Array<{
            from?: string;
            id?: string;
            type?: string;
            text?: { body?: string };
            button?: { text?: string };
            interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
          }>;
        };
      }>;
    }>;
  };

  const out: WaInboundText[] = [];
  for (const entry of root?.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field && change.field !== 'messages') continue;
      const value = change.value;
      if (!value?.messages?.length) continue;

      const nameByWa = new Map<string, string>();
      for (const contact of value.contacts || []) {
        const wa = String(contact.wa_id || '').trim();
        const name = String(contact.profile?.name || '').trim();
        if (wa && name) nameByWa.set(wa, name);
      }

      for (const msg of value.messages) {
        const from = String(msg.from || '').trim();
        const id = String(msg.id || '').trim();
        if (!from || !id) continue;

        let text = '';
        if (msg.type === 'text') text = String(msg.text?.body || '').trim();
        else if (msg.type === 'button') text = String(msg.button?.text || '').trim();
        else if (msg.type === 'interactive') {
          text = String(
            msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || '',
          ).trim();
        } else {
          // Media / unsupported — ask them to type for now.
          text = '';
        }

        out.push({
          from,
          id,
          text,
          contactName: nameByWa.get(from),
        });
      }
    }
  }
  return out;
}

/**
 * Bode WhatsApp concierge — reply inside the customer-care window (they messaged us).
 * Safe to fire-and-forget after acknowledging the webhook.
 */
export async function handleWhatsAppInbound(strapi: Core.Strapi, body: unknown) {
  if (!(await whatsappConfigured(strapi))) {
    strapi.log.info('Bode WhatsApp skipped: WhatsApp not configured / disabled');
    return { handled: 0, skipped: 'not_configured' as const };
  }

  const disabled = String(process.env.OJA_BODE_WHATSAPP || '1').trim() === '0';
  if (disabled) {
    strapi.log.info('Bode WhatsApp skipped: OJA_BODE_WHATSAPP=0');
    return { handled: 0, skipped: 'disabled' as const };
  }

  const messages = parseWhatsAppInbound(body);
  let handled = 0;

  for (const msg of messages) {
    if (!rememberMessage(msg.id)) {
      strapi.log.info(`Bode WhatsApp dedupe: ${msg.id}`);
      continue;
    }

    const userText =
      msg.text ||
      'Hi — I got your message, but I can only read text for now. Type what you need (stall, order, or listing).';

    const prompt = msg.contactName
      ? `From ${msg.contactName} (${msg.from}):\n${userText}`
      : `From ${msg.from}:\n${userText}`;

    try {
      const result = await runAiJob(strapi, {
        jobType: 'whatsapp_reply',
        message: prompt,
        agentId: 'bode',
      });
      result.agentId = 'bode';
      result.title = 'WhatsApp reply';
      result.output = {
        ...result.output,
        waFrom: msg.from,
        waMessageId: msg.id,
        contactName: msg.contactName || '',
        auto: true,
      };

      let reply = String(result.output?.reply || '').trim();
      if (!reply) {
        reply =
          'Hi on Oja — I can help find a stall, check an order, or draft a listing. What do you need?';
        result.output.reply = reply;
      }
      reply = reply.slice(0, 900);

      const sent = await sendWhatsAppText(strapi, { to: msg.from, body: reply });
      result.summary = `Bode replied on WhatsApp → ${sent.to}`;
      result.output.waOutMessageId = sent.messageId;

      await logAiJob(strapi, {
        jobType: 'whatsapp_reply',
        result,
        message: prompt,
        channel: 'whatsapp',
      });
      handled += 1;
    } catch (err) {
      strapi.log.warn(
        `Bode WhatsApp failed for ${msg.from}: ${(err as Error)?.message || err}`,
      );
      await logAiJob(strapi, {
        jobType: 'whatsapp_reply',
        result: {
          agentId: 'bode',
          status: 'failed',
          title: 'WhatsApp reply failed',
          summary: String((err as Error)?.message || err).slice(0, 280),
          output: { waFrom: msg.from, waMessageId: msg.id },
        },
        message: prompt,
        channel: 'whatsapp',
      }).catch(() => undefined);
    }
  }

  return { handled, total: messages.length };
}
