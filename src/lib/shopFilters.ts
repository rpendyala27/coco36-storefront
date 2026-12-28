/**
 * Shop filters and sort in the address: `?origin=` (repeatable), `?max=`,
 * `?sort=` and `?designation=`. Defaults are left out and a value the shop
 * cannot use is ignored. The tag facet is in shopTags.ts.
 */

export const SORT_LABELS = {
  'recommended': 'Recommended',
  'newest':      'New arrivals first',
  'price-asc':   'Price: low to high',
  'price-desc':  'Price: high to low',
  'name':        'Name A–Z',
} as const;
export type SortKey = keyof typeof SORT_LABELS;
export const SORT_KEYS = Object.keys(SORT_LABELS) as SortKey[];

/** The price slider: its lowest value and its step, in rupees. */
export const MIN_MAX_PRICE = 200;
export const MAX_PRICE_STEP = 100;

export interface ShopFilters {
  origins: string[];
  /** Highest price in rupees. null = no limit. */
  maxRupees: number | null;
  sort: SortKey;
  designation: string | null;
}

export function readShopFilters(params: URLSearchParams): ShopFilters {
  const max = Number(params.get('max'));
  return {
    origins: [...new Set(params.getAll('origin').map((o) => o.trim()).filter(Boolean))],
    maxRupees: max >= MIN_MAX_PRICE && max % MAX_PRICE_STEP === 0 ? max : null,
    sort: SORT_KEYS.find((k) => k === params.get('sort')) ?? 'recommended',
    designation: params.get('designation')?.trim() || null,
  };
}

/** The address with these filters changed. Everything else in it stays. */
export function withShopFilters(params: URLSearchParams, change: Partial<ShopFilters>): URLSearchParams {
  const next = new URLSearchParams(params);
  if (change.origins !== undefined) {
    next.delete('origin');
    change.origins.forEach((o) => next.append('origin', o));
  }
  const set = (name: string, value: string | null) => (value ? next.set(name, value) : next.delete(name));
  if (change.maxRupees !== undefined) set('max', change.maxRupees === null ? null : String(change.maxRupees));
  if (change.sort !== undefined) set('sort', change.sort === 'recommended' ? null : change.sort);
  if (change.designation !== undefined) set('designation', change.designation);
  return next;
}
