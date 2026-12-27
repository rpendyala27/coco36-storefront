import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { productService, type SearchProduct } from '../services/productService';
import { PRODUCTS } from '../data/products';
import { Product } from '../types';
import { resolveProductParam, type ProductResolution } from '../lib/productPath';
import { isSupabaseConfigured } from '../lib/supabase';

interface UseProductsResult {
  products: Product[];
  loading: boolean;
  /** True when data came from Firestore (not the static fallback) */
  fromFirestore: boolean;
  /** The newest read failed. Products already on screen stay. */
  error?: boolean;
  /** Read again. */
  retry?: () => void;
}

/**
 * Supabase-backed product hook.
 *
 * Strategy:
 *   • Start EMPTY (callers show loading skeletons) — the old warm-start with
 *     the static catalogue flashed fictional demo products (and burned their
 *     Unsplash image downloads) for the first ~1s of every visit.
 *   • Once Supabase responds, **fully replace** with DB data — the merge
 *     approach caused duplicate listings with mismatched variant IDs at
 *     checkout (static sizes were 'sm'/'md'/'lg', not UUIDs).
 *   • The static catalogue is only displayed when Supabase is totally
 *     empty (e.g. first-ever boot, or offline) — a dev-only fallback.
 */
export function useProducts(): UseProductsResult {
  const [products, setProducts]         = useState<Product[]>([]);
  const [loading, setLoading]           = useState(true);
  const [fromSupabase, setFromSupabase] = useState(false);
  const [error, setError]               = useState(false);
  const [attempt, setAttempt]           = useState(0);

  const retry = useCallback(() => {
    setLoading(true);
    setError(false);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let unsub: (() => void) | undefined;

    try {
      unsub = productService.subscribe((dbProducts) => {
        setLoading(false);
        setError(false);

        if (dbProducts.length > 0) {
          // Supabase is the source of truth — all 38 products + variants
          // live there. Static catalogue is no longer mixed in (would create
          // duplicate listings + non-UUID variant ids at checkout).
          setProducts(dbProducts);
          setFromSupabase(true);
        } else if (isSupabaseConfigured) {
          // Configured and really empty: show the real empty state. Never
          // flash the static demo catalogue on the live site (P38, F22).
          setProducts([]);
          setFromSupabase(false);
        } else {
          // No Supabase credentials (local dev only) → static demo catalogue.
          setProducts(PRODUCTS);
          setFromSupabase(false);
        }
      }, () => {
        setLoading(false);
        setError(true);
      });
    } catch {
      // Supabase unreachable. Demo data only when it was never configured.
      if (isSupabaseConfigured) setError(true);
      else setProducts(PRODUCTS);
      setLoading(false);
    }

    return () => unsub?.();
  }, [attempt]);

  return { products, loading, fromFirestore: fromSupabase, error, retry };
}

/**
 * Single-product lookup for the PDP, without re-subscribing to the collection.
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
  const { products, loading, error: readFailed, retry } = useProducts();
  const error = !!readFailed && products.length === 0;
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
 * per page load. `loaded` is false until it answers, so a caller can tell
 * "no products" from "not fetched yet". It stays false without Supabase
 * credentials (local dev), where the pages show the demo catalogue.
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
  productService.listSearch().then(
    (products) => { searchReading = false; setSearchIndex({ products, loaded: isSupabaseConfigured }); },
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
