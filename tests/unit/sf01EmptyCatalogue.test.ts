import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Product } from '../../src/types';
import type { Category } from '../../src/lib/categoryTree';

/**
 * SF-01: an empty catalogue says the shop is not open yet, and the footer only
 * links categories that have a live product.
 */

const state = vi.hoisted(() => ({
  products: [] as unknown[],
  loading: false,
  index: [] as unknown[],
  indexLoaded: true,
  cats: [] as unknown[],
}));

vi.mock('../../src/hooks/useProducts', () => ({
  useProducts: () => ({ products: state.products, loading: state.loading, fromFirestore: false }),
  useSearchIndex: () => ({ products: state.index, loaded: state.indexLoaded }),
}));

vi.mock('../../src/hooks/useCategories', async () => {
  const { buildTree } = await vi.importActual<typeof import('../../src/lib/categoryTree')>('../../src/lib/categoryTree');
  return { useCategories: () => ({ tree: buildTree(state.cats as Category[]), loading: false }) };
});

import { SHOP_NOT_OPEN_BODY, SHOP_NOT_OPEN_TITLE } from '../../src/content/shopNotOpen';
import { ShopNotOpen } from '../../src/components/ShopNotOpen';
import { SearchNoMatch } from '../../src/components/SearchBox';
import { FooterShopLinks, footerLinkToTop } from '../../src/components/FooterShopLinks';
import { stockedRootCategories } from '../../src/lib/catalog';
import { buildTree } from '../../src/lib/categoryTree';
import { CartProvider } from '../../src/context/CartContext';
import { Home } from '../../src/pages/Home';
import { Shop } from '../../src/pages/Shop';

const cat = (id: string, name: string, parentId: string | null = null): Category => ({
  id, slug: id, name, parentId, sortOrder: 0, imageUrl: null, description: null,
});

const CATS = [cat('extracts-flavors', 'Extracts & Flavors'), cat('vanilla', 'Vanilla', 'extracts-flavors'), cat('flours-grains', 'Flours & Grains')];

const product = (id: string, categoryId: string): Product => ({
  id, slug: id, name: `Product ${id}`, brand: 'COCO36', origin: 'India', category: 'Vanilla', categoryId,
  image: '', images: [], description: '', tags: [],
  sizes: [{ id: `${id}-v`, label: '100 g', price: 50000, inStock: true }],
} as unknown as Product);

const OLD_FOOTER_SLUGS = ['extracts-flavors', 'sugars-sweeteners', 'flours-grains', 'spices-pantry', 'mixes-kits'];

const at = (url: string, node: ReactElement) =>
  renderToStaticMarkup(createElement(CartProvider, null, createElement(MemoryRouter, { initialEntries: [url] }, node)));

const shopAt = (url: string) => at(url, createElement(Routes, null,
  createElement(Route, { path: '/shop', element: createElement(Shop) }),
  createElement(Route, { path: '/shop/category/:categorySlug', element: createElement(Shop) }),
));

const read = (rel: string) => readFileSync(path.resolve(__dirname, '../..', rel), 'utf8');

beforeEach(() => {
  state.products = [];
  state.loading = false;
  state.index = [];
  state.indexLoaded = true;
  state.cats = [];
});

describe('empty-shop wording', () => {
  it('is row 9 b: no email box', () => {
    expect(SHOP_NOT_OPEN_TITLE).toBe('The shop opens soon.');
    expect(SHOP_NOT_OPEN_BODY).toBe('Please check back.');
    const html = renderToStaticMarkup(createElement(ShopNotOpen));
    expect(html).toContain(SHOP_NOT_OPEN_TITLE);
    expect(html).toContain(SHOP_NOT_OPEN_BODY);
    expect(html).not.toContain('<input');
    expect(html).not.toContain('<form');
  });
});

describe('/shop with no products', () => {
  it('says the shop opens soon, not "Nothing matches yet"', () => {
    const html = shopAt('/shop');
    expect(html).toContain(SHOP_NOT_OPEN_TITLE);
    expect(html).not.toContain('Nothing matches yet');
    expect(html).not.toContain('Clear all filters');
  });

  it('says so for a search and for a category page too', () => {
    state.cats = CATS;
    const searched = shopAt('/shop?q=vanilla');
    expect(searched).toContain(SHOP_NOT_OPEN_TITLE);
    expect(searched).not.toContain('No match for');
    const category = shopAt('/shop/category/flours-grains');
    expect(category).toContain(SHOP_NOT_OPEN_TITLE);
    expect(category).not.toContain('between lots');
  });

  it('keeps the skeleton while products are loading', () => {
    state.loading = true;
    expect(shopAt('/shop')).not.toContain(SHOP_NOT_OPEN_TITLE);
  });

  it('keeps the filter-miss and search-miss states when the shop has products', () => {
    state.cats = CATS;
    state.products = [product('p1', 'vanilla')];
    const miss = shopAt('/shop?tag=no-such-tag');
    expect(miss).toContain('Nothing matches yet');
    expect(miss).toContain('Clear all filters');
    expect(miss).not.toContain(SHOP_NOT_OPEN_TITLE);
    const search = shopAt('/shop?q=zzzz');
    expect(search).toContain('No match for');
    expect(search).not.toContain(SHOP_NOT_OPEN_TITLE);
    const emptyCategory = shopAt('/shop/category/flours-grains');
    expect(emptyCategory).toContain('Nothing from Flours &amp; Grains right now');
    expect(emptyCategory).not.toContain(SHOP_NOT_OPEN_TITLE);
  });
});

describe('search box with no products', () => {
  it('says the shop opens soon instead of offering a product request', () => {
    const html = renderToStaticMarkup(createElement(SearchNoMatch, { query: 'vanilla', shopEmpty: true }));
    expect(html).toContain(SHOP_NOT_OPEN_TITLE);
    expect(html).not.toContain('Request this product');
  });

  it('keeps the product request when the shop has products', () => {
    // The request form links to /privacy (SF-04), so it needs a router, as it has in the app.
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(SearchNoMatch, { query: 'vanilla', shopEmpty: false })));
    expect(html).toContain('Request this product');
    expect(html).not.toContain(SHOP_NOT_OPEN_TITLE);
  });

  it('every search box is told when the shop is empty', () => {
    for (const file of ['src/pages/Shop.tsx', 'src/components/Navigation.tsx']) {
      const src = read(file);
      const boxes = src.match(/<SearchBox[\s\S]*?\/>/g) ?? [];
      expect(boxes.length, file).toBeGreaterThan(0);
      for (const box of boxes) expect(box, file).toContain('shopEmpty=');
    }
  });
});

describe('homepage with no products', () => {
  it('hides Featured ingredients', () => {
    const html = at('/', createElement(Home));
    expect(html).not.toContain('Featured ingredients');
    expect(html).not.toContain('In the shop now');
    expect(html).toContain('Ingredient guides');
  });

  // The guides section, and whether it has the top padding Featured would have given.
  const guidesPadded = (html: string) =>
    /<section aria-labelledby="guides-heading" class="[^"]*\bpt-10 md:pt-14\b/.test(html);

  it('shows it once there are products, with no grey cards while loading (SA-11)', () => {
    state.loading = true;
    const loading = at('/', createElement(Home));
    expect(loading).not.toContain('Featured ingredients');
    expect(loading).not.toContain('skeleton');
    state.loading = false;
    state.products = [product('p1', 'vanilla')];
    const html = at('/', createElement(Home));
    expect(html).toContain('Featured ingredients');
    expect(html).toContain('Product p1');
  });

  it('the guides section takes the top padding whenever Featured is not there (SA-11)', () => {
    expect(guidesPadded(at('/', createElement(Home)))).toBe(true);
    state.loading = true;
    expect(guidesPadded(at('/', createElement(Home)))).toBe(true);
    state.loading = false;
    state.products = [product('p1', 'vanilla')];
    expect(guidesPadded(at('/', createElement(Home)))).toBe(false);
  });
});

describe('footer shop links', () => {
  const footer = () => at('/', createElement(FooterShopLinks));
  const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);

  it('shows only All Ingredients when nothing is stocked', () => {
    state.cats = CATS;
    expect(hrefs(footer())).toEqual(['/shop']);
  });

  it('shows only All Ingredients until the product index has loaded', () => {
    state.cats = CATS;
    state.indexLoaded = false;
    expect(hrefs(footer())).toEqual(['/shop']);
  });

  it('with one product shows only its root category', () => {
    state.cats = CATS;
    state.index = [{ id: 'p1', name: 'Vanilla beans', brand: '', origin: '', category: 'Vanilla', categoryId: 'vanilla', image: '' }];
    const html = footer();
    expect(hrefs(html)).toEqual(['/shop', '/shop/category/extracts-flavors']);
    expect(html).toContain('Extracts &amp; Flavors');
    expect(html).not.toContain('Flours');
  });

  it('stockedRootCategories takes the lean search index', () => {
    const tree = buildTree(CATS);
    expect(stockedRootCategories(tree, [{ categoryId: 'vanilla' }]).map((c) => c.slug)).toEqual(['extracts-flavors']);
    expect(stockedRootCategories(tree, [])).toEqual([]);
    expect(stockedRootCategories(tree, [{}])).toEqual([]);
  });

  it('App.tsx has no hardcoded category list and its nav columns use <Link>', () => {
    const src = read('src/App.tsx');
    expect(src).not.toContain('FOOTER_CATEGORIES');
    for (const slug of OLD_FOOTER_SLUGS) expect(src).not.toContain(slug);
    expect(src).toContain('<FooterShopLinks />');
    const start = src.indexOf('{/* Nav columns */}');
    const end = src.indexOf('border-t border-white/10');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    expect(src.slice(start, end)).not.toContain('<a ');
  });

  it('the Shop pill bar uses the same helper', () => {
    expect(read('src/pages/Shop.tsx')).toContain('stockedRootCategories(tree, PRODUCTS)');
  });
});

describe('footer link click', () => {
  const click = (anchor: { target: string } | null, keys: Partial<Record<'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey', number | boolean>> = {}) =>
    ({ target: { closest: () => anchor }, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...keys }) as never;

  it('goes to the top for a plain click on a same-tab link', () => {
    const scrollTo = vi.fn();
    footerLinkToTop(click({ target: '' }), scrollTo);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('leaves new-tab links, modified clicks and non-link clicks alone', () => {
    const scrollTo = vi.fn();
    footerLinkToTop(click({ target: '_blank' }), scrollTo);
    footerLinkToTop(click({ target: '' }, { ctrlKey: true }), scrollTo);
    footerLinkToTop(click({ target: '' }, { metaKey: true }), scrollTo);
    footerLinkToTop(click({ target: '' }, { button: 1 }), scrollTo);
    footerLinkToTop(click(null), scrollTo);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('is wired to the footer nav columns', () => {
    expect(read('src/App.tsx')).toContain('onClick={(e) => footerLinkToTop(e)}');
  });
});
