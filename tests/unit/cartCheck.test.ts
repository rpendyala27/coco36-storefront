import { describe, expect, it, vi } from 'vitest';
import type { CartItem } from '../../src/types';
import type { Stock } from '../../src/lib/stock';
import { applyLivePrices, changePrompt, refusedChanges, stockChanges, takePaid } from '../../src/lib/cartCheck';
import { fetchStock } from '../../src/lib/stock';
import { liveSizes, sizeAvailability } from '../../src/lib/availability';
import { summarizeCart } from '../../src/lib/cartSummary';

/** Checkout before payment: what is asked before the cart changes, and whose hold counts. */

const id = (n: number) => `11111111-1111-4111-8111-11111111111${n}`;
const line = (n: number, quantity: number, name = `Item ${n}`, price = 10000): CartItem =>
  ({ productId: `p${n}`, sizeId: id(n), quantity, name, sizeLabel: '250 g', unitPriceInPaise: price, image: '' });
const stock = (...units: number[]): Stock =>
  ({ available: Object.fromEntries(units.map((u, i) => [id(i + 1), u])), maxShown: 20 });
const ask = (items: CartItem[], s: Stock | null) => changePrompt(items, stockChanges(items, s));

describe('cart to checkout: the pop-up', () => {
  it('everything in stock, or stock unknown: no question', () => {
    const items = [line(1, 2), line(2, 30)];
    expect(stockChanges(items, stock(2, 20))).toEqual([]);
    expect(stockChanges(items, null)).toEqual([]);
  });

  it('one item out', () => {
    const items = [line(1, 1), line(2, 1), line(3, 1)];
    expect(stockChanges(items, stock(5, 5, 0))).toEqual([{ sizeId: id(3), qty: 0, why: 'stock' }]);
    expect(ask(items, stock(5, 5, 0))).toEqual({ text: ['Item 3 (250 g) is out of stock.'], question: 'Continue without it?' });
  });

  it('several out', () => {
    expect(ask([line(1, 1), line(2, 1), line(3, 1)], stock(5, 0, 0)))
      .toEqual({ text: ['Item 2 (250 g) and Item 3 (250 g) are out of stock.'], question: 'Continue without them?' });
  });

  it('fewer left than asked for', () => {
    const items = [line(1, 4)];
    expect(stockChanges(items, stock(2))).toEqual([{ sizeId: id(1), qty: 2, why: 'stock' }]);
    expect(ask(items, stock(2))).toEqual({ text: ['Only 2 of Item 1 (250 g) left.'], question: 'Continue with 2?' });
  });

  it('one out and another short', () => {
    expect(ask([line(1, 4), line(2, 1)], stock(2, 0)))
      .toEqual({ text: ['Item 2 (250 g) is out of stock.', 'Only 2 of Item 1 (250 g) left.'], question: 'Update your cart and continue?' });
  });

  it('every item out: nothing to continue with', () => {
    expect(ask([line(1, 1), line(2, 1)], stock(0, 0)))
      .toEqual({ text: ['Everything in your cart is out of stock.'], question: null });
    expect(ask([line(1, 1)], stock(0))).toEqual({ text: ['Item 1 (250 g) is out of stock.'], question: null });
  });
});

describe('the server refused lines when Pay was tapped', () => {
  it('uses its numbers, and ignores lines that are not in the cart', () => {
    const items = [line(1, 30), line(2, 1)];
    const changes = refusedChanges(items, [
      { variantId: id(1), qty: 20, why: 'limit' }, { variantId: id(9), qty: 0, why: 'stock' }, { variantId: id(2), qty: 1, why: 'stock' },
    ]);
    expect(changes).toEqual([{ sizeId: id(1), qty: 20, why: 'limit' }]);
    expect(changePrompt(items, changes)).toEqual({ text: ['You can order at most 20 of Item 1 (250 g).'], question: 'Continue with 20?' });
  });
});

describe('the per-item limit', () => {
  it('caps the + button once it is known, and says so instead of a stock note', () => {
    const items = [line(1, 12)];
    expect(summarizeCart(items, stock(20)).lines[0].cap).toBeUndefined();
    expect(summarizeCart(items, stock(20), undefined, { maxQty: 12 }).lines[0]).toMatchObject({ cap: 12, note: 'You can order at most 12' });
    expect(summarizeCart(items, stock(3), undefined, { maxQty: 12 }).lines[0].cap).toBe(3);
  });
});

describe('live prices', () => {
  it('a changed price updates the line and keeps the old one to tell the shopper', () => {
    const items = [line(1, 1), line(2, 1)];
    const next = applyLivePrices(items, new Map([[id(1), 12000], [id(2), 10000]]));
    expect(next[0]).toEqual({ ...items[0], unitPriceInPaise: 12000, priceWasInPaise: 10000 });
    expect(next[1]).toBe(items[1]);
  });
  it('a second change still compares with the price they agreed to; back to it is no change', () => {
    const once = applyLivePrices([line(1, 1)], new Map([[id(1), 12000]]));
    expect(applyLivePrices(once, new Map([[id(1), 13000]]))[0]).toMatchObject({ unitPriceInPaise: 13000, priceWasInPaise: 10000 });
    expect(applyLivePrices(once, new Map([[id(1), 10000]]))[0]).toEqual(line(1, 1));
  });
  it('nothing changed: the same array, so nothing re-renders', () => {
    const items = [line(1, 1)];
    expect(applyLivePrices(items, new Map([[id(1), 10000]]))).toBe(items);
    expect(applyLivePrices(items, new Map())).toBe(items);
  });
});

describe('a confirmed order leaves the cart', () => {
  it('the same cart ends up empty', () => {
    expect(takePaid([line(1, 2), line(2, 1)], [{ variantId: id(1), qty: 2 }, { variantId: id(2), qty: 1 }])).toEqual([]);
  });
  it('things added after the window closed stay', () => {
    const items = [line(1, 3), line(2, 1)];
    expect(takePaid(items, [{ variantId: id(1), qty: 2 }])).toEqual([line(1, 1), line(2, 1)]);
  });
});

describe('a shopper\'s own hold is not sold out to them', () => {
  const product = { sizes: [] };
  it('a live count wins over the in_stock flag, which counts their hold', () => {
    const size = { id: id(1), inStock: false };
    expect(sizeAvailability(product, size, stock(1))).toBe('available');
    expect(sizeAvailability(product, size, stock(20))).toBe('available');
    expect(sizeAvailability(product, size, stock(0))).toBe('sold_out');
    expect(sizeAvailability(product, size, null)).toBe('sold_out');
    expect(liveSizes([size, { id: id(2), inStock: true }], stock(1, 0))).toEqual([{ id: id(1), inStock: true }, { id: id(2), inStock: false }]);
  });
  it('the stock call carries the token when signed in, and nothing when signed out', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ available: {}, maxShown: 20 })));
    vi.stubGlobal('fetch', f);
    await fetchStock('https://a.test', [id(1)], { Authorization: 'Bearer tok' });
    await fetchStock('https://a.test', [id(1)], null);
    vi.unstubAllGlobals();
    expect(f.mock.calls.map((c) => (c as unknown[])[1])).toEqual([{ headers: { Authorization: 'Bearer tok' } }, undefined]);
  });
});
