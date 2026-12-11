type BrevoSender = { name: string; email: string };

export function brevoConfigured() {
  return Boolean(String(process.env.BREVO_API_KEY || '').trim());
}

function apiKey() {
  return String(process.env.BREVO_API_KEY || '').trim();
}

export function brevoSender(): BrevoSender | null {
  const email = String(process.env.BREVO_FROM_EMAIL || '').trim();
  const name = String(process.env.BREVO_FROM_NAME || 'Oja').trim() || 'Oja';
  if (email.includes('@')) return { name, email };
  const raw = String(process.env.SMTP_FROM || '').trim();
  const match = raw.match(/^(.*)<([^>]+)>$/);
  if (match?.[2]?.includes('@')) {
    return { name: match[1].trim().replace(/^"|"$/g, '') || name, email: match[2].trim() };
  }
  if (raw.includes('@')) return { name, email: raw };
  return null;
}

export function nigeriaPhone(value: unknown) {
  const digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('234') && digits.length >= 13 && digits.length <= 15) return digits;
  if (digits.startsWith('0') && digits.length === 11) return `234${digits.slice(1)}`;
  if (digits.length === 10) return `234${digits}`;
  return '';
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function brevoPost(path: string, body: Record<string, unknown>) {
  const key = apiKey();
  if (!key) return;
  const response = await fetch(`https://api.brevo.com/v3${path}`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': key,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Brevo ${path} failed (${response.status}): ${detail.slice(0, 240)}`);
  }
}

export async function sendBrevoEmail(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}) {
  const sender = brevoSender();
  if (!brevoConfigured() || !sender || !input.to) return false;
  const html = input.html || `<p>${escapeHtml(input.text).replace(/\n/g, '<br>')}</p>`;
  await brevoPost('/smtp/email', {
    sender,
    to: [{ email: input.to }],
    subject: input.subject,
    htmlContent: html,
    textContent: input.text,
    replyTo: {
      email: String(process.env.BREVO_REPLY_TO || process.env.SMTP_REPLY_TO || sender.email).trim() || sender.email,
      name: sender.name,
    },
  });
  return true;
}

export async function sendBrevoSms(input: { to: string; content: string; tag?: string }) {
  const recipient = nigeriaPhone(input.to);
  if (!brevoConfigured() || !recipient) return false;
  const sender = String(process.env.BREVO_SMS_SENDER || 'OjaCampus')
    .replace(/[^A-Za-z]/g, '')
    .slice(0, 11);
  if (sender.length < 3) return false;
  const content = input.content.replace(/₦/g, 'NGN').slice(0, 320);
  await brevoPost('/transactionalSMS/send', {
    sender,
    recipient,
    content,
    type: 'transactional',
    tag: input.tag || 'oja-order',
    unicodeEnabled: /[^\x00-\x7F]/.test(content),
  });
  return true;
}
