import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CartItem, Product } from '../../src/types';
import type { Stock } from '../../src/lib/stock';

/**
 * SA-05 · the product page and the cards say when fewer were added than asked,
 * and Buy now goes to checkout without opening the drawer.
 *
 * No DOM: the component's hooks are kept by hand, its effects are not run, and
 * buttons are found by their words in the element tree and pressed.
 */

const hooks = vi.hoisted(() => ({ on: false, at: 0, slots: [] as unknown[] }));
const shop = vi.hoisted(() => ({
  items: [] as unknown[], stock: null as unknown, maxQty: 20 as number | undefined, added: 0 as number,
  calls: [] as unknown[][], went: [] as unknown[], live: null as unknown, product: null as unknown,
}));

vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  const slot = (make: () => unknown) => { const k = hooks.at++; if (!(k in hooks.slots)) hooks.slots[k] = make(); return k; };
  const mocked = {
    ...real,
    useState: (init: unknown) => {
      if (!hooks.on) return real.useState(init);
      const k = slot(() => (typeof init === 'function' ? init() : init));
      return [hooks.slots[k], (v: unknown) => { hooks.slots[k] = typeof v === 'function' ? v(hooks.slots[k]) : v; }];
    },
    useRef: (init: unknown) => (hooks.on ? hooks.slots[slot(() => ({ current: init }))] : real.useRef(init)),
    useMemo: (make: () => unknown, deps: unknown[]) => (hooks.on ? make() : real.useMemo(make, deps)),
    useEffect: (fn: () => void, deps?: unknown[]) => (hooks.on ? undefined : real.useEffect(fn, deps)),
    useLayoutEffect: (fn: () => void, deps?: unknown[]) => (hooks.on ? undefined : real.useLayoutEffect(fn, deps)),
  };
  return { ...mocked, default: mocked };
});
vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => (to: unknown) => { shop.went.push(to); },
  useParams: () => ({ id: 'cocoa' }),
}));
vi.mock('../../src/context/CartContext', () => ({
  useCart: () => ({
    items: shop.items, stock: shop.stock, maxQty: shop.maxQty,
    addItem: (...args: unknown[]) => { shop.calls.push(args); return shop.added; },
  }),
}));
vi.mock('../../src/lib/supabase', () => ({ API_URL: '', supabase: {}, isSupabaseConfigured: false }));
vi.mock('../../src/lib/liveStock', () => ({ useLiveStock: () => shop.live }));
vi.mock('../../src/lib/seo', () => ({ useSeo: () => {} }));
vi.mock('../../src/hooks/useProducts', () => ({
  useProduct: () => ({ product: shop.product, resolution: { kind: 'product' }, error: null }),
  useProducts: () => ({ products: [], error: null }),
}));
vi.mock('../../src/hooks/useCategories', async () => {
  const { buildTree } = await import('../../src/lib/categoryTree');
  return { useCategories: () => ({ tree: buildTree([]), error: null }) };
});
vi.mock('../../src/lib/storeConfig', async (original) => {
  const real = await original<typeof import('../../src/lib/storeConfig')>();
  return { ...real, useStoreConfig: () => real.DEFAULT_CONFIG };
});

const { ProductCard } = await import('../../src/components/ProductCard');
const { ProductDetail } = await import('../../src/pages/ProductDetail');

const A = '55555555-5555-4555-8555-555555555551';
const pack = { id: A, label: '250 g', priceInPaise: 45000, inStock: true };
const big = { id: '55555555-5555-4555-8555-555555555552', label: '1 kg', priceInPaise: 90000, inStock: true };
const cocoa = (sizes = [pack]): Product =>
  ({ id: 'p1', name: 'Cocoa', brand: 'COCO36', origin: 'India', tag: '', image: '', category: 'Cocoa', description: '', sizes });
const inCart = (quantity: number): CartItem =>
  ({ productId: 'p1', sizeId: A, quantity, name: 'Cocoa', sizeLabel: '250 g', unitPriceInPaise: 45000, image: '' });
const left = (n: number): Stock => ({ available: { [A]: n }, maxShown: 20 });

type El = ReactElement<Record<string, unknown>>;
let tree: El;
const draw = (component: unknown, props: object = {}) => {
  hooks.on = true; hooks.at = 0;
  try { tree = (component as (p: object) => El)(props); } finally { hooks.on = false; }
};
function all(node: ReactNode, out: El[] = []): El[] {
  if (Array.isArray(node)) node.forEach((n) => all(n, out));
  else if (isValidElement(node)) { out.push(node as El); all((node as El).props.children as ReactNode, out); }
  return out;
}
const words = (node: ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(words).join('');
  return isValidElement(node) ? words((node as El).props.children as ReactNode) : '';
};
const button = (re: RegExp) => {
  const hit = all(tree).find((e) => e.type === 'button' && (re.test(words(e)) || re.test(String(e.props['aria-label'] ?? ''))));
  if (!hit) throw new Error(`no button ${re}`);
  return hit;
};
const press = (re: RegExp) => (button(re).props.onClick as (e: object) => void)({ preventDefault() {}, stopPropagation() {} });
const statuses = () => all(tree).filter((e) => e.props.role === 'status').map((e) => words(e));
/** What the cart did with the add, and what it holds after it. */
const cartHas = (before: number, stock: Stock | null, added: number) =>
  Object.assign(shop, { items: before ? [inCart(before)] : [], stock, added });

beforeEach(() => {
  hooks.slots = [];
  Object.assign(shop, { items: [], stock: null, maxQty: 20, added: 1, calls: [], went: [], live: null, product: cocoa() });
  vi.stubGlobal('window', { location: { pathname: '/shop/cocoa' } });
});

describe('a card', () => {
  const see = () => draw(ProductCard, { product: cocoa() });
  const add = () => { see(); press(/^ ?Add/); see(); };

  it('says "Added" when one was added, with no note', () => {
    add();
    expect(words(button(/Added/))).toContain('Added');
    expect(statuses()).toEqual(['']);
  });

  it('3 left, 3 in the cart: "Only 3 left" and no "Added"', () => {
    cartHas(3, left(3), 0);
    add();
    expect(statuses()).toEqual(['Only 3 left']);
    expect(words(tree)).not.toContain('Added');
  });

  it('20 in the cart of at most 20: "You can order at most 20"', () => {
    cartHas(20, null, 0);
    add();
    expect(statuses()).toEqual(['You can order at most 20']);
  });

  it('the note goes with the next add that works', () => {
    cartHas(3, left(3), 0);
    add();
    cartHas(3, left(9), 1);
    add();
    expect(statuses()).toEqual(['']);
  });
});

describe('the product page', () => {
  const see = () => draw(ProductDetail);

  it('Buy now goes to checkout at once and leaves the drawer closed', () => {
    see();
    press(/^Buy now$/);
    expect(shop.calls).toEqual([[shop.product, pack, 1, { open: false }]]);
    expect(shop.went).toEqual(['/checkout']);
  });

  it('a second tap while checkout loads adds nothing; back on the page it works again', () => {
    see();
    press(/^Buy now$/);
    window.location.pathname = '/checkout'; // the address moves at once, this page stays until checkout has loaded
    press(/^Buy now$/);
    expect(shop.calls).toHaveLength(1);
    expect(shop.went).toEqual(['/checkout']);
    window.location.pathname = '/shop/cocoa';
    press(/^Buy now$/);
    expect(shop.calls).toHaveLength(2);
  });

  it('Buy now at the limit still goes to checkout', () => {
    cartHas(3, left(3), 0);
    see();
    press(/^Buy now$/);
    expect(shop.went).toEqual(['/checkout']);
  });

  it('Add to bag lets the drawer open as before', () => {
    see();
    press(/Add to bag/);
    expect(shop.calls).toEqual([[shop.product, pack, 1]]);
    expect(shop.went).toEqual([]);
  });

  it('asks for 5 with room for 2: the note shows, until the quantity changes', () => {
    cartHas(6, left(8), 2);
    see();
    for (let i = 0; i < 4; i++) { press(/Increase quantity/); see(); }
    press(/Add to bag/);
    see();
    expect(shop.calls[0][2]).toBe(5);
    expect(statuses()).toEqual(['Only 8 left']);
    press(/Decrease quantity/);
    see();
    expect(statuses()).toEqual(['']);
  });

  it('20 in the cart of at most 20', () => {
    cartHas(20, null, 0);
    see();
    press(/Add to bag/);
    see();
    expect(statuses()).toEqual(['You can order at most 20']);
  });

  it('another size does not keep the first one\'s note', () => {
    shop.product = cocoa([pack, big]);
    cartHas(3, left(3), 0);
    see();
    press(/^250 g/);
    see();
    press(/Add to bag/);
    see();
    expect(statuses()).toEqual(['Only 3 left']);
    press(/^1 kg/);
    see();
    expect(statuses()).toEqual(['']);
  });

  it('pressed in the sticky bar, the note shows there and not in the page', () => {
    cartHas(3, left(3), 0);
    see();
    hooks.slots[hooks.slots.indexOf(false)] = true; // showSticky: the page's only false state
    see();
    const bar = all(tree).find((e) => 'data-sticky-buy' in e.props)!;
    const add = all(bar).find((e) => e.type === 'button' && /Add to bag/.test(words(e)))!;
    (add.props.onClick as () => void)();
    see();
    expect(statuses()).toEqual(['', 'Only 3 left']);
    expect(words(all(tree).find((e) => 'data-sticky-buy' in e.props))).toContain('Only 3 left');
  });
});
