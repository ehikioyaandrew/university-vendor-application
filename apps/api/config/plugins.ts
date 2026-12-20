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

function uploadConfig(env: Core.Config.Shared.ConfigParams['env']) {
  const security = {
    allowedTypes: allowedMediaTypes,
    deniedTypes,
  };

  const azureContainer = env('AZURE_STORAGE_CONTAINER', '').trim();
  if (azureContainer) {
    return {
      config: {
        provider: 'strapi-provider-upload-azure-blob',
        providerOptions: {
          connectionString: env('AZURE_STORAGE_CONNECTION_STRING', ''),
          account: env('AZURE_STORAGE_ACCOUNT', ''),
          accountKey: env('AZURE_STORAGE_ACCOUNT_KEY', ''),
          containerName: azureContainer,
          // Public prefix for file URLs; defaults to https://{account}.blob.core.windows.net/{container}
          publicBaseUrl: env('AZURE_STORAGE_PUBLIC_URL', ''),
          rootPath: env('AZURE_STORAGE_ROOT_PATH', 'media'),
        },
        actionOptions: {
          upload: {},
          uploadStream: {},
          delete: {},
        },
        security,
      },
    };
  }

  const bucket = env('AWS_BUCKET', '').trim();
  if (!bucket) {
    // Local disk (dev / until media bucket is set).
    return { config: { security } };
  }

  const accessKeyId = env('AWS_ACCESS_KEY_ID', '').trim();
  const secretAccessKey = (
    env('AWS_ACCESS_SECRET', '') || env('AWS_SECRET_ACCESS_KEY', '')
  ).trim();
  const region = env('AWS_REGION', 'eu-north-1').trim();
  const acl = env('AWS_ACL', '').trim();
  // CloudFront media URL, e.g. https://d….cloudfront.net  (with rootPath "media")
  // or the public S3 website/URL for the media bucket.
  const baseUrl = env('AWS_CDN_URL', env('PUBLIC_URL', '')).trim().replace(/\/+$/, '');
  const rootPath = env('AWS_CDN_ROOT_PATH', 'media').trim().replace(/^\/+|\/+$/g, '');

  return {
    config: {
      provider: 'aws-s3',
      providerOptions: {
        ...(baseUrl ? { baseUrl } : {}),
        ...(rootPath ? { rootPath } : {}),
        s3Options: {
          ...(accessKeyId && secretAccessKey
            ? {
                credentials: {
                  accessKeyId,
                  secretAccessKey,
                },
              }
            : {}),
          region,
          params: {
            Bucket: bucket,
            // Keep ACL key present. Empty string disables the header; omitting the key
            // makes @strapi/provider-upload-aws-s3 default to public-read (breaks
            // ACL-disabled buckets). Prefer empty string over undefined (JSON drops it).
            ...(acl ? { ACL: acl } : { ACL: '' }),
            signedUrlExpires: env.int('AWS_SIGNED_URL_EXPIRES', 15 * 60),
          },
        },
      },
      actionOptions: {
        upload: {},
        uploadStream: {},
        delete: {},
      },
      security,
    },
  };
}

const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Plugin => {
  const brevoSmtpLogin = env('BREVO_SMTP_LOGIN', '').trim();
  const brevoSmtpKey = env('BREVO_SMTP_KEY', '').trim();
  const smtpHost = env('SMTP_HOST', '').trim();
  const defaultFrom = env('BREVO_FROM_EMAIL', '').trim()
    ? `Oja <${env('BREVO_FROM_EMAIL', '').trim()}>`
    : env('SMTP_FROM', 'Oja <noreply@oja.local>');
  const defaultReplyTo = env('BREVO_REPLY_TO', env('SMTP_REPLY_TO', defaultFrom));

  // Always set settings.defaultFrom — Strapi admin Email page crashes if settings is missing.
  // Brevo SMTP covers password reset and other Strapi mail. Order mail uses the Brevo API when BREVO_API_KEY is set.
  const emailConfig =
    brevoSmtpLogin && brevoSmtpKey
      ? {
          provider: 'nodemailer',
          providerOptions: {
            host: 'smtp-relay.brevo.com',
            port: 587,
            secure: false,
            auth: {
              user: brevoSmtpLogin,
              pass: brevoSmtpKey,
            },
          },
          settings: {
            defaultFrom,
            defaultReplyTo,
          },
        }
      : smtpHost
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
    upload: uploadConfig(env),
    email: {
      config: emailConfig,
    },
  };
};

export default config;
