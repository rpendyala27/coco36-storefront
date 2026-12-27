import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * SA-15 (F46): a price of ₹99.50 is shown as ₹99.50, not as ₹100, wherever the
 * shop prints an amount. A whole amount prints without decimals, as before.
 */

vi.mock('../../src/lib/supabase', () => ({ API_URL: 'https://admin.example.test', supabase: {} }));

const { formatMoney, formatRupees } = await import('../../src/lib/currency');
const { formatRefundRupees } = await import('../../src/lib/refundCopy');
const { DEFAULT_CONFIG, freeShippingLabel } = await import('../../src/lib/storeConfig');
const { DEFAULT_POLICY, rupees } = await import('../../src/seo/site');
const { infoPage } = await import('../../src/content/infoPages');
const { composeProductDescription, fitWithin, sentences } = await import('../../src/seo/text');
const { summarizeCart } = await import('../../src/lib/cartSummary');
const { CartSummaryBlock, PriceChangeNotice } = await import('../../src/components/CartSummary');
const { CardSizePicker } = await import('../../src/components/ProductCard');
const { TotalChangedDialog } = await import('../../src/components/ConfirmDialog');
const { resetCatalogCache } = await import('../../server/catalog');
const { render, setTemplate } = await import('../../server/render');

describe('one amount, one text', () => {
  it.each([
    [0, '₹0'],
    [100, '₹1'],
    [9905, '₹99.05'],
    [9950, '₹99.50'],
    [19900, '₹199'],
    [109950, '₹1,099.50'],
    [12345600, '₹1,23,456'],
  ])('%i paise is %s in all four functions', (paise, text) => {
    expect(formatMoney(paise)).toBe(text);
    expect(rupees(paise)).toBe(text);
    expect(freeShippingLabel({ ...DEFAULT_CONFIG, freeShippingPaise: paise })).toBe(text);
    expect(formatRefundRupees(paise)).toBe(text);
  });

  it('rounds to a whole paisa first', () => {
    expect(formatRupees(19.99)).toBe('₹19.99');
    expect(formatRupees(1.1)).toBe('₹1.10');
    expect(formatMoney(19900.000000000004)).toBe('₹199');
    expect(formatMoney(19899.6)).toBe('₹199');
  });

  it('other currencies keep two decimals', () => {
    expect(formatMoney(315400, { code: 'USD' })).toBe('$37.85');
    expect(formatMoney(100000, { code: 'USD' })).toBe('$12.00');
  });
});

describe('sentences with an amount in them', () => {
  const policy = { ...DEFAULT_POLICY, freeShippingPaise: 120050, flatShippingPaise: 9950 };

  it('the /shipping and /faq descriptions name the free-shipping limit and the fee with their paise', () => {
    expect(infoPage('/faq')!.description(policy)).toContain('free on orders of ₹1,200.50 or more');
    expect(infoPage('/shipping')!.description(policy)).toContain('Free on orders of ₹1,200.50 or more; ₹99.50 below that.');
  });

  it('a description that is cut to length does not break an amount in two', () => {
    const text = 'The 250 g pack is ₹1,099.50 and is in stock. It ships across India. It keeps well.';
    expect(fitWithin(text, 70)).toBe('The 250 g pack is ₹1,099.50 and is in stock. It ships across India.');
    expect(composeProductDescription('Now ₹99.50 a pack. Milled in Kerala.', '', '₹99.50, shipped across India.'))
      .toBe('Now ₹99.50 a pack. Milled in Kerala. ₹99.50, shipped across India.');
    expect(sentences('It costs ₹99.50. Two cost ₹199. Three: ₹298.50')).toEqual(['It costs ₹99.50.', 'Two cost ₹199.', 'Three: ₹298.50']);
  });
});

describe('on screen', () => {
  const show = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el)).replace(/<[^>]*>/g, '');
  const line = (quantity: number) => ({ productId: 'p1', sizeId: 'v1', quantity, name: 'Test Light Sugar', sizeLabel: '250 g', unitPriceInPaise: 9950, image: '' });
  const summary = (quantity: number, freeShippingPaise = 120050) =>
    show(createElement(CartSummaryBlock, { summary: summarizeCart([line(quantity)], null, { ...DEFAULT_CONFIG, freeShippingPaise, flatShippingPaise: 9900 }) }));

  it('one pack at ₹99.50 with ₹99 shipping: total ₹198.50; two: ₹298', () => {
    expect(summary(1)).toMatch(/Add ₹1,101 more.*Subtotal₹99\.50Shipping₹99Total.*₹198\.50$/);
    expect(summary(2)).toMatch(/Add ₹1,001\.50 more.*Subtotal₹199Shipping₹99Total.*₹298$/);
  });

  it('the size list, the price change notice and the new-total pop-up print the paise', () => {
    expect(show(createElement(CardSizePicker, { sizes: [{ id: 'v1', label: '250 g', priceInPaise: 9950, inStock: true }], href: '/shop/x', onPick: () => {} }))).toContain('250 g₹99.50');
    expect(show(createElement(PriceChangeNotice, { items: [{ ...line(1), priceWasInPaise: 9900 }] }))).toContain('is now ₹99.50 (was ₹99).');
    const dialog = show(createElement(TotalChangedDialog, { totalPaise: 19850, onAgree: () => {}, onClose: () => {} }));
    expect(dialog).toContain('Your total is now ₹198.50.');
    expect(dialog).toContain('Pay ₹198.50');
  });
});

describe('server pages', () => {
  const PRODUCT = {
    id: '6f1b6c1e-0c55-4c7e-9a43-8f3f6f1c0a01', name: 'Test Light Sugar', brand: 'Test Brand',
    origin_country: 'India', origin_region: 'Kerala', tag_line: '', description_md: 'A made-up product.', updated_at: '2026-12-01T00:00:00Z',
    variants: [{ id: 'v1', size_label: '250 g', selling_price_paise: 9950, mrp_paise: 9950, in_stock: true, sort_order: 0 }],
    images: [], category: { id: 'c1', name: 'Sugars', slug: 'sugars', parent_id: null }, product_tags: [],
  };
  const get = async (url: string) => {
    setTemplate(readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8'));
    resetCatalogCache();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'made-up');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = String(input);
      const body = u.includes('/rest/v1/products') ? [PRODUCT]
        : u.includes('/rest/v1/categories') ? [{ ...PRODUCT.category, sort_order: 0, image_url: null, description: null }]
        : u.includes('/rest/v1/settings') ? [{ key: 'shipping.free_threshold_paise', value: 120050 }]
        : [];
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const r = await render(url, '', 'coco36.com');
    expect(r.status).toBe(200);
    return r.body;
  };
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  it('a pack at ₹99.50: the page, the search description and the JSON-LD agree', async () => {
    const html = await get('/shop/test-light-sugar');
    expect(html).toContain('<li>250 g: ₹99.50');
    expect(html.match(/<meta name="description" content="([^"]*)"/)?.[1]).toContain('₹99.50, shipped across India.');
    expect(html).toContain('"price":"99.50"');
    expect(html).not.toMatch(/₹100(?!\d)/);
  });

  it.each(['/', '/shipping', '/faq'])('a free-shipping limit of ₹1,200.50 is said in full on %s', async (url) => {
    const html = await get(url);
    expect(html).toContain('₹1,200.50');
    expect(html).not.toMatch(/₹1,20[01](?!\.50)/);
  });
});
