import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTree, type Category } from '../../src/lib/categoryTree';
import type { Product } from '../../src/types';

/**
 * SA-07 · the shop shows what its address says, and every filter writes the
 * address. The suite has no DOM: a small runtime keeps the page's hooks between
 * renders, and the router's address is a plain string.
 */

type Slot = { value?: unknown; deps?: unknown[]; stop?: unknown };
const rt = vi.hoisted(() => ({ on: false, slots: [] as Slot[], at: 0, due: [] as (() => void)[] }));
/** `bar`: the address bar, where it is ahead of the page on screen (a page still loading). */
const route = vi.hoisted(() => ({ bar: null as string | null, path: '/shop', search: '', visits: 0, went: [] as { to: string; replace: boolean }[] }));
const shop = vi.hoisted(() => ({ products: [] as unknown[], tree: null as unknown }));

vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  const next = (make: () => Slot) => (rt.slots[rt.at++] ??= make());
  const moved = (a?: unknown[], b?: unknown[]) => !a || !b || a.some((v, i) => !Object.is(v, b[i]));
  const effect = (fallback: typeof real.useEffect) => (fn: () => unknown, deps?: unknown[]) => {
    if (!rt.on) return fallback(fn as () => void, deps);
    const s = next(() => ({}));
    if (!moved(s.deps, deps)) return undefined;
    s.deps = deps;
    rt.due.push(() => { if (typeof s.stop === 'function') s.stop(); s.stop = fn(); });
    return undefined;
  };
  const mocked = {
    ...real,
    useState: (init: unknown) => {
      if (!rt.on) return real.useState(init);
      const s = next(() => ({ value: typeof init === 'function' ? init() : init }));
      return [s.value, (v: unknown) => { s.value = typeof v === 'function' ? v(s.value) : v; }];
    },
    useRef: (init: unknown) => (rt.on ? next(() => ({ value: { current: init } })).value : real.useRef(init)),
    useMemo: (make: () => unknown, deps: unknown[]) => {
      if (!rt.on) return real.useMemo(make, deps);
      const s = next(() => ({}));
      if (moved(s.deps, deps)) Object.assign(s, { value: make(), deps });
      return s.value;
    },
    useEffect: effect(real.useEffect),
    useLayoutEffect: effect(real.useLayoutEffect),
  };
  return { ...mocked, default: mocked };
});

vi.mock('react-router-dom', async (original) => {
  const go = (to: string, options?: { replace?: boolean }) => {
    const url = new URL(to, `https://shop.example.test${route.path}`);
    Object.assign(route, { path: url.pathname, search: url.search.slice(1), visits: route.visits + 1 });
    route.went.push({ to: url.pathname + url.search, replace: !!options?.replace });
  };
  let params = { search: '', value: new URLSearchParams() };
  return {
    ...(await original<typeof import('react-router-dom')>()),
    useNavigate: () => go,
    useParams: () => (route.path.startsWith('/shop/category/') ? { categorySlug: route.path.split('/')[3] } : {}),
    useSearchParams: () => {
      // The same object until the query changes, as the router gives.
      if (params.search !== route.search) params = { search: route.search, value: new URLSearchParams(route.search) };
      return [params.value, (p: URLSearchParams, o?: { replace?: boolean }) => go(`?${p}`, o)];
    },
    useLocation: () => ({ pathname: route.path, search: route.search, hash: '', state: null, key: `k${route.visits}` }),
  };
});
vi.mock('../../src/hooks/useProducts', () => ({ useProducts: () => ({ products: shop.products, loading: false }) }));
vi.mock('../../src/hooks/useCategories', () => ({ useCategories: () => ({ tree: shop.tree, loading: false }) }));
vi.mock('../../src/lib/seo', () => ({ useSeo: () => {} }));
vi.mock('../../src/lib/liveStock', () => ({ useLiveStock: () => null }));
vi.mock('../../src/context/CartContext', () => ({ useCart: () => ({ addItem: () => 0, maxQty: 20, stock: null }) }));

const { Shop } = await import('../../src/pages/Shop');
const { SearchBox } = await import('../../src/components/SearchBox');
const { ProductCard } = await import('../../src/components/ProductCard');
const { ShopTab } = await import('../../src/components/ShopTabs');

const category = (id: string, name: string, parentId: string | null = null): Category =>
  ({ id, slug: id, name, parentId, sortOrder: 0, imageUrl: 'https://img.example.test/c.jpg', description: null });
const TREE = buildTree([
  category('sugars', 'Sugars & Sweeteners'), category('muscovado', 'Muscovado', 'sugars'),
  category('salts', 'Salts'), category('finishing', 'Finishing', 'salts'),
  category('flours', 'Flours & Grains'),
]);
const BEST = { slug: 'bestseller', label: 'Bestseller', kind: 'designation' as const };
const BAKING = { slug: 'baking', label: 'Baking', kind: 'use_case' as const };
const product = (id: string, name: string, origin: string, categoryId: string, rupees: number, tags: Product['tags'] = []): Product => ({
  id, name, brand: 'Test Brand', origin, tag: '', image: '', category: TREE.byId.get(categoryId)!.name, categoryId, tags, description: '',
  sizes: [{ id: `${id}-v`, label: '100 g', priceInPaise: rupees * 100, inStock: true }],
});
const LIGHT = product('p1', 'Light Muscovado Sugar', 'Mauritius', 'muscovado', 400, [BEST]);
const DARK = product('p2', 'Dark Muscovado Sugar', 'India · Kerala', 'muscovado', 700, [BAKING]);
const PYRAMID = product('p3', 'Pyramid Crystals', 'India', 'finishing', 900, [BEST]);

const props = (el: ReactElement) => el.props as Record<string, unknown> & { children?: unknown };
function elements(node: unknown, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) node.forEach((n) => elements(n, out));
  else if (isValidElement(node)) { out.push(node); elements(props(node).children, out); }
  return out;
}

let tree: ReactElement | null;
function settle() {
  for (let i = 0; i < 4; i++) {
    rt.on = true; rt.at = 0;
    try { tree = Shop() as ReactElement; } finally { rt.on = false; }
    for (const run of rt.due.splice(0)) run();
  }
}
function visit(address: string) {
  const url = new URL(address, 'https://shop.example.test');
  Object.assign(route, { path: url.pathname, search: url.search.slice(1), visits: route.visits + 1, went: [] });
  settle();
}
function open(address: string) { Object.assign(rt, { slots: [], at: 0, due: [] }); visit(address); }

const shown = () => elements(tree).filter((el) => el.type === ProductCard).map((el) => (props(el).product as Product).id);
const html = () => renderToStaticMarkup(createElement(MemoryRouter, null, tree)).replaceAll('&amp;', '&');
/** Press a row, chip or pill: whatever carries this label (or `to`) with a handler. */
function press(label: string, handler: 'onToggle' | 'onRemove' | 'onClick', rendered = true) {
  const el = elements(tree).find((e) => typeof props(e)[handler] === 'function'
    && (props(e).label === label || [props(e).children].flat().includes(label) || [props(e).children].flat().includes(` ${label}`)));
  if (!el) throw new Error(`nothing to press: ${label}`);
  (props(el)[handler] as (e: object) => void)({ preventDefault() {} });
  if (rendered) settle();
}
/** The sort is a native select (SA-18). */
const sortBox = () => props(elements(tree).find((e) => e.type === 'select')!);
function sort(key: string, rendered = true) {
  (sortBox().onChange as (e: object) => void)({ target: { value: key } });
  if (rendered) settle();
}
const linkTo = (text: string) => {
  const el = elements(tree).find((e) => typeof props(e).to === 'string'
    && (props(e)['aria-label'] === `Shop ${text}` || [props(e).children].flat().includes(text)));
  return el && String(props(el).to);
};
const address = () => route.path + (route.search ? `?${route.search}` : '');

beforeEach(() => {
  route.bar = null;
  Object.assign(shop, { products: [LIGHT, DARK, PYRAMID], tree: TREE });
  vi.stubGlobal('document', { getElementById: () => null, querySelector: () => null, addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {}, location: {
    get pathname() { return route.bar ?? route.path; },
    get search() { return route.bar === null && route.search ? `?${route.search}` : ''; },
  } });
});

describe('search follows the address', () => {
  it('leaving a search leaves it: Shop shows everything, a category shows itself', () => {
    open('/shop?q=dark');
    expect(shown()).toEqual(['p2']);
    visit('/shop');
    expect(shown()).toEqual(['p1', 'p2', 'p3']);
    visit('/shop?q=dark');
    visit('/shop/category/salts');
    expect(shown()).toEqual(['p3']);
    expect(html()).not.toContain('No match for');
  });

  it('closing the search chip takes ?q out of the address and keeps the filters', () => {
    open('/shop?q=dark&origin=India');
    press('"dark"', 'onRemove');
    expect(route.went).toEqual([{ to: '/shop?origin=India', replace: true }]);
    expect(shown()).toEqual(['p2', 'p3']);
  });

  it('a new search is a new page with only the search in it', () => {
    open('/shop/category/salts?origin=India&max=900');
    const box = elements(tree).find((e) => e.type === SearchBox)!;
    (props(box).onSubmitQuery as (q: string) => void)('sugar light');
    settle();
    expect(route.went).toEqual([{ to: '/shop?q=sugar%20light', replace: false }]);
    expect(shown()).toEqual(['p1']);
  });

  it.each([['sugar light', ['p1']], ['light sugar', ['p1']], ['muscovado light', ['p1']], ['finishing', ['p3']], ['salts', ['p3']]])(
    '%j: the page finds what the search box is given to suggest', (query, ids) => {
      open(`/shop?q=${encodeURIComponent(query)}`);
      expect(shown()).toEqual(ids);
      const list = props(elements(tree).find((e) => e.type === SearchBox)!).products as { categoryText?: string }[];
      expect(list.map((p) => p.categoryText)).toEqual(['Sugars & Sweeteners Muscovado', 'Sugars & Sweeteners Muscovado', 'Salts Finishing']);
    });

  it('the search box gets the search in the address', () => {
    open('/shop?q=dark');
    const value = () => props(elements(tree).find((e) => e.type === SearchBox)!).initialValue;
    expect(value()).toBe('dark');
    visit('/shop');
    expect(value()).toBe('');
  });
});

describe('filters and sort are in the address', () => {
  it('a shared link or a reload gives the same list', () => {
    open('/shop?origin=India&max=800');
    expect(shown()).toEqual(['p2']);
    open('/shop?sort=price-desc');
    expect(shown()).toEqual(['p3', 'p2', 'p1']);
    expect(sortBox().value).toBe('price-desc');
    expect(html()).toContain('Price: high to low');
    open('/shop?designation=bestseller&sort=price-desc');
    expect(shown()).toEqual(['p3', 'p1']);
  });

  it('each change replaces the address, so Back leaves the shop', () => {
    open('/shop');
    press('India', 'onToggle');
    press('Mauritius', 'onToggle');
    press('India', 'onRemove');
    press('Baking', 'onToggle');
    press('Baking', 'onRemove');
    press('Bestsellers', 'onClick');
    sort('price-desc');
    sort('recommended');
    expect(route.went.every((w) => w.replace)).toBe(true);
    expect(route.went[1].to).toBe('/shop?origin=India&origin=Mauritius');
    expect(address()).toBe('/shop?origin=Mauritius&designation=bestseller');
    press('Bestsellers', 'onClick');
    expect(address()).toBe('/shop?origin=Mauritius');
  });

  it('a second tap before the page has caught up keeps the first', () => {
    open('/shop');
    press('India', 'onToggle', false);
    press('Mauritius', 'onToggle', false);
    press('Baking', 'onToggle', false);
    sort('name');
    expect(address()).toBe('/shop?origin=India&origin=Mauritius&tag=baking&sort=name');
  });

  it('a filter tapped while a product page is loading keeps the others; a slider at rest leaves that page alone', () => {
    vi.useFakeTimers();
    try {
      open('/shop?q=sugar&origin=India&sort=name');
      route.bar = '/shop/some-product';
      press('Mauritius', 'onToggle', false);
      expect(address()).toBe('/shop?q=sugar&sort=name&origin=India&origin=Mauritius');
      route.bar = null;
      open('/shop');
      (props(elements(tree).find((e) => e.type === 'input')!).onChange as (e: object) => void)({ target: { value: '500' } });
      settle();
      route.bar = '/shop/some-product';
      vi.runAllTimers();
      expect(route.went).toEqual([]);
    } finally { vi.useRealTimers(); }
  });

  it('a slider step made while the last one is being written is kept', () => {
    vi.useFakeTimers();
    try {
      open('/shop');
      const slider = () => props(elements(tree).find((e) => e.type === 'input')!);
      const step = (value: string) => (slider().onChange as (e: object) => void)({ target: { value } });
      step('700');
      settle();
      vi.runAllTimers(); // written, not drawn yet
      step('500');
      settle();
      expect(slider().value).toBe(500);
      vi.runAllTimers();
      settle();
      expect(address()).toBe('/shop?max=500');
      step('400'); // "All" before it rests: the step is dropped
      settle();
      visit('/shop');
      vi.runAllTimers();
      settle();
      expect(address()).toBe('/shop');
    } finally { vi.useRealTimers(); }
  });

  it('unknown values are ignored', () => {
    open('/shop?origin=Atlantis&max=abc&sort=cheapest&designation=coming-soon');
    expect(shown()).toEqual(['p1', 'p2', 'p3']);
    expect(html()).not.toContain('Atlantis');
    expect(sortBox().value).toBe('recommended');
  });

  it('a category link keeps the search and what that category offers', () => {
    open('/shop?q=crystals&origin=India&origin=Mauritius&max=500&sort=name&designation=bestseller&tag=baking');
    expect(linkTo('Salts')).toBe('/shop/category/salts?q=crystals&origin=India&max=500&sort=name');
    open('/shop?origin=India&max=900&tag=baking');
    expect(linkTo('Salts')).toBe('/shop/category/salts?origin=India');
    expect(linkTo('Sugars & Sweeteners')).toBe('/shop/category/sugars?tag=baking&origin=India');
  });

  it('the selected category tab leads out of it and keeps the other filters; a designation starts from the whole shop', () => {
    open('/shop/category/sugars?origin=India&sort=name');
    // The category has no chip of its own any more: its tab is the way out (SA-18).
    expect(elements(tree).some((e) => props(e).label === 'Sugars & Sweeteners' && typeof props(e).onRemove === 'function')).toBe(false);
    expect(linkTo('Sugars & Sweeteners')).toBe('/shop?origin=India&sort=name');
    open('/shop/category/sugars?tag=baking&origin=India&sort=name');
    press('Bestsellers', 'onClick');
    expect(route.went).toEqual([{ to: '/shop?origin=India&sort=name&designation=bestseller', replace: false }]);
  });

  /** A tab, as the page draws it. */
  const tab = (label: string) => props(elements(tree).find((e) => e.type === ShopTab && props(e).children === label)!);

  it("a designation tab's × keeps the other filters and adds no page to go Back through", () => {
    open('/shop?origin=India&designation=bestseller&sort=name');
    press('Bestsellers', 'onClick');
    expect(route.went).toEqual([{ to: '/shop?origin=India&sort=name', replace: true }]);
  });

  it.each(['ctrlKey', 'metaKey', 'shiftKey'])('a %s click on a designation tab is the browser\'s: this page stays', (key) => {
    open('/shop?origin=India');
    const preventDefault = vi.fn();
    (tab('Bestsellers').onClick as (e: object) => void)({ [key]: true, preventDefault });
    settle();
    expect(preventDefault).not.toHaveBeenCalled();
    expect(route.went).toEqual([]);
    expect(tab('Bestsellers').to).toBe('/shop?origin=India&designation=bestseller');
  });

  it.each([
    ['/shop?designation=bestseller', 'All', '/shop'],
    ['/shop?designation=bestseller', 'Bestsellers', null],
    ['/shop?designation=bestseller', 'Salts', '/shop/category/salts'],
    ['/shop/category/salts', 'Salts', '/shop'],
  ])('%s: tapping %j brings the first row of cards into view', (from, label, to) => {
    const scrollIntoView = vi.fn();
    vi.stubGlobal('document', { ...document, getElementById: (id: string) => (id === 'catalog' ? { scrollIntoView } : null) });
    open(from);
    expect(scrollIntoView).not.toHaveBeenCalled();
    (tab(label).onClick as (e: object) => void)({ preventDefault() {} });
    if (to) visit(to); // the link's own move
    else settle();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('"Clear all" and "All" clear everything but the sort', () => {
    open('/shop?q=sugar&origin=India&max=800&tag=baking&designation=bestseller&sort=name');
    expect(linkTo('All')).toBe('/shop?sort=name');
    press('Clear all', 'onClick');
    expect(route.went).toEqual([{ to: '/shop?sort=name', replace: true }]);
    expect(shown()).toHaveLength(3);
  });

  it('the price slider writes the address once it rests', () => {
    vi.useFakeTimers();
    try {
      open('/shop');
      const slide = (value: string) => {
        (props(elements(tree).find((e) => e.type === 'input')!).onChange as (e: object) => void)({ target: { value } });
        settle();
      };
      slide('900'); slide('800'); slide('500');
      expect(shown()).toEqual(['p1']);
      expect(route.went).toEqual([]);
      vi.runAllTimers();
      settle();
      expect(route.went).toEqual([{ to: '/shop?max=500', replace: true }]);
      expect(shown()).toEqual(['p1']);
      slide('1000'); // the end of the slider: no limit
      vi.runAllTimers();
      settle();
      expect(address()).toBe('/shop');
      slide('500'); // a category opened before it rests: its link already says what is kept
      visit('/shop/category/flours');
      vi.runAllTimers();
      settle();
      expect(address()).toBe('/shop/category/flours');
    } finally { vi.useRealTimers(); }
  });

  it('the sort is called "New arrivals first"', () => {
    open('/shop?sort=newest');
    expect(sortBox().value).toBe('newest');
    expect(html()).toContain('New arrivals first');
    expect(html()).not.toContain('Newest');
  });
});

describe('nothing found', () => {
  it('lists the categories that have products, above the request form', () => {
    open('/shop?q=zzzz');
    const page = html();
    const miss = page.slice(page.indexOf('No match for'));
    const links = [...miss.slice(0, miss.indexOf('<form')).matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect(links).toEqual(['/shop/category/sugars', '/shop/category/salts']);
    expect(miss).toContain('Request this product');
  });
});

describe('the search box follows the address', () => {
  /** The box on its own, with the search in the address as its value. */
  function box(value: string, focused: boolean) {
    const input = {};
    vi.stubGlobal('document', { activeElement: focused ? input : null, addEventListener: () => {}, removeEventListener: () => {} });
    let el: ReactElement;
    const draw = (initialValue: string) => {
      for (let i = 0; i < 3; i++) {
        rt.on = true; rt.at = 0;
        try { el = SearchBox({ products: [], shopEmpty: false, initialValue, onSubmitQuery: () => {} }); } finally { rt.on = false; }
        const field = elements(el).find((e) => e.type === 'input')!;
        (props(field).ref as { current: unknown }).current = input;
        for (const run of rt.due.splice(0)) run();
      }
    };
    const field = () => props(elements(el).find((e) => e.type === 'input')!);
    Object.assign(rt, { slots: [], at: 0, due: [] });
    draw(value);
    return {
      draw,
      text: () => field().value,
      type: (value_: string) => (field().onChange as (e: object) => void)({ target: { value: value_ } }),
      submit: () => (props(elements(el).find((e) => e.type === 'form')!).onSubmit as (e: object) => void)({ preventDefault: () => {} }),
    };
  }

  it('shows the new search when the address changes', () => {
    const b = box('vanilla', false);
    expect(b.text()).toBe('vanilla');
    b.draw('');
    expect(b.text()).toBe('');
  });

  it('does not overwrite what someone is typing', () => {
    const b = box('', true);
    b.type('van');
    b.draw('sugar');
    expect(b.text()).toBe('van');
  });

  it('follows the address again once the search is sent or the box is left', () => {
    const sent = box('', true);
    sent.type('van');
    sent.submit();
    sent.draw('van');
    sent.draw('');
    expect(sent.text()).toBe('');
    const left = box('vanilla', false);
    left.type('vanilla x');
    left.draw('');
    expect(left.text()).toBe('');
  });
});
