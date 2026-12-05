import type { Core } from '@strapi/strapi';
import { normalizeNgPhone } from './squad';

const GRAPH = 'https://graph.facebook.com/v21.0';

type OpsWhatsApp = {
  whatsappEnabled?: boolean | null;
  whatsappPhoneNumberId?: string | null;
  whatsappAccessToken?: string | null;
  whatsappBusinessAccountId?: string | null;
  whatsappVerifyToken?: string | null;
} | null;

async function getOps(strapi: Core.Strapi) {
  const rows = await strapi.documents('api::ops.ops').findMany({ limit: 1 });
  return (rows?.[0] as OpsWhatsApp & { documentId?: string }) || null;
}

/** E.164 without plus for Cloud API (e.g. 2348056089107). */
export function toWhatsAppRecipient(raw: string) {
  const local = normalizeNgPhone(raw);
  if (local.length === 11 && local.startsWith('0')) return `234${local.slice(1)}`;
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('234') && digits.length >= 13) return digits;
  return digits;
}

/** Free deep link — no Meta API required. */
export function waMeLink(phone: string, text = '') {
  const to = toWhatsAppRecipient(phone);
  const q = text.trim() ? `?text=${encodeURIComponent(text.trim())}` : '';
  return to ? `https://wa.me/${to}${q}` : '';
}

export async function whatsappConfigured(strapi: Core.Strapi) {
  const ops = await getOps(strapi);
  return !!(
    ops?.whatsappEnabled &&
    String(ops.whatsappPhoneNumberId || '').trim() &&
    String(ops.whatsappAccessToken || '').trim()
  );
}

export async function sendWhatsAppText(
  strapi: Core.Strapi,
  input: { to: string; body: string },
) {
  const ops = await getOps(strapi);
  if (!ops?.whatsappEnabled) throw new Error('Turn on WhatsApp in Ops → Squad / WhatsApp settings');
  const phoneId = String(ops.whatsappPhoneNumberId || '').trim();
  const token = String(ops.whatsappAccessToken || '').trim();
  if (!phoneId || !token) throw new Error('Add WhatsApp Phone number ID and access token');

  const to = toWhatsAppRecipient(input.to);
  const body = String(input.body || '').trim();
  if (!to || body.length < 1) throw new Error('Need a phone and message body');

  // Session/service message — only works if the user messaged you in the last ~24h.
  const res = await fetch(`${GRAPH}/${phoneId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { preview_url: false, body },
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    messages?: Array<{ id?: string }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(json?.error?.message || `WhatsApp send failed (${res.status})`);
  }
  return { messageId: json.messages?.[0]?.id || '', to };
}

/** Live Meta utility template: oja_order_paid (en). Rejected: oja_new_order — do not use. */
export async function sendWhatsAppTemplate(
  strapi: Core.Strapi,
  input: {
    to: string;
    template: string;
    language?: string;
    bodyParams?: string[];
  },
) {
  const ops = await getOps(strapi);
  if (!ops?.whatsappEnabled) throw new Error('Turn on WhatsApp in Ops → Squad / WhatsApp settings');
  const phoneId = String(ops.whatsappPhoneNumberId || '').trim();
  const token = String(ops.whatsappAccessToken || '').trim();
  if (!phoneId || !token) throw new Error('Add WhatsApp Phone number ID and access token');

  const to = toWhatsAppRecipient(input.to);
  const name = String(input.template || '').trim();
  if (!to || !name) throw new Error('Need a phone and template name');

  const components =
    input.bodyParams && input.bodyParams.length
      ? [
          {
            type: 'body',
            parameters: input.bodyParams.map((text) => ({ type: 'text', text: String(text) })),
          },
        ]
      : undefined;

  const res = await fetch(`${GRAPH}/${phoneId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name,
        language: { code: input.language || 'en' },
        ...(components ? { components } : {}),
      },
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    messages?: Array<{ id?: string }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(json?.error?.message || `WhatsApp template failed (${res.status})`);
  }
  return { messageId: json.messages?.[0]?.id || '', to, template: name };
}

export async function verifyWhatsAppWebhook(
  strapi: Core.Strapi,
  query: { 'hub.mode'?: string; 'hub.verify_token'?: string; 'hub.challenge'?: string },
) {
  const ops = await getOps(strapi);
  const expected = String(ops?.whatsappVerifyToken || process.env.WHATSAPP_VERIFY_TOKEN || '').trim();
  if (
    query['hub.mode'] === 'subscribe' &&
    expected &&
    query['hub.verify_token'] === expected &&
    query['hub.challenge']
  ) {
    return String(query['hub.challenge']);
  }
  return null;
}
