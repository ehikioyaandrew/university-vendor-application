export const environment = {
  production: true,
  name: 'staging',
  /** Azure staging: web on Static Web Apps, Strapi on its own App Service host. */
  apiUrl: 'https://api-staging.ojaoncampus.com',
  /** PostHog project token (public phc_…). Empty keeps PostHog off. */
  posthogKey: 'phc_ptyMkCzDuwuhx8Degkci9K5vcxhf5wxTFe2qCwfxBiRH',
  posthogHost: 'https://us.i.posthog.com',
};
