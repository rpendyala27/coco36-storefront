import { useEffect, useState } from 'react';
import { API_URL } from './supabase.js';
import { codEnabledFromConfig } from './codGate.js';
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
let inflight: Promise<StoreConfig> | null = null;

export function getStoreConfig(): StoreConfig {
  return cache;
}

/** Test hook: forget the cached config so the next load hits the network. */
export function resetStoreConfigCache(): void {
  cache = { ...DEFAULT_CONFIG };
  inflight = null;
}

function asConfig(value: unknown): Partial<StoreConfig> | null {
  if (!value || typeof value !== 'object') return null;
  return value as Partial<StoreConfig>;
}

/** A whole number of 1 or more, else undefined. Null must not get through: as a cap it would count as 0. */
function validMaxQty(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : undefined;
}

/**
 * Admin public config (shipping, returns, ordering) plus handlingDays and
 * the COD gate from this app's /api/public/config. handlingDays comes from
 * delivery_zones (service role). A missing or null handlingDays is not
 * sourced. The DISPATCH_WINDOW fallback must not mark the trust-band ships
 * line. codEnabled is true only when that same-origin read says JSON true.
 */
export function loadStoreConfig(): Promise<StoreConfig> {
  if (inflight) return inflight;
  inflight = Promise.all([
    fetch(`${API_URL}/api/public/config`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch('/api/public/config').then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]).then(([adminRaw, zoneRaw]) => {
    const admin = asConfig(adminRaw);
    const zone = asConfig(zoneRaw);
    const next: StoreConfig = { ...DEFAULT_CONFIG };
    const sourced = { handlingDays: false, freeShippingPaise: false, returnWindowDays: false };
    if (admin && typeof admin.freeShippingPaise === 'number') Object.assign(next, admin);
    if (typeof admin?.freeShippingPaise === 'number' && admin.freeShippingPaise > 0) sourced.freeShippingPaise = true;
    if (typeof admin?.returnWindowDays === 'number' && Number.isInteger(admin.returnWindowDays) && admin.returnWindowDays >= 1) {
      sourced.returnWindowDays = true;
    }
    // Only a real zone read. null, a missing field, or a non-integer is not sourced.
    if (typeof zone?.handlingDays === 'number' && Number.isInteger(zone.handlingDays) && zone.handlingDays >= 1) {
      next.handlingDays = zone.handlingDays;
      sourced.handlingDays = true;
    }
    next.sourced = sourced;
    // After the admin assign, which copies the raw value.
    next.maxQtyPerItem = validMaxQty(admin?.maxQtyPerItem);
    // After the admin assign, so a missing or failed same-origin read stays off
    // even if some other payload mentions the flag.
    next.codEnabled = codEnabledFromConfig(zone);
    cache = next;
    return cache;
  }).catch(() => cache);
  return inflight;
}

/** React hook — returns config, refreshing once the server responds. */
export function useStoreConfig(): StoreConfig {
  const [cfg, setCfg] = useState<StoreConfig>(cache);
  useEffect(() => { loadStoreConfig().then(setCfg); }, []);
  return cfg;
}

/** "₹3,000" — the free-shipping threshold for display copy. */
export function freeShippingLabel(cfg: StoreConfig): string {
  return `₹${Math.round(cfg.freeShippingPaise / 100).toLocaleString('en-IN')}`;
}
