import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, setTemplate } from '../../server/render';
import { resetCatalogCache } from '../../server/catalog';
import { LegalFooter } from '../../src/components/LegalFooter';
import { InfoPage } from '../../src/pages/Info';
import { Privacy } from '../../src/pages/Privacy';
import { Terms } from '../../src/pages/Terms';

/**
 * SF-D5-LEGAL: the statutory details the D5 legal listing check found missing
 * (18 Dec 2026). The values below are the ones Rohan approved on 22 Dec 2026,
 * written out here so a change to the shared constants fails this file.
 */

const LEGAL_NAME = 'COCO36 Foods Private Limited';
const OFFICE = 'Registered office: Flat 502, Vihar Apartment, Vedika Function Hall Road, Visakhapatnam, Andhra Pradesh 530045, India';
const GSTIN = 'GSTIN: 37AANCC9084G1Z4';
const FSSAI = 'FSSAI Lic. No. 10126999000679';
const OFFICER = 'Rohan Pendyala, Director';
const OFFICER_EMAIL = 'Pendyalarohan27@gmail.com';
const OFFICER_PHONE = '+91 9944213233';
const OFFICER_TEL = 'tel:+919944213233';
const TIMING = 'We acknowledge within 48 hours and aim to resolve within 30 days.';
const PAYMENT_MODES = 'Orders are paid online through Razorpay. Cash on delivery is available only where checkout offers it.';
const SELLER_DETAILS = [LEGAL_NAME, OFFICE, GSTIN, FSSAI];
const OFFICER_DETAILS = [OFFICER, `href="mailto:${OFFICER_EMAIL}"`, OFFICER_EMAIL, `href="${OFFICER_TEL}"`, OFFICER_PHONE, TIMING];

const root = path.resolve(__dirname, '../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');
const client = (node: ReactElement, url = '/') =>
  renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [url] }, node));
const mainOf = (html: string) => html.match(/<main>([\s\S]*?)<\/main>/)?.[1] ?? '';
const footerOf = (html: string) => html.match(/<footer>([\s\S]*?)<\/footer>/)?.[1] ?? '';
const server = async (page: string) => {
  const r = await render(page, '', 'coco36.com');
  expect(r.status, page).toBe(200);
  return r.body;
};

beforeAll(() => {
  setTemplate(read('index.html'));
});

beforeEach(() => {
  resetCatalogCache();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('legal footer', () => {
  it('client: legal name, registered office, GSTIN, FSSAI number and the Grievance Officer link', () => {
    const html = client(createElement(LegalFooter));
    for (const line of SELLER_DETAILS) expect(html).toContain(line);
    expect(html).toMatch(/<a [^>]*href="\/contact#grievance-officer"[^>]*>Grievance Officer: Rohan Pendyala, Director<\/a>/);
  });

  it('client: the site footer mounts the block and its copyright line uses the legal name and this year', () => {
    const app = read('src/App.tsx');
    expect(app).toContain('<LegalFooter />');
    expect(app).toContain('© {new Date().getFullYear()} {LEGAL_NAME}');
    expect(app).not.toContain('Pvt Ltd');
  });

  it('server: every page footer carries the same lines', async () => {
    for (const page of ['/', '/shop', '/terms', '/contact', '/privacy', '/about']) {
      const footer = footerOf(await server(page));
      for (const line of SELLER_DETAILS) expect(footer, page).toContain(line);
      expect(footer, page).toContain(`© ${new Date().getUTCFullYear()} ${LEGAL_NAME}`);
      expect(footer, page).toContain('<a href="/contact#grievance-officer">Grievance Officer: Rohan Pendyala, Director</a>');
    }
  });
});

describe('/terms', () => {
  it('client: the seller section gives the full statutory details', () => {
    const html = client(createElement(Terms), '/terms');
    for (const line of SELLER_DETAILS) expect(html).toContain(line);
    expect(html.split(OFFICE).length - 1).toBe(1);
    expect(html).toContain('Last updated · 23 December 2026');
  });

  it('client: names the Grievance Officer with email, phone and the timing', () => {
    const html = client(createElement(Terms), '/terms');
    expect(html).toMatch(/<section id="grievance-officer"[^>]*><h2[^>]*>Grievance Officer<\/h2>/);
    for (const detail of OFFICER_DETAILS) expect(html).toContain(detail);
  });

  it('client: lists the payment modes and drops the stale lines', () => {
    const html = client(createElement(Terms), '/terms');
    expect(html).toContain(PAYMENT_MODES);
    expect(html).not.toContain('once registered');
    expect(html).not.toContain('Every order is paid online at checkout');
    expect(html).not.toContain('Pvt Ltd');
  });

  it('client: the certifications paragraph keeps the space before the legal name', () => {
    const html = client(createElement(Terms), '/terms');
    expect(html).toContain(`whose products we sell, not by ${LEGAL_NAME}. Each product page`);
  });

  it('server: the same seller details, payment modes and Grievance Officer', async () => {
    const main = mainOf(await server('/terms'));
    for (const line of SELLER_DETAILS) expect(main).toContain(line);
    expect(main.split(OFFICE).length - 1).toBe(1);
    expect(main).toContain(PAYMENT_MODES);
    expect(main).toContain('<h2 id="grievance-officer">Grievance Officer</h2>');
    for (const detail of OFFICER_DETAILS) expect(main).toContain(detail);
  });
});

describe('/contact', () => {
  it('client: a statutory block below the support email and phone', () => {
    const html = client(createElement(InfoPage, { path: '/contact' }), '/contact');
    for (const line of SELLER_DETAILS) expect(html).toContain(line);
    expect(html.indexOf(LEGAL_NAME)).toBeGreaterThan(html.indexOf('href="mailto:support@coco36.com"'));
    // The support contact stays as it was.
    expect(html).toContain('href="mailto:support@coco36.com"');
    expect(html).toContain('>9944213233</a>');
  });

  it('client: a Grievance Officer section the footer link lands on', () => {
    const html = client(createElement(InfoPage, { path: '/contact' }), '/contact');
    expect(html).toMatch(/<section id="grievance-officer"[^>]*><h2[^>]*>Grievance Officer<\/h2>/);
    for (const detail of OFFICER_DETAILS) expect(html).toContain(detail);
  });

  it('server: the same statutory block and Grievance Officer section', async () => {
    const main = mainOf(await server('/contact'));
    for (const line of SELLER_DETAILS) expect(main).toContain(line);
    expect(main).toContain('<h2 id="grievance-officer">Grievance Officer</h2>');
    for (const detail of OFFICER_DETAILS) expect(main).toContain(detail);
    expect(main).toContain('href="mailto:support@coco36.com"');
  });
});

describe('/privacy', () => {
  it('client: the legal name, and the Grievance Officer by name with email and phone', () => {
    const html = client(createElement(Privacy), '/privacy');
    expect(html).toContain(LEGAL_NAME);
    expect(html).not.toContain('Pvt Ltd');
    for (const detail of OFFICER_DETAILS) expect(html).toContain(detail);
  });

  it('server: the legal name in the page and its description, and the Grievance Officer', async () => {
    const html = await server('/privacy');
    const main = mainOf(html);
    expect(main).toContain(LEGAL_NAME);
    expect(html).toContain(`<meta name="description" content="How ${LEGAL_NAME} collects`);
    for (const detail of OFFICER_DETAILS) expect(main).toContain(detail);
  });
});

describe('across the site', () => {
  it('the shortened legal name is gone from every rendered page', async () => {
    for (const page of ['/', '/shop', '/about', '/contact', '/faq', '/shipping', '/returns', '/terms', '/privacy', '/guides']) {
      expect(await server(page), page).not.toContain('Pvt Ltd');
    }
  });

  it('the legal name is never joined to the word before or after it', async () => {
    // JSX drops the line break between text and an {expression}; a name that starts a line needs {' '}.
    const pages = [
      client(createElement(LegalFooter)), client(createElement(Terms), '/terms'), client(createElement(Privacy), '/privacy'),
      client(createElement(InfoPage, { path: '/contact' }), '/contact'), client(createElement(InfoPage, { path: '/about' }), '/about'),
      await server('/'), await server('/terms'), await server('/privacy'), await server('/contact'), await server('/about'),
    ];
    for (const html of pages) {
      expect(html).toContain(LEGAL_NAME);
      expect(html).not.toMatch(/[A-Za-z0-9,.;:]COCO36 Foods Private Limited|COCO36 Foods Private Limited[A-Za-z0-9]/);
    }
  });

  it('the values live in src/seo/site.ts and nowhere else in the app or server code', () => {
    const literals = ['Private Limited', 'Vihar Apartment', '37AANCC9084G1Z4', '10126999000679', 'Rohan Pendyala', OFFICER_EMAIL, '+91 9944213233'];
    const files = ['src', 'server', 'api'].flatMap((dir) =>
      (readdirSync(path.join(root, dir), { recursive: true }) as string[])
        .map((f) => path.join(dir, f).replace(/\\/g, '/'))
        .filter((f) => /\.(ts|tsx)$/.test(f)));
    expect(files.length).toBeGreaterThan(50);
    for (const file of files) {
      const text = read(file);
      for (const literal of literals) {
        if (file === 'src/seo/site.ts') expect(text, literal).toContain(literal);
        else expect(text, `${file}: ${literal}`).not.toContain(literal);
      }
    }
  });

  it('adds no repack or relabel wording', async () => {
    const pages = [client(createElement(LegalFooter)), client(createElement(Terms)), client(createElement(Privacy)),
      client(createElement(InfoPage, { path: '/contact' })), await server('/terms'), await server('/contact'), await server('/privacy')];
    for (const html of pages) expect(html).not.toMatch(/re-?pack|re-?label/i);
  });
});
