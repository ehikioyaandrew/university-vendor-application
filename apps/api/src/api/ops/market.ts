/** Market defaults — Nigeria today; other countries plug in via university fields. */

export const DEFAULT_COUNTRY = 'NG';
export const DEFAULT_CURRENCY = 'NGN';
export const DEFAULT_TIMEZONE = 'Africa/Lagos';

export type MarketCampus = {
  countryCode?: string | null;
  currency?: string | null;
  timezone?: string | null;
} | null
  | undefined;

export function normalizeCurrency(value?: string | null) {
  const code = String(value || DEFAULT_CURRENCY)
    .trim()
    .toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : DEFAULT_CURRENCY;
}

export function normalizeCountry(value?: string | null) {
  const code = String(value || DEFAULT_COUNTRY)
    .trim()
    .toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : DEFAULT_COUNTRY;
}

export function currencyForCampus(campus?: MarketCampus) {
  return normalizeCurrency(campus?.currency);
}

export function marketForCampus(campus?: MarketCampus) {
  return {
    countryCode: normalizeCountry(campus?.countryCode),
    currency: normalizeCurrency(campus?.currency),
    timezone: String(campus?.timezone || DEFAULT_TIMEZONE).trim() || DEFAULT_TIMEZONE,
  };
}
