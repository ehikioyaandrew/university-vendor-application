import type { Core } from '@strapi/strapi';
import { getOps } from './settings';

/**
 * SMS only — Squad's VAS messaging API is the current SMS carrier.
 * It is NOT a payment gateway: online payments are Paystack-only (see paystack.ts).
 * DB columns keep their historical names (squadSecretKey, squadMode, squadSmsEnabled, squadSenderId).
 */
type SmsMode = 'sandbox' | 'live';

function smsBaseUrl(mode: SmsMode = 'sandbox') {
  return mode === 'live' ? 'https://api-d.squadco.com' : 'https://sandbox-api-d.squadco.com';
}

export function normalizeNgPhone(raw: string) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) return digits;
  if (digits.length === 13 && digits.startsWith('234')) return `0${digits.slice(3)}`;
  if (digits.length === 10) return `0${digits}`;
  return digits;
}

/** Squad sometimes returns message as a string, sometimes as a nested object. */
function formatSmsMessage(message: unknown, status: number) {
  if (typeof message === 'string' && message.trim()) return message.trim();
  if (message && typeof message === 'object') {
    const row = message as Record<string, unknown>;
    const nested = row.message || row.error || row.msg || row.description || row.detail;
    if (typeof nested === 'string' && nested.trim()) return nested.trim();
    try {
      return JSON.stringify(message);
    } catch {
      /* ignore */
    }
  }
  return `SMS provider request failed (${status})`;
}

async function smsFetch(
  strapi: Core.Strapi,
  path: string,
  init: RequestInit & { method?: string } = {},
) {
  const ops = await getOps(strapi);
  if (!ops?.squadSecretKey) throw new Error('Add your SMS provider secret key in Admin → Settings → SMS');
  const base = smsBaseUrl((ops.squadMode as SmsMode) || 'sandbox');
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${ops.squadSecretKey}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const json = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    message?: unknown;
    data?: Record<string, any>;
  };
  if (!response.ok || json?.success === false) {
    throw new Error(formatSmsMessage(json?.message, response.status));
  }
  return json;
}

/** Instant SMS — also used for small bulk batches. ~₦5.41 per unit. */
export async function sendInstantSms(
  strapi: Core.Strapi,
  messages: Array<{ phone_number: string; message: string }>,
) {
  const ops = await getOps(strapi);
  if (!ops?.squadSmsEnabled) throw new Error('Turn on SMS in Admin → Settings');
  const senderId = String(ops.squadSenderId || '').trim();
  if (!senderId) throw new Error('Add your SMS sender ID in Admin → Settings');
  const cleaned = messages
    .map((row) => ({
      phone_number: normalizeNgPhone(row.phone_number),
      message: String(row.message || '').trim(),
    }))
    .filter((row) => row.phone_number.length >= 10 && row.message.length > 0);
  if (!cleaned.length) throw new Error('No valid phone numbers to message');

  // Batches keep payloads small.
  const chunks: typeof cleaned[] = [];
  for (let i = 0; i < cleaned.length; i += 40) chunks.push(cleaned.slice(i, i + 40));
  const results = [];
  for (const chunk of chunks) {
    const json = await smsFetch(strapi, '/sms/send/instant', {
      method: 'POST',
      body: JSON.stringify({ sender_id: senderId, messages: chunk }),
    });
    results.push(json?.data ?? json);
  }
  return { senderId, sent: cleaned.length, batches: results };
}

export async function createSmsTemplate(
  strapi: Core.Strapi,
  input: { name: string; description: string; message: string },
) {
  const json = await smsFetch(strapi, '/sms/template', {
    method: 'POST',
    body: JSON.stringify({
      name: input.name,
      description: input.description || input.name,
      message: input.message,
    }),
  });
  return String(json?.data?.id || json?.data?.template_id || json?.data?._id || '');
}
