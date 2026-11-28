/** How long Oja keeps a new stall off the campus shelf while setup finishes. */
export const SETUP_MS = 24 * 60 * 60 * 1000;

export function opensAtFrom(now = new Date()) {
  return new Date(now.getTime() + SETUP_MS).toISOString();
}

export function shopIsOpen(shop: { opensAt?: string | Date | null } | null | undefined) {
  if (!shop?.opensAt) return true;
  const at = new Date(shop.opensAt).getTime();
  return Number.isNaN(at) || at <= Date.now();
}
