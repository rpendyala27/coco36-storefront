import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CartItem, Product } from '../../src/types';
import type { Stock } from '../../src/lib/stock';

/**
 * SA-05 · the cart says what it really added, kept or changed.
 *
 * The suite has no DOM: a small runtime keeps the real CartProvider's hooks
 * between renders. Only the stock and price reads, analytics, the browser's
 * storage and its events are stand-ins.
 */

type Slot = { value?: unknown; deps?: unknown[]; stop?: unknown };
const rt = vi.hoisted(() => ({ on: false, slots: [] as Slot[], at: 0, due: [] as (() => void)[] }));
const net = vi.hoisted(() => ({ stock: null as unknown, prices: null as Map<string, number> | null, maxQty: undefined as number | undefined, sent: [] as { quantity: number }[] }));

vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  const next = (make: () => Slot) => (rt.slots[rt.at++] ??= make());
  const moved = (a?: unknown[], b?: unknown[]) => !a || !b || a.some((v, i) => !Object.is(v, b[i]));
  const mocked = {
    ...real,
    useState: (init: unknown) => {
      if (!rt.on) return real.useState(init);
      const s = next(() => ({ value: typeof init === 'function' ? init() : init }));
      return [s.value, (v: unknown) => { s.value = typeof v === 'function' ? v(s.value) : v; }];
    },
    useRef: (init: unknown) => (rt.on ? next(() => ({ value: { current: init } })).value : real.useRef(init)),
    useCallback: (fn: () => unknown, deps: unknown[]) => {
      if (!rt.on) return real.useCallback(fn, deps);
      const s = next(() => ({}));
      if (moved(s.deps, deps)) Object.assign(s, { value: fn, deps });
      return s.value;
    },
    useEffect: (fn: () => unknown, deps?: unknown[]) => {
      if (!rt.on) return real.useEffect(fn as () => void, deps);
      const s = next(() => ({}));
      if (!moved(s.deps, deps)) return undefined;
      s.deps = deps;
      rt.due.push(() => { if (typeof s.stop === 'function') s.stop(); s.stop = fn(); });
      return undefined;
    },
  };
  return { ...mocked, default: mocked };
});
vi.mock('../../src/lib/supabase', () => ({ API_URL: 'https://admin.example.test', supabase: {}, isSupabaseConfigured: false }));
vi.mock('../../src/lib/liveStock', () => ({ fetchOwnStock: async () => net.stock }));
vi.mock('../../src/lib/livePrices', () => ({ readLiveVariants: async () => net.prices }));
vi.mock('../../src/lib/analytics', () => ({ trackAddToCart: (line: { quantity: number }) => { net.sent.push(line); } }));
vi.mock('../../src/lib/storeConfig', async (original) => {
  const real = await original<typeof import('../../src/lib/storeConfig')>();
  return { ...real, useStoreConfig: () => ({ ...real.DEFAULT_CONFIG, maxQtyPerItem: net.maxQty }) };
});

const { CartProvider } = await import('../../src/context/CartContext');
const { readSavedCart } = await import('../../src/lib/savedCart');
const { lineNote, shortAddNote } = await import('../../src/lib/stock');
const { applyChanges, capToStock, takePaid } = await import('../../src/lib/cartCheck');
const { summarizeCart } = await import('../../src/lib/cartSummary');
const { attemptSignature } = await import('../../src/lib/checkout');
const { DEFAULT_CONFIG } = await import('../../src/lib/storeConfig');

const A = '55555555-5555-4555-8555-555555555551';
const B = '55555555-5555-4555-8555-555555555552';
const line = (over: Partial<CartItem> = {}): CartItem =>
  ({ productId: 'p1', sizeId: A, quantity: 10, name: 'Cocoa', sizeLabel: '250 g', unitPriceInPaise: 45000, image: '', ...over });
const left = (n: number, id = A): Stock => ({ available: { [id]: n }, maxShown: 20 });
const pack = { id: A, label: '250 g', priceInPaise: 45000, inStock: true, sku: 'COC-250' };
const cocoa: Product = { id: 'p1', name: 'Cocoa', brand: 'COCO36', origin: 'India', tag: '', image: '', category: 'Cocoa', description: '', sizes: [pack] };

const box = new Map<string, string>();
const hear = new Set<(e: { key: string; newValue: string | null }) => void>();
type Cart = {
  items: CartItem[]; isOpen: boolean; subtotal: number; stock: Stock | null;
  lastAdded: { name: string; sizeLabel: string; quantity: number; at: number } | null; dismissLastAdded: () => void;
  addItem: (p: Product, s: typeof pack, q?: number, o?: { open?: boolean }) => number;
  updateQuantity: (p: string, s: string, q: number) => void;
  changeItems: (f: (i: CartItem[]) => CartItem[]) => void;
  refreshStock: () => void; openCart: () => void; removeItem: (p: string, s: string) => void;
};
let cart: Cart;
function draw() {
  rt.on = true; rt.at = 0;
  try { cart = ((CartProvider as (p: object) => ReactElement<{ value: Cart }>)({ children: null })).props.value; } finally { rt.on = false; }
  const due = rt.due; rt.due = [];
  due.forEach((run) => run());
}
/** Renders and lets the reads answer until nothing moves. */
async function settle() { for (let i = 0; i < 4; i++) { draw(); await new Promise((r) => { setTimeout(r, 0); }); } draw(); }
/** A page load with this saved cart. */
async function open(saved?: string) {
  rt.slots = []; rt.due = []; hear.clear();
  if (saved !== undefined) box.set('coco36-cart', saved);
  await settle();
}
const save = (items: unknown) => JSON.stringify(items);
const note = () => summarizeCart(cart.items, cart.stock, DEFAULT_CONFIG, { maxQty: net.maxQty }).lines[0]?.note;

beforeEach(() => {
  box.clear();
  Object.assign(net, { stock: null, prices: null, maxQty: undefined, sent: [] });
  vi.stubGlobal('localStorage', { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v); } });
  vi.stubGlobal('window', {
    addEventListener: (_: string, f: never) => hear.add(f), removeEventListener: (_: string, f: never) => hear.delete(f),
  });
});

describe('adding', () => {
  it('opens the drawer by default, and not when told not to (Buy now)', async () => {
    await open();
    expect(cart.addItem(cocoa, pack, 2, { open: false })).toBe(2);
    draw();
    expect(cart.isOpen).toBe(false);
    expect(cart.items[0].quantity).toBe(2);
    cart.addItem(cocoa, pack);
    draw();
    expect(cart.isOpen).toBe(true);
    expect(cart.items[0].quantity).toBe(3);
  });

  it('on a phone an add leaves the drawer shut and still remembers what was added (SA-06)', async () => {
    await open();
    const narrow = { matchMedia: () => ({ matches: false }) };
    vi.stubGlobal('window', { ...window, ...narrow });
    expect(cart.addItem(cocoa, pack, 2)).toBe(2);
    draw();
    expect(cart.isOpen).toBe(false);
    expect(cart.lastAdded).toMatchObject({ name: 'Cocoa', sizeLabel: '250 g' });
    // The header bag and Quick order still open it.
    cart.openCart();
    draw();
    expect(cart.isOpen).toBe(true);
  });

  it('remembers the last add, only when something was added, until dismissed', async () => {
    net.stock = left(3);
    await open(save([line({ quantity: 1 })]));
    expect(cart.lastAdded).toBeNull();
    expect(cart.addItem(cocoa, pack, 5)).toBe(2);
    draw();
    expect(cart.lastAdded).toEqual({ name: 'Cocoa', sizeLabel: '250 g', quantity: 2, at: expect.any(Number) });
    cart.dismissLastAdded();
    draw();
    expect(cart.addItem(cocoa, pack, 1)).toBe(0);
    draw();
    expect(cart.lastAdded).toBeNull();
    expect(net.sent.map((l) => l.quantity)).toEqual([2]);
  });
});

describe('shortAddNote', () => {
  it('says nothing when all were added, or when the cart gave no count', () => {
    expect(shortAddNote({ asked: 2, added: 2, stock: left(3), sizeId: A, inCart: 3, maxQty: 20 })).toBeNull();
    expect(shortAddNote({ asked: 1, added: undefined as unknown as number, stock: left(3), sizeId: A, inCart: 3, maxQty: 20 })).toBeNull();
  });
  it('names the stock or the per-item limit, whichever stopped it', () => {
    expect(shortAddNote({ asked: 1, added: 0, stock: left(3), sizeId: A, inCart: 3, maxQty: 20 })).toBe('Only 3 left');
    expect(shortAddNote({ asked: 1, added: 0, stock: null, sizeId: A, inCart: 20, maxQty: 20 })).toBe('You can order at most 20');
    expect(shortAddNote({ asked: 5, added: 2, stock: left(8), sizeId: A, inCart: 8, maxQty: 20 })).toBe('Only 8 left');
    // Exactly as many left as one order may hold.
    expect(shortAddNote({ asked: 5, added: 2, stock: left(8), sizeId: A, inCart: 8, maxQty: 8 })).toBe('Only 8 left');
  });
});

describe('a quantity cut to stock', () => {
  it('10 in the cart, 6 left, then 4: says so, counts 4, and a reload keeps the note', async () => {
    net.stock = left(6);
    await open(save([line()]));
    expect(cart.items[0].quantity).toBe(6);
    expect(note()).toBe('Changed from 10 to 6');
    expect(cart.subtotal).toBe(270000);

    net.stock = left(4);
    cart.refreshStock();
    await settle();
    expect(note()).toBe('Changed from 10 to 4');
    expect(cart.subtotal).toBe(180000);

    await open();
    expect(note()).toBe('Changed from 10 to 4');
  });

  it('goes when the shopper presses −, or + once there is more', async () => {
    net.stock = left(6);
    await open(save([line()]));
    cart.updateQuantity('p1', A, 5);
    draw();
    expect(note()).toBeNull();

    box.clear();
    await open(save([line()]));
    net.stock = left(12);
    cart.refreshStock();
    await settle();
    expect(note()).toBe('Changed from 10 to 6');
    cart.updateQuantity('p1', A, 7);
    draw();
    expect(cart.items[0]).toEqual(line({ quantity: 7 }));
  });

  it('goes when the pack is added again; a refused add leaves it, as nothing changed', async () => {
    net.stock = left(6);
    await open(save([line()]));
    expect(cart.addItem(cocoa, pack, 1, { open: false })).toBe(0);
    draw();
    expect(note()).toBe('Changed from 10 to 6');
    net.stock = left(8);
    cart.refreshStock();
    await settle();
    expect(cart.addItem(cocoa, pack, 1)).toBe(1);
    draw();
    expect(note()).toBeNull();
    expect('quantityWas' in cart.items[0]).toBe(false);
  });

  it('goes when the shopper agrees in the pop-up; other lines keep theirs', () => {
    const items = [line({ quantity: 6, quantityWas: 10 }), line({ sizeId: B, quantity: 3, quantityWas: 5 })];
    expect(applyChanges(items, [{ sizeId: A, qty: 4, why: 'stock' }])).toEqual([line({ quantity: 4 }), items[1]]);
  });

  it('goes with the units that were paid for', () => {
    expect(takePaid([line({ quantity: 6, quantityWas: 10 })], [{ variantId: A, qty: 4 }])).toEqual([line({ quantity: 2 })]);
  });

  it('a sold-out line is not cut and says "Sold out", also when it was cut before', () => {
    const items = [line({ quantity: 6, quantityWas: 10 })];
    expect(capToStock(items, left(0))).toBe(items);
    expect(lineNote(items[0], left(0), 20)).toBe('Sold out');
  });

  it('nothing to cut gives back the same list; unknown stock cuts nothing', () => {
    const items = [line({ quantity: 6 })];
    for (const s of [left(6), left(20), left(1, B)]) expect(capToStock(items, s)).toBe(items);
  });

  it('comes before the other notes, and lines without it read as before', () => {
    expect(lineNote(line({ quantity: 3, quantityWas: 5 }), left(3), 3)).toBe('Changed from 5 to 3');
    expect(lineNote(line({ quantity: 3 }), left(3), undefined)).toBe('Only 3 left');
    expect(lineNote(line({ quantity: 20 }), null, 20)).toBe('You can order at most 20');
    expect(lineNote(line({ quantity: 2 }), null, 20)).toBeNull();
  });

  it('changes no total, and no attempt signature', () => {
    const was = [line({ quantity: 6, quantityWas: 10 })];
    const plain = [line({ quantity: 6 })];
    const totals = (items: CartItem[]) => { const { lines, ...rest } = summarizeCart(items, left(6), DEFAULT_CONFIG, { codFeePaise: 5000, maxQty: 20 }); return { rest, lines: lines.map((l) => [l.sellable, l.lineTotal, l.cap, l.soldOut]) }; };
    expect(totals(was)).toEqual(totals(plain));
    const sig = (items: CartItem[]) => attemptSignature({ items, shipAddressId: 'a', billAddressId: 'a', paymentMethod: 'prepaid', name: 'Asha Rao', phone: '9848022338' });
    expect(sig(was)).toBe(sig(plain));
  });
});

describe('the saved cart', () => {
  const good = line({ quantity: 2, sku: 'COC-250', priceWasInPaise: 40000, quantityWas: 5 });

  it('keeps a good line exactly as it was saved', () => {
    expect(readSavedCart(save([good]))).toEqual([good]);
    expect(readSavedCart('[]')).toEqual([]);
  });

  it.each([
    ['null'], ['{}'], ['"x"'], ['[null]'], ['[{}]'], ['7'], ['not json'], [''],
    [save([line({ quantity: 0 })])], [save([line({ quantity: -1 })])], [save([line({ quantity: 1.5 })])],
    [save([{ ...line(), quantity: '2' }])], [save([{ ...line(), productId: '' }])], [save([{ ...line(), sizeId: 7 }])],
    [save([{ ...line(), unitPriceInPaise: -1 }])], [save([{ ...line(), unitPriceInPaise: 1.5 }])], [save([{ ...line(), unitPriceInPaise: null }])],
  ])('%s: nothing usable, so an empty cart on load, and another tab cannot empty this one with it', async (text) => {
    expect(readSavedCart(text)).toBeNull();
    await open(text);
    expect(cart.items).toEqual([]);

    await open(save([good]));
    hear.forEach((f) => f({ key: 'coco36-cart', newValue: text }));
    draw();
    expect(cart.items).toEqual([good]);
  });

  it('rubbish from another tab does not stay saved: a reload or a new tab still finds this cart', async () => {
    await open(save([good]));
    box.set('coco36-cart', '"x"');
    hear.forEach((f) => f({ key: 'coco36-cart', newValue: '"x"' }));
    expect(JSON.parse(box.get('coco36-cart')!)).toEqual([good]);
    await open();
    expect(cart.items).toEqual([good]);
    // The news of the rubbish comes late: a newer cart saved since is not written over.
    const newer = save([line({ quantity: 3 })]);
    box.set('coco36-cart', newer);
    hear.forEach((f) => f({ key: 'coco36-cart', newValue: '"x"' }));
    expect(box.get('coco36-cart')).toBe(newer);
  });

  it('keeps the good line beside a bad one', async () => {
    await open(save([null, good, { ...good, quantity: 0 }]));
    expect(cart.items).toEqual([good]);
  });

  it('a missing name, label or image is empty text; damaged extras are left out', () => {
    expect(readSavedCart(save([{ productId: 'p1', sizeId: A, quantity: 1, unitPriceInPaise: 0, sku: 5, priceWasInPaise: 'x', quantityWas: 1 }])))
      .toEqual([line({ quantity: 1, unitPriceInPaise: 0, name: '', sizeLabel: '', image: '' })]);
  });

  it('another tab that empties or changes the cart is still followed', async () => {
    await open(save([good]));
    hear.forEach((f) => f({ key: 'coco36-cart', newValue: save([line({ quantity: 3 })]) }));
    draw();
    expect(cart.items).toEqual([line({ quantity: 3 })]);
    hear.forEach((f) => f({ key: 'coco36-cart', newValue: '[]' }));
    draw();
    expect(cart.items).toEqual([]);
    await open(save([good]));
    hear.forEach((f) => f({ key: 'coco36-cart', newValue: null }));
    draw();
    expect(cart.items).toEqual([]);
  });
});

