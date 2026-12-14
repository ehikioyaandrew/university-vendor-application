// Plugin factories are untyped in the users-permissions package.
// @ts-nocheck
import { sendInstantSms } from '../../api/ops/sms';
import { deliverTransactionalEmail, readTimedCode, sixDigitCode, storeTimedCode } from '../../api/ops/mail';
import {
  absoluteMediaUrl,
  buyerResetTemplate,
  emailHeroOrDefault,
  sellerResetTemplate,
  verifyEmailTemplate,
  welcomeBuyerTemplate,
} from '../../api/ops/email-templates';

function publicAvatar(avatar) {
  if (!avatar) return null;
  return {
    id: avatar.id,
    documentId: avatar.documentId,
    url: avatar.url,
    alternativeText: avatar.alternativeText || null,
    name: avatar.name,
  };
}

function publicUniversity(university) {
  if (!university) return null;
  const documentId =
    university.documentId || university.document_id || (typeof university.id === 'string' ? university.id : null);
  if (!documentId) return null;
  return {
    documentId,
    name: university.name,
    slug: university.slug,
    location: university.location ?? null,
    latitude: university.latitude ?? null,
    longitude: university.longitude ?? null,
    cover: publicAvatar(university.cover),
  };
}

async function universityHeroUrl(strapi, universityDocumentId?: string | null) {
  const id = String(universityDocumentId || '').trim();
  if (!id) return '';
  const row = await strapi.documents('api::university.university').findOne({
    documentId: id,
    populate: { cover: true },
  });
  return absoluteMediaUrl(row?.cover);
}

async function sellerStallHeroUrl(strapi, ownerId: number) {
  const shops = await strapi.documents('api::shop.shop').findMany({
    filters: { owner: { id: ownerId } },
    populate: { cover: true, university: { populate: ['cover'] } },
    limit: 1,
  });
  const shop = shops?.[0];
  return absoluteMediaUrl(shop?.cover) || absoluteMediaUrl(shop?.university?.cover) || '';
}

function isRealEmail(value: string) {
  const email = String(value || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return false;
  if (email.endsWith('@oja.local') || email.endsWith('@buyers.oja.local') || email.endsWith('@sellers.oja.local')) {
    return false;
  }
  return true;
}

function publicUser(user, university = null) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    phone: user.phone || null,
    contactEmail: user.contactEmail || null,
    displayName: user.displayName || null,
    provider: user.provider || 'local',
    confirmed: user.confirmed !== false,
    profileComplete: !!user.profileComplete,
    deliveryRunnerOptIn: !!user.deliveryRunnerOptIn,
    avatar: publicAvatar(user.avatar),
    university: publicUniversity(university),
    role: user.role
      ? typeof user.role === 'object'
        ? { type: user.role.type, name: user.role.name }
        : user.role
      : undefined,
  };
}

async function sendBuyerVerifyEmail(
  strapi,
  to: string,
  code: string,
  name?: string,
  heroImageUrl?: string,
) {
  const mail = verifyEmailTemplate({
    code,
    name,
    heroImageUrl: emailHeroOrDefault('student', heroImageUrl),
  });
  await deliverTransactionalEmail(strapi, { to, ...mail });
}

async function loadUniversity(strapi, userId) {
  const row = await strapi.db.query('plugin::users-permissions.user').findOne({
    where: { id: userId },
    populate: {
      role: true,
      avatar: true,
      university: { populate: ['cover'] },
    },
  });
  if (!row?.university) return row;
  // db.query sometimes omits documentId on relations — resolve so market can lock campus.
  if (!row.university.documentId && !row.university.document_id) {
    const uniId = row.university.id;
    if (uniId != null) {
      const listed = await strapi.documents('api::university.university').findMany({
        filters: { id: uniId },
        populate: { cover: true },
        limit: 1,
      });
      if (listed?.[0]) row.university = listed[0];
    }
  }
  return row;
}

/** Nigeria phones → 11 digits starting with 0 when possible. */
function normalizeNgPhone(raw: string) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) return digits;
  if (digits.length === 13 && digits.startsWith('234')) return `0${digits.slice(3)}`;
  if (digits.length === 10) return `0${digits}`;
  return digits;
}

function sellerPhoneKeys(raw: string) {
  const digits = String(raw || '').replace(/\D/g, '');
  const normalized = normalizeNgPhone(raw);
  const keys = new Set<string>();
  for (const d of [normalized, digits, normalized.startsWith('0') ? normalized.slice(1) : '']) {
    if (!d || d.length < 10) continue;
    keys.add(d);
    keys.add(`${d}@sellers.oja.local`);
    keys.add(`oja${d}`);
  }
  return [...keys];
}

function isSellerRow(row) {
  if (!row) return false;
  const email = String(row.email || '');
  const roleType = row.role?.type;
  if (roleType === 'customer' || roleType === 'oja_admin') return false;
  return (
    email.endsWith('@sellers.oja.local') ||
    String(row.username || '').startsWith('oja') ||
    roleType === 'authenticated' ||
    !roleType
  );
}

async function findSellerByPhone(strapi, raw: string) {
  const keys = sellerPhoneKeys(raw);
  for (const key of keys) {
    const row = await strapi.db.query('plugin::users-permissions.user').findOne({
      where: {
        $or: [{ email: key.toLowerCase() }, { username: key }, { phone: key }],
      },
      populate: ['role', 'university', 'avatar'],
    });
    if (isSellerRow(row)) return row;
  }
  return null;
}

async function findSellerByContactEmail(strapi, raw: string) {
  const email = String(raw || '').trim().toLowerCase();
  if (!isRealEmail(email)) return null;
  const row = await strapi.db.query('plugin::users-permissions.user').findOne({
    where: { contactEmail: email },
    populate: ['role', 'university', 'avatar'],
  });
  return isSellerRow(row) ? row : null;
}

async function findSellerForReset(strapi, raw: string) {
  const value = String(raw || '').trim();
  if (!value) return null;
  if (value.includes('@')) return findSellerByContactEmail(strapi, value);
  return findSellerByPhone(strapi, value);
}

async function sendSellerResetEmail(strapi, to: string, code: string, heroImageUrl?: string) {
  const mail = sellerResetTemplate({
    code,
    heroImageUrl: emailHeroOrDefault('stall', heroImageUrl),
  });
  await deliverTransactionalEmail(strapi, { to, ...mail });
}

async function sendBuyerResetEmail(
  strapi,
  to: string,
  code: string,
  name?: string,
  heroImageUrl?: string,
) {
  const mail = buyerResetTemplate({
    code,
    name,
    heroImageUrl: emailHeroOrDefault('student', heroImageUrl),
  });
  await deliverTransactionalEmail(strapi, { to, ...mail });
}

async function findBuyerForReset(strapi, raw: string) {
  const value = String(raw || '').trim();
  if (!value) return null;
  if (value.includes('@')) {
    const email = value.toLowerCase();
    if (!isRealEmail(email)) return null;
    const row = await strapi.db.query('plugin::users-permissions.user').findOne({
      where: { email },
      populate: ['role', 'university', 'avatar'],
    });
    return row?.role?.type === 'customer' ? row : null;
  }
  const digits = normalizeNgPhone(value);
  if (digits.length < 10) return null;
  const row = await strapi.db.query('plugin::users-permissions.user').findOne({
    where: { phone: digits },
    populate: ['role', 'university', 'avatar'],
  });
  return row?.role?.type === 'customer' ? row : null;
}

export default (plugin) => {
  const original = plugin.controllers.auth;

  plugin.controllers.auth = ({ strapi }) => {
    const auth = original({ strapi });

    auth.buyerRegister = async (ctx) => {
      const body = ctx.request.body ?? {};
      const digits = String(body.phone ?? '').replace(/\D/g, '');
      const name = String(body.name ?? '').trim();
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');
      const universityId = String(body.university || body.universityId || '').trim();
      if (digits.length < 10 || name.length < 2 || password.length < 6) {
        return ctx.badRequest('Name, phone, and a password of at least 6 characters are required');
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return ctx.badRequest('A real email address is required');
      }
      if (email.endsWith('@oja.local') || email.endsWith('@buyers.oja.local') || email.endsWith('@sellers.oja.local')) {
        return ctx.badRequest('Use your own email address');
      }

      const emailTaken = await strapi.db.query('plugin::users-permissions.user').findOne({ where: { email } });
      if (emailTaken) return ctx.badRequest('That email already has an account');

      const phoneTaken = await strapi.db.query('plugin::users-permissions.user').findOne({ where: { phone: digits } });
      if (phoneTaken) return ctx.badRequest('That phone already has a buyer account');

      const role = await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'customer' } });
      if (!role) return ctx.internalServerError('Buyer role is not ready');

      let university = null;
      if (universityId) {
        university = await strapi.documents('api::university.university').findOne({
          documentId: universityId,
          populate: { cover: true },
        });
        if (!university) return ctx.badRequest('Pick a campus from the list');
      }

      const code = sixDigitCode();
      const user = await strapi.plugin('users-permissions').service('user').add({
        username: `buyer${digits}`,
        email,
        password,
        phone: digits,
        displayName: name,
        confirmed: false,
        confirmationToken: storeTimedCode(code),
        provider: 'local',
        profileComplete: false,
        role: role.id,
        ...(university ? { university: university.id } : {}),
      });

      const heroImageUrl = absoluteMediaUrl(university?.cover);
      try {
        await sendBuyerVerifyEmail(strapi, email, code, name, heroImageUrl);
      } catch (error) {
        strapi.log.warn(`Buyer verify email failed: ${error?.message || error}`);
        return ctx.badRequest('Account created, but we could not send the verification email. Try resend in a minute.');
      }

      ctx.body = {
        needsEmailVerification: true,
        email,
        message: 'We sent a 6-digit code to your email. Enter it to finish signup.',
        user: publicUser(
          {
            ...user,
            phone: digits,
            displayName: name,
            email,
            confirmed: false,
            profileComplete: false,
            role,
          },
          university,
        ),
      };
    };

    auth.buyerVerifyEmail = async (ctx) => {
      const body = ctx.request.body ?? {};
      const email = String(body.email ?? '').trim().toLowerCase();
      const code = String(body.code ?? '').replace(/\D/g, '');
      if (!isRealEmail(email) || code.length !== 6) {
        return ctx.badRequest('Email and a 6-digit code are required');
      }

      const row = await strapi.db.query('plugin::users-permissions.user').findOne({
        where: { email },
        populate: ['role', 'university', 'avatar'],
      });
      if (!row) return ctx.badRequest('That email has no student account');
      const roleType = row.role?.type;
      if (roleType && roleType !== 'customer') {
        return ctx.badRequest('That account is not a student desk. Use the seller door.');
      }
      if (row.confirmed) {
        const jwt = strapi.plugin('users-permissions').service('jwt').issue({ id: row.id });
        ctx.body = { jwt, user: publicUser(row, row.university), alreadyVerified: true };
        return;
      }

      const stored = readTimedCode(row.confirmationToken);
      if (!stored || stored.expired) {
        return ctx.badRequest('That code expired. Request a new one.');
      }
      if (stored.code !== code) {
        return ctx.badRequest('That code did not match. Try again.');
      }

      await strapi.db.query('plugin::users-permissions.user').update({
        where: { id: row.id },
        data: { confirmed: true, confirmationToken: null },
      });
      const refreshed = await loadUniversity(strapi, row.id);
      try {
        const heroImageUrl =
          absoluteMediaUrl(refreshed?.university?.cover) ||
          (await universityHeroUrl(strapi, refreshed?.university?.documentId));
        await deliverTransactionalEmail(strapi, {
          to: email,
          ...welcomeBuyerTemplate({
            name: refreshed?.displayName || row.displayName,
            heroImageUrl: heroImageUrl || undefined,
          }),
        });
      } catch (error) {
        strapi.log.warn(`Welcome email skip: ${error?.message || error}`);
      }
      const jwt = strapi.plugin('users-permissions').service('jwt').issue({ id: row.id });
      ctx.body = {
        jwt,
        user: publicUser({ ...refreshed, confirmed: true }, refreshed?.university),
      };
    };

    auth.buyerResendVerifyEmail = async (ctx) => {
      const body = ctx.request.body ?? {};
      const email = String(body.email ?? '').trim().toLowerCase();
      if (!isRealEmail(email)) return ctx.badRequest('A real email address is required');

      const row = await strapi.db.query('plugin::users-permissions.user').findOne({
        where: { email },
        populate: ['role'],
      });
      // Avoid account enumeration.
      if (!row || row.role?.type !== 'customer') {
        ctx.body = { data: { ok: true, message: 'If that account needs verification, a new code was sent.' } };
        return;
      }
      if (row.confirmed) {
        ctx.body = { data: { ok: true, message: 'That email is already verified. You can log in.' } };
        return;
      }

      const code = sixDigitCode();
      await strapi.db.query('plugin::users-permissions.user').update({
        where: { id: row.id },
        data: { confirmationToken: storeTimedCode(code) },
      });
      try {
        const withCampus = await loadUniversity(strapi, row.id);
        const heroImageUrl =
          absoluteMediaUrl(withCampus?.university?.cover) ||
          (await universityHeroUrl(strapi, withCampus?.university?.documentId));
        await sendBuyerVerifyEmail(strapi, email, code, row.displayName, heroImageUrl);
      } catch (error) {
        strapi.log.warn(`Buyer resend verify failed: ${error?.message || error}`);
        return ctx.badRequest('Could not send the verification email. Try again shortly.');
      }
      ctx.body = {
        data: {
          ok: true,
          message: 'A new verification code was sent.',
        },
      };
    };

    auth.buyerLogin = async (ctx) => {
      const body = ctx.request.body ?? {};
      const password = String(body.password ?? '');
      const raw = String(body.phone ?? body.email ?? body.identifier ?? '').trim();
      if (!raw || password.length < 1) {
        return ctx.badRequest('Phone or email, and password are required');
      }

      const digits = normalizeNgPhone(raw);
      const emailGuess = raw.includes('@') ? raw.toLowerCase() : '';
      let row = null;
      if (emailGuess) {
        row = await strapi.db.query('plugin::users-permissions.user').findOne({
          where: { email: emailGuess },
          populate: ['role', 'university', 'avatar'],
        });
      } else if (digits.length >= 10) {
        const phoneKeys = [digits, digits.startsWith('0') ? digits.slice(1) : `0${digits}`];
        for (const phone of phoneKeys) {
          row = await strapi.db.query('plugin::users-permissions.user').findOne({
            where: { phone },
            populate: ['role', 'university', 'avatar'],
          });
          if (row) break;
        }
        // Legacy synthetic buyer emails from before real-email signup.
        if (!row) {
          for (const phone of phoneKeys) {
            row = await strapi.db.query('plugin::users-permissions.user').findOne({
              where: { email: `${phone}@buyers.oja.local` },
              populate: ['role', 'university', 'avatar'],
            });
            if (row) break;
          }
        }
      }
      if (!row?.password) return ctx.badRequest('Invalid phone/email or password');

      const valid = await strapi
        .plugin('users-permissions')
        .service('user')
        .validatePassword(password, row.password);
      if (!valid) return ctx.badRequest('Invalid phone/email or password');

      const roleType = row.role?.type;
      if (roleType && roleType !== 'customer') {
        return ctx.badRequest('That account is not a student desk. Use the seller door.');
      }

      if (row.confirmed === false && isRealEmail(row.email)) {
        ctx.status = 403;
        ctx.body = {
          error: {
            status: 403,
            name: 'ForbiddenError',
            message: 'Verify your email before signing in.',
          },
          needsEmailVerification: true,
          email: row.email,
        };
        return;
      }

      const jwt = strapi.plugin('users-permissions').service('jwt').issue({ id: row.id });
      ctx.body = {
        jwt,
        user: publicUser(row, row.university),
      };
    };

    /** Seller door — matches phone / oja{phone} / {phone}@sellers.oja.local variants. */
    auth.sellerLogin = async (ctx) => {
      const body = ctx.request.body ?? {};
      const password = String(body.password ?? '');
      const raw = String(body.phone ?? body.identifier ?? '').trim();
      if (!raw || password.length < 1) {
        return ctx.badRequest('Phone and password are required');
      }

      const row = await findSellerByPhone(strapi, raw);
      if (!row?.password) {
        return ctx.notFound('No seller account for that phone. Sign up as a stall first.');
      }

      const valid = await strapi
        .plugin('users-permissions')
        .service('user')
        .validatePassword(password, row.password);
      if (!valid) return ctx.badRequest('That phone and password did not match.');

      // Backfill normalized phone so later logins are simple.
      const normalized = normalizeNgPhone(raw);
      if (normalized.length >= 10 && row.phone !== normalized) {
        await strapi.db.query('plugin::users-permissions.user').update({
          where: { id: row.id },
          data: { phone: normalized },
        });
        row.phone = normalized;
      }

      const jwt = strapi.plugin('users-permissions').service('jwt').issue({ id: row.id });
      ctx.body = {
        jwt,
        user: publicUser(row, row.university),
      };
    };

    /** Stall signup — synthetic login email + real contactEmail for reset mail. */
    auth.sellerRegister = async (ctx) => {
      const body = ctx.request.body ?? {};
      const digits = normalizeNgPhone(body.phone ?? '');
      const name = String(body.name ?? '').trim();
      const password = String(body.password ?? '');
      const contactEmail = String(body.email ?? body.contactEmail ?? '').trim().toLowerCase();
      if (digits.length < 10 || password.length < 6) {
        return ctx.badRequest('Phone and a password of at least 6 characters are required');
      }
      if (contactEmail && !isRealEmail(contactEmail)) {
        return ctx.badRequest('Use a real email address');
      }
      if (contactEmail) {
        const emailTaken = await strapi.db.query('plugin::users-permissions.user').findOne({
          where: { contactEmail },
        });
        if (emailTaken) return ctx.badRequest('That email already has a stall account');
      }

      const phoneTaken = await findSellerByPhone(strapi, digits);
      if (phoneTaken) return ctx.badRequest('That phone already has a stall account');

      const role =
        (await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'authenticated' } })) ||
        (await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'public' } }));

      const user = await strapi.plugin('users-permissions').service('user').add({
        username: `oja${digits}`,
        email: `${digits}@sellers.oja.local`,
        password,
        phone: digits,
        displayName: name || undefined,
        contactEmail: contactEmail || undefined,
        confirmed: true,
        provider: 'local',
        ...(role ? { role: role.id } : {}),
      });
      const jwt = strapi.plugin('users-permissions').service('jwt').issue({ id: user.id });
      ctx.body = {
        jwt,
        user: publicUser({ ...user, phone: digits, displayName: name || null, contactEmail: contactEmail || null, role }),
      };
    };

    /** Email code when contactEmail exists; SMS fallback when configured. */
    /** Student desk: email a reset code (campus hero). Same response if missing — no enumeration. */
    auth.buyerForgotPassword = async (ctx) => {
      const body = ctx.request.body ?? {};
      const raw = String(body.email ?? body.phone ?? body.identifier ?? '').trim();
      if (!raw) return ctx.badRequest('Email or phone is required');

      const row = await findBuyerForReset(strapi, raw);
      if (!row) {
        ctx.body = {
          data: {
            ok: true,
            message: 'If that student account exists, a reset code was sent.',
          },
        };
        return;
      }

      const email = String(row.email || '').trim().toLowerCase();
      if (!isRealEmail(email)) {
        ctx.body = {
          data: {
            ok: false,
            message: 'That account has no email on file. Contact Oja ops to reset.',
          },
        };
        return;
      }

      const code = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = Date.now() + 10 * 60 * 1000;
      await strapi.db.query('plugin::users-permissions.user').update({
        where: { id: row.id },
        data: { resetPasswordToken: `${code}.${expiresAt}` },
      });

      try {
        const withCampus = await loadUniversity(strapi, row.id);
        const heroImageUrl =
          absoluteMediaUrl(withCampus?.university?.cover) ||
          (await universityHeroUrl(strapi, withCampus?.university?.documentId)) ||
          absoluteMediaUrl(withCampus?.avatar);
        await sendBuyerResetEmail(strapi, email, code, row.displayName || withCampus?.displayName, heroImageUrl);
      } catch (error) {
        strapi.log.warn(`Buyer reset email failed: ${error?.message || error}`);
        return ctx.badRequest('Could not send a reset code. Try again shortly.');
      }

      ctx.body = {
        data: {
          ok: true,
          emailSent: true,
          message: 'Reset code sent by email. Enter it with your new password on the student door.',
        },
      };
    };

    auth.buyerResetPassword = async (ctx) => {
      const body = ctx.request.body ?? {};
      const raw = String(body.email ?? body.phone ?? body.identifier ?? '').trim();
      const code = String(body.code ?? '').trim();
      const password = String(body.password ?? '');
      if (!raw || !code || password.length < 6) {
        return ctx.badRequest('Email or phone, 6-digit code, and a new password (6+ chars) are required');
      }

      const row = await findBuyerForReset(strapi, raw);
      if (!row?.resetPasswordToken) {
        return ctx.badRequest('That reset code is invalid or expired. Request a new one.');
      }

      const [savedCode, expiryRaw] = String(row.resetPasswordToken).split('.');
      const expiry = Number(expiryRaw || 0);
      if (!savedCode || savedCode !== code || !expiry || Date.now() > expiry) {
        return ctx.badRequest('That reset code is invalid or expired. Request a new one.');
      }

      await strapi.plugin('users-permissions').service('user').edit(row.id, {
        password,
        resetPasswordToken: null,
      });

      const refreshed = await loadUniversity(strapi, row.id);
      const jwt = strapi.plugin('users-permissions').service('jwt').issue({ id: row.id });
      ctx.body = {
        jwt,
        user: publicUser(refreshed || row, refreshed?.university || row.university),
      };
    };

    auth.sellerForgotPassword = async (ctx) => {
      const body = ctx.request.body ?? {};
      const raw = String(body.email ?? body.phone ?? body.identifier ?? '').trim();
      if (!raw) return ctx.badRequest('Email or phone is required');

      const row = await findSellerForReset(strapi, raw);
      // Same response whether missing or found — avoid account enumeration.
      if (!row) {
        ctx.body = {
          data: {
            ok: true,
            message: 'If that stall exists, a reset code was sent.',
          },
        };
        return;
      }

      const code = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = Date.now() + 10 * 60 * 1000;
      await strapi.db.query('plugin::users-permissions.user').update({
        where: { id: row.id },
        data: { resetPasswordToken: `${code}.${expiresAt}` },
      });

      const contactEmail = String(row.contactEmail || '').trim().toLowerCase();
      const phone = normalizeNgPhone(row.phone || (raw.includes('@') ? '' : raw));
      let emailSent = false;
      let smsSent = false;

      if (isRealEmail(contactEmail)) {
        try {
          const heroImageUrl = await sellerStallHeroUrl(strapi, row.id);
          await sendSellerResetEmail(strapi, contactEmail, code, heroImageUrl);
          emailSent = true;
        } catch (error) {
          strapi.log.warn(`Seller reset email failed: ${error?.message || error}`);
        }
      }

      if (!emailSent && phone.length >= 10) {
        try {
          await sendInstantSms(strapi, [
            {
              phone_number: phone,
              message: `Oja stall reset code: ${code}. Expires in 10 minutes. If you did not ask, ignore this.`,
            },
          ]);
          smsSent = true;
        } catch (error) {
          strapi.log.warn(`Seller reset SMS failed: ${error?.message || error}`);
        }
      }

      let message = 'If that stall exists, a reset code was sent.';
      if (emailSent && smsSent) message = 'Reset code sent by email (and SMS backup). Enter it with your new password.';
      else if (emailSent) message = 'Reset code sent by email. Enter it with your new password.';
      else if (smsSent) message = 'Reset code sent by SMS. Enter it with your new password.';
      else {
        message =
          'Could not send a reset code. Add a contact email on the stall, enable SMS, or ask Oja admin from Ops → stall peek.';
      }

      ctx.body = {
        data: {
          ok: true,
          message,
          emailSent,
          smsSent,
        },
      };
    };

    auth.sellerResetPassword = async (ctx) => {
      const body = ctx.request.body ?? {};
      const raw = String(body.email ?? body.phone ?? body.identifier ?? '').trim();
      const code = String(body.code ?? '').trim();
      const password = String(body.password ?? '');
      if (!raw || !code || password.length < 6) {
        return ctx.badRequest('Email or phone, 6-digit code, and a new password (6+ chars) are required');
      }

      const row = await findSellerForReset(strapi, raw);
      if (!row?.resetPasswordToken) {
        return ctx.badRequest('That reset code is invalid or expired. Request a new one.');
      }

      const [savedCode, expiryRaw] = String(row.resetPasswordToken).split('.');
      const expiry = Number(expiryRaw || 0);
      if (!savedCode || savedCode !== code || !expiry || Date.now() > expiry) {
        return ctx.badRequest('That reset code is invalid or expired. Request a new one.');
      }

      await strapi.plugin('users-permissions').service('user').edit(row.id, {
        password,
        resetPasswordToken: null,
      });

      if (!raw.includes('@')) {
        const normalized = normalizeNgPhone(raw);
        if (normalized.length >= 10) {
          await strapi.db.query('plugin::users-permissions.user').update({
            where: { id: row.id },
            data: { phone: normalized },
          });
        }
      }

      const refreshed = await loadUniversity(strapi, row.id);
      const jwt = strapi.plugin('users-permissions').service('jwt').issue({ id: row.id });
      ctx.body = {
        jwt,
        user: publicUser(refreshed, refreshed?.university),
        data: { ok: true },
      };
    };

    auth.socialStatus = async (ctx) => {
      const google = !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
      const facebook = !!(process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET);
      ctx.body = {
        data: {
          google,
          facebook,
          connectBase: '/api/connect',
        },
      };
    };

    auth.buyerProfile = async (ctx) => {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const row = await loadUniversity(strapi, user.id);
      if (!row) return ctx.unauthorized();
      ctx.body = { data: publicUser(row, row.university) };
    };

    auth.updateBuyerProfile = async (ctx) => {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();

      const body = ctx.request.body?.data ?? ctx.request.body ?? {};
      const displayName = String(body.displayName ?? body.name ?? '').trim();
      const phoneRaw = body.phone != null ? String(body.phone).replace(/\D/g, '') : null;
      const universityId = String(body.university || body.universityId || '').trim();
      const avatarId = body.avatar != null && body.avatar !== '' ? Number(body.avatar) : null;

      const patch: Record<string, unknown> = {};
      if (displayName.length >= 2) patch.displayName = displayName;
      if (phoneRaw && phoneRaw.length >= 10) patch.phone = phoneRaw;
      if (Number.isFinite(avatarId) && avatarId > 0) patch.avatar = avatarId;
      if (typeof body.deliveryRunnerOptIn === 'boolean') {
        patch.deliveryRunnerOptIn = body.deliveryRunnerOptIn;
      }

      let university = null;
      if (universityId) {
        university = await strapi.documents('api::university.university').findOne({
          documentId: universityId,
        });
        if (!university) return ctx.badRequest('Pick a campus from the list');
        patch.university = university.id;
      }

      const current = await loadUniversity(strapi, user.id);
      if (!current) return ctx.unauthorized();

      const nextName = patch.displayName || current.displayName || '';
      const nextPhone = patch.phone || current.phone || '';
      const nextEmail = String(current.email || '').trim();
      const nextUni = university || current.university;
      const nextAvatar = patch.avatar || current.avatar;
      if (nextName.length < 2) {
        return ctx.badRequest('Display name is required');
      }
      if (!isRealEmail(nextEmail)) {
        return ctx.badRequest('A real email address is required on your student account');
      }
      if (!nextAvatar) {
        return ctx.badRequest('Profile photo is required so stalls can recognize you at pickup');
      }
      if (!nextUni) {
        return ctx.badRequest('Pick your campus');
      }
      if (nextPhone.length < 10) {
        return ctx.badRequest('Add a Nigerian phone so stalls can reach you at pickup');
      }
      const complete = true;
      patch.profileComplete = complete;

      await strapi.db.query('plugin::users-permissions.user').update({
        where: { id: user.id },
        data: patch,
      });

      const refreshed = await loadUniversity(strapi, user.id);
      ctx.body = { data: publicUser(refreshed, refreshed?.university) };
    };

    const originalCallback = auth.callback;
    auth.callback = async (ctx) => {
      await originalCallback(ctx);
      if (ctx.status >= 400 || !ctx.body?.user?.id) return;

      const customer = await strapi.db.query('plugin::users-permissions.role').findOne({
        where: { type: 'customer' },
      });
      const row = await strapi.db.query('plugin::users-permissions.user').findOne({
        where: { id: ctx.body.user.id },
        populate: ['role', 'university'],
      });
      if (!row) return;

      const isSellerEmail = String(row.email || '').endsWith('@sellers.oja.local');
      const roleType = row.role?.type;
      // Social students usually land as "authenticated"; promote them to customer.
      // Provider already verified the email — mark confirmed so OTP gate does not block them.
      const socialPatch: Record<string, unknown> = {};
      if (customer && !isSellerEmail && roleType !== 'oja_admin' && roleType !== 'customer') {
        socialPatch.role = customer.id;
      }
      if (!isSellerEmail && row.confirmed === false) {
        socialPatch.confirmed = true;
        socialPatch.confirmationToken = null;
      }
      if (Object.keys(socialPatch).length) {
        await strapi.db.query('plugin::users-permissions.user').update({
          where: { id: row.id },
          data: socialPatch,
        });
      }

      const refreshed = await loadUniversity(strapi, row.id);
      ctx.body = {
        jwt: ctx.body.jwt,
        user: publicUser(refreshed, refreshed?.university),
      };

      // OAuth provider callbacks are GET; POST /auth/local must keep JSON for Angular
      // (/ops, seller, buyer). Redirecting POSTs breaks ops login through CloudFront.
      const web = String(process.env.WEB_URL || '').replace(/\/$/, '');
      const isOAuthGet = String(ctx.request?.method || '').toUpperCase() === 'GET';
      const wantsRedirect = isOAuthGet && ctx.query?.redirect !== 'json' && web;
      if (wantsRedirect && ctx.body.jwt) {
        const next = encodeURIComponent(String(ctx.query?.next || '/account'));
        ctx.redirect(`${web}/auth/callback?jwt=${encodeURIComponent(ctx.body.jwt)}&next=${next}`);
      }
    };

    return auth;
  };

  plugin.routes['content-api'].routes.unshift(
    {
      method: 'POST',
      path: '/auth/buyer/register',
      handler: 'auth.buyerRegister',
      config: { prefix: '', auth: false },
    },
    {
      method: 'POST',
      path: '/auth/buyer/login',
      handler: 'auth.buyerLogin',
      config: { prefix: '', auth: false },
    },
    {
      method: 'POST',
      path: '/auth/buyer/verify-email',
      handler: 'auth.buyerVerifyEmail',
      config: { prefix: '', auth: false },
    },
    {
      method: 'POST',
      path: '/auth/buyer/resend-verify-email',
      handler: 'auth.buyerResendVerifyEmail',
      config: { prefix: '', auth: false },
    },
    {
      method: 'POST',
      path: '/auth/buyer/forgot-password',
      handler: 'auth.buyerForgotPassword',
      config: { prefix: '', auth: false },
    },
    {
      method: 'POST',
      path: '/auth/buyer/reset-password',
      handler: 'auth.buyerResetPassword',
      config: { prefix: '', auth: false },
    },
    {
      method: 'POST',
      path: '/auth/seller/login',
      handler: 'auth.sellerLogin',
      config: { prefix: '', auth: false },
    },
    {
      method: 'POST',
      path: '/auth/seller/register',
      handler: 'auth.sellerRegister',
      config: { prefix: '', auth: false },
    },
    {
      method: 'POST',
      path: '/auth/seller/forgot-password',
      handler: 'auth.sellerForgotPassword',
      config: { prefix: '', auth: false },
    },
    {
      method: 'POST',
      path: '/auth/seller/reset-password',
      handler: 'auth.sellerResetPassword',
      config: { prefix: '', auth: false },
    },
    {
      method: 'GET',
      path: '/auth/social-status',
      handler: 'auth.socialStatus',
      config: { prefix: '', auth: false },
    },
    {
      method: 'GET',
      path: '/auth/buyer/me',
      handler: 'auth.buyerProfile',
      // auth: {} = any logged-in JWT (no extra role permission checkbox).
      config: { prefix: '', auth: {} },
    },
    {
      method: 'PUT',
      path: '/auth/buyer/profile',
      handler: 'auth.updateBuyerProfile',
      config: { prefix: '', auth: {} },
    },
  );

  return plugin;
};
