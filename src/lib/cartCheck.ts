import type { CartItem } from '../types';
import type { CheckoutLine, RefusedLine } from './prepaidCheckout';
import { availableFor, type Stock } from './stock';

/**
 * Changes the shopper is asked about before they happen: an item that sold
 * out, fewer left than they want, more than one order may hold, a new price.
 */
export interface LineChange {
  sizeId: string;
  /** The most they can have. 0 takes the line out. */
  qty: number;
  why: 'stock' | 'limit';
}

/** Lines that ask for more than there is. Unknown stock asks nothing: the server decides at Pay. */
export function stockChanges(items: readonly CartItem[], stock: Stock | null): LineChange[] {
  return items.flatMap((i) => {
    const n = availableFor(stock, i.sizeId);
    return n !== undefined && n < i.quantity ? [{ sizeId: i.sizeId, qty: n, why: 'stock' as const }] : [];
  });
}

/** The lines POST /api/checkout/start refused, as far as they are in this cart. */
export function refusedChanges(items: readonly CartItem[], refused: readonly RefusedLine[]): LineChange[] {
  return refused.flatMap(({ variantId, qty, why }) =>
    (items.some((i) => i.sizeId === variantId && i.quantity > qty) ? [{ sizeId: variantId, qty, why }] : []));
}

export function applyChanges(items: readonly CartItem[], changes: readonly LineChange[]): CartItem[] {
  return items.flatMap((i) => {
    const c = changes.find((x) => x.sizeId === i.sizeId);
    if (!c) return [i];
    const { quantityWas: _was, ...line } = i;
    return c.qty > 0 ? [{ ...line, quantity: Math.min(i.quantity, c.qty) }] : [];
  });
}

/**
 * Lines above what can be sold come down to it and remember what the shopper
 * asked for. A sold-out line (0) stays so the shopper sees why; it counts for
 * nothing and blocks checkout.
 */
export function capToStock(items: CartItem[], stock: Stock): CartItem[] {
  let changed = false;
  const next = items.map((i) => {
    const n = availableFor(stock, i.sizeId);
    if (n === undefined || n <= 0 || i.quantity <= n) return i;
    changed = true;
    return { ...i, quantity: n, quantityWas: i.quantityWas ?? i.quantity };
  });
  return changed ? next : items;
}

const listNames = (names: string[]) =>
  (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** The pop-up's words. No question when nothing would be left to order. */
export function changePrompt(items: readonly CartItem[], changes: readonly LineChange[]): { text: string[]; question: string | null } {
  const name = (c: LineChange) => {
    const i = items.find((x) => x.sizeId === c.sizeId);
    return i ? `${i.name} (${i.sizeLabel})` : 'An item';
  };
  const out = changes.filter((c) => c.qty === 0);
  const fewer = changes.filter((c) => c.qty > 0);
  const nothingLeft = out.length === items.length;
  if (nothingLeft && out.length > 1) return { text: ['Everything in your cart is out of stock.'], question: null };

  const text = [
    ...(out.length ? [`${listNames(out.map(name))} ${out.length === 1 ? 'is' : 'are'} out of stock.`] : []),
    ...fewer.map((c) => (c.why === 'limit' ? `You can order at most ${c.qty} of ${name(c)}.` : `Only ${c.qty} of ${name(c)} left.`)),
  ];
  if (nothingLeft) return { text, question: null };
  if (!fewer.length) return { text, question: `Continue without ${out.length === 1 ? 'it' : 'them'}?` };
  if (!out.length && fewer.length === 1) return { text, question: `Continue with ${fewer[0].qty}?` };
  return { text, question: 'Update your cart and continue?' };
}

/**
 * Today's prices on a saved cart. The price the shopper last agreed to stays
 * on the line until they confirm the new total at Pay.
 */
export function applyLivePrices(items: CartItem[], prices: ReadonlyMap<string, number>): CartItem[] {
  let changed = false;
  const next = items.map((i) => {
    const price = prices.get(i.sizeId);
    if (price === undefined || price === i.unitPriceInPaise) return i;
    changed = true;
    const { priceWasInPaise, ...line } = i;
    const was = priceWasInPaise ?? i.unitPriceInPaise;
    return { ...line, unitPriceInPaise: price, ...(was === price ? {} : { priceWasInPaise: was }) };
  });
  return changed ? next : items;
}

/** The shopper agreed to the new total. */
export function agreePrices(items: CartItem[]): CartItem[] {
  return items.map(({ priceWasInPaise: _was, ...line }) => line);
}

/** Take what was paid for out of the cart. Anything added since the payment stays. */
export function takePaid(items: readonly CartItem[], paid: readonly CheckoutLine[]): CartItem[] {
  return items.flatMap((i) => {
    const qty = paid.find((p) => p.variantId === i.sizeId)?.qty ?? 0;
    if (qty <= 0) return [i];
    const { quantityWas: _was, ...line } = i;
    return i.quantity > qty ? [{ ...line, quantity: i.quantity - qty }] : [];
  });
}
