import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, setTemplate } from '../../server/render';
import { resetCatalogCache } from '../../server/catalog';
import { netQuantityLabel, shelfLifeLabel } from '../../src/lib/packFacts';
import { mapSupabaseProduct, PRODUCT_SELECT } from '../../src/services/productMapper';

/** SA-36b / F34: the shop reads shelf life, MRP and the net quantity of a pack. Mocked PostgREST, no network. */

type Pack = { unit: unknown; base_qty: unknown } | null;

/** One product with one pack of ₹520. Without arguments, a row that has none of the new values. */
const row = (variant: { mrp_paise?: unknown; pack?: Pack } = {}, product: { shelf_life_days?: unknown } = {}) => ({
  id: '6f1b6c1e-0c55-4c7e-9a43-8f3f6f1c0a77', name: 'Muscovado Cane Sugar', brand: 'COCO36',
  origin_country: 'India', origin_region: null, tag_line: '', description_md: 'Dark sugar.',
  updated_at: '2026-11-01T00:00:00Z', ...product,
  variants: [{ id: 'v1', sku_code: 'SGR-MUSD-1KG', size_label: '1 kg', selling_price_paise: 52000, in_stock: true, sort_order: 0, ...variant }],
  images: [],
  category: { id: 'c1', name: 'Sugars & Sweeteners', slug: 'sugars-sweeteners', parent_id: null },
  product_tags: [],
});
const FULL = row({ mrp_paise: 55000, pack: { unit: 'g', base_qty: 1000 } }, { shelf_life_days: 365 });
const size = (variant: Parameters<typeof row>[0]) => mapSupabaseProduct(row(variant)).sizes[0];

describe('the mapper', () => {
  it('gives the MRP, the net quantity and the shelf life', () => {
    const p = mapSupabaseProduct(FULL);
    expect(p.shelfLifeDays).toBe(365);
    expect(p.sizes[0].mrpInPaise).toBe(55000);
    expect(p.sizes[0].netQuantity).toEqual({ value: 1000, unit: 'g' });
  });

  it.each<[string, Pack | undefined]>([
    ['not in the row', undefined],
    ['null', null],
    ['a size of 0', { unit: 'g', base_qty: 0 }],
    ['a negative size', { unit: 'g', base_qty: -250 }],
    ['a size that is not whole', { unit: 'g', base_qty: 0.5 }],
    ['an unknown unit', { unit: 'oz', base_qty: 2 }],
    ['no unit', { unit: null, base_qty: 250 }],
  ])('leaves the net quantity out: %s', (_, pack) => {
    expect(size({ pack })).not.toHaveProperty('netQuantity');
  });

  it.each([['ml', 500], ['pc', 10]])('reads a pack counted in %s', (unit, base_qty) => {
    expect(size({ pack: { unit, base_qty } }).netQuantity).toEqual({ value: base_qty, unit });
  });

  it.each([[null], [0], [45000]])('leaves out an MRP of %s paise on a ₹520 pack', (mrp_paise) => {
    expect(size({ mrp_paise })).not.toHaveProperty('mrpInPaise');
  });

  it('keeps an MRP equal to the price', () => {
    expect(size({ mrp_paise: 52000 }).mrpInPaise).toBe(52000);
  });

  it.each([[null], [0]])('leaves out a shelf life of %s', (shelf_life_days) => {
    expect(mapSupabaseProduct(row({}, { shelf_life_days }))).not.toHaveProperty('shelfLifeDays');
  });
});

describe('the product query', () => {
  it('asks pack_sizes for the unit and the quantity only', () => {
    expect(PRODUCT_SELECT.match(/pack_sizes\([^)]*\)/g)).toEqual(['pack_sizes(unit, base_qty)']);
    expect(PRODUCT_SELECT).toContain('shelf_life_days');
  });

  it('never asks for a cost price, supplier, HSN code, GST rate or FSSAI number', () => {
    expect(PRODUCT_SELECT).not.toMatch(/cost|supplier|hsn|gst|fssai/i);
  });
});

describe('the server page of a product', () => {
  let current: unknown;

  beforeEach(() => {
    setTemplate(readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8'));
    vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const body = String(input).includes('/rest/v1/products') ? [current] : [];
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  const page = (r: unknown) => {
    current = r;
    resetCatalogCache();
    return render('/shop/muscovado-cane-sugar', '', 'coco36.com');
  };

  it('is the same text with and without the new values', async () => {
    const before = await page(row());
    const after = await page(FULL);
    expect(before.status).toBe(200);
    expect(before.body).toContain('Muscovado Cane Sugar');
    expect(after).toEqual(before);
  });
});

describe('the texts for the product page', () => {
  it.each([
    [250, 'g', '250 g'],
    [1000, 'g', '1 kg'],
    [1500, 'g', '1.5 kg'],
    [500, 'ml', '500 ml'],
    [1000, 'ml', '1 litre'],
    [5000, 'ml', '5 litres'],
    [1, 'pc', '1 piece'],
    [10, 'pc', '10 pieces'],
  ] as const)('%s %s is "%s"', (value, unit, text) => {
    expect(netQuantityLabel({ value, unit })).toBe(text);
  });

  it.each([[365, '365 days'], [1, '1 day']])('a shelf life of %s is "%s"', (days, text) => {
    expect(shelfLifeLabel(days)).toBe(text);
  });
});
