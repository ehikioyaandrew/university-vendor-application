const KEY = 'oja.payEmail';
/** Pre-Paystack-only key — read once, then moved to KEY. */
const LEGACY_KEY = 'oja.squadEmail';

export function isRealPayEmail(value: string | null | undefined) {
  const email = String(value || '').trim();
  return email.includes('@') && !email.toLowerCase().endsWith('@oja.local');
}

/** Saved receipt email for online pay. Migrates the old oja.squadEmail value on first read. */
export function readPayEmail() {
  if (typeof localStorage === 'undefined') return '';
  const current = localStorage.getItem(KEY) || '';
  if (current) return current;
  const legacy = localStorage.getItem(LEGACY_KEY) || '';
  if (legacy) {
    if (isRealPayEmail(legacy)) localStorage.setItem(KEY, legacy.trim());
    localStorage.removeItem(LEGACY_KEY);
    return isRealPayEmail(legacy) ? legacy.trim() : '';
  }
  return '';
}

export function savePayEmail(value: string) {
  if (typeof localStorage === 'undefined') return;
  const email = String(value || '').trim();
  if (isRealPayEmail(email)) localStorage.setItem(KEY, email);
}
