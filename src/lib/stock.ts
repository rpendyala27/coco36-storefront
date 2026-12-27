import type { CartItem } from '../types';

/**
 * Cart stock cap. Counts come from the admin `GET /api/public/availability`
 * (variant_sellable_qty, the same number place_order checks), capped at
 * `maxShown` so exact inventory is never public: `maxShown` means "that many
 * or more". The server still decides at Place order; this only stops the cart
 * promising units that aren't there.
 *
 * Pure helpers here; the fetch is a thin wrapper. All money in paise.
 */
export interface Stock {
  /** variant id → sellable units (0 = sold out). Missing id = not known yet. */
  available: Record<string, number>;
  maxShown: number;
}

/** Below this many units the cart says "Only N left". */
export const LOW_STOCK = 5;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The cap for a pack: exact sellable units, or undefined when there is no cap
 * to apply — not fetched, a legacy id, or at least `maxShown` (which means
 * "that many or more", not an exact count).
 */
export function availableFor(stock: Stock | null, sizeId: string): number | undefined {
  const n = stock?.available[sizeId];
  if (typeof n !== 'number') return undefined;
  return n >= stock!.maxShown ? undefined : n;
}

/** The highest quantity the + button may reach: stock, or the most of one item per order if that is known. */
export function lineCap(stock: Stock | null, sizeId: string, maxQty?: number): number | undefined {
  const n = availableFor(stock, sizeId);
  return maxQty === undefined ? n : Math.min(n ?? maxQty, maxQty);
}

/** Quantity the cart may hold. Unknown stock leaves it alone. */
export function clampQty(qty: number, available: number | undefined): number {
  return available === undefined ? qty : Math.min(qty, available);
}

/** The per-item limit in force: what the server said at checkout is newer than the config, whenever that loads. */
export function currentMaxQty(fromServer: number | undefined, fromConfig: number | undefined): number | undefined {
  return fromServer ?? fromConfig;
}

/**
 * What a line holds after adding `qty` to the `inCart` already there. Never
 * cuts what is there. A new line of a sold-out pack goes in as asked, within
 * the per-item limit; the stock read that follows flags it.
 */
export function qtyAfterAdd(inCart: number, qty: number, cap: number | undefined, maxQty: number | undefined): number {
  if (inCart > 0) return Math.max(inCart, clampQty(inCart + qty, cap));
  return clampQty(qty, cap || maxQty);
}

/**
 * Product-page stepper. `cap` undefined means stock is not known yet (or is
 * "maxShown or more") and the number is only kept at 1 or above. A known cap
 * stops the stepper at that many packs.
 */
export function stepQuantity(current: number, delta: number, cap: number | undefined): number {
  const base = Number.isFinite(current) ? current : 1;
  const next = Math.max(1, base + delta);
  if (cap === undefined) return next;
  if (cap < 1) return 1;
  return Math.min(next, Math.floor(cap));
}

/** Units of a line that can actually be bought. */
export function sellableQty(item: CartItem, stock: Stock | null): number {
  return Math.max(0, clampQty(item.quantity, availableFor(stock, item.sizeId)));
}

/** Subtotal of sellable units only, so the free-shipping banner never counts stock that isn't there. */
export function sellableSubtotal(items: CartItem[], stock: Stock | null): number {
  return items.reduce((sum, i) => sum + sellableQty(i, stock) * i.unitPriceInPaise, 0);
}

/** Lines with no sellable units. */
export function soldOutItems(items: CartItem[], stock: Stock | null): CartItem[] {
  return items.filter((i) => availableFor(stock, i.sizeId) === 0);
}

/**
 * The note under a cart line: "Sold out", "Only N left", or null.
 * "Only N left" shows when stock is low, or when the line is at the cap
 * (and the cap is an exact count, i.e. below maxShown).
 */
export function stockNote(stock: Stock | null, sizeId: string, qty: number): string | null {
  const n = availableFor(stock, sizeId);
  if (n === undefined || !stock) return null;
  if (n === 0) return 'Sold out';
  if (n < stock.maxShown && (n <= LOW_STOCK || qty >= n)) return `Only ${n} left`;
  return null;
}

/** "You can order at most N" when the per-item limit, not stock, is what stops the + button. Else null. */
export function limitNote(stock: Stock | null, sizeId: string, qty: number, maxQty: number | undefined): string | null {
  if (maxQty === undefined || qty < maxQty) return null;
  const n = availableFor(stock, sizeId);
  return n === undefined || n > maxQty ? `You can order at most ${maxQty}` : null;
}

/**
 * The note under a cart line, the same in the drawer, /cart and checkout.
 * A quantity cut to stock stays said until the shopper changes the line.
 */
export function lineNote(item: CartItem, stock: Stock | null, maxQty?: number): string | null {
  if (availableFor(stock, item.sizeId) === 0) return 'Sold out';
  if (item.quantityWas !== undefined) return `Changed from ${item.quantityWas} to ${item.quantity}`;
  return limitNote(stock, item.sizeId, item.quantity, maxQty) ?? stockNote(stock, item.sizeId, item.quantity);
}

/** Why fewer were added than asked, or null when all were. `inCart` is what the cart holds after the add. */
export function shortAddNote({ asked, added, stock, sizeId, inCart, maxQty }: {
  asked: number; added: number; stock: Stock | null; sizeId: string; inCart: number; maxQty: number | undefined;
}): string | null {
  if (!(added < asked)) return null;
  return limitNote(stock, sizeId, inCart, maxQty) ?? stockNote(stock, sizeId, inCart);
}

/** Ids worth asking about: real variant UUIDs only, de-duplicated, sorted (stable cache key). */
export function stockIds(items: CartItem[]): string[] {
  return [...new Set(items.map((i) => i.sizeId).filter((id) => UUID_RE.test(id)))].sort();
}

/** Parse the endpoint's JSON; anything malformed is null (no cap rather than a wrong cap). */
export function parseStock(d: unknown): Stock | null {
  if (!d || typeof d !== 'object') return null;
  const { available, maxShown } = d as { available?: unknown; maxShown?: unknown };
  if (!available || typeof available !== 'object' || typeof maxShown !== 'number') return null;
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(available as Record<string, unknown>)) {
    if (typeof n === 'number' && Number.isFinite(n) && n >= 0) out[id] = Math.floor(n);
  }
  return { available: out, maxShown };
}

/**
 * GET /api/public/availability. Null on any failure: the cart then stays uncapped and the server decides.
 * `auth` is the shopper's token when signed in: units their own checkout holds are then counted as theirs.
 */
export async function fetchStock(apiUrl: string, ids: string[], auth?: Record<string, string> | null): Promise<Stock | null> {
  if (ids.length === 0) return { available: {}, maxShown: 0 };
  try {
    const r = await fetch(`${apiUrl}/api/public/availability?variants=${ids.slice(0, 50).join(',')}`, auth ? { headers: auth } : undefined);
    return r.ok ? parseStock(await r.json()) : null;
  } catch {
    return null;
  }
}
