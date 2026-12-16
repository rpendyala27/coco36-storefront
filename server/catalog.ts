import type { Product } from '../src/types';
import type { ConcealedProduct } from '../src/lib/productPath.js';
import { PRODUCT_SELECT, mapSupabaseProduct } from '../src/services/productMapper.js';
import { serviceCredentials } from './notifyStore.js';
import {
  CATEGORY_SELECT, buildTree, mapCategoryRow, type CategoryRow, type CategoryTree,
} from '../src/lib/categoryTree.js';
import { DEFAULT_POLICY, type StorePolicy } from '../src/seo/site.js';
import { readHandlingDaysLive } from './dispatchZone.js';
import { applyClaims, claimsFromRows } from '../src/lib/claims.js';
import { marksFromClaims, type ClaimMark } from '../src/lib/claimMarks.js';
import { cleanClaimRows, type ClaimRow } from '../src/lib/claimsHandoff.js';
import type { LotPassport } from '../src/lib/lotPassport.js';
import { parseLotCode } from '../src/lib/lotCode.js';
import { COD_ENABLED_SETTING, codEnabledFrom, refuseCodOrder, type CodOrderRefusal } from '../src/lib/codGate.js';

/**
 * Live catalogue for the render + sitemap functions, read straight from
 * PostgREST with the PUBLIC anon key — the same rows the browser can see.
 * RLS only exposes products with status='active' AND deleted_at IS NULL, and
 * the query filters on both explicitly as well. Archived and other hidden
 * products are not in this list. Their names are read separately, server-side
 * only, by loadConcealedProducts() — never merged into `products`, never sent
 * to the browser, and never added to the sitemap.
 *
 * Read-only. Uses the storefront's existing VITE_SUPABASE_* env vars (Vercel
 * exposes project env vars to functions at runtime); SUPABASE_URL /
 * SUPABASE_ANON_KEY override them if set.
 */

export interface Catalog {
  products: Product[];
  tree: CategoryTree;
  policy: StorePolicy;
  /** Claim types product_claims() returned. Absent or empty means show none. */
  claimMarks?: ClaimMark[];
  /** The product_claims() rows, handed to the browser in the page (F14). Null when unknown. */
  claimRows?: ClaimRow[] | null;
}

const TTL_MS = 60_000;          // per warm instance; the CDN caches pages too
const TIMEOUT_MS = 4_000;

let cached: { at: number; value: Catalog } | null = null;
let inflight: Promise<Catalog> | null = null;

function env() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('[catalog] VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set for this function');
  return { url: url.replace(/\/+$/, ''), key };
}

async function rest<T>(path: string): Promise<T> {
  const { url, key } = env();
  const res = await fetch(`${url}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`[catalog] PostgREST ${res.status} on ${path.split('?')[0]}: ${(await res.text()).slice(0, 200)}`);
  return res.json() as Promise<T>;
}

const compact = (select: string) => encodeURIComponent(select.replace(/\s+/g, ''));

/**
 * Visibility of products the public catalogue hides. Name, status and
 * deleted_at only — no prices, suppliers, tax or licence columns. There is
 * no slug column; the renderer slugifies `name` the same way live URLs do.
 *
 * Uses SUPABASE_SERVICE_ROLE_KEY, on Production and Preview (Preview needs the
 * staging project's key). With no key, loadConcealedProducts() returns [] and
 * an archived slug stays a 404 instead of 301.
 */
export const CONCEALED_PRODUCTS_PATH =
  'products?select=name,status,deleted_at&or=(status.neq.active,status.is.null,deleted_at.not.is.null)';

let concealedCache: { at: number; rows: ConcealedProduct[] } | null = null;
let concealedInflight: Promise<ConcealedProduct[]> | null = null;
let concealedGeneration = 0;

/** Service-role JSON → rows. Anything else is empty. */
export function parseConcealedProducts(body: unknown): ConcealedProduct[] {
  if (!Array.isArray(body)) return [];
  const rows: ConcealedProduct[] = [];
  for (const row of body) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as { name?: unknown; status?: unknown; deleted_at?: unknown };
    if (typeof rec.name !== 'string' || !rec.name.trim()) continue;
    rows.push({
      name: rec.name,
      status: typeof rec.status === 'string' ? rec.status : null,
      deleted_at: typeof rec.deleted_at === 'string' && rec.deleted_at.length > 0 ? rec.deleted_at : null,
    });
  }
  return rows;
}

const SETTINGS_KEYS = {
  freeShippingPaise: 'shipping.free_threshold_paise',
  flatShippingPaise: 'shipping.standard_fee_paise',
  codSurchargePaise: 'shipping.cod_extra_paise',
  returnWindowDays:  'returns.window_days',
  codEnabled:        COD_ENABLED_SETTING,
} as const;

/**
 * Public settings rows. Null when the read fails (network, non-2xx, missing
 * env): callers fail closed for the COD gate and keep numeric defaults.
 */
export async function readPublicSettings(keys: readonly string[]): Promise<{ key: string; value: unknown }[] | null> {
  const list = keys.map((k) => `"${k}"`).join(',');
  try {
    return await rest<{ key: string; value: unknown }[]>(
      `settings?select=key,value&key=in.(${encodeURIComponent(list)})`,
    );
  } catch (e) {
    console.error(e);
    return null;
  }
}

/** JSON true from `cod.enabled`, else false. A failed read is false. */
export async function readCodEnabled(): Promise<boolean> {
  try {
    return codEnabledFrom(await readPublicSettings([SETTINGS_KEYS.codEnabled]));
  } catch (e) {
    console.error(e);
    return false;
  }
}

/**
 * Defence in depth for a COD checkout. Refuses unless `cod.enabled` was
 * read as JSON true on this call. Prepaid is never refused here.
 */
export async function rejectCodOrder(paymentMethod: unknown): Promise<CodOrderRefusal | null> {
  if (paymentMethod !== 'cod') return null;
  try {
    return refuseCodOrder(paymentMethod, await readCodEnabled());
  } catch (e) {
    console.error(e);
    return refuseCodOrder(paymentMethod, false);
  }
}

function presentNumber(byKey: Map<string, unknown>, key: string): number | null {
  if (!byKey.has(key)) return null;
  const v = Number(byKey.get(key));
  return Number.isFinite(v) && v > 0 ? v : null;
}

function policyFrom(rows: { key: string; value: unknown }[] | null): StorePolicy {
  const list = rows ?? [];
  const byKey = new Map(list.map((r) => [r.key, r.value]));
  const num = (k: string, fallback: number) => presentNumber(byKey, k) ?? fallback;
  const free = presentNumber(byKey, SETTINGS_KEYS.freeShippingPaise);
  const returns = presentNumber(byKey, SETTINGS_KEYS.returnWindowDays);
  return {
    freeShippingPaise: num(SETTINGS_KEYS.freeShippingPaise, DEFAULT_POLICY.freeShippingPaise),
    flatShippingPaise: num(SETTINGS_KEYS.flatShippingPaise, DEFAULT_POLICY.flatShippingPaise),
    codSurchargePaise: num(SETTINGS_KEYS.codSurchargePaise, DEFAULT_POLICY.codSurchargePaise),
    returnWindowDays:  num(SETTINGS_KEYS.returnWindowDays,  DEFAULT_POLICY.returnWindowDays),
    handlingDays: DEFAULT_POLICY.handlingDays,
    codEnabled: codEnabledFrom(rows),
    sourced: { handlingDays: false, freeShippingPaise: free != null, returnWindowDays: returns != null },
  };
}

async function fetchCatalog(): Promise<Catalog> {
  const [rows, cats, settings, claimRows] = await Promise.all([
    // order=name,id mirrors productService.list(): slug collisions resolve the same way.
    rest<unknown[]>(`products?select=${compact(PRODUCT_SELECT)}&status=eq.active&deleted_at=is.null&order=name.asc,id.asc`),
    rest<CategoryRow[]>(`categories?select=${compact(CATEGORY_SELECT)}&deleted_at=is.null&order=sort_order.asc,name.asc`),
    // Policy numbers fall back to defaults. The COD gate fails closed (off).
    readPublicSettings(Object.values(SETTINGS_KEYS)),
    // Certification badges only where a certificate is valid today; if this
    // fails or is not configured, no claim is shown (null).
    readClaimRows(),
  ]);
  const policy = policyFrom(settings);
  const liveDays = await readHandlingDaysLive(process.env, fetch);
  policy.handlingDays = liveDays ?? DEFAULT_POLICY.handlingDays;
  if (policy.sourced) policy.sourced.handlingDays = liveDays != null;
  return {
    products: applyClaims(rows.map(mapSupabaseProduct), claimRows ? claimsFromRows(claimRows) : null),
    tree: buildTree(cats.map(mapCategoryRow)),
    policy,
    claimMarks: claimRows ? marksFromClaims(claimRows) : [],
    claimRows,
  };
}

/** Catalogue with a short in-memory cache. Throws if Supabase is unreachable. */
export async function loadCatalog(): Promise<Catalog> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  if (!inflight) {
    inflight = fetchCatalog()
      .then((value) => { cached = { at: Date.now(), value }; return value; })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

/** Test hook: forget the cached catalogue and the visibility read. */
export function resetCatalogCache(): void {
  cached = null;
  concealedCache = null;
  concealedInflight = null;
  concealedGeneration += 1;
}

/**
 * product_claims() rows (product id + claim slug), or null. F14: never called
 * with the anon key (EXECUTE is being revoked from anon/public). Uses
 * SUPABASE_SERVICE_ROLE_KEY (Preview needs the staging project's key); with no
 * key no request is made and claim badges stay hidden. Does not log the key.
 */
async function readClaimRows(): Promise<ClaimRow[] | null> {
  const creds = serviceCredentials(process.env);
  if (!creds) return null;
  try {
    const res = await fetch(`${creds.url}/rest/v1/rpc/product_claims`, {
      headers: { apikey: creds.key, Authorization: `Bearer ${creds.key}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      await res.arrayBuffer().catch(() => undefined);
      console.error('[catalog] product claims HTTP', res.status);
      return null;
    }
    return cleanClaimRows(await res.json());
  } catch {
    console.error('[catalog] product claims unavailable');
    return null;
  }
}

/**
 * Hidden products, for the 301 decision only. Returns [] when the service
 * role key is absent or the read fails, so the page stays a 404
 * instead of a 500. Does not log the key or the product names.
 */
export async function loadConcealedProducts(): Promise<ConcealedProduct[]> {
  const creds = serviceCredentials(process.env);
  if (!creds) return [];
  if (concealedCache && Date.now() - concealedCache.at < TTL_MS) return concealedCache.rows;
  if (!concealedInflight) {
    const generation = concealedGeneration;
    concealedInflight = readConcealed(creds)
      .then((rows) => {
        if (rows && generation === concealedGeneration) concealedCache = { at: Date.now(), rows };
        return rows ?? [];
      })
      .finally(() => { concealedInflight = null; });
  }
  return concealedInflight;
}

async function readConcealed(creds: { url: string; key: string }): Promise<ConcealedProduct[] | null> {
  try {
    const res = await fetch(`${creds.url}/rest/v1/${CONCEALED_PRODUCTS_PATH}`, {
      headers: {
        apikey: creds.key,
        Authorization: `Bearer ${creds.key}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      await res.arrayBuffer().catch(() => undefined);
      console.error('[catalog] product visibility HTTP', res.status);
      return null;
    }
    return parseConcealedProducts(await res.json());
  } catch {
    console.error('[catalog] product visibility unavailable');
    return null;
  }
}

/**
 * The public lot page's data, or null (unknown lot, or SHOW_LOT_PASSPORT off:
 * public.lot_passport() returns nothing while the flag is off).
 */
export async function loadLotPassport(lot: string): Promise<LotPassport | null> {
  const code = parseLotCode(lot);
  if (!code) return null;
  try {
    const p = await rest<LotPassport | null>(`rpc/lot_passport?p_lot=${encodeURIComponent(code)}`);
    return p && typeof p === 'object' && !Array.isArray(p) && typeof p.lot_code === 'string' ? p : null;
  } catch (e) {
    console.error(e);
    return null;
  }
}
