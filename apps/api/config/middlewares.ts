import type { Core } from '@strapi/strapi';

const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Middlewares => [
  'strapi::logger',
  'strapi::errors',
  {
    name: 'strapi::security',
    config: {
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'connect-src': ["'self'", 'https:'],
          'img-src': [
            "'self'",
            'data:',
            'blob:',
            'market-assets.strapi.io',
            'https://*.amazonaws.com',
            'https://*.cloudfront.net',
            'https://*.blob.core.windows.net',
            env('AWS_CDN_URL', env('PUBLIC_URL', '')).replace(/\/+$/, ''),
            env('AZURE_STORAGE_PUBLIC_URL', '').replace(/\/+$/, ''),
          ].filter(Boolean),
          'media-src': [
            "'self'",
            'data:',
            'blob:',
            'market-assets.strapi.io',
            'https://*.amazonaws.com',
            'https://*.cloudfront.net',
            'https://*.blob.core.windows.net',
            env('AWS_CDN_URL', env('PUBLIC_URL', '')).replace(/\/+$/, ''),
            env('AZURE_STORAGE_PUBLIC_URL', '').replace(/\/+$/, ''),
          ].filter(Boolean),
          upgradeInsecureRequests: null,
        },
      },
    },
  },
  {
    name: 'strapi::cors',
    config: {
      origin: [
        ...new Set(
          `${env('CORS_ORIGIN', 'http://localhost:4200')},http://localhost:4200,http://127.0.0.1:4200`
            .split(',')
            .map((origin) => origin.trim())
            .filter(Boolean),
        ),
      ],
    },
  },
  'strapi::poweredBy',
  'strapi::query',
  {
    name: 'strapi::body',
    // Keep the raw JSON so the Paystack webhook can verify its x-paystack-signature HMAC.
    config: { includeUnparsed: true },
  },
  'strapi::session',
  'strapi::favicon',
  'strapi::public',
];

export default config;
