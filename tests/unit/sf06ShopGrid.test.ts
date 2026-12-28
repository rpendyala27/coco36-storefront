import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { CardSizePicker, ProductCard } from '../../src/components/ProductCard';
import { TrustBand } from '../../src/components/TrustBand';
import { shopSnapshot } from '../../server/snapshot';
import { buildTree } from '../../src/lib/categoryTree';
import { DEFAULT_POLICY } from '../../src/seo/site';
import type { Product } from '../../src/types';

/**
 * SF-06: on a phone the first product shows sooner, and a card reads in the
 * order a shopper reads it: "From ₹450", then the button.
 */

vi.mock('../../src/context/CartContext', () => ({ useCart: () => ({ addItem: () => {} }) }));

const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

function product(sizes: Product['sizes']): Product {
  return { id: 'sugar', name: 'Light muscovado', brand: 'COCO36', origin: 'Mauritius', tag: '', image: '', category: 'Sugars', description: '', sizes };
}
const onePack = [{ id: 'v1', label: '250 g', priceInPaise: 45000, inStock: true }];
const twoPacks = [
  { id: 'v1', label: '250 g', priceInPaise: 45000, inStock: true },
  { id: 'v2', label: '1 kg', priceInPaise: 315400, inStock: true },
];
const soldOut = [{ id: 'v1', label: '250 g', priceInPaise: 45000, inStock: false }];

const card = (sizes: Product['sizes']) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ProductCard, { product: product(sizes) })));
const price = (html: string) => html.match(/<p[^>]*data-card-price[^>]*>[\s\S]*?<\/p>/)?.[0] ?? '';
const tag = (html: string, re: RegExp) => html.match(re)?.[0] ?? '';

describe('SF-06 card price', () => {
  it('reads "From ₹450" on one line when there is more than one pack', () => {
    const html = card(twoPacks);
    expect(text(price(html))).toBe('From ₹450');
    expect(html).not.toMatch(/>From<\/div>/);
    // The amount itself never breaks.
    expect(price(html)).toMatch(/whitespace-nowrap[^>]*>₹450</);
  });

  it('has no "From" when there is one pack, and names the pack', () => {
    const html = card(onePack);
    expect(text(price(html))).toBe('₹450');
    expect(html).not.toContain('From');
    expect(text(html)).toContain('/ 250 g');
  });
});

describe('SF-06 card controls are 44px targets', () => {
  it('the Add button', () => {
    for (const sizes of [onePack, twoPacks]) {
      expect(tag(card(sizes), /<button[^>]*btn-primary[^>]*>/)).toContain('min-h-11');
    }
  });

  it('the Notify me button on a sold-out card', () => {
    const html = card(soldOut);
    expect(text(html)).toContain('Notify me');
    expect(tag(html, /<button[^>]*>(?=[^<]*Notify me)/)).toContain('min-h-11');
  });

  it('every row of the size picker, and its link to the product page', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(CardSizePicker, { sizes: twoPacks, href: '/product/sugar', onPick: () => {} })));
    const rows = html.match(/<button[^>]*>/g) ?? [];
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row).toContain('min-h-11');
    expect(tag(html, /<a[^>]*href="\/product\/sugar"[^>]*>/)).toContain('min-h-11');
    expect(text(html)).toContain('250 g');
    expect(text(html)).toContain('₹3,154');
  });

  it('the size popover scrolls inside the card when there are many packs, instead of being clipped', () => {
    const popover = read('src/components/ProductCard.tsx').match(/ref=\{pickerRef\} className="([^"]*)"/)?.[1] ?? '';
    expect(popover).toContain('max-h-52');
    expect(popover).toContain('overflow-y-auto');
  });

  it('no card button is named like the product page\'s "Add to bag · ₹…" (admin end-to-end tests find that one by name)', () => {
    for (const sizes of [onePack, twoPacks, soldOut]) {
      for (const button of card(sizes).match(/<button[\s\S]*?<\/button>/g) ?? []) {
        expect(text(button)).not.toMatch(/^Add to bag\s*·/);
        expect(button).not.toMatch(/aria-label="Add to bag\s*·/);
      }
    }
  });
});

describe('SF-06 /shop order', () => {
  const shop = read('src/pages/Shop.tsx');

  it('the trust band sits below the products; the four short lines stay in the heading', () => {
    const band = shop.indexOf('<TrustBand />');
    expect(band).toBeGreaterThan(shop.indexOf('id="catalog"'));
    expect(band).toBeGreaterThan(shop.indexOf('<ProductCard '));
    // The three-up band at the end said the same things a third time (SA-18).
    expect(shop).not.toContain('ValueProps');
    expect(shop.match(/<TrustBand \/>/g)).toHaveLength(1);
    expect(shop.indexOf('<ShopPromises ')).toBeLessThan(shop.indexOf('id="catalog"'));
  });

  it('the server snapshot lists the products before the trust lines too', () => {
    const p = product(onePack);
    const html = shopSnapshot({ products: [p], tree: buildTree([]), policy: DEFAULT_POLICY });
    expect(html.indexOf('Secure checkout with Razorpay')).toBeGreaterThan(html.indexOf(p.name));
    expect(html.match(/Secure checkout with Razorpay/g)).toHaveLength(1);
  });

  it('filter rows are 44px tall on touch screens and below the desktop layout', () => {
    const row = shop.match(/const FacetRow[\s\S]*?<label[^>]*className="([^"]*)"/)?.[1] ?? '';
    expect(row).toContain('max-lg:min-h-11');
    expect(row).toContain('pointer-coarse:min-h-11');
  });

  it('a filter chip\'s remove button is a named 24px target', () => {
    const chip = shop.slice(shop.indexOf('const Chip'));
    expect(chip).toMatch(/<button[^>]*className="[^"]*\bsize-6\b/);
    expect(chip).toContain('aria-label={`Remove ${label}`}');
    expect(chip).not.toContain('size-3.5');
  });
});

describe('SF-06 trust band', () => {
  const band = renderToStaticMarkup(createElement(TrustBand, {
    marks: [{ slug: 'usda-organic', label: 'USDA Organic' }],
    lines: ['Ships in 1 business day', 'Free shipping over ₹1,200', 'Report issues within 7 days', 'Secure checkout with Razorpay'],
  }));

  it('lines are 12px, never 10px', () => {
    expect(band).toContain('text-xs');
    expect(band).not.toMatch(/text-\[(8|9|10|11)px\]/);
  });

  it('lines wrap at every width: nothing is held on one line, clipped or scrolled sideways', () => {
    expect(band).not.toContain('whitespace-nowrap');
    expect(band).not.toContain('flex-nowrap');
    expect(band).not.toContain('overflow-x-auto');
    expect(band).toContain('flex-wrap');
  });

  it('keeps every line and mark it had', () => {
    for (const line of ['Ships in 1 business day', 'Free shipping over ₹1,200', 'Report issues within 7 days', 'Secure checkout with Razorpay', 'USDA Organic']) {
      expect(band).toContain(line);
    }
  });
});
