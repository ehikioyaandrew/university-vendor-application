import type { Core } from '@strapi/strapi';

const allowedMediaTypes = [
  'image/*',
  'video/*',
  'audio/*',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.*',
  'text/plain',
  'text/csv',
];

const deniedTypes = [
  'image/svg+xml',
  'application/vnd.microsoft.portable-executable',
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/x-executable',
  'application/x-dosexec',
  'application/x-sh',
  'text/x-shellscript',
  'application/x-mach-binary',
];

const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Plugin => {
  const smtpHost = env('SMTP_HOST', '').trim();
  const defaultFrom = env('SMTP_FROM', 'Oja <noreply@oja.local>');
  const defaultReplyTo = env('SMTP_REPLY_TO', defaultFrom);

  // Always set settings.defaultFrom — Strapi admin Email page crashes if settings is missing.
  const emailConfig = smtpHost
    ? {
        provider: 'nodemailer',
        providerOptions: {
          host: smtpHost,
          port: env.int('SMTP_PORT', 587),
          secure: env.bool('SMTP_SECURE', false),
          auth: {
            user: env('SMTP_USERNAME'),
            pass: env('SMTP_PASSWORD'),
          },
        },
        settings: {
          defaultFrom,
          defaultReplyTo,
        },
      }
    : {
        provider: 'sendmail',
        settings: {
          defaultFrom,
          defaultReplyTo,
        },
      };

  return {
    // legacy-support: Angular stores the JWT; refresh+httpOnly cookies break behind
    // CloudFront→EC2 HTTP ("Cannot send secure cookie over unencrypted connection").
    'users-permissions': {
      config: {
        jwtManagement: 'legacy-support',
      },
    },
    upload: {
      config: {
        security: {
          allowedTypes: allowedMediaTypes,
          deniedTypes,
        },
      },
    },
    email: {
      config: emailConfig,
    },
  };
};

export default config;
