import type { Category } from './categoryTree';

/**
 * The shop's top row (SA-18): the tabs it has, and what the count says.
 */

export interface ShopTab {
  kind: 'all' | 'designation' | 'category';
  /** '' for "All", a designation's slug, a category's id. */
  id: string;
  label: string;
  selected: boolean;
  /** A selected tab that leads away from what it names: it shows an ×. */
  removable: boolean;
}

/**
 * "All", the designations, then every top category with products, with or
 * without a photo, plus the one the visitor is in. "All" is selected only when
 * nothing at all is chosen, a search and a filter included.
 */
export function shopTabs({ roots, stocked, designations, rootId, designation, nothingChosen }: {
  roots: readonly Category[];
  stocked: readonly Category[];
  designations: readonly { slug: string; label: string }[];
  /** The top category of the one on screen. */
  rootId: string | null;
  designation: string | null;
  nothingChosen: boolean;
}): ShopTab[] {
  return [
    { kind: 'all', id: '', label: 'All', selected: nothingChosen, removable: false },
    ...designations.map((d) => ({ kind: 'designation' as const, id: d.slug, label: d.label, selected: d.slug === designation, removable: true })),
    ...roots
      .filter((c) => c.id === rootId || stocked.includes(c))
      .map((c) => ({ kind: 'category' as const, id: c.id, label: c.name, selected: c.id === rootId, removable: true })),
  ];
}

/** "40 products"; "12 of 40 products" when something is chosen; "1 product". */
export function productCount(shown: number, total: number, narrowed: boolean): string {
  const products = total === 1 ? 'product' : 'products';
  return narrowed ? `${shown} of ${total} ${products}` : `${total} ${products}`;
}
