import { Category } from '../core/models';

/** PrimeIcon name (without `pi-`) keyed by category slug / name. */
const CATEGORY_ICONS: Record<string, string> = {
  all: 'th-large',
  food: 'shopping-bag',
  foods: 'shopping-bag',
  drinks: 'box',
  drink: 'box',
  fashion: 'tag',
  gadgets: 'mobile',
  gadget: 'mobile',
  electronics: 'mobile',
  beauty: 'heart',
  cosmetics: 'heart',
  print: 'print',
  printing: 'print',
  stationery: 'pencil',
  books: 'book',
  book: 'book',
  services: 'briefcase',
  other: 'objects-column',
};

/** Map a category to a PrimeIcon name used on market + landing chips. */
export function categoryIcon(category?: Pick<Category, 'name' | 'slug'> | null): string {
  const slug = (category?.slug || '').trim().toLowerCase();
  if (slug && CATEGORY_ICONS[slug]) return CATEGORY_ICONS[slug];

  const name = (category?.name || '').trim().toLowerCase();
  if (name && CATEGORY_ICONS[name]) return CATEGORY_ICONS[name];

  for (const [key, icon] of Object.entries(CATEGORY_ICONS)) {
    if (key === 'all' || key === 'other') continue;
    if (slug.includes(key) || name.includes(key)) return icon;
  }

  return CATEGORY_ICONS['other'];
}
