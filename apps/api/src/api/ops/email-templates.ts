function escapeHtml(value: string) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function webBase() {
  return String(process.env.WEB_URL || 'https://staging.ojaoncampus.com').replace(/\/$/, '');
}

/** Branded email heroes on the web CDN — student vs stall must never look the same. */
export function defaultEmailHero(kind: 'student' | 'stall') {
  const base = webBase();
  return kind === 'student' ? `${base}/hero/campus-crowd.jpg` : `${base}/hero/street-grill.jpg`;
}

export function emailHeroOrDefault(kind: 'student' | 'stall', heroImageUrl?: string | null) {
  const custom = String(heroImageUrl || '').trim();
  return custom || defaultEmailHero(kind);
}

/** Absolute URL for Strapi/CDN media — empty when missing (email clients need https). */
export function absoluteMediaUrl(file?: { url?: string | null } | string | null) {
  const raw = typeof file === 'string' ? file : String(file?.url || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  const base = String(process.env.AWS_CDN_URL || process.env.PUBLIC_URL || webBase()).replace(/\/$/, '');
  if (!base) return '';
  return raw.startsWith('/') ? `${base}${raw}` : `${base}/${raw}`;
}

function heroRow(heroImageUrl?: string) {
  const src = escapeHtml(String(heroImageUrl || '').trim());
  if (!src) return '';
  return `<tr>
            <td style="padding:0;line-height:0;font-size:0;">
              <img src="${src}" width="560" alt="" style="display:block;width:100%;max-width:560px;height:auto;border:0;" />
            </td>
          </tr>`;
}

/** Shared Oja layout — table HTML for inbox clients. */
export function ojaEmailShell(input: { title: string; preheader?: string; bodyHtml: string; heroImageUrl?: string }) {
  const title = escapeHtml(input.title);
  const preheader = escapeHtml(input.preheader || '');
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#f4f0ea;color:#1a1410;font-family:Georgia,'Times New Roman',serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f0ea;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fffdf9;border:1px solid #e6ddd2;border-radius:18px;overflow:hidden;">
          <tr>
            <td style="padding:22px 24px 10px;background:linear-gradient(135deg,#ff7a18 0%,#e85d04 100%);">
              <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#fff7ed;">Oja</p>
              <h1 style="margin:8px 0 0;font-size:26px;line-height:1.2;font-weight:700;color:#ffffff;">${title}</h1>
            </td>
          </tr>
          ${heroRow(input.heroImageUrl)}
          <tr>
            <td style="padding:24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#2b2118;">
              ${input.bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:0 24px 22px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#8a7a6b;">
              Campus market mail from Oja · <a href="${escapeHtml(webBase())}" style="color:#e85d04;text-decoration:none;">ojaoncampus.com</a><br />
              © ${year} PAVLAB TECHNOLOGIES LTD
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function verifyEmailTemplate(input: { name?: string; code: string; heroImageUrl?: string }) {
  const name = escapeHtml(input.name || 'there');
  const code = escapeHtml(input.code);
  const subject = 'Your Oja verification code';
  const text = `Hi ${input.name || 'there'},\n\nYour Oja verification code is ${input.code}. It expires in 10 minutes.\nIf you did not create a student account, ignore this email.`;
  const html = ojaEmailShell({
    title: 'Confirm your email',
    preheader: `Code ${input.code} — expires in 10 minutes`,
    heroImageUrl: emailHeroOrDefault('student', input.heroImageUrl),
    bodyHtml: `
      <p style="margin:0 0 14px;">Hi ${name},</p>
      <p style="margin:0 0 18px;">Enter this code on Oja to finish creating your student account.</p>
      <p style="margin:0 0 18px;text-align:center;">
        <span style="display:inline-block;padding:14px 22px;border-radius:14px;background:#1a1410;color:#fff7ed;font-size:28px;font-weight:800;letter-spacing:0.28em;font-family:Arial,Helvetica,sans-serif;">${code}</span>
      </p>
      <p style="margin:0;color:#6b5b4d;font-size:13px;">Expires in 10 minutes. If you did not sign up, you can ignore this email.</p>
    `,
  });
  return { subject, text, html };
}

export function welcomeBuyerTemplate(input: { name?: string; heroImageUrl?: string }) {
  const name = escapeHtml(input.name || 'there');
  const subject = 'Welcome to Oja';
  const market = `${webBase()}/market`;
  const text = `Hi ${input.name || 'there'},\n\nYour email is confirmed. Finish your campus profile, then browse stalls that are open now.\n${market}`;
  const html = ojaEmailShell({
    title: 'You are in',
    preheader: 'Finish your campus profile and start shopping',
    heroImageUrl: emailHeroOrDefault('student', input.heroImageUrl),
    bodyHtml: `
      <p style="margin:0 0 14px;">Hi ${name},</p>
      <p style="margin:0 0 18px;">Your email is confirmed. Finish your campus profile, then browse stalls that are open now.</p>
      <p style="margin:0;">
        <a href="${escapeHtml(market)}" style="display:inline-block;padding:12px 18px;border-radius:999px;background:#e85d04;color:#ffffff;font-weight:800;text-decoration:none;font-family:Arial,Helvetica,sans-serif;">Open market</a>
      </p>
    `,
  });
  return { subject, text, html };
}

/** Student desk password reset — campus crowd hero (never the stall grill). */
export function buyerResetTemplate(input: { code: string; name?: string; heroImageUrl?: string }) {
  const name = escapeHtml(input.name || 'there');
  const code = escapeHtml(input.code);
  const subject = 'Oja student reset code';
  const text = `Hi ${input.name || 'there'},\n\nYour Oja student reset code is ${input.code}. It expires in 10 minutes.\nUse it with your new password on the student door.\nIf you did not ask for this, ignore this email.`;
  const html = ojaEmailShell({
    title: 'Student reset code',
    preheader: `Code ${input.code} — expires in 10 minutes`,
    heroImageUrl: emailHeroOrDefault('student', input.heroImageUrl),
    bodyHtml: `
      <p style="margin:0 0 14px;">Hi ${name},</p>
      <p style="margin:0 0 18px;">Use this code with your new password on the student door.</p>
      <p style="margin:0 0 18px;text-align:center;">
        <span style="display:inline-block;padding:14px 22px;border-radius:14px;background:#1a1410;color:#fff7ed;font-size:28px;font-weight:800;letter-spacing:0.28em;font-family:Arial,Helvetica,sans-serif;">${code}</span>
      </p>
      <p style="margin:0;color:#6b5b4d;font-size:13px;">Expires in 10 minutes. If you did not ask for this, ignore this email.</p>
    `,
  });
  return { subject, text, html };
}

/** Stall seller password reset — street grill hero (never the student campus shot). */
export function sellerResetTemplate(input: { code: string; heroImageUrl?: string }) {
  const code = escapeHtml(input.code);
  const subject = 'Oja stall reset code';
  const text = `Your Oja stall reset code is ${input.code}. It expires in 10 minutes. If you did not ask for this, ignore this email.`;
  const html = ojaEmailShell({
    title: 'Stall reset code',
    preheader: `Code ${input.code} — expires in 10 minutes`,
    heroImageUrl: emailHeroOrDefault('stall', input.heroImageUrl),
    bodyHtml: `
      <p style="margin:0 0 18px;">Use this code with your new password on the seller door.</p>
      <p style="margin:0 0 18px;text-align:center;">
        <span style="display:inline-block;padding:14px 22px;border-radius:14px;background:#1a1410;color:#fff7ed;font-size:28px;font-weight:800;letter-spacing:0.28em;font-family:Arial,Helvetica,sans-serif;">${code}</span>
      </p>
      <p style="margin:0;color:#6b5b4d;font-size:13px;">Expires in 10 minutes. If you did not ask for this, ignore this email.</p>
    `,
  });
  return { subject, text, html };
}

export function orderPaidBuyerTemplate(input: {
  body: string;
  orderCode?: string;
  pickupCode?: string;
  heroImageUrl?: string;
}) {
  const code = escapeHtml(input.orderCode || '');
  const pickup = escapeHtml(input.pickupCode || '');
  const subject = `Your Oja order ${input.orderCode || ''} is paid`.trim();
  const text = [input.body, pickup ? `Show this pickup code at the stall: ${input.pickupCode}` : '', 'Keep the code until the stall hands the order over.']
    .filter(Boolean)
    .join('\n');
  const html = ojaEmailShell({
    title: code ? `Order ${code} paid` : 'Order paid',
    preheader: pickup ? `Pickup code ${input.pickupCode}` : 'Payment received',
    heroImageUrl: input.heroImageUrl,
    bodyHtml: `
      <p style="margin:0 0 14px;">${escapeHtml(input.body).replace(/\n/g, '<br>')}</p>
      ${
        pickup
          ? `<p style="margin:0 0 14px;padding:14px 16px;border-radius:14px;background:#fff4eb;border:1px solid #ffd7b8;font-family:Arial,Helvetica,sans-serif;">
              <strong style="display:block;font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#9a3412;">Pickup code</strong>
              <span style="font-size:28px;font-weight:800;letter-spacing:0.2em;color:#1a1410;">${pickup}</span>
            </p>
            <p style="margin:0;color:#6b5b4d;font-size:13px;">Show this code at the stall. Keep it until they hand the order over.</p>`
          : ''
      }
    `,
  });
  return { subject, text, html };
}

export function orderPaidStallTemplate(input: {
  title: string;
  body: string;
  orderCode?: string;
  heroImageUrl?: string;
}) {
  const code = escapeHtml(input.orderCode || '');
  const subject = `Paid order ${input.orderCode || ''}`.trim();
  const text = `${input.title}\n${input.body}\nOpen Oja to prepare it.`;
  const html = ojaEmailShell({
    title: code ? `Paid · ${code}` : 'Paid order',
    preheader: 'Start preparing this order',
    heroImageUrl: input.heroImageUrl,
    bodyHtml: `
      <p style="margin:0 0 10px;font-weight:800;">${escapeHtml(input.title)}</p>
      <p style="margin:0 0 18px;">${escapeHtml(input.body).replace(/\n/g, '<br>')}</p>
      <p style="margin:0;">
        <a href="${escapeHtml(`${webBase()}/dashboard/orders`)}" style="display:inline-block;padding:12px 18px;border-radius:999px;background:#e85d04;color:#ffffff;font-weight:800;text-decoration:none;font-family:Arial,Helvetica,sans-serif;">Open orders</a>
      </p>
    `,
  });
  return { subject, text, html };
}

export function orderStatusBuyerTemplate(input: {
  status: string;
  copy: string;
  orderCode?: string;
  pickupCode?: string;
  heroImageUrl?: string;
}) {
  const code = escapeHtml(input.orderCode || '');
  const pickup = escapeHtml(input.pickupCode || '');
  const subject = `Oja order ${input.orderCode || ''} ${input.status}`.trim();
  const text = [
    `Your Oja order ${input.orderCode || ''} ${input.copy}.`.replace(/\s+/g, ' ').trim(),
    input.status === 'ready' && input.pickupCode ? `Show this pickup code at the stall: ${input.pickupCode}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const html = ojaEmailShell({
    title: code ? `Order ${code}` : 'Order update',
    preheader: input.copy,
    heroImageUrl: input.heroImageUrl,
    bodyHtml: `
      <p style="margin:0 0 14px;">Your order ${code ? `<strong>${code}</strong> ` : ''}${escapeHtml(input.copy)}.</p>
      ${
        input.status === 'ready' && pickup
          ? `<p style="margin:0;padding:14px 16px;border-radius:14px;background:#fff4eb;border:1px solid #ffd7b8;font-family:Arial,Helvetica,sans-serif;">
              <strong style="display:block;font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#9a3412;">Pickup code</strong>
              <span style="font-size:28px;font-weight:800;letter-spacing:0.2em;color:#1a1410;">${pickup}</span>
            </p>`
          : ''
      }
    `,
  });
  return { subject, text, html };
}

export function problemReportedStallTemplate(input: {
  body: string;
  orderCode?: string;
  heroImageUrl?: string;
}) {
  const code = escapeHtml(input.orderCode || '');
  const subject = `Problem reported${input.orderCode ? ` on ${input.orderCode}` : ''}`;
  const text = `${input.body}\nOpen Oja orders to review it.`;
  const html = ojaEmailShell({
    title: code ? `Problem · ${code}` : 'Problem reported',
    preheader: 'A buyer reported a problem on an order',
    heroImageUrl: input.heroImageUrl,
    bodyHtml: `
      <p style="margin:0 0 18px;">${escapeHtml(input.body).replace(/\n/g, '<br>')}</p>
      <p style="margin:0;">
        <a href="${escapeHtml(`${webBase()}/dashboard/orders`)}" style="display:inline-block;padding:12px 18px;border-radius:999px;background:#e85d04;color:#ffffff;font-weight:800;text-decoration:none;font-family:Arial,Helvetica,sans-serif;">Review order</a>
      </p>
    `,
  });
  return { subject, text, html };
}
