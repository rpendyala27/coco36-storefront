import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { CookieBannerView, STICKY_BUY_OFFSET } from '../../src/components/CookieBanner';
import { ProductGallery } from '../../src/components/ProductGallery';
import { ProductRichText } from '../../src/components/ProductRichText';
import { mapSupabaseProduct } from '../../src/services/productMapper';
import type { BadgeChip } from '../../src/lib/badges';
import type { Product } from '../../src/types';

/**
 * SF-05: on a phone the price and the button are in the first screen and a
 * half, and nothing on the product page is dead or doubled.
 */

const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');

const withImages = (n: number): Product => ({
  name: 'Tahitian Vanilla Beans',
  image: 'https://img.test/1.jpg',
  imageHover: n > 1 ? 'https://img.test/2.jpg' : undefined,
  // productMapper fills this from every product_images row, primary first, then sort_order.
  images: Array.from({ length: n }, (_, i) => ({ url: `https://img.test/${i + 1}.jpg`, alt: `IMG_203${i}` })),
} as Product);

const gallery = (product: Product, chips: readonly BadgeChip[] = [], soldOut = false) =>
  renderToStaticMarkup(createElement(ProductGallery, { product, chips, soldOut }));
const thumbs = (html: string) => [...html.matchAll(/<button[^>]*aria-label="(Show image \d+ of \d+)"[^>]*>\s*<img[^>]*src="([^"]*)"/g)];

describe('SF-05 gallery', () => {
  it('shows the first 5 of 6 images in their saved order, one thumbnail each', () => {
    const t = thumbs(gallery(withImages(6)));
    expect(t.map((m) => m[1])).toEqual([1, 2, 3, 4, 5].map((i) => `Show image ${i} of 5`));
    expect(t.map((m) => m[2].match(/img\.test\/(\d)\.jpg/)?.[1])).toEqual(['1', '2', '3', '4', '5']);
    expect(gallery(withImages(6))).not.toContain('img.test/6.jpg');
  });

  it('takes the order from the catalogue rows: primary first, then admin sort_order', () => {
    // Rows arrive unsorted; the primary is third in sort_order.
    const rows = [4, 1, 6, 3, 5, 2].map((n) => ({ url: `https://img.test/${n}.jpg`, sort_order: n, is_primary: n === 3, alt_text: null }));
    const product = { ...mapSupabaseProduct({ id: 'p1', name: 'Tahitian Vanilla Beans', images: rows }), name: 'Tahitian Vanilla Beans' };
    const t = thumbs(gallery(product));
    expect(t.map((m) => m[2].match(/img\.test\/(\d)\.jpg/)?.[1])).toEqual(['3', '1', '2', '4', '5']);
    expect(t.map((m) => m[1])).toEqual([1, 2, 3, 4, 5].map((i) => `Show image ${i} of 5`));
  });

  it('reads out the product name for the main image, not the uploaded file name', () => {
    const html = gallery(withImages(3));
    expect(html).toContain('alt="Tahitian Vanilla Beans"');
    expect(html).not.toContain('IMG_203');
  });

  it('draws the chips on the photo, and the wash when every pack is out', () => {
    const chip = { slug: 'coming-soon', label: 'Coming Soon', shortLabel: 'Coming Soon', role: 'designation' } satisfies BadgeChip;
    expect(gallery(withImages(1), [chip]).match(/Coming Soon/g)).toHaveLength(1);
    expect(gallery(withImages(1))).not.toContain('Coming Soon');
    expect(gallery(withImages(1), [], true)).toContain('bg-white/55');
    expect(gallery(withImages(1))).not.toContain('bg-white/55');
  });

  it('shows all 3 images of a product that has 3', () => {
    expect(thumbs(gallery(withImages(3))).map((m) => m[1])).toEqual(['Show image 1 of 3', 'Show image 2 of 3', 'Show image 3 of 3']);
  });

  it('shows 1 image and no thumbnail row for a product that has 1', () => {
    const html = gallery(withImages(1));
    expect(thumbs(html)).toHaveLength(0);
    expect(html).not.toContain('Show image');
    expect(html).toContain('img.test/1.jpg');
  });

  it('falls back to the card image pair when the product carries no image list', () => {
    const { images: _none, ...staticProduct } = withImages(2);
    expect(thumbs(gallery(staticProduct as Product))).toHaveLength(2);
  });

  it('shows the main image whole, so a pack label is not cropped', () => {
    const main = gallery(withImages(3)).match(/<img[^>]*alt="Tahitian Vanilla Beans"[^>]*>/)?.[0] ?? '';
    expect(main).toContain('object-contain');
    expect(main).not.toContain('object-cover');
  });
});

describe('SF-05 links inside the product text', () => {
  const rich = (text: string) =>
    renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ProductRichText, { text })));

  it('underlines an in-site link and an outside link without hover', () => {
    for (const html of [rich('Read the [vanilla guide](/ingredients/vanilla).'), rich('See [the standard](https://example.org/x).')]) {
      const cls = html.match(/<a[^>]*class="([^"]*)"/)?.[1].split(' ') ?? [];
      expect(cls).toContain('underline');
      expect(cls).not.toContain('hover:underline');
    }
  });
});

describe('SF-05 product page wiring', () => {
  const src = read('src/pages/ProductDetail.tsx');
  const at = (needle: string) => {
    const i = src.indexOf(needle);
    expect(i, needle).toBeGreaterThan(-1);
    return i;
  };

  it('on a phone the price, sizes, button and PIN check come before "Good for" and the description', () => {
    // One copy of the brand line, "Good for", the marks and the intro shows per width.
    const desktopInfo = at('<div className="max-md:hidden">{info}</div>');
    const price = at('{/* Price */}');
    const desktopIntro = at('<div className="max-md:hidden">{intro}</div>');
    const sizes = at('{/* Size selector */}');
    const button = at('ref={primaryAddRef}');
    const pin = at('<CheckDelivery');
    const phoneInfo = at('<div className="md:hidden">{info}{intro}</div>');
    expect([desktopInfo, price, desktopIntro, sizes, button, pin, phoneInfo]).toEqual(
      [desktopInfo, price, desktopIntro, sizes, button, pin, phoneInfo].slice().sort((a, b) => a - b),
    );
    expect(src.match(/<GoodForChips/g)).toHaveLength(1);
  });

  it('shows the ships-in note only when the pack can be bought', () => {
    expect(src).toMatch(/\{buyable && \(\s*<p[^>]*>\s*<Truck/);
  });

  it('says "Coming soon" once: on the photo, not again under the title', () => {
    expect(src).toContain("designationChips.filter((chip) => chip.slug !== 'coming-soon')");
    expect(src).toContain('<ProductGallery product={product} chips={designationChips}');
  });

  it('drops the Description accordion when it would repeat the intro paragraph', () => {
    expect(src).toContain('{!page && !product.description && (');
  });

  it('has no review prompt until reviews exist', () => {
    for (const gone of ['Write a review', 'Be the first maker', 'No reviews yet']) expect(src).not.toContain(gone);
  });

  it('builds the gallery from the saved images, not the card pair', () => {
    expect(src).not.toContain('product.imageHover');
  });

  it('sticky bar: name on one line with the pack and price on a phone, and the button takes the rest', () => {
    const bar = src.slice(at('data-sticky-buy'));
    expect(bar).not.toContain('hidden sm:block min-w-0');
    expect(bar).toMatch(/<p className="[^"]*\btruncate\b[^"]*">\{product\.name\}<\/p>/);
    expect(bar).toMatch(/btn-primary[^"]*\bflex-1 sm:flex-none\b/);
    // The pack label gives way, the price does not.
    expect(bar).toMatch(/<span className="truncate">\{selectedSize\.label\}<\/span>\s*<span className="[^"]*\bshrink-0\b/);
  });
});

describe('SF-05 cookie card and the sticky button', () => {
  it('the desktop card sits above the sticky bar, whose height the product page publishes', () => {
    const card = renderToStaticMarkup(createElement(CookieBannerView, { onDecide: () => {} }));
    expect(card).toContain('md:bottom-[calc(1.5rem+var(--sticky-buy-offset,0px))]');
    expect(STICKY_BUY_OFFSET).toBe('--sticky-buy-offset');
    expect(read('src/pages/ProductDetail.tsx')).toContain('style.setProperty(STICKY_BUY_OFFSET');
  });
});
