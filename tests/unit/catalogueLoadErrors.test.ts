import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Navigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SA-04 · a failed catalogue read says so, with Retry. "The shop opens soon.",
 * "not found" and "Can't find" are only for a read that worked.
 *
 * The suite has no DOM: a small runtime keeps each page's hooks between renders
 * and runs an effect only when its dependencies change, as React does. The real
 * hooks and reader run; only the database client is a fake that answers each
 * read when a test says so.
 */

type Slot = { value?: unknown; deps?: unknown[]; stop?: unknown };
const rt = vi.hoisted(() => ({ on: false, slots: [] as Slot[], at: 0, due: [] as (() => void)[] }));
const route = vi.hoisted(() => ({ params: {} as Record<string, string>, path: '/shop', search: '' }));
/** Every head a page asked for, oldest first. null leaves the server's head alone. */
const heads = vi.hoisted(() => [] as ({ title: string; robots?: string } | null)[]);
type Answer = { data: unknown; error: { message: string } | null };
const db = vi.hoisted(() => ({
  configured: true,
  read: (() => {}) as unknown as (table: string) => unknown,
  reads: [] as string[],
}));
/** The clock, and what the page runs when its tab is shown again (SA-07). */
const tab = vi.hoisted(() => ({ now: 0, shown: [] as (() => void)[] }));

vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  const next = (make: () => Slot) => (rt.slots[rt.at++] ??= make());
  const moved = (a?: unknown[], b?: unknown[]) => !a || !b || a.some((v, i) => !Object.is(v, b[i]));
  const effect = (fallback: typeof real.useEffect) => (fn: () => unknown, deps?: unknown[]) => {
    if (!rt.on) return fallback(fn as () => void, deps);
    const s = next(() => ({}));
    if (!moved(s.deps, deps)) return undefined;
    s.deps = deps;
    rt.due.push(() => {
      if (typeof s.stop === 'function') s.stop();
      s.stop = fn();
    });
    return undefined;
  };
  const memo = (make: () => unknown, deps: unknown[]) => {
    const s = next(() => ({}));
    if (moved(s.deps, deps)) Object.assign(s, { value: make(), deps });
    return s.value;
  };
  const mocked = {
    ...real,
    useState: (init: unknown) => {
      if (!rt.on) return real.useState(init);
      const s = next(() => ({ value: typeof init === 'function' ? init() : init }));
      return [s.value, (v: unknown) => { s.value = typeof v === 'function' ? v(s.value) : v; }];
    },
    useRef: (init: unknown) => (rt.on ? next(() => ({ value: { current: init } })).value : real.useRef(init)),
    useMemo: (make: () => unknown, deps: unknown[]) => (rt.on ? memo(make, deps) : real.useMemo(make, deps)),
    useCallback: (fn: () => unknown, deps: unknown[]) => (rt.on ? memo(() => fn, deps) : real.useCallback(fn, deps)),
    useSyncExternalStore: (subscribe: () => () => void, get: () => unknown, server: () => unknown) =>
      (rt.on ? get() : real.useSyncExternalStore(subscribe, get, server)),
    useEffect: effect(real.useEffect),
    useLayoutEffect: effect(real.useLayoutEffect),
  };
  return { ...mocked, default: mocked };
});

vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => () => {},
  useParams: () => route.params,
  useSearchParams: () => [new URLSearchParams(route.search), () => {}],
  useLocation: () => ({ pathname: route.path, search: route.search, hash: '', state: null, key: 'k' }),
}));

vi.mock('../../src/lib/supabase', () => {
  const from = (table: string) => {
    let name = table;
    const b: Record<string, unknown> = {
      // The header search reads a lean list from the same table.
      select: (cols: string) => { if (table === 'products' && !cols.includes('variants')) name = 'search'; return b; },
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => {
        db.reads.push(name);
        return Promise.resolve(db.read(name)).then(ok, no);
      },
    };
    for (const m of ['eq', 'is', 'order', 'maybeSingle']) b[m] = () => b;
    return b;
  };
  const channel = () => { throw new Error('the catalogue opens no live connection (SA-07)'); };
  return {
    API_URL: '',
    get isSupabaseConfigured() { return db.configured; },
    supabase: { from, channel },
  };
});

vi.mock('../../src/lib/seo', () => ({ useSeo: (meta: { title: string } | null) => { heads.push(meta); } }));
vi.mock('../../src/lib/analytics', () => ({ trackViewItem: () => {}, trackAddToCart: () => {} }));
vi.mock('../../src/lib/liveStock', () => ({ useLiveStock: () => null }));
vi.mock('../../src/lib/storeConfig', async (original) => {
  const { DEFAULT_POLICY } = await import('../../src/seo/site');
  return { ...(await original<typeof import('../../src/lib/storeConfig')>()), useStoreConfig: () => ({ ...DEFAULT_POLICY }) };
});
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock('../../src/context/CartContext', () => ({
  useCart: () => ({ items: [], itemCount: 0, addItem: () => 0, openCart: () => {}, maxQty: 20, stock: null }),
}));

const { Shop } = await import('../../src/pages/Shop');
const { ProductDetail } = await import('../../src/pages/ProductDetail');
const { Home } = await import('../../src/pages/Home');
const { Guide } = await import('../../src/pages/Guide');
const { LoadFailed } = await import('../../src/components/LoadFailed');
const { SearchBox, SearchNoMatch } = await import('../../src/components/SearchBox');
const { productStore } = await import('../../src/hooks/useProducts');
const { categoryStore } = await import('../../src/hooks/useCategories');
const { PRODUCTS: DEMO } = await import('../../src/data/products');

const FAILED = "We couldn't load this. Try again.";
const OPENS_SOON = 'The shop opens soon.';

const fail: Answer = { data: null, error: { message: 'made-up failure' } };
const ok = (data: unknown): Answer => ({ data, error: null });
const productRow = (n: number, name: string, category: { id: string; name: string } | null) => ({
  id: `6f1b6c1e-0c55-4c7e-9a43-8f3f6f1c0a0${n}`, name, brand: 'Test Brand', origin_country: 'India', origin_region: 'Kerala', tag_line: '',
  description_md: 'A made-up product.', updated_at: '2026-12-01T00:00:00Z', product_tags: [], images: [], category,
  variants: [{ id: `v${n}`, size_label: '100 g', selling_price_paise: 50000, mrp_paise: 50000, in_stock: true, sort_order: 0 }],
});
const VANILLA = productRow(1, 'Test Vanilla Beans', { id: 'c1', name: 'Extracts & Flavors' });
const catRow = (id: string, slug: string, name: string) => ({ id, slug, name, parent_id: null, sort_order: 0, image_url: null, description: null });
const CATS = [catRow('c1', 'extracts-flavors', 'Extracts & Flavors'), catRow('c2', 'flours-grains', 'Flours & Grains')];

/** What each read answers. A promise makes it slow. */
let tables: Record<'products' | 'search' | 'categories', unknown>;

const props = (el: ReactElement) => el.props as Record<string, unknown> & { children?: unknown };
function elements(node: unknown, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) node.forEach((n) => elements(n, out));
  else if (isValidElement(node)) { out.push(node); elements(props(node).children, out); }
  return out;
}

/** Load a page: the shared products and categories start empty, as on a new visit. */
async function open(page: () => ReactElement | null) {
  Object.assign(rt, { slots: [], at: 0, due: [] });
  tab.shown = [];
  productStore.reset();
  categoryStore.reset();
  let tree: ReactElement | null = null;
  const settle = async () => {
    for (let i = 0; i < 8; i++) {
      rt.on = true;
      rt.at = 0;
      try { tree = page(); } finally { rt.on = false; }
      for (const effect of rt.due.splice(0)) effect();
      await new Promise((r) => setImmediate(r));
    }
  };
  await settle();
  const find = (type: unknown) => elements(tree).filter((el) => el.type === type);
  return {
    settle,
    find,
    html: () => renderToStaticMarkup(createElement(MemoryRouter, null, tree)).replaceAll('&#x27;', "'").replaceAll('&amp;', '&'),
    async retry() {
      (props(find(LoadFailed)[0]).onRetry as () => void)();
      await settle();
    },
    /** The visitor comes back to the tab more than a minute later: it reads again. */
    async comeBack() {
      tab.now += 61_000;
      for (const run of tab.shown) run();
      await settle();
    },
  };
}

/** A read the test answers itself. */
function slow() {
  let answer!: (a: Answer) => void;
  const promise = new Promise<Answer>((resolve) => { answer = resolve; });
  return { promise, answer };
}

const at = (path: string, params: Record<string, string> = {}, search = '') => Object.assign(route, { path, params, search });
const lastHead = () => heads[heads.length - 1];

beforeEach(() => {
  at('/shop');
  heads.length = 0;
  Object.assign(db, { configured: true, reads: [], read: (t: keyof typeof tables) => tables[t] });
  tables = { products: ok([VANILLA]), search: ok([VANILLA]), categories: ok(CATS) };
  vi.stubGlobal('document', {
    visibilityState: 'visible', getElementById: () => null, querySelector: () => null, removeEventListener: () => {},
    addEventListener: (type: string, run: () => void) => { if (type === 'visibilitychange') tab.shown.push(run); },
  });
  vi.spyOn(Date, 'now').mockImplementation(() => tab.now);
  vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {}, matchMedia: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }) });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('/shop', () => {
  it('products, really empty and failed are three different pages', async () => {
    const full = (await open(Shop)).html();
    expect(full).toContain('Test Vanilla Beans');
    expect(full).toContain('1 product');
    expect(full).not.toContain(FAILED);

    tables.products = ok([]);
    const empty = (await open(Shop)).html();
    expect(empty).toContain(OPENS_SOON);
    expect(empty).not.toContain(FAILED);

    tables.products = fail;
    const failed = (await open(Shop)).html();
    expect(failed).toContain(FAILED);
    expect(failed).not.toContain(OPENS_SOON);
    expect(failed).not.toContain('0 of 0');
    expect(failed).not.toContain('Filters');
    expect(failed).not.toContain('Max price');
    expect(failed).not.toContain('Nothing matches yet');
  });

  it('Retry shows that it is loading, then fills in the page', async () => {
    tables.products = fail;
    const page = await open(Shop);
    const again = slow();
    tables.products = again.promise;
    await page.retry();
    expect(page.html()).toContain('skeleton');
    expect(page.html()).not.toContain(FAILED);
    expect(page.html()).not.toContain(OPENS_SOON);
    expect(page.html()).not.toContain('0 of 0');
    again.answer(ok([VANILLA]));
    await page.settle();
    expect(page.html()).toContain('Test Vanilla Beans');
  });

  it('Retry that fails again says so again', async () => {
    tables.products = fail;
    const page = await open(Shop);
    await page.retry();
    expect(page.html()).toContain(FAILED);
  });

  it('a failed refetch keeps the products on screen; a good empty one empties the shop', async () => {
    const page = await open(Shop);
    tables.products = fail;
    await page.comeBack();
    expect(db.reads.filter((t) => t === 'products')).toHaveLength(2);
    expect(page.html()).toContain('Test Vanilla Beans');
    expect(page.html()).not.toContain(FAILED);
    tables.products = ok([]);
    await page.comeBack();
    expect(page.html()).toContain(OPENS_SOON);
  });

  it('a later good read clears the message without Retry', async () => {
    tables.products = fail;
    const page = await open(Shop);
    tables.products = ok([VANILLA]);
    await page.comeBack();
    expect(page.html()).toContain('Test Vanilla Beans');
    expect(page.html()).not.toContain(FAILED);
  });

  it('an older read that fails late does not cover a newer good one', async () => {
    const first = slow();
    tables.products = first.promise;
    const page = await open(Shop);
    tables.products = ok([]);
    await page.comeBack();
    first.answer(fail);
    await page.settle();
    expect(page.html()).toContain(OPENS_SOON);
    expect(page.html()).not.toContain(FAILED);
  });

  it('a good answer counts while a newer read is on its way, and when that one fails', async () => {
    const first = slow();
    const second = slow();
    tables.products = first.promise;
    const page = await open(Shop);
    tables.products = second.promise;
    await page.comeBack();
    first.answer(ok([VANILLA]));
    await page.settle();
    expect(page.html()).toContain('Test Vanilla Beans');
    second.answer(fail);
    await page.settle();
    expect(page.html()).toContain('Test Vanilla Beans');
    expect(page.html()).not.toContain(FAILED);
  });

  it('a good answer that lands after a newer read failed still fills the page', async () => {
    const first = slow();
    tables.products = first.promise;
    const page = await open(Shop);
    tables.products = fail;
    await page.comeBack();
    expect(page.html()).toContain(FAILED);
    first.answer(ok([VANILLA]));
    await page.settle();
    expect(page.html()).toContain('Test Vanilla Beans');
    expect(page.html()).not.toContain(FAILED);
  });

  it('an old ?cat= link keeps its category on a failed read, and Retry follows it', async () => {
    at('/shop', {}, 'cat=extracts-flavors');
    tables.categories = fail;
    const page = await open(Shop);
    expect(page.find(Navigate)).toHaveLength(0);
    expect(page.html()).toContain(FAILED);
    tables.categories = ok(CATS);
    await page.retry();
    expect(props(page.find(Navigate)[0]).to).toBe('/shop/category/extracts-flavors');
  });

  it('a search that needs the categories never says "No match" before they are in, or when they failed (SA-07)', async () => {
    at('/shop', {}, 'q=pantry');
    const tree = ok([{ ...catRow('c0', 'pantry', 'Pantry') }, { ...CATS[0], parent_id: 'c0' }]);
    const first = slow();
    tables.categories = first.promise;
    const page = await open(Shop);
    expect(page.html()).toContain('skeleton');
    expect(page.html()).not.toContain('No match for');
    expect(props(page.find(SearchBox)[0])).toMatchObject({ loading: true, failed: false });
    first.answer(fail);
    await page.settle();
    expect(page.html()).toContain(FAILED);
    expect(page.html()).not.toContain('No match for');
    expect(props(page.find(SearchBox)[0])).toMatchObject({ loading: false, failed: true });
    tables.categories = tree;
    await page.retry();
    expect(page.html()).toContain('Test Vanilla Beans');
    // A search that finds its product by name does not wait for them.
    at('/shop', {}, 'q=vanilla');
    tables.categories = fail;
    expect((await open(Shop)).html()).toContain('Test Vanilla Beans');
  });

  it('the phone filter sheet does not open while loading, shows no false count, and does not come back after Retry', async () => {
    const first = slow();
    tables.products = first.promise;
    const page = await open(Shop);
    // While the list loads, the Filters and Sort row keeps its place and cannot be used (SA-18).
    expect(page.html()).toMatch(/<div class="[^"]*\binvisible\b[^"]*"><button[^>]*>.*?Filters/);
    const filters = page.find('button').find((el) => String(props(el).className).startsWith('lg:hidden inline-flex'));
    (props(filters!).onClick as () => void)();
    await page.settle();
    expect(page.html()).not.toContain('fixed inset-0');
    expect(page.html()).not.toContain('Show 0 results');
    first.answer(fail);
    await page.settle();
    tables.products = ok([VANILLA]);
    await page.retry();
    expect(page.html()).toContain('Test Vanilla Beans');
    expect(page.html()).not.toContain('fixed inset-0');
  });

  it('with no Supabase settings it still shows the demo catalogue', async () => {
    db.configured = false;
    tables = { products: fail, search: fail, categories: fail };
    const html = (await open(Shop)).html();
    expect(html).toContain(DEMO[0].name);
    expect(html).not.toContain(FAILED);
  });

  it('its search box says loading, then failed, never "Can\'t find"', async () => {
    const first = slow();
    tables.products = first.promise;
    const page = await open(Shop);
    expect(props(page.find(SearchBox)[0])).toMatchObject({ loading: true, failed: false, shopEmpty: false });
    first.answer(fail);
    await page.settle();
    expect(props(page.find(SearchBox)[0])).toMatchObject({ loading: false, failed: true, shopEmpty: false });
    tables.products = ok([VANILLA]);
    (props(page.find(SearchBox)[0]).onRetry as () => void)();
    await page.settle();
    expect(page.html()).toContain('Test Vanilla Beans');
  });
});

describe('/shop/category/<slug>', () => {
  const category = (slug: string) => at(`/shop/category/${slug}`, { categorySlug: slug });

  it('products, really empty, unknown and failed are four different pages', async () => {
    category('extracts-flavors');
    expect((await open(Shop)).html()).toContain('Test Vanilla Beans');
    expect(lastHead()?.title).toContain('Extracts & Flavors');

    category('flours-grains');
    expect((await open(Shop)).html()).toContain('Nothing from Flours & Grains right now');

    category('no-such-category');
    expect((await open(Shop)).html()).toContain('Category not found.');
    expect(lastHead()?.robots).toContain('noindex');

    category('extracts-flavors');
    tables.categories = fail;
    const failed = (await open(Shop)).html();
    expect(failed).toContain(FAILED);
    expect(failed).not.toContain('Category not found.');
    expect(failed).not.toContain('Test Vanilla Beans');
  });

  it.each<[string, () => void]>([
    ['the categories', () => { tables.categories = fail; }],
    ['the products', () => { tables.products = fail; }],
    ['both', () => { tables.categories = fail; tables.products = fail; }],
  ])('leaves the head the server sent when %s failed, and Retry fills in the page', async (_name, breakIt) => {
    category('extracts-flavors');
    breakIt();
    const page = await open(Shop);
    expect(page.html()).toContain(FAILED);
    expect(page.html()).not.toContain('is in the shop right now');
    expect(heads.every((h) => h === null)).toBe(true);
    tables = { products: ok([VANILLA]), search: ok([VANILLA]), categories: ok(CATS) };
    await page.retry();
    expect(page.html()).toContain('Test Vanilla Beans');
    expect(page.html()).not.toContain(FAILED);
    expect(lastHead()?.title).toContain('Extracts & Flavors');
  });

  it('a short name such as /vanilla does not redirect to /shop on a failed read', async () => {
    category('vanilla');
    tables.products = fail;
    const page = await open(Shop);
    expect(page.html()).toContain(FAILED);
    expect(heads.every((h) => h === null)).toBe(true);
  });

  it('good categories count while a newer read is on its way, and when that one fails', async () => {
    category('extracts-flavors');
    const first = slow();
    const second = slow();
    tables.categories = first.promise;
    const page = await open(Shop);
    tables.categories = second.promise;
    await page.comeBack();
    first.answer(ok(CATS));
    await page.settle();
    expect(page.html()).toContain('Test Vanilla Beans');
    second.answer(fail);
    await page.settle();
    expect(page.html()).toContain('Test Vanilla Beans');
    expect(page.html()).not.toContain(FAILED);
  });

  it('a failed category refetch keeps the category on screen', async () => {
    category('extracts-flavors');
    const page = await open(Shop);
    tables.categories = fail;
    await page.comeBack();
    expect(page.html()).toContain('Test Vanilla Beans');
    expect(page.html()).not.toContain(FAILED);
  });
});

describe('product page', () => {
  const product = (id: string) => at(`/shop/${id}`, { id });

  it('a product, an unknown one and a failed read are three different pages', async () => {
    product('test-vanilla-beans');
    const full = await open(ProductDetail);
    expect(full.html()).toContain('Test Vanilla Beans');
    expect(lastHead()?.title).toContain('Test Vanilla Beans');

    product('no-such-product');
    expect((await open(ProductDetail)).html()).toContain('Product not found.');
    expect(lastHead()?.robots).toContain('noindex');

    product('test-vanilla-beans');
    tables.products = fail;
    const failed = (await open(ProductDetail)).html();
    expect(failed).toContain(FAILED);
    expect(failed).not.toContain('not found');
    expect(failed).not.toContain('Error 404');
  });

  it('leaves the head the server sent while loading and on a failed read; Retry fills in the page', async () => {
    product('test-vanilla-beans');
    const other = productRow(2, 'Test Vanilla Powder', { id: 'c1', name: 'Extracts & Flavors' });
    const first = slow();
    tables.products = first.promise;
    const page = await open(ProductDetail);
    expect(page.html()).toContain('skeleton');
    first.answer(fail);
    await page.settle();
    expect(page.html()).toContain(FAILED);
    expect(heads.every((h) => h === null)).toBe(true);

    tables.products = ok([VANILLA, other]);
    await page.retry();
    expect(page.html()).toContain('Test Vanilla Beans');
    expect(page.html()).toContain('Test Vanilla Powder');
    expect(page.html()).not.toContain(FAILED);
  });

  it('a failed refetch keeps the product on screen', async () => {
    product('test-vanilla-beans');
    const page = await open(ProductDetail);
    tables.products = fail;
    await page.comeBack();
    expect(page.html()).toContain('Test Vanilla Beans');
    expect(page.html()).not.toContain(FAILED);
  });
});

describe('homepage', () => {
  beforeEach(() => at('/'));

  it('products, really empty and failed are three different pages', async () => {
    expect((await open(Home)).html()).toContain('Test Vanilla Beans');

    tables.products = ok([]);
    const empty = (await open(Home)).html();
    expect(empty).not.toContain('Featured ingredients');
    expect(empty).not.toContain(FAILED);

    tables.products = fail;
    const page = await open(Home);
    expect(page.html()).toContain('Featured ingredients');
    expect(page.html()).toContain(FAILED);
    tables.products = ok([VANILLA]);
    await page.retry();
    expect(page.html()).toContain('Test Vanilla Beans');
    expect(page.html()).not.toContain(FAILED);
  });

  it('Retry keeps the section it was pressed in while the products are read again (SA-11)', async () => {
    tables.products = fail;
    const page = await open(Home);
    const again = slow();
    tables.products = again.promise;
    await page.retry();
    expect(page.html()).toContain('Featured ingredients');
    expect(page.html()).toContain('skeleton');
    expect(page.html()).not.toContain(FAILED);
    again.answer(ok([VANILLA]));
    await page.settle();
    expect(page.html()).toContain('Test Vanilla Beans');
    expect(page.html()).not.toContain('skeleton');
  });

  it('a first load shows no Featured section and no grey cards until the products are in (SA-11)', async () => {
    const first = slow();
    tables.products = first.promise;
    const page = await open(Home);
    expect(page.html()).not.toContain('Featured ingredients');
    expect(page.html()).not.toContain('skeleton');
    first.answer(ok([VANILLA]));
    await page.settle();
    expect(page.html()).toContain('Featured ingredients');
    expect(page.html()).toContain('Test Vanilla Beans');
  });
});

describe('guide', () => {
  const NOTHING = 'Nothing from this family is in the shop right now';
  const guide = (slug: string) => at(`/ingredients/${slug}`, { slug });

  it('products, really empty and failed are three different sections', async () => {
    guide('vanilla');
    expect((await open(Guide)).html()).toContain('Test Vanilla Beans');

    // No product at all: the shop is not open yet, as /shop says (SA-18).
    tables.products = ok([]);
    const empty = (await open(Guide)).html();
    expect(empty).toContain(OPENS_SOON);
    expect(empty).not.toContain(NOTHING);
    expect(empty).not.toContain(FAILED);

    // Only this family is missing: today's box stays.
    tables.products = ok([productRow(3, 'Test Buckwheat', { id: 'c2', name: 'Flours & Grains' })]);
    const missing = (await open(Guide)).html();
    expect(missing).toContain(NOTHING);
    expect(missing).not.toContain(OPENS_SOON);

    tables.products = fail;
    const page = await open(Guide);
    expect(page.html()).toContain(FAILED);
    expect(page.html()).not.toContain(NOTHING);
    expect(page.html()).toContain('Frequently asked questions');
    expect(lastHead()?.title).toContain('anilla');
    tables.products = ok([VANILLA]);
    await page.retry();
    expect(page.html()).toContain('Test Vanilla Beans');
  });

  it('a family matched by category does not say "nothing" until the categories are in', async () => {
    guide('flours');
    tables.products = ok([productRow(3, 'Test Buckwheat', { id: 'c2', name: 'Flours & Grains' })]);
    const cats = slow();
    tables.categories = cats.promise;
    const page = await open(Guide);
    expect(page.html()).not.toContain(NOTHING);
    cats.answer(fail);
    await page.settle();
    expect(page.html()).not.toContain(NOTHING);
    expect(page.html()).toContain(FAILED);
    tables.categories = ok(CATS);
    await page.retry();
    expect(page.html()).toContain('Test Buckwheat');
  });
});

describe('search', () => {
  /** A fresh page load: the header and footer share one list per load. */
  async function load() {
    vi.resetModules();
    const { Navigation } = await import('../../src/components/Navigation');
    const { SearchBox: Box } = await import('../../src/components/SearchBox');
    const page = await open(() => Navigation({}) as ReactElement);
    const press = async (label: string) => {
      const button = page.find('button').find((el) => props(el)['aria-label'] === label);
      (props(button!).onClick as () => void)();
      await page.settle();
    };
    return { ...page, box: () => props(page.find(Box)[0]), openSearch: () => press('Search'), closeSearch: () => press('Close search') };
  }
  const reads = () => db.reads.filter((t) => t === 'search').length;

  /** The dropdown under the box after typing "vanilla". */
  async function typed(state: Record<string, unknown>) {
    const box = await open(() => SearchBox({ products: [], shopEmpty: false, ...state }));
    (props(box.find('input')[0]).onChange as (e: unknown) => void)({ target: { value: 'vanilla' } });
    await box.settle();
    return box;
  }

  it('the header list: loading, then products', async () => {
    const first = slow();
    tables.search = first.promise;
    const page = await load();
    await page.openSearch();
    expect(page.box()).toMatchObject({ loading: true, failed: false, shopEmpty: false });
    first.answer(ok([VANILLA]));
    await page.settle();
    expect(page.box()).toMatchObject({ loading: false, failed: false, shopEmpty: false });
    expect(page.box().products).toMatchObject([{ name: 'Test Vanilla Beans' }]);
    await page.closeSearch();
    await page.openSearch();
    expect(reads()).toBe(1);
  });

  it('the header list: really empty', async () => {
    tables.search = ok([]);
    const page = await load();
    await page.openSearch();
    expect(page.box()).toMatchObject({ loading: false, failed: false, shopEmpty: true });
  });

  it('a failed list is not kept: opening search reads again, and so does Retry', async () => {
    tables.search = fail;
    const page = await load();
    expect(reads()).toBe(1);
    await page.openSearch();
    expect(reads()).toBe(2);
    expect(page.box()).toMatchObject({ loading: false, failed: true, shopEmpty: false });
    tables.search = ok([VANILLA]);
    (page.box().onRetry as () => void)();
    await page.settle();
    expect(reads()).toBe(3);
    expect(page.box()).toMatchObject({ loading: false, failed: false });
    expect(page.box().products).toMatchObject([{ name: 'Test Vanilla Beans' }]);
  });

  it('a list without its category words counts as failed and is read again', async () => {
    tables.categories = fail;
    const page = await load();
    await page.openSearch();
    expect(page.box()).toMatchObject({ loading: false, failed: true, shopEmpty: false });
    tables.categories = ok(CATS);
    (page.box().onRetry as () => void)();
    await page.settle();
    expect(page.box().products).toMatchObject([{ categoryText: 'Extracts & Flavors' }]);
  });

  it('the footer categories come back with the search list after an outage', async () => {
    tables.search = fail;
    tables.categories = fail;
    vi.resetModules();
    const { FooterShopLinks } = await import('../../src/components/FooterShopLinks');
    const { useSearchIndex } = await import('../../src/hooks/useProducts');
    let readAgain: (() => void) | undefined;
    const page = await open(() => { readAgain = useSearchIndex().retry; return FooterShopLinks(); });
    expect(page.html()).not.toContain('Extracts & Flavors');
    Object.assign(tables, { search: ok([VANILLA]), categories: ok(CATS) });
    readAgain!();
    await page.settle();
    expect(page.html()).toContain('Extracts & Flavors');
  });

  it('with no Supabase settings the header is not stuck on loading', async () => {
    db.configured = false;
    const page = await load();
    await page.openSearch();
    expect(page.box()).toMatchObject({ loading: false, failed: false, shopEmpty: false });
  });

  it('typing before the list arrives says loading, never "Can\'t find"', async () => {
    const html = (await typed({ loading: true })).html();
    expect(html).toContain('Loading…');
    expect(html).not.toContain("Can't find");
    expect(html).not.toContain(OPENS_SOON);
  });

  it('a failed list says so in the dropdown, with Retry', async () => {
    const onRetry = vi.fn();
    const box = await typed({ failed: true, onRetry });
    expect(box.html()).toContain(FAILED);
    expect(box.html()).not.toContain("Can't find");
    const inside = SearchNoMatch(props(box.find(SearchNoMatch)[0]) as never);
    (props(inside).onRetry as () => void)();
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('a list that loaded keeps the two old answers', async () => {
    expect((await typed({})).html()).toContain("Can't find");
    expect((await typed({ shopEmpty: true })).html()).toContain(OPENS_SOON);
  });
});
