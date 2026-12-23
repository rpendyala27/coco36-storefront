import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, setTemplate } from '../../server/render';
import { loadCatalog, resetCatalogCache } from '../../server/catalog';
import { sitemapEntries } from '../../server/sitemap';
import { ownContent } from './ownContent';

/**
 * Every sitemap URL, plus /terms, rendered the way the server ships it.
 * The city is named only in the registered-office line: once in the legal
 * footer of every page, and once more in the page itself on /terms and
 * /contact (SF-D5-LEGAL). "Vizag" is never used.
 */

const OFFICE = 'Registered office: Flat 502, Vihar Apartment, Vedika Function Hall Road, Visakhapatnam, Andhra Pradesh 530045, India';
const FSSAI = 'FSSAI Lic. No. 10126999000679';
/** The regulator's couverture standard, cited in one ingredient note. These strings and no others. */
const FSSAI_STANDARD_CITED: Record<string, string[]> = {
  '/guides/best-couverture-chocolate-india': [
    'https://www.fssai.gov.in/upload/uploadfiles/files/Gazette_Notification_Chocolate_Standards_01_06_2017.pdf',
    'https://www.fssai.gov.in/upload/uploadfiles/files/Clarification_Chocolate_19_02_2020.pdf',
    'FSSAI clarification, 19 February 2020',
    'the FSSAI couverture standard',
  ],
};
const STATUTORY_PAGES = ['/contact', '/terms'];

const PRODUCT_ID = '6f1b6c1e-0c55-4c7e-9a43-8f3f6f1c0a01';
const CATEGORY_ID = '0b6a3c43-5c47-4b1e-9c38-2a7f2d1a9b01';
const MENTION = /visakhapatnam|vizag/gi;

beforeAll(() => {
  setTemplate(readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8'));
});

beforeEach(() => {
  resetCatalogCache();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    const body = url.includes('/rest/v1/products')
      ? [{
        id: PRODUCT_ID, name: 'Madagascar Bourbon Vanilla Beans', brand: 'COCO36',
        origin_country: 'Madagascar', origin_region: 'SAVA', tag_line: 'Grade A beans',
        description_md: 'Plump beans.', updated_at: '2026-10-01T00:00:00Z',
        variants: [{ id: 'v1', size_label: '5 beans', selling_price_paise: 89900, mrp_paise: 99900, in_stock: true, sort_order: 0 }],
        images: [], category: { id: CATEGORY_ID, name: 'Vanilla', slug: 'vanilla', parent_id: null }, product_tags: [],
      }]
      : url.includes('/rest/v1/categories')
        ? [{ id: CATEGORY_ID, slug: 'vanilla', name: 'Vanilla', parent_id: null, sort_order: 0, image_url: null, description: null }]
        : url.includes('/rest/v1/settings')
          ? [{ key: 'shipping.free_threshold_paise', value: 120000 }]
          : [];
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('location mentions', () => {
  it('crawls sitemap pages and /terms: the city is only in the registered-office line', async () => {
    const catalog = await loadCatalog();
    const paths = [...new Set([...sitemapEntries(catalog).map((e) => e.path), '/terms'])];
    expect(paths).toContain('/terms');
    expect(paths).toContain('/contact');
    expect(paths).toContain('/shop');
    expect(paths).toContain('/');
    expect(paths.length).toBeGreaterThan(20);

    const named: string[] = [];
    for (const page of paths) {
      const r = await render(page, '', 'coco36.com');
      expect(r.status, page).toBe(200);
      expect(r.body, page).not.toMatch(/vizag/i);

      // The legal footer, and on the statutory pages the page itself, print the office once each.
      const inPage = STATUTORY_PAGES.includes(page) ? 1 : 0;
      const own = ownContent(r.body);
      expect(own.match(MENTION)?.length ?? 0, page).toBe(inPage);
      expect(own.split(OFFICE).length - 1, page).toBe(inPage);
      expect(r.body.match(MENTION) ?? [], page).toEqual(Array(inPage + 1).fill('Visakhapatnam'));
      expect(r.body.split(OFFICE).length - 1, page).toBe(inPage + 1);
      // The FSSAI licence number is printed in the same places as the office, and nowhere else.
      expect(own.split(FSSAI).length - 1, page).toBe(inPage);
      expect(r.body.split(FSSAI).length - 1, page).toBe(inPage + 1);
      expect(r.body.split('10126999000679').length - 1, page).toBe(inPage + 1);
      // Nothing else names FSSAI, apart from the listed citations of the regulator's standard.
      const rest = [FSSAI, ...(FSSAI_STANDARD_CITED[page] ?? [])].reduce((html, known) => html.split(known).join(''), own);
      expect(rest, page).not.toMatch(/fssai/i);
      if (inPage) named.push(page);
    }
    expect(named.sort()).toEqual(STATUTORY_PAGES);

    const terms = await render('/terms', '', 'coco36.com');
    expect(terms.body).not.toContain('courts at');

    const home = await render('/', '', 'coco36.com');
    expect(home.body).not.toContain('PostalAddress');
    expect(home.body).not.toContain('addressLocality');
  });
});
