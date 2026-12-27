import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { productService, type SearchProduct } from '../services/productService';
import { PRODUCTS } from '../data/products';
import { Product } from '../types';
import { resolveProductParam, type ProductResolution } from '../lib/productPath';
import { sharedRead, useSharedRead } from '../lib/sharedRead';
import { isSupabaseConfigured } from '../lib/supabase';
import { withCategoryText } from '../lib/catalogSearch';
import { categoryStore } from './useCategories';

interface UseProductsResult {
  products: Product[];
  loading: boolean;
  /** The products could not be read and there are none to show. */
  error?: boolean;
  /** Read again. */
  retry?: () => void;
}

/** The whole catalogue, one copy for every page (lib/sharedRead.ts says when it is read again). */
export const productStore = sharedRead<Product[]>(async () => (
  // No Supabase credentials (local dev only) → static demo catalogue. With
  // them, an empty answer is the real empty shop: never flash the demo
  // catalogue on the live site (P38, F22).
  isSupabaseConfigured ? productService.list() : PRODUCTS
));

const NO_PRODUCTS: Product[] = [];

/**
 * The live products. Empty until the first read answers (callers show loading
 * skeletons); after that a page opens with the copy already here.
 */
export function useProducts(): UseProductsResult {
  const { data, loading, error } = useSharedRead(productStore);
  return { products: data ?? NO_PRODUCTS, loading, error, retry: productStore.retry };
}

/**
 * Single-product lookup for the PDP, from the shared catalogue.
 *
 * Resolves the `/shop/:id` route param exactly as the server does
 * (lib/productPath.resolveProductParam): a clean slug is `found`; a legacy
 * `<slug>-<uuid>`, bare UUID or static-catalogue slug is a `redirect` to the
 * clean URL; anything else is `gone` or `not-found`. `resolution` stays
 * undefined until the catalogue has loaded, and when it could not be read
 * (`error`).
 */
export function useProduct(id: string | undefined): {
  product: Product | undefined;
  resolution: ProductResolution<Product> | undefined;
  loading: boolean;
  error?: boolean;
  retry?: () => void;
} {
  const { products, loading, error, retry } = useProducts();
  const resolution = useMemo(
    () => (id && !loading && !error ? resolveProductParam(id, products) : undefined),
    [id, products, loading, error],
  );
  const product = resolution && resolution.kind === 'found' ? resolution.product : undefined;
  return { product, resolution, loading, error, retry };
}

/**
 * Lightweight product index for the header search typeahead. A one-shot lean
 * fetch (no variants / tags / secondary images) so the global Navigation — which
 * mounts on every route — no longer pulls the entire catalogue on pages that
 * only host the search box (e.g. /trade). Not realtime; a slightly stale search
 * index is fine.
 *
 * The header and the footer both read it, so the fetch is shared: one request
 * per page load, plus the shared category tree. `loaded` is false until both
 * answer, so a caller can tell "no products" from "not fetched yet". It stays
 * false without Supabase credentials (local dev), where the pages show the
 * demo catalogue.
 *
 * A failed read is not kept: `retry` reads again, for the header and the
 * footer both. It does nothing while a read is on its way or once the list is
 * in, so the header calls it each time search opens.
 */
interface SearchIndex {
  products: SearchProduct[];
  loaded: boolean;
  loading?: boolean;
  error?: boolean;
}

let searchIndex: SearchIndex = { products: [], loaded: false, loading: true };
let searchReading = false;
const searchWatchers = new Set<() => void>();

function setSearchIndex(next: SearchIndex) {
  searchIndex = next;
  searchWatchers.forEach((changed) => changed());
}

function readSearchIndex() {
  if (searchReading || searchIndex.loaded) return;
  searchReading = true;
  setSearchIndex({ products: [], loaded: false, loading: true });
  // Without the categories, a category word would match nothing: that is a failed list.
  Promise.all([productService.listSearch(), categoryStore.load()]).then(
    ([list, tree]) => {
      searchReading = false;
      setSearchIndex({ products: withCategoryText(list, tree), loaded: isSupabaseConfigured });
    },
    () => { searchReading = false; setSearchIndex({ products: [], loaded: false, error: true }); },
  );
}

const watchSearchIndex = (changed: () => void) => {
  searchWatchers.add(changed);
  return () => { searchWatchers.delete(changed); };
};
const getSearchIndex = () => searchIndex;

export function useSearchIndex(): SearchIndex & { retry?: () => void } {
  const index = useSyncExternalStore(watchSearchIndex, getSearchIndex, getSearchIndex);
  useEffect(readSearchIndex, []);
  return { ...index, retry: readSearchIndex };
}
