import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The per-item limit from the admin config: read safely, combined with stock, explained to the shopper. */

vi.mock('../../src/lib/supabase', () => ({ API_URL: 'https://admin.example.test', supabase: {} }));
vi.mock('../../src/lib/supabase.js', () => ({ API_URL: 'https://admin.example.test', supabase: {} }));

const { loadStoreConfig, resetStoreConfigCache } = await import('../../src/lib/storeConfig');
const { currentMaxQty, limitNote, lineCap, qtyAfterAdd, stepQuantity } = await import('../../src/lib/stock');
const { summarizeCart } = await import('../../src/lib/cartSummary');

const ID = '11111111-1111-4111-8111-111111111111';
const stock = (n: number) => ({ available: { [ID]: n }, maxShown: 100 });
const line = (quantity: number) =>
  ({ productId: 'p1', sizeId: ID, quantity, name: 'Item', sizeLabel: '250 g', unitPriceInPaise: 10000, image: '' });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const load = async (admin: () => Promise<Response>) => {
  vi.spyOn(globalThis, 'fetch').mockImplementation((url) =>
    (String(url).startsWith('https://admin.') ? admin() : Promise.resolve(json({ handlingDays: 1 }))));
  return (await loadStoreConfig()).maxQtyPerItem;
};
const loadValue = (maxQtyPerItem: unknown) => load(async () => json({ freeShippingPaise: 120000, maxQtyPerItem }));

beforeEach(resetStoreConfigCache);
afterEach(() => { vi.restoreAllMocks(); });

describe('maxQtyPerItem in the store config', () => {
  it.each([1, 20, 999])('accepts %s', async (n) => { expect(await loadValue(n)).toBe(n); });

  it.each([null, 0, -1, 2.5, '20', true, [20], {}])('reads %j as no limit', async (bad) => {
    const max = await loadValue(bad);
    expect(max).toBeUndefined();
    // Null used as a cap would be 0 and block buying.
    expect(lineCap(null, ID, max)).toBeUndefined();
  });

  it('missing: no limit', async () => { expect(await load(async () => json({ freeShippingPaise: 120000 }))).toBeUndefined(); });
  it('read even when the shipping values are missing', async () => { expect(await load(async () => json({ maxQtyPerItem: 20 }))).toBe(20); });
  it('error answer: no limit', async () => { expect(await load(async () => json({ maxQtyPerItem: 20 }, 500))).toBeUndefined(); });
  it('failed fetch: no limit', async () => { expect(await load(async () => { throw new Error('offline'); })).toBeUndefined(); });
});

describe('the limit and stock together', () => {
  it('the lower one caps', () => {
    expect(lineCap(stock(8), ID, 20)).toBe(8);
    expect(lineCap(stock(30), ID, 20)).toBe(20);
    expect(lineCap(null, ID, 20)).toBe(20);
    expect(stepQuantity(20, 1, lineCap(stock(30), ID, 20))).toBe(20);
  });

  it('a limit the server gave at checkout beats the config, even one that loads later', () => {
    expect(currentMaxQty(undefined, undefined)).toBeUndefined();
    expect(currentMaxQty(undefined, 20)).toBe(20);
    expect(currentMaxQty(5, undefined)).toBe(5);
    expect(currentMaxQty(5, 20)).toBe(5);
    expect(currentMaxQty(25, 20)).toBe(25);
  });
});

describe('adding to the cart', () => {
  it('cart plus added stops at the cap', () => {
    expect(qtyAfterAdd(0, 50, 20, 20)).toBe(20);
    expect(qtyAfterAdd(15, 10, 20, 20)).toBe(20);
    expect(qtyAfterAdd(20, 1, 20, 20)).toBe(20);
    expect(qtyAfterAdd(15, 4, 20, 20)).toBe(19);
  });

  it('a saved line above the limit is not cut', () => { expect(qtyAfterAdd(30, 5, 20, 20)).toBe(30); });
  it('nothing known: as asked', () => { expect(qtyAfterAdd(15, 10, undefined, undefined)).toBe(25); });

  it('sold-out pack: a new line goes in as asked but within the limit, an existing one stays', () => {
    expect(qtyAfterAdd(0, 3, 0, undefined)).toBe(3);
    expect(qtyAfterAdd(0, 50, 0, 20)).toBe(20);
    expect(qtyAfterAdd(3, 1, 0, 20)).toBe(3);
  });
});

describe('the note', () => {
  const note = (qty: number, s: ReturnType<typeof stock> | null, maxQty?: number) =>
    summarizeCart([line(qty)], s, undefined, { maxQty }).lines[0].note;

  it('names the limit when the limit is what stops the + button', () => {
    expect(note(20, null, 20)).toBe('You can order at most 20');
    expect(note(20, stock(30), 20)).toBe('You can order at most 20');
    expect(note(3, stock(5), 3)).toBe('You can order at most 3');
    expect(note(30, null, 20)).toBe('You can order at most 20');
  });

  it('stays quiet below the limit, and leaves stock notes to stock', () => {
    expect(note(19, null, 20)).toBeNull();
    expect(note(8, stock(8), 20)).toBe('Only 8 left');
    expect(note(1, stock(0), 1)).toBe('Sold out');
    expect(limitNote(null, ID, 500, undefined)).toBeNull();
  });
});
