export function shopIsOpen(shop?: { opensAt?: string | null } | null) {
  if (!shop?.opensAt) return true;
  const at = new Date(shop.opensAt).getTime();
  return Number.isNaN(at) || at <= Date.now();
}
