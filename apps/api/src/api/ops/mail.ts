import type { Core } from '@strapi/strapi';
import { brevoConfigured, sendBrevoEmail } from './brevo';

export async function deliverTransactionalEmail(
  strapi: Core.Strapi,
  input: { to: string; subject: string; text: string; html?: string },
) {
  if (!input.to) return false;
  if (brevoConfigured()) {
    try {
      if (await sendBrevoEmail(input)) return true;
      strapi.log.warn('Brevo email skipped: set BREVO_FROM_EMAIL to a verified sender');
    } catch (err) {
      strapi.log.warn(`Brevo email skip: ${(err as Error)?.message || err}`);
    }
  }
  if (!String(process.env.SMTP_HOST || '').trim() && !String(process.env.BREVO_SMTP_LOGIN || '').trim()) {
    strapi.log.info('Email skipped: BREVO_API_KEY and SMTP are not set');
    return false;
  }
  await strapi.plugin('email').service('email').send({
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: input.html || `<p>${input.text.replace(/\n/g, '<br>')}</p>`,
  });
  return true;
}

export function sixDigitCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function storeTimedCode(code: string, ttlMs = 10 * 60 * 1000) {
  return `${code}.${Date.now() + ttlMs}`;
}

export function readTimedCode(raw: unknown) {
  const value = String(raw || '');
  const [code, expRaw] = value.split('.');
  const expiresAt = Number(expRaw || 0);
  if (!code || !expiresAt) return null;
  if (Date.now() > expiresAt) return { code, expired: true as const };
  return { code, expired: false as const };
}
