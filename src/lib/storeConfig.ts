import { useEffect, useState } from 'react';
import { API_URL } from './supabase.js';
import { codEnabledFromConfig } from './codGate.js';
import { formatMoney } from './currency.js';
import { DEFAULT_POLICY, type StorePolicy } from '../seo/site.js';

/**
 * Store policy the storefront displays — fetched from the admin so the
 * "free shipping over ₹X", COD surcharge and return window NEVER drift from
 * what the server actually charges (`/api/orders/create` reads the same
 * `settings`). All money in paise.
 */
export type StoreConfig = StorePolicy & {
  /**
   * settings.ordering.enabled as the admin reports it. Undefined until the
   * config loads (or if it can't): checkout then shows the form and the server
   * answers with ordering_closed if it is shut. Display only; the server decides.
   */
  orderingOpen?: boolean;
  /**
   * settings orders.max_qty_per_item: the most of one item a web order may hold.
   * Undefined = not known or no limit: nothing is capped here and the server decides.
   */
  maxQtyPerItem?: number;
};

/** Shown when ordering.enabled is off. Same sentence the admin API returns with code ordering_closed. */
export const ORDERING_CLOSED_MESSAGE = "We're not taking orders just yet. Please check back soon.";

/**
 * Fallback = the live seeded `settings` values, so the storefront matches the
 * server even before the config fetch resolves or if it's offline.
 * Keep in sync with the admin `settings` defaults.
 */
export const DEFAULT_CONFIG: StoreConfig = {
  ...DEFAULT_POLICY,
  sourced: { handlingDays: false, freeShippingPaise: false, returnWindowDays: false },
};

let cache: StoreConfig = DEFAULT_CONFIG;
/** The page's one ordinary load. */
let inflight: Promise<StoreConfig> | null = null;
/** A refresh still on its way: whoever asks meanwhile shares it. */
let refreshing: Promise<StoreConfig> | null = null;

/** Reads are numbered as they start, so an answer that arrives late can't replace a newer one. */
let reads = 0;
/** The admin answer in use. A bad answer never replaces it, so a refresh can't change fees or reopen a closed shop by failing. */
let admin: { read: number; whole: boolean; value: Partial<StoreConfig> } | null = null;
/** The dispatch days in use. The route answers 200 with null when it can't read them, so only a real number replaces this. */
let zone: { read: number; days: number } | null = null;
/** The newest finished same-origin read, failed or not: cash on delivery follows that one only. */
let cod = { read: 0, on: false };
/** Everything on screen that shows the config. */
const listeners = new Set<(cfg: StoreConfig) => void>();

export function getStoreConfig(): StoreConfig {
  return cache;
}

/** Test hook: forget the cached config so the next load hits the network. */
export function resetStoreConfigCache(): void {
  cache = { ...DEFAULT_CONFIG };
  inflight = null;
  refreshing = null;
  admin = null;
  zone = null;
  cod = { read: reads, on: false };
}

function asConfig(value: unknown): Partial<StoreConfig> | null {
  if (!value || typeof value !== 'object') return null;
  return value as Partial<StoreConfig>;
}

/** A whole number of 1 or more, else undefined. Null must not get through: as a cap it would count as 0. */
function validMaxQty(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : undefined;
}

const isPaise = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** Every value the admin config route always sends, each of the right kind. */
function isWhole(a: Partial<StoreConfig>): boolean {
  return isPaise(a.freeShippingPaise) && isPaise(a.flatShippingPaise) && isPaise(a.codSurchargePaise)
    && typeof a.returnWindowDays === 'number' && typeof a.orderingOpen === 'boolean';
}

/** A phone that changed network can leave a request hanging: a refresh gives up and keeps what it has. */
const REFRESH_MS = 8_000;

async function readJson(url: string, init?: RequestInit): Promise<Partial<StoreConfig> | null> {
  try {
    const res = await (init ? fetch(url, init) : fetch(url));
    return res.ok ? asConfig(await res.json()) : null;
  } catch {
    return null;
  }
}

/**
 * Admin public config (shipping, returns, ordering) plus handlingDays and
 * the COD gate from this app's /api/public/config. handlingDays comes from
 * delivery_zones (service role). A missing or null handlingDays is not
 * sourced. The DISPATCH_WINDOW fallback must not mark the trust-band ships
 * line. codEnabled is true only when that same-origin read says JSON true.
 */
async function read(init?: RequestInit): Promise<StoreConfig> {
  const n = ++reads;
  const [adminRaw, zoneRaw] = await Promise.all([
    readJson(`${API_URL}/api/public/config`, init),
    readJson('/api/public/config', init),
  ]);
  if (adminRaw) {
    const whole = isWhole(adminRaw);
    // An incomplete answer is used only while there is nothing better.
    if (!admin || (whole && (!admin.whole || n > admin.read))) admin = { read: n, whole, value: adminRaw };
  }
  // Only a real zone read. null, a missing field, or a non-integer is not sourced.
  const days = zoneRaw?.handlingDays;
  if (typeof days === 'number' && Number.isInteger(days) && days >= 1 && (!zone || n > zone.read)) zone = { read: n, days };
  if (n > cod.read) cod = { read: n, on: codEnabledFromConfig(zoneRaw) };
  cache = build();
  listeners.forEach((show) => show(cache));
  return cache;
}

function build(): StoreConfig {
  const a = admin?.value;
  const next: StoreConfig = { ...DEFAULT_CONFIG };
  const sourced = { handlingDays: false, freeShippingPaise: false, returnWindowDays: false };
  if (a && typeof a.freeShippingPaise === 'number') Object.assign(next, a);
  if (typeof a?.freeShippingPaise === 'number' && a.freeShippingPaise > 0) sourced.freeShippingPaise = true;
  if (typeof a?.returnWindowDays === 'number' && Number.isInteger(a.returnWindowDays) && a.returnWindowDays >= 1) {
    sourced.returnWindowDays = true;
  }
  if (zone) {
    next.handlingDays = zone.days;
    sourced.handlingDays = true;
  }
  next.sourced = sourced;
  // After the admin assign, which copies the raw value.
  next.maxQtyPerItem = validMaxQty(a?.maxQtyPerItem);
  // After the admin assign, so a missing or failed same-origin read stays off
  // even if some other payload mentions the flag.
  next.codEnabled = cod.on;
  return next;
}

/** One load for the life of the page. */
export function loadStoreConfig(): Promise<StoreConfig> {
  inflight ??= refreshing ?? read();
  return inflight;
}

/** Read the settings again, past the browser's cached copy. Never rejects; a failed read keeps the last good values. */
export function refreshStoreConfig(): Promise<StoreConfig> {
  refreshing ??= read({ cache: 'reload', signal: AbortSignal.timeout?.(REFRESH_MS) }).finally(() => { refreshing = null; });
  return refreshing;
}

/** React hook — returns config, and follows every later read. */
export function useStoreConfig(): StoreConfig {
  const [cfg, setCfg] = useState<StoreConfig>(cache);
  useEffect(() => {
    listeners.add(setCfg);
    setCfg(cache);
    void loadStoreConfig();
    return () => { listeners.delete(setCfg); };
  }, []);
  return cfg;
}

/** "₹3,000" — the free-shipping threshold for display copy. */
export function freeShippingLabel(cfg: StoreConfig): string {
  return formatMoney(cfg.freeShippingPaise, { code: 'INR' });
}
