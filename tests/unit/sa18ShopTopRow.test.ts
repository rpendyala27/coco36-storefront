import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTree, type Category } from '../../src/lib/categoryTree';
import { productCount, shopTabs } from '../../src/lib/shopTopRow';
import type { Product } from '../../src/types';

/**
 * SA-18 · the shop's top row: which tabs it has, which one is selected, what
 * the count says, and what a page shows when the shop has no products at all.
 */

const state = vi.hoisted(() => ({ products: [] as unknown[], loading: false, cats: [] as unknown[], catsLoading: false }));

vi.mock('../../src/hooks/useProducts', () => ({
  useProducts: () => ({ products: state.products, loading: state.loading }),
  useSearchIndex: () => ({ products: [], loaded: true }),
}));
vi.mock('../../src/hooks/useCategories', async () => {
  const tree = await vi.importActual<typeof import('../../src/lib/categoryTree')>('../../src/lib/categoryTree');
  return { useCategories: () => ({ tree: tree.buildTree((state.catsLoading ? [] : state.cats) as Category[]), loading: state.catsLoading }) };
});
vi.mock('../../src/lib/seo', () => ({ useSeo: () => {} }));
vi.mock('../../src/lib/liveStock', () => ({ useLiveStock: () => null }));
vi.mock('../../src/context/CartContext', () => ({ useCart: () => ({ addItem: () => 0, maxQty: 20, stock: null }) }));

const { Shop } = await import('../../src/pages/Shop');
const { Guide } = await import('../../src/pages/Guide');

const cat = (id: string, name: string, imageUrl: string | null, parentId: string | null = null): Category =>
  ({ id, slug: id, name, parentId, sortOrder: 0, imageUrl, description: null });
const TREE = buildTree([
  cat('extracts', 'Extracts & Flavors', 'https://img.example.test/e.jpg'), cat('vanilla', 'Vanilla', null, 'extracts'),
  cat('sugars', 'Sugars', null),
  cat('flours', 'Flours & Grains', 'https://img.example.test/f.jpg'),
]);
const roots = (ids: string[]) => ids.map((id) => TREE.byId.get(id)!);
const DESIGNATIONS = [{ slug: 'bestseller', label: 'Bestsellers' }, { slug: 'new-arrival', label: 'New arrivals' }];
const base = { roots: TREE.roots, stocked: roots(['extracts', 'sugars']), designations: DESIGNATIONS, rootId: null, designation: null, nothingChosen: true };
const labels = (tabs: { label: string }[]) => tabs.map((t) => t.label);
const selected = (tabs: { label: string; selected: boolean }[]) => tabs.filter((t) => t.selected).map((t) => t.label);

describe('shop tabs', () => {
  it('are "All", the designations in their order, then every top category with products', () => {
    expect(labels(shopTabs(base))).toEqual(['All', 'Bestsellers', 'New arrivals', 'Extracts & Flavors', 'Sugars']);
  });

  it('a category without a photo has a tab', () => {
    const sugars = shopTabs(base).find((t) => t.label === 'Sugars');
    expect(sugars).toMatchObject({ kind: 'category', id: 'sugars', selected: false });
    expect(TREE.byId.get('sugars')!.imageUrl).toBeNull();
  });

  it('the category you are in has a tab even with nothing in it, in the tree\'s order', () => {
    const tabs = shopTabs({ ...base, stocked: roots(['extracts']), rootId: 'flours', nothingChosen: false });
    expect(labels(tabs)).toEqual(['All', 'Bestsellers', 'New arrivals', 'Extracts & Flavors', 'Flours & Grains']);
    expect(selected(tabs)).toEqual(['Flours & Grains']);
  });

  it('"All" is selected only when nothing at all is chosen', () => {
    expect(selected(shopTabs(base))).toEqual(['All']);
    // A search, an origin or a price alone: no tab is selected.
    expect(selected(shopTabs({ ...base, nothingChosen: false }))).toEqual([]);
    expect(selected(shopTabs({ ...base, designation: 'bestseller', nothingChosen: false }))).toEqual(['Bestsellers']);
    expect(selected(shopTabs({ ...base, rootId: 'extracts', nothingChosen: false }))).toEqual(['Extracts & Flavors']);
  });

  it('only "All" cannot be removed', () => {
    expect(shopTabs(base).filter((t) => !t.removable).map((t) => t.label)).toEqual(['All']);
  });
});

describe('product count', () => {
  it('says how many products there are', () => {
    expect(productCount(40, 40, false)).toBe('40 products');
    expect(productCount(1, 1, false)).toBe('1 product');
  });

  it('says how many of them show when something is chosen', () => {
    expect(productCount(12, 40, true)).toBe('12 of 40 products');
    expect(productCount(0, 40, true)).toBe('0 of 40 products');
    expect(productCount(1, 40, true)).toBe('1 of 40 products');
    expect(productCount(1, 1, true)).toBe('1 of 1 product');
  });
});

// ── The pages ──

const OPENS_SOON = 'The shop opens soon.';
const CATS = [
  cat('extracts', 'Extracts & Flavors', 'https://img.example.test/e.jpg'), cat('vanilla', 'Vanilla', null, 'extracts'),
  cat('sugars', 'Sugars', null),
  cat('flours', 'Flours & Grains', 'https://img.example.test/f.jpg'),
];
const BEST = { slug: 'bestseller', label: 'Bestseller', kind: 'designation' as const };
const BAKING = { slug: 'baking', label: 'Baking', kind: 'use_case' as const };
const product = (id: string, name: string, origin: string, categoryId: string, rupees: number, tags: Product['tags'] = []): Product => ({
  id, name, brand: 'Test Brand', origin, tag: '', image: '', category: 'Test', categoryId, tags, description: '',
  sizes: [{ id: `${id}-v`, label: '100 g', priceInPaise: rupees * 100, inStock: true }],
});
const BEANS = product('p1', 'Test Vanilla Beans', 'India', 'vanilla', 400, [BEST, BAKING]);
const SUGAR = product('p2', 'Test Cane Sugar', 'Mauritius', 'sugars', 700);
const PASTE = product('p3', 'Test Vanilla Paste', 'India', 'vanilla', 900);

const shopAt = (url: string) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [url] }, createElement(Routes, null,
  createElement(Route, { path: '/shop', element: createElement(Shop) }),
  createElement(Route, { path: '/shop/category/:categorySlug', element: createElement(Shop) }),
)));
const guideAt = (slug: string) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [`/ingredients/${slug}`] }, createElement(Routes, null,
  createElement(Route, { path: '/ingredients/:slug', element: createElement(Guide) }),
)));
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
/** The row of tabs: each link with its text, name, address and state. */
function tabsOf(html: string) {
  const nav = html.match(/<nav aria-label="Shop by category"[\s\S]*?<\/nav>/)?.[0] ?? '';
  return [...nav.matchAll(/<a ([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs, inner]) => ({
    text: text(inner),
    name: attrs.match(/aria-label="([^"]*)"/)?.[1].replace(/&amp;/g, '&'),
    href: attrs.match(/href="([^"]*)"/)?.[1].replace(/&amp;/g, '&'),
    current: /aria-current="page"/.test(attrs),
    selected: /data-selected/.test(attrs),
    cross: inner.includes('<svg'),
  }));
}
const status = (html: string) => html.match(/<p role="status"[^>]*>([^<]*)<\/p>/)?.[1];
/** No tabs, sub-categories, filters, sort, count or panel. */
function expectNoControls(html: string) {
  expect(html).not.toContain('Shop by category');
  expect(html).not.toContain('Sub-categories');
  expect(html).not.toContain('Filters');
  expect(html).not.toContain('<select');
  expect(html).not.toContain('type="range"');
  expect(html).not.toContain('type="checkbox"');
  expect(html).not.toContain('role="status"');
  expect(html).not.toMatch(/\d+ products?\b/);
}

beforeEach(() => {
  Object.assign(state, { products: [BEANS, SUGAR, PASTE], loading: false, cats: CATS, catsLoading: false });
});

describe('the row of tabs on the page', () => {
  it('lists "All", the designations and the stocked top categories, one with no photo included, as links', () => {
    const tabs = tabsOf(shopAt('/shop'));
    expect(tabs.map((t) => t.text)).toEqual(['All', 'Bestsellers', 'Extracts & Flavors', 'Sugars']);
    expect(tabs.map((t) => t.href)).toEqual(['/shop', '/shop?designation=bestseller', '/shop/category/extracts', '/shop/category/sugars']);
    // Text only: the photos stay on the home page.
    expect(shopAt('/shop').match(/<nav aria-label="Shop by category"[\s\S]*?<\/nav>/)![0]).not.toContain('<img');
  });

  it('"All" is the current page only when nothing at all is chosen', () => {
    expect(tabsOf(shopAt('/shop')).filter((t) => t.current).map((t) => t.text)).toEqual(['All']);
    for (const url of ['/shop?origin=India', '/shop?q=vanilla', '/shop?max=500', '/shop?designation=bestseller', '/shop/category/sugars']) {
      expect(tabsOf(shopAt(url)).filter((t) => t.current), url).toEqual([]);
    }
  });

  it('the selected category shows an ×, is named "Remove …", leads out of it, and is not the current page', () => {
    const tabs = tabsOf(shopAt('/shop/category/extracts?origin=India&sort=name'));
    expect(tabs.filter((t) => t.selected)).toEqual([
      { text: 'Extracts & Flavors', name: 'Remove Extracts & Flavors', href: '/shop?origin=India&sort=name', current: false, selected: true, cross: true },
    ]);
    // Inside a sub-category, its top category is the selected tab.
    expect(tabsOf(shopAt('/shop/category/vanilla')).filter((t) => t.selected).map((t) => t.name)).toEqual(['Remove Extracts & Flavors']);
  });

  it('the selected designation does the same', () => {
    const tabs = tabsOf(shopAt('/shop?designation=bestseller&sort=name'));
    expect(tabs.filter((t) => t.selected)).toEqual([
      { text: 'Bestsellers', name: 'Remove Bestsellers', href: '/shop?sort=name', current: false, selected: true, cross: true },
    ]);
  });

  it('the selected tab has no chip of its own further down', () => {
    for (const url of ['/shop/category/extracts', '/shop?designation=bestseller']) {
      const html = shopAt(url);
      expect(html.match(/aria-label="Remove [^"]*"/g), url).toHaveLength(1);
      expect(html, url).not.toMatch(/<button[^>]*aria-label="Remove /);
    }
  });

  it('a category with nothing in it still has its tab while the visitor is there', () => {
    const tabs = tabsOf(shopAt('/shop/category/flours'));
    expect(tabs.map((t) => t.text)).toEqual(['All', 'Bestsellers', 'Extracts & Flavors', 'Sugars', 'Flours & Grains']);
    expect(tabs.at(-1)).toMatchObject({ name: 'Remove Flours & Grains', href: '/shop' });
  });

  it('keeps its place and is empty while the products load', () => {
    Object.assign(state, { products: [], loading: true });
    const html = shopAt('/shop');
    expect(html).toContain('<div aria-hidden="true" class="border-b border-brand-line"><div class="h-11"></div></div>');
    expect(html).not.toContain('Shop by category');
  });

  it('sticks under the header, and scrolls away on a screen under 500px high', () => {
    const row = shopAt('/shop').match(/<div class="([^"]*)"><nav aria-label="Shop by category"/)?.[1] ?? '';
    expect(row).toContain('sticky top-20');
    expect(row).toContain('[@media(max-height:499px)]:static');
    expect(shopAt('/shop')).toMatch(/<ul class="[^"]*\bh-11\b[^"]*overflow-x-auto/);
  });
});

describe('what covers what', () => {
  const z = (cls: string | undefined) => Number(cls?.match(/(?:^| )z-(\d+)/)?.[1]);

  it('the search suggestions open over the tabs, and the phone\'s "Added" bar and the header stay on top', () => {
    const html = shopAt('/shop');
    const tabs = z(html.match(/<div class="([^"]*)"><nav aria-label="Shop by category"/)?.[1]);
    const head = z(html.match(/<section class="([^"]*)"/)?.[1]);
    const bar = z(readFileSync('src/components/AddedBar.tsx', 'utf8').match(/className="(pointer-events-none fixed[^"]*)"/)?.[1]);
    const picker = z(readFileSync('src/components/ProductCard.tsx', 'utf8').match(/ref=\{pickerRef\} className="([^"]*)"/)?.[1]);
    expect(tabs).toBeGreaterThan(picker);
    expect(head).toBeGreaterThan(tabs);
    expect(bar).toBeGreaterThan(head);
  });
});

describe('sub-categories', () => {
  it('have a line of their own in a category that has some, as 44px links, without the path', () => {
    const html = shopAt('/shop/category/extracts?sort=name');
    const line = html.match(/<nav aria-label="Sub-categories"[\s\S]*?<\/nav>/)?.[0] ?? '';
    expect([...line.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual(['/shop/category/vanilla?sort=name']);
    expect(line).toMatch(/<a class="[^"]*\bh-11\b[^"]*\btext-sm\b/);
    expect(text(line)).toBe('Vanilla');
    // Not inside the sticky row.
    expect(html.match(/<nav aria-label="Shop by category"[\s\S]*?<\/nav>/)![0]).not.toContain('Vanilla');
  });

  it('are not there on /shop or in a category without any', () => {
    expect(shopAt('/shop')).not.toContain('Sub-categories');
    expect(shopAt('/shop/category/vanilla')).not.toContain('Sub-categories');
    expect(shopAt('/shop/category/sugars')).not.toContain('Sub-categories');
  });
});

describe('the count on the page', () => {
  it('says "3 products", "2 of 3 products" when something is chosen, and "1 product"', () => {
    expect(status(shopAt('/shop'))).toBe('3 products');
    expect(status(shopAt('/shop?sort=name'))).toBe('3 products');
    expect(status(shopAt('/shop?origin=India'))).toBe('2 of 3 products');
    expect(status(shopAt('/shop/category/sugars'))).toBe('1 of 3 products');
    expect(status(shopAt('/shop?q=zzzz'))).toBe('0 of 3 products');
    state.products = [BEANS];
    expect(status(shopAt('/shop'))).toBe('1 product');
  });

  it('is in a status region that is there, and empty, while loading', () => {
    Object.assign(state, { products: [], loading: true });
    expect(status(shopAt('/shop'))).toBe('');
    Object.assign(state, { products: [BEANS], loading: false, catsLoading: true });
    expect(status(shopAt('/shop/category/extracts'))).toBe('');
  });
});

describe('Filters and Sort', () => {
  it('Sort is a labelled native select with the five orders in plain words', () => {
    const html = shopAt('/shop?sort=price-asc');
    const label = html.match(/<label[^>]*>Sort<select[\s\S]*?<\/select><\/label>/)?.[0] ?? '';
    expect([...label.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]])).toEqual([
      ['recommended', 'Recommended'], ['newest', 'New arrivals first'], ['price-asc', 'Price: low to high'],
      ['price-desc', 'Price: high to low'], ['name', 'Name A–Z'],
    ]);
    expect(label).toContain('<option value="price-asc" selected="">');
    const select = label.match(/<select class="([^"]*)"/)?.[1] ?? '';
    expect(select).toContain('h-11');
    expect(select).toContain('text-base'); // 16px: an iPhone does not zoom in
    expect(html).not.toContain('Price ↑');
  });

  it('the Filters button is 44px and counts what the panel holds: origins, tags and the price', () => {
    const button = (url: string) => shopAt(url).match(/<button type="button" class="lg:hidden[^"]*">[\s\S]*?<\/button>/)?.[0] ?? '';
    expect(button('/shop')).toContain('h-11');
    expect(text(button('/shop'))).toBe('Filters');
    expect(text(button('/shop/category/extracts?q=vanilla&sort=name'))).toBe('Filters');
    expect(text(button('/shop?designation=bestseller'))).toBe('Filters');
    expect(text(button('/shop/category/extracts?origin=India&max=500'))).toBe('Filters (2)');
    expect(text(button('/shop?origin=India&origin=Mauritius&tag=baking&max=500'))).toBe('Filters (4)');
  });

  it('chips: the search, the origins, the tags, and the price as "Up to ₹500"', () => {
    const html = shopAt('/shop?q=vanilla&origin=India&tag=baking&max=500');
    expect([...html.matchAll(/<button aria-label="Remove ([^"]*)"/g)].map((m) => m[1].replace(/&quot;/g, '"')))
      .toEqual(['"vanilla"', 'India', 'Baking', 'Up to ₹500']);
    expect(shopAt('/shop')).not.toMatch(/<button aria-label="Remove /);
  });
});

describe('the filter panel', () => {
  const panel = (url: string) => shopAt(url).match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? '';

  it('"Filters" is an h2, and each group is a fieldset whose legend holds an h3 printed as text', () => {
    const html = panel('/shop');
    expect(html).toMatch(/<h2[^>]*>Filters<\/h2>/);
    expect([...html.matchAll(/<fieldset[^>]*><legend><h3[^>]*>([^<]*)<\/h3><\/legend>/g)].map((m) => m[1]))
      .toEqual(['Origin', 'Use &amp; application', 'Max price']);
    expect(html).not.toContain('&amp;amp;');
  });

  it('each row is a real checkbox in a label with its name and its number, checked or not', () => {
    const rows = [...panel('/shop?origin=India').matchAll(/<label class="([^"]*)">([\s\S]*?)<\/label>/g)]
      .filter(([, , inner]) => inner.includes('type="checkbox"'))
      .map(([, cls, inner]) => ({ cls, name: text(inner), checked: /<input[^>]*checked=""/.test(inner), box: inner.match(/<input[^>]*class="([^"]*)"/)?.[1] ?? '' }));
    expect(rows.map((r) => [r.name, r.checked])).toEqual([['India 2', true], ['Mauritius 1', false], ['Baking 1', false]]);
    for (const row of rows) {
      expect(row.cls).toContain('max-lg:min-h-11');
      expect(row.cls).toContain('pointer-coarse:min-h-11');
      // The empty box has a 5.3:1 line (#6b6b6b on white), not the 1.25:1 hairline.
      expect(row.box).toContain('border-brand-muted');
      expect(row.box).not.toContain('border-brand-line');
    }
    expect(panel('/shop')).not.toContain('aria-pressed');
  });

  it('the price slider is named "Maximum price" and reads "Up to ₹500"', () => {
    const slider = panel('/shop?max=500').match(/<input type="range"[^>]*>/)?.[0] ?? '';
    expect(slider).toContain('aria-label="Maximum price"');
    expect(slider).toContain('aria-valuetext="Up to ₹500"');
    expect(slider).toContain('accent-brand-leaf');
    expect(slider).not.toContain('#4e7d24');
    expect(text(panel('/shop?max=500'))).toContain('₹200 Up to ₹500');
    // No limit: the end of the slider, which hides nothing.
    expect(panel('/shop')).toContain('aria-valuetext="Up to ₹1,000"');
    expect(panel('/shop')).not.toMatch(/₹[\d,]+\+/);
  });

  it('the trade box uses the product page\'s words and links to /trade', () => {
    const html = panel('/shop');
    expect(html).toContain('For professional kitchens &amp; brands');
    expect(html).toMatch(/<a class="[^"]*" href="\/trade"[^>]*>Request bulk pricing<\/a>/);
    expect(html).not.toContain('verified kitchens');
    expect(html).not.toContain('Apply for trade');
  });
});

describe('titles', () => {
  const levels = (html: string) => [...html.matchAll(/<h([1-6])/g)].map((m) => Number(m[1]));

  it.each(['/shop', '/shop/category/extracts', '/shop/category/vanilla?origin=India'])('%s: headings go H1, H2, H3 with no step skipped', (url) => {
    const found = levels(shopAt(url));
    expect(found[0]).toBe(1);
    expect(found.filter((l) => l === 1)).toHaveLength(1);
    found.forEach((level, i) => { if (i > 0) expect(level - found[i - 1], `${url} heading ${i}`).toBeLessThanOrEqual(1); });
    expect(Math.max(...found)).toBeLessThanOrEqual(3);
  });

  it('an h2 "Products", for screen readers only, stands before the cards', () => {
    const html = shopAt('/shop');
    const at = html.indexOf('<h2 class="sr-only">Products</h2>');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(html.indexOf('Test Vanilla Beans'));
  });

  it('a category page shows a grey line in the place of its H1 while the categories load', () => {
    state.catsLoading = true;
    const html = shopAt('/shop/category/extracts');
    expect(html).not.toContain('<h1');
    expect(html).not.toContain('Shop all ingredients');
    expect(html).toMatch(/<p aria-hidden="true" class="font-display text-3xl md:text-5xl leading-\[1\.05\]"><span class="skeleton /);
    state.catsLoading = false;
    expect(shopAt('/shop/category/extracts')).toMatch(/<h1 class="font-display text-3xl md:text-5xl leading-\[1\.05\][^"]*">Extracts &amp; Flavors<\/h1>/);
  });

  it('"All" is not the selected tab on a category page while the categories load', () => {
    state.catsLoading = true;
    const selectedAll = /<a[^>]*data-selected=""[^>]*><span[^>]*>All</;
    const html = shopAt('/shop/category/extracts');
    expect(html).toContain('>All</span>');
    expect(html).not.toMatch(selectedAll);
    state.catsLoading = false;
    expect(shopAt('/shop')).toMatch(selectedAll);
  });

  it('nor on an old ?cat= link before it is sent on', () => {
    state.catsLoading = true;
    const tabs = tabsOf(shopAt('/shop?cat=extracts'));
    expect(tabs[0].text).toBe('All');
    expect(tabs.filter((t) => t.selected)).toEqual([]);
  });
});

describe('no products at all', () => {
  beforeEach(() => { state.products = []; });

  it.each(['/shop', '/shop/category/extracts', '/shop?q=vanilla&origin=India&max=500'])('%s shows only the approved message, and keeps the space of the tab row', (url) => {
    const html = shopAt(url);
    expect(html).toContain(OPENS_SOON);
    expect(html).toContain('Please check back.');
    expectNoControls(html);
    expect(html).toContain('<div aria-hidden="true" class="border-b border-brand-line"><div class="h-11"></div></div>');
  });

  it('a category address keeps the space of the controls under the grey cards until the categories are in', () => {
    state.catsLoading = true;
    const html = shopAt('/shop/category/extracts');
    expect(html).not.toContain(OPENS_SOON);
    // The same nine columns and the same hidden row as while the products load.
    Object.assign(state, { loading: true });
    expect(html).toBe(shopAt('/shop/category/extracts'));
    expect(html).toContain('lg:col-span-9');
  });

  it('a guide shows the same card', () => {
    const html = guideAt('vanilla');
    expect(html).toContain(OPENS_SOON);
    expect(html).toContain('Please check back.');
    expect(html).not.toContain('Nothing from this family');
    expect(html).not.toContain('Shop all ingredients');
  });

  it('a guide keeps today\'s box when only its family is missing', () => {
    state.products = [SUGAR];
    const html = guideAt('vanilla');
    expect(html).toContain('Nothing from this family is in the shop right now');
    expect(html).not.toContain(OPENS_SOON);
  });
});

describe('words', () => {
  it('the three-up band has left /shop; the trust band and the four lines stay', () => {
    const html = shopAt('/shop');
    expect(html).not.toContain('Sourced from named makers and estates, never through anonymous brokers.');
    expect(html).toContain('Direct from the maker');
  });

  it('an empty category keeps its heading and buttons and loses "between lots"', () => {
    const html = shopAt('/shop/category/flours');
    expect(html).toContain('Nothing from Flours &amp; Grains right now');
    expect(html).toMatch(/<a class="btn-primary text-sm" href="\/shop"[^>]*>Shop all ingredients<\/a>/);
    expect(html).not.toContain('between lots');
  });
});
