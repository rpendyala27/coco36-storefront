import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SA-10 · the invoice and credit note pages: one heading in every state, the
 * Back and Print bar below the site header, the document in a box that scrolls
 * sideways on a phone, and only the document on paper.
 *
 * No DOM here (as accountInvoices.test.ts): `open()` runs a page's hooks by
 * hand. Where things sit on screen and on paper is checked in a browser.
 */

const hooks = vi.hoisted(() => ({ on: false, at: 0, state: [] as unknown[], effects: [] as (() => unknown)[] }));
const db = vi.hoisted(() => ({
  order: null as Record<string, unknown> | null,
  notes: [] as Record<string, unknown>[],
  seller: null as Record<string, unknown> | null,
  fail: false,
}));

vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  return {
    ...real,
    useState: (init: unknown) => {
      if (!hooks.on) return real.useState(init);
      const k = hooks.at++;
      if (!(k in hooks.state)) hooks.state[k] = typeof init === 'function' ? init() : init;
      return [hooks.state[k], (v: unknown) => { hooks.state[k] = typeof v === 'function' ? v(hooks.state[k]) : v; }];
    },
    useEffect: (fn: () => void, deps?: unknown[]) => (hooks.on ? void hooks.effects.push(fn) : real.useEffect(fn, deps)),
  };
});

vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => () => {},
  useParams: () => ({ id: ORDER_ID, cnId: '44444444-4444-4444-8444-444444444444' }),
}));

vi.mock('../../src/context/AuthContext', () => ({
  AuthPending: () => null,
  useAuth: () => ({ user: { id: 'u1', email: 'asha@example.test' }, profile: null, loading: false, signingOut: false }),
}));

vi.mock('../../src/lib/supabase', () => {
  const from = (table: string) => {
    let one = false;
    const result = () => {
      if (db.fail) return { data: null, error: { message: 'made-up' } };
      if (table === 'orders') return { data: db.order, error: null };
      if (table === 'credit_notes') return { data: one ? db.notes[0] ?? null : db.notes, error: null };
      if (table === 'credit_note_lines') return { data: [NOTE_LINE], error: null };
      return { data: one ? null : [], error: null };
    };
    const b: Record<string, unknown> = {
      maybeSingle: async () => { one = true; return result(); },
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, no),
    };
    for (const m of ['select', 'eq', 'in', 'is', 'order', 'limit']) b[m] = () => b;
    return b;
  };
  return { supabase: { from, rpc: async () => ({ data: db.seller, error: null }) }, isSupabaseConfigured: true, API_URL: '' };
});

const { AccountCreditNote } = await import('../../src/pages/AccountCreditNote');
const { AccountInvoice } = await import('../../src/pages/AccountInvoice');

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const INVOICE_NO = 'TEST-W2627-00003';
const NOTE_NO = 'TEST-CNW2627-00001';
const SELLER = { legal_name: 'Made-up Foods Pvt Ltd', gstin: '37AAAAA0000A1Z5', address_line1: '12 Harbour Road', city: 'Test City', state: 'Test State', pincode: '500001' };
const ADDRESS = { name: 'Asha Rao', line1: '1 Test Lane', line2: null, city: 'Test City', state: 'Test State', pincode: '500001' };
const NOTE_LINE = { line_no: 1, kind: 'goods', invoice_line_no: 1, description: 'Cocoa', gst_rate: '5.00', qty: 1, unit_price_paise: 1050, taxable_paise: 1000, cgst_paise: 25, sgst_paise: 25, igst_paise: 0, total_paise: 1050 };
const BREAKUP = {
  isIntraState: true, sellerState: 'Test State', buyerState: 'Test State', sellerStateCode: '37', buyerStateCode: '37',
  lines: [], subtotalNetPaise: 1000, totalCgstPaise: 25, totalSgstPaise: 25, totalIgstPaise: 0, totalShippingPaise: 0, totalAmountPaise: 1050,
};
const INVOICE = {
  id: 'i1', invoice_number: INVOICE_NO, issued_at: '2026-12-10T06:00:00Z', status: 'issued', gst_breakup: BREAKUP,
  buyer_name: 'Made-up Traders', buyer_gstin: '29FROZN0000A1Z5', buyer_state: 'Test State', buyer_state_code: '37',
};
const NOTE = {
  id: 'cn1', credit_note_number: NOTE_NO, issued_at: '2026-12-12T06:00:00Z', status: 'issued', is_test: true, reason: 'Goods returned',
  order_id: ORDER_ID, order_number: 'SO-0001', invoice_number: INVOICE_NO, invoice_date: '2026-12-10T06:00:00Z',
  taxable_paise: 1000, cgst_paise: 25, sgst_paise: 25, igst_paise: 0, total_paise: 1050,
};
const order = (extra: Record<string, unknown> = {}) => ({
  id: ORDER_ID, order_number: 'SO-0001', status: 'delivered', payment_method: 'prepaid', channel: 'W', placed_at: '2026-12-09T06:00:00Z',
  customer: { name: 'Asha Rao', email: 'asha@example.test', phone: null, gstin: null },
  ship: ADDRESS, bill: { ...ADDRESS, gstin: null }, invoice: [INVOICE], ...extra,
});

/** The page as first drawn (`loaded: false`), or after its reads have answered. */
async function open(Page: () => ReactElement | null, { loaded = true } = {}): Promise<string> {
  Object.assign(hooks, { on: true, at: 0, state: [], effects: [] });
  try {
    let tree = Page();
    if (loaded) {
      for (const run of hooks.effects.splice(0)) run();
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
      hooks.at = 0;
      tree = Page();
    }
    hooks.on = false;
    return renderToStaticMarkup(createElement(MemoryRouter, null, tree));
  } finally {
    hooks.on = false;
  }
}

const headings = (html: string) => [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
const tag = (html: string, pattern: RegExp) => pattern.exec(html)?.[0] ?? '';

beforeEach(() => {
  db.order = order();
  db.notes = [NOTE];
  db.seller = SELLER;
  db.fail = false;
});

describe('the invoice page has one heading', () => {
  it('the number, while the invoice shows', async () => {
    const page = await open(AccountInvoice);
    expect(page).toContain('Tax Invoice');
    expect(headings(page)).toEqual([`Invoice ${INVOICE_NO}`]);
  });

  it('"Invoice" while it loads, when the read fails and when there is no such order', async () => {
    expect(headings(await open(AccountInvoice, { loaded: false }))).toEqual(['Invoice']);
    db.fail = true;
    expect(headings(await open(AccountInvoice))).toEqual(['Invoice']);
    db.fail = false;
    db.order = null;
    const missing = await open(AccountInvoice);
    expect(missing).toContain('Order not found.');
    expect(headings(missing)).toEqual(['Invoice']);
  });

  it('"Invoice" when the seller details cannot be read, with no number and no Print', async () => {
    db.seller = null;
    const page = await open(AccountInvoice);
    expect(headings(page)).toEqual(['Invoice']);
    expect(page).not.toContain(INVOICE_NO);
    expect(page).not.toContain('Print / Save PDF');
  });

  it('its own, as before, when no invoice was issued', async () => {
    db.order = order({ invoice: [] });
    expect(headings(await open(AccountInvoice))).toEqual(['Invoice not yet issued']);
    db.order = order({ invoice: [], status: 'cancelled' });
    expect(headings(await open(AccountInvoice))).toEqual(['No invoice for this order']);
  });
});

describe('the credit note page has one heading', () => {
  it('the number, while the credit note shows', async () => {
    const page = await open(AccountCreditNote);
    expect(page).toContain('data-testid="credit-note"');
    expect(headings(page)).toEqual([`Credit note ${NOTE_NO}`]);
  });

  it('"Credit note" while it loads, when the read fails and when the note is not shown here', async () => {
    expect(headings(await open(AccountCreditNote, { loaded: false }))).toEqual(['Credit note']);
    db.fail = true;
    expect(headings(await open(AccountCreditNote))).toEqual(['Credit note']);
    db.fail = false;
    db.notes = [];
    const missing = await open(AccountCreditNote);
    expect(missing).toContain('Credit note not available here');
    expect(headings(missing)).toEqual(['Credit note']);
  });

  it('"Credit note" when the seller details cannot be read, with no number and no Print', async () => {
    db.seller = null;
    const page = await open(AccountCreditNote);
    expect(headings(page)).toEqual(['Credit note']);
    expect(page).not.toContain(NOTE_NO);
    expect(page).not.toContain('Print / Save PDF');
  });
});

describe.each([
  ['invoice', AccountInvoice],
  ['credit note', AccountCreditNote],
])('the %s page on screen and on paper', (_name, Page) => {
  it('keeps Back and Print below the 80px site header, and off the paper', async () => {
    const page = await open(Page);
    expect(page).toContain('<div class="pt-20 print:pt-0">');
    const bar = tag(page, /<div class="[^"]*sticky[^"]*">/);
    expect(bar).toContain(' top-20 ');
    expect(bar).not.toContain('top-0');
    expect(bar).toContain('print:hidden');
    // 44px: the smallest target a thumb hits reliably.
    expect(tag(page, /<a [^>]*>(?=<svg[^>]*>.*?<\/svg> Back to order)/)).toContain('min-h-11');
  });

  it('keeps the document wide enough on a phone that its columns do not touch, and not on paper', async () => {
    const box = tag(await open(Page), /<div[^>]*overflow-x-auto[^>]*>/);
    expect(box).toContain(' *:min-w-3xl ');
    expect(box).toContain(' print:*:min-w-0');
  });

  it('shows the focus ring inside the box, where the screen edges and the bar cannot hide it, and not on paper', async () => {
    const box = tag(await open(Page), /<div[^>]*overflow-x-auto[^>]*>/);
    // Important, because the ring in index.css is outside the layers.
    expect(box).toContain(' -outline-offset-2! ');
    expect(box).toContain(' print:outline-none!');
  });

  it('scrolls the document sideways in its own box, reachable by keyboard and named by the heading', async () => {
    const page = await open(Page);
    const box = tag(page, /<div[^>]*overflow-x-auto[^>]*>/);
    expect(box).toContain('print:overflow-visible');
    expect(box).toContain('tabindex="0"');
    expect(box).toContain('role="region"');
    const name = /aria-labelledby="([^"]+)"/.exec(box)?.[1];
    expect(name).toBeTruthy();
    expect(page).toContain(`<h1 id="${name}"`);
    // The document is the box's first child.
    expect(page.slice(page.indexOf(box) + box.length)).toMatch(/^<div class="bg-white p-10 /);
  });
});

describe.each([
  ['invoice', AccountInvoice, INVOICE_NO],
  ['credit note', AccountCreditNote, NOTE_NO],
])('the %s needs the same seller details as our own copy (SA-23)', (_name, Page, number) => {
  const REQUIRED = ['legal_name', 'address_line1', 'city', 'state', 'pincode', 'gstin'];

  it.each(REQUIRED.flatMap((field) => [[field, ''], [field, '   ']]))('no %s ("%s"): refused, with no Print button', async (field, value) => {
    db.seller = { ...SELLER, address_line2: 'Sample Estate', [field]: value };
    const page = await open(Page);
    expect(page).toContain('Seller details couldn&#x27;t load. Please refresh the page.');
    expect(page).not.toContain('Print / Save PDF');
    expect(page).not.toContain(number);
  });

  it.each(['address_line2', 'fssai_lic_no'])('no %s: printed', async (field) => {
    db.seller = { ...SELLER, address_line2: 'Sample Estate', fssai_lic_no: '10000000000000', [field]: '' };
    const page = await open(Page);
    expect(page).toContain('Print / Save PDF');
    expect(page).toContain(number);
    expect(page).toContain(SELLER.legal_name);
  });
});

describe.each([
  ['invoice', AccountInvoice],
  ['credit note', AccountCreditNote],
])('the %s page is readable and easy to press (SA-23)', (_name, Page) => {
  const button = (page: string, words: string) => tag(page, new RegExp(`<button[^>]*>(?=(?:<svg[^>]*>.*?</svg> )?${words}</button>)`));

  it('Print, and Retry on the refusal, are 44px tall with 14px text', async () => {
    const print = button(await open(Page), 'Print / Save PDF');
    db.seller = null;
    const retry = button(await open(Page), 'Retry');
    for (const b of [print, retry]) {
      expect(b).toMatch(/\bbtn-primary\b/);
      expect(b).toMatch(/\bmin-h-11\b/);
      expect(b).toMatch(/\btext-sm\b/);
    }
  });

  it('Print has room for its focus ring above the number on a phone', async () => {
    const print = button(await open(Page), 'Print / Save PDF');
    // The ring reaches 4px out of the button; from `sm` up nothing sits below it.
    expect(print).toMatch(/\bmy-1 sm:my-0\b/);
  });

  it('has no text in the grey that is 2.6:1 on white', async () => {
    expect(await open(Page)).not.toContain('text-gray-400');
  });
});

describe('only the document prints', () => {
  const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');

  it('the site header, footer, cookie bar and Quick order button are hidden on paper', () => {
    expect(read('src/components/Navigation.tsx')).toMatch(/<header ref=\{header\} className="[^"]*\bprint:hidden\b[^"]*"/);
    expect(read('src/App.tsx')).toMatch(/<footer id="site-footer" className="[^"]*\bprint:hidden\b[^"]*"/);
    expect(read('src/components/CookieBanner.tsx')).toMatch(/className="fixed z-40 [^"]*\bprint:hidden\b[^"]*"\s+role="dialog"/);
    expect(read('src/components/QuickOrderDock.tsx')).toMatch(/quickOrderDockClass\([^)]*\)\} print:hidden`/);
  });

  it('the gap kept under the page for the phone cookie bar is for screens only', () => {
    expect(read('src/index.css')).toMatch(/@media screen and \(max-width: 767px\) \{\s*#root \{\s*padding-bottom: var\(--cookie-banner-offset, 0px\);/);
  });
});
