export const environment = {
  production: false,
  name: 'development',
  // Local web → staging API (custom domain → CloudFront).
  apiUrl: 'https://staging.ojaoncampus.com',
  /** PostHog project API key (phc_…). Empty = analytics off. */
  posthogKey: 'phc_ptyMkCzDuwuhx8Degkci9K5vcxhf5wxTFe2qCwfxBiRH',
  posthogHost: 'https://us.i.posthog.com',
};
