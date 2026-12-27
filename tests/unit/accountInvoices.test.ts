import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P25r-SF · an order can have a cancelled invoice and a new one. The account
 * pages use the issued one, the tax invoice prints the buyer frozen on it, and
 * a credit note follows the invoice it names.
 *
 * The suite has no DOM, so `open()` runs a page's own hooks by hand: render,
 * run the effects, wait for the reads, render again. The fake database returns
 * only the invoice columns a page asked for.
 */

const hooks = vi.hoisted(() => ({ on: false, at: 0, state: [] as unknown[], effects: [] as (() => unknown)[] }));
const db = vi.hoisted(() => ({ order: {} as Record<string, unknown>, notes: [] as Record<string, unknown>[], reads: [] as string[] }));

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
    useRef: (init: unknown) => {
      if (!hooks.on) return real.useRef(init);
      const k = hooks.at++;
      return (hooks.state[k] ??= { current: init });
    },
    useEffect: (fn: () => void, deps?: unknown[]) => (hooks.on ? void hooks.effects.push(fn) : real.useEffect(fn, deps)),
    useCallback: (fn: () => void, deps: unknown[]) => (hooks.on ? fn : real.useCallback(fn, deps)),
  };
});

vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => () => {},
  useParams: () => ({ id: ORDER_ID, cnId: '44444444-4444-4444-8444-444444444444' }),
}));

// A7a: the payment rows come from /api/account/invoice-payment, not the database client.
const pay = vi.hoisted(() => ({ rows: [] as unknown[] | null, asked: [] as string[] }));
vi.mock('../../src/lib/accountInvoicePayment', () => ({
  loadOwnInvoicePayments: async (orderId: string) => { pay.asked.push(orderId); return pay.rows; },
}));

vi.mock('../../src/context/AuthContext', () => ({
  AuthPending: () => null,
  useAuth: () => ({ user: { id: 'u1', email: 'asha@example.test' }, profile: null, loading: false, signingOut: false }),
}));

vi.mock('../../src/lib/supabase', () => {
  const pick = (row: Record<string, unknown>, cols: string) =>
    Object.fromEntries(cols.split(',').map((c) => c.trim()).filter((c) => c in row).map((c) => [c, row[c]]));
  const from = (table: string) => {
    let cols = '';
    let one = false;
    const result = () => {
      db.reads.push(table);
      if (table === 'orders') {
        const asked = /invoices\s*\(([^)]*)\)/.exec(cols)?.[1] ?? '';
        const inv = db.order.invoice as Record<string, unknown>[] | Record<string, unknown> | null;
        const row = { ...db.order, invoice: Array.isArray(inv) ? inv.map((r) => pick(r, asked)) : inv && pick(inv, asked) };
        return { data: one ? row : [row], error: null };
      }
      if (table === 'credit_notes') {
        const rows = db.notes.map((n) => pick(n, cols));
        return { data: one ? rows[0] ?? null : rows, error: null };
      }
      if (table === 'credit_note_lines') return { data: [NOTE_LINE], error: null };
      return { data: one ? null : [], error: null };
    };
    const b: Record<string, unknown> = {
      select: (c: string) => { cols = c; return b; },
      maybeSingle: async () => { one = true; return result(); },
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, no),
    };
    for (const m of ['eq', 'in', 'is', 'order', 'limit']) b[m] = () => b;
    return b;
  };
  return { supabase: { from, rpc: async () => ({ data: SELLER, error: null }) }, isSupabaseConfigured: true, API_URL: '' };
});

const { Account } = await import('../../src/pages/Account');
const { AccountCreditNote } = await import('../../src/pages/AccountCreditNote');
const { AccountInvoice } = await import('../../src/pages/AccountInvoice');
const { AccountOrderDetail } = await import('../../src/pages/AccountOrderDetail');
const { currentInvoice } = await import('../../src/lib/invoices');

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const PROFILE_GSTIN = '37PROFL0000A1Z5';
const FROZEN_GSTIN = '29FROZN0000A1Z5';
const ADDRESS_GSTIN = '36ADDRS0000A1Z5';

const SELLER = { legal_name: 'COCO36 Foods Pvt Ltd', gstin: '37AAAAA0000A1Z5', address_line1: '12 Harbour Road', city: 'Test City', state: 'Test State', pincode: '500001' };
const ADDRESS = { name: 'Asha Rao', line1: '1 Test Lane', line2: null, city: 'Test City', state: 'Test State', pincode: '500001' };
const NOTE_LINE = { line_no: 1, kind: 'goods', invoice_line_no: 1, description: 'Cocoa', gst_rate: '5.00', qty: 1, unit_price_paise: 1050, taxable_paise: 1000, cgst_paise: 25, sgst_paise: 25, igst_paise: 0, total_paise: 1050 };

const breakup = (buyerStateCode: string) => ({
  isIntraState: true, sellerState: 'Test State', buyerState: 'Test State', sellerStateCode: '37', buyerStateCode,
  lines: [], subtotalNetPaise: 1000, totalCgstPaise: 25, totalSgstPaise: 25, totalIgstPaise: 0, totalShippingPaise: 0, totalAmountPaise: 1050,
});
const NO_SNAPSHOT = { buyer_name: null, buyer_gstin: null, buyer_state: null, buyer_state_code: null };
const invoice = (number: string, status: 'issued' | 'cancelled', extra: Record<string, unknown> = {}) => ({
  id: number, invoice_number: number, issued_at: '2026-12-10T06:00:00Z', status, gst_breakup: breakup('37'), ...NO_SNAPSHOT, ...extra,
});
const note = (id: string, number: string, invoiceNumber: string, status: 'issued' | 'cancelled' = 'issued') => ({
  id, credit_note_number: number, issued_at: '2026-12-12T06:00:00Z', status, is_test: true, reason: 'Goods returned', order_id: ORDER_ID, order_number: 'SO-0001',
  invoice_number: invoiceNumber, invoice_date: '2026-12-10T06:00:00Z', taxable_paise: 1000, cgst_paise: 25, sgst_paise: 25, igst_paise: 0, total_paise: 1050,
});

const OLD = invoice('INV-OLD', 'cancelled');
const NEW = invoice('INV-NEW', 'issued');

function setOrder(inv: unknown, extra: Record<string, unknown> = {}) {
  db.order = {
    id: ORDER_ID, order_number: 'SO-0001', status: 'delivered', payment_method: 'prepaid', placed_at: '2026-12-09T06:00:00Z', cancel_reason: null,
    subtotal_paise: 1050, shipping_paise: 0, total_paise: 1050, order_items: [], items: [], shipment: null,
    customer: { name: 'Profile Name', email: 'asha@example.test', phone: null, gstin: PROFILE_GSTIN },
    ship: ADDRESS, shipping: ADDRESS, bill: { ...ADDRESS, gstin: null }, invoice: inv, ...extra,
  };
}

async function open(Page: () => ReactElement | null): Promise<string> {
  Object.assign(hooks, { on: true, at: 0, state: [], effects: [] });
  try {
    Page();
    for (const run of hooks.effects.splice(0)) run();
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    hooks.at = 0;
    const tree = Page();
    hooks.on = false;
    return renderToStaticMarkup(createElement(MemoryRouter, null, tree));
  } finally {
    hooks.on = false;
  }
}

const INVOICE_LINK = `href="/account/orders/${ORDER_ID}/invoice"`;
const noteLink = (id: string) => `href="/account/orders/${ORDER_ID}/credit-notes/${id}"`;

beforeEach(() => {
  db.notes = [];
  db.reads = [];
  pay.rows = [];
  pay.asked = [];
});

describe('currentInvoice', () => {
  it('is the issued row of an object, an array or nothing', () => {
    expect(currentInvoice(NEW)).toBe(NEW);
    expect(currentInvoice([NEW])).toBe(NEW);
    expect(currentInvoice([OLD, NEW])).toBe(NEW);
    expect(currentInvoice(OLD)).toBeNull();
    expect(currentInvoice([OLD])).toBeNull();
    expect(currentInvoice([])).toBeNull();
    expect(currentInvoice(null)).toBeNull();
    expect(currentInvoice(undefined)).toBeNull();
  });
});

describe('account list, order page and invoice page', () => {
  it('show the issued invoice when the order also has a cancelled one', async () => {
    setOrder([OLD, NEW]);
    expect(await open(Account)).toContain(INVOICE_LINK);
    expect(await open(AccountOrderDetail)).toContain(INVOICE_LINK);
    const page = await open(AccountInvoice);
    expect(page).toContain('INV-NEW');
    expect(page).not.toContain('INV-OLD');
  });

  it('offer no invoice when the only one is cancelled, object or array', async () => {
    for (const embed of [OLD, [OLD]]) {
      setOrder(embed);
      expect(await open(Account)).not.toContain(INVOICE_LINK);
      expect(await open(AccountOrderDetail)).not.toContain(INVOICE_LINK);
      const page = await open(AccountInvoice);
      expect(page).toContain('Invoice not yet issued');
      expect(page).not.toContain('INV-OLD');
    }
  });

  it('read the one-invoice object the database returns before admin P25r', async () => {
    setOrder(NEW);
    expect(await open(Account)).toContain(INVOICE_LINK);
    expect(await open(AccountOrderDetail)).toContain(INVOICE_LINK);
    expect(await open(AccountInvoice)).toContain('INV-NEW');
  });
});

describe('buyer on the tax invoice', () => {
  it('is the one frozen at issue, not the profile as edited later', async () => {
    setOrder([invoice('INV-1', 'issued', { buyer_name: 'Frozen Traders', buyer_gstin: FROZEN_GSTIN, buyer_state: 'Karnataka', buyer_state_code: '29' })]);
    const page = await open(AccountInvoice);
    expect(page).toContain('Frozen Traders');
    expect(page).toContain(FROZEN_GSTIN);
    expect(page).not.toContain('Profile Name');
    expect(page).not.toContain(PROFILE_GSTIN);
  });

  it('has no GSTIN when the snapshot has none, even if the profile has one now', async () => {
    setOrder([invoice('INV-1', 'issued', { buyer_name: 'Asha Rao', buyer_state: 'Test State', buyer_state_code: '37' })]);
    const page = await open(AccountInvoice);
    expect(page).toContain('INV-1');
    expect(page).not.toContain(PROFILE_GSTIN);
  });

  it('is the profile on an old invoice with no snapshot', async () => {
    setOrder([invoice('INV-1', 'issued', { buyer_name: ' ' })]);
    const page = await open(AccountInvoice);
    expect(page).toContain('Profile Name');
    expect(page).toContain(PROFILE_GSTIN);
  });
});

describe('credit notes follow the invoice they name', () => {
  const business = { buyer_name: 'Frozen Traders', buyer_gstin: FROZEN_GSTIN, buyer_state: 'Karnataka', buyer_state_code: '29', gst_breakup: breakup('29') };
  const consumer = { buyer_name: 'Asha Rao', buyer_state: 'Test State', buyer_state_code: '37' };
  const withAddressGstin = { bill: { ...ADDRESS, gstin: ADDRESS_GSTIN } };

  it('a GSTIN on the invoice shows the note, with the address GSTIN ignored', async () => {
    db.notes = [note('cn1', 'CN-1', 'INV-1')];
    setOrder([invoice('INV-1', 'issued', business)], withAddressGstin);
    expect(await open(AccountOrderDetail)).toContain(noteLink('cn1'));
    const page = await open(AccountCreditNote);
    expect(page).toContain('CN-1');
    expect(page).toContain(FROZEN_GSTIN);
    expect(page).not.toContain(ADDRESS_GSTIN);
    // The same buyer as on that invoice, not the profile as edited later.
    expect(page).toContain('Frozen Traders');
    expect(page).not.toContain('Profile Name');
  });

  it('a snapshot without a GSTIN hides the note even if the address has one, and reads no notes', async () => {
    db.notes = [note('cn1', 'CN-1', 'INV-1')];
    setOrder([invoice('INV-1', 'issued', consumer)], withAddressGstin);
    expect(await open(AccountOrderDetail)).not.toContain(noteLink('cn1'));
    expect(db.reads).not.toContain('credit_notes');
    expect(await open(AccountCreditNote)).toContain('Credit note not available here');
  });

  it('an invoice with no snapshot falls back to the billing address, object or array', async () => {
    db.notes = [note('cn1', 'CN-1', 'INV-1')];
    for (const embed of [invoice('INV-1', 'issued'), [invoice('INV-1', 'issued')]]) {
      setOrder(embed, withAddressGstin);
      expect(await open(AccountOrderDetail)).toContain(noteLink('cn1'));
      const page = await open(AccountCreditNote);
      expect(page).toContain(ADDRESS_GSTIN);
      expect(page).toContain('Profile Name');
      setOrder(embed);
      expect(await open(AccountOrderDetail)).not.toContain(noteLink('cn1'));
      expect(await open(AccountCreditNote)).toContain('Credit note not available here');
    }
  });

  it('a note on a cancelled invoice keeps that invoice\'s state code and GSTIN, not the new one\'s', async () => {
    db.notes = [note('cn1', 'CN-1', 'INV-OLD', 'cancelled')];
    setOrder([invoice('INV-NEW', 'issued', { ...business, buyer_name: 'New Traders', buyer_gstin: PROFILE_GSTIN, gst_breakup: breakup('37') }), invoice('INV-OLD', 'cancelled', business)],
      { ship: { ...ADDRESS, city: 'Ship City', state: 'KARNATAKA' } });
    const page = await open(AccountCreditNote);
    expect(page).toContain('Ship City, KARNATAKA (29) — ');
    expect(page).toContain('>KARNATAKA (29)<');
    expect(page).toContain(FROZEN_GSTIN);
    expect(page).not.toContain(PROFILE_GSTIN);
    expect(page).toContain('Frozen Traders');
    expect(page).not.toContain('New Traders');
  });

  it('the order page and the note page decide note by note, so a link never opens a refusal', async () => {
    db.notes = [note('cn1', 'CN-1', 'INV-OLD', 'cancelled'), note('cn2', 'CN-2', 'INV-NEW')];
    setOrder([invoice('INV-OLD', 'cancelled', business), invoice('INV-NEW', 'issued', consumer)]);
    const page = await open(AccountOrderDetail);
    expect(page).toContain(noteLink('cn1'));
    expect(page).not.toContain(noteLink('cn2'));
    expect(page).toContain('Credit note (cancelled)');
    // The fake database answers a one-row read with the first note.
    expect(await open(AccountCreditNote)).toContain('CN-1');
    db.notes = [note('cn2', 'CN-2', 'INV-NEW')];
    expect(await open(AccountCreditNote)).toContain('Credit note not available here');
  });
});

describe('invoice columns', () => {
  // Admin P25r: a signed-in customer may read named columns only. `*` or
  // cancelled_by is "permission denied", and the whole page read fails.
  const READABLE = ['id', 'order_id', 'invoice_number', 'gst_breakup', 'issued_at', 'status', 'is_test', 'cancel_reason', 'cancelled_at', 'buyer_name', 'buyer_gstin', 'buyer_state', 'buyer_state_code'];
  const root = path.resolve(__dirname, '../..');
  const sources = ['src', 'api', 'server'].flatMap((dir) =>
    readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => ({ file: `${dir}/${f}`, text: readFileSync(path.join(root, dir, f), 'utf8') })));

  it('every invoice read names columns a customer may read', () => {
    const embeds = sources.flatMap(({ file, text }) =>
      [...text.matchAll(/\binvoices(?:![\w!]+)?\s*\(([^)]*)\)/g)].map((m) => ({ file, cols: m[1].split(',').map((c) => c.trim()) })));
    expect(new Set(embeds.map((e) => e.file.replace(/\\/g, '/')))).toEqual(new Set([
      'src/pages/Account.tsx', 'src/pages/AccountCreditNote.tsx', 'src/pages/AccountInvoice.tsx', 'src/pages/AccountOrderDetail.tsx',
    ]));
    for (const { file, cols } of embeds) {
      expect(cols.filter((c) => !READABLE.includes(c)), file).toEqual([]);
      expect(cols, file).toContain('status');
    }
  });

  it('nothing reads invoices any other way, where this check would not see the columns', () => {
    // The table by name (from, q), a REST url, or an embed through credit_notes.invoice_id.
    const direct = /['"`]invoices['"`?]|\/v1\/invoices\b|\binvoice_id(?:![\w!]+)?\s*\(/;
    for (const read of ["q(client, 'invoices')", "rest(env, 'invoices?select=*')", 'invoice:invoice_id(*)', 'invoice_id!inner(*)', '/rest/v1/invoices?select=*']) expect(read).toMatch(direct);
    for (const { file, text } of sources) expect(text, file).not.toMatch(direct);
  });
});

describe('payment line on the tax invoice (A7a)', () => {
  const LINE = (label: string) => `font-bold pt-1">${label}</td>`;

  it('is the admin label for each kind of payment', async () => {
    const cases: [string, unknown[], string][] = [
      ['prepaid', [{ gateway: 'razorpay', method: 'card', status: 'captured' }], 'Paid online'],
      ['cod', [{ gateway: 'cod', method: null, status: 'created' }], 'Cash on Delivery'],
      ['prepaid', [{ gateway: 'offline', method: 'cash', status: 'captured' }], 'Paid by cash'],
      ['prepaid', [{ gateway: 'offline', method: 'upi', status: 'captured' }], 'Paid by UPI'],
      ['prepaid', [{ gateway: 'offline', method: 'bank_transfer', status: 'captured' }], 'Paid by bank transfer'],
      ['credit', [{ gateway: 'offline', method: 'credit', status: 'created' }], 'Credit · Unpaid'],
      ['credit', [{ gateway: 'offline', method: 'upi', status: 'captured' }], 'Credit · Paid by UPI'],
      ['credit', [{ gateway: 'offline', method: 'upi', status: 'refunded' }], 'Credit · Paid by UPI'],
    ];
    for (const [method, rows, label] of cases) {
      pay.rows = rows;
      setOrder([NEW], { payment_method: method, channel: 'M' });
      const page = await open(AccountInvoice);
      expect(page, label).toContain(LINE(label));
      if (label !== 'Paid online') expect(page, label).not.toContain('Paid online');
    }
    expect(pay.asked.every((id) => id === ORDER_ID)).toBe(true);
  });

  it('a test-series invoice prints the same line as any other', async () => {
    pay.rows = [{ gateway: 'offline', method: 'cash', status: 'captured' }];
    setOrder([invoice('TEST/2026/0001', 'issued')], { channel: 'M' });
    const page = await open(AccountInvoice);
    expect(page).toContain('TEST/2026/0001');
    expect(page).toContain(LINE('Paid by cash'));
  });

  it('is not printed when the payment read fails: no invoice, no Print button', async () => {
    pay.rows = null;
    setOrder([NEW], { payment_method: 'credit', channel: 'M' });
    const page = await open(AccountInvoice);
    expect(page).toContain("Payment details couldn&#x27;t load. Please refresh the page.");
    expect(page).not.toContain('Print / Save PDF');
    expect(page).not.toContain('Paid online');
    expect(page).not.toContain('Tax Invoice');
  });

  it('a web order prints the old line without the payment read, so it prints even when that read would fail', async () => {
    pay.rows = null;
    for (const [method, label] of [['prepaid', 'Paid online'], ['cod', 'Cash on Delivery']]) {
      setOrder([NEW], { payment_method: method, channel: 'W' });
      const page = await open(AccountInvoice);
      expect(page, label).toContain(LINE(label));
      expect(page, label).toContain('Print / Save PDF');
    }
    expect(pay.asked).toEqual([]);
  });

  it('an order with no channel is treated as manual: it needs the read', async () => {
    pay.rows = null;
    setOrder([NEW], { payment_method: 'prepaid', channel: null });
    expect(await open(AccountInvoice)).not.toContain('Print / Save PDF');
    expect(pay.asked).toEqual([ORDER_ID]);
  });

  it('asks for the order id the database returned, not the URL text', async () => {
    setOrder([NEW], { id: 'abcdef12-3456-4789-8abc-def012345678', channel: 'M' });
    await open(AccountInvoice);
    expect(pay.asked).toEqual(['abcdef12-3456-4789-8abc-def012345678']);
  });

  it('is not asked for when there is no invoice yet', async () => {
    setOrder([OLD]);
    await open(AccountInvoice);
    expect(pay.asked).toEqual([]);
  });
});

describe('test invoice banner (SA-23)', () => {
  const BANNER = 'TEST INVOICE: not a GST document';
  const bannerTag = (page: string, text: string) => new RegExp(`<p class="([^"]*)">${text}</p>`).exec(page);

  it('starts the sheet of a test invoice, once, and prints', async () => {
    setOrder([invoice('INV-1', 'issued', { is_test: true })]);
    const page = await open(AccountInvoice);
    expect(page.split(BANNER)).toHaveLength(2);
    expect(page.indexOf(BANNER)).toBeLessThan(page.indexOf('Tax Invoice'));
    const banner = bannerTag(page, BANNER);
    expect(banner?.[1]).toBeTruthy();
    expect(banner?.[1]).not.toContain('print:hidden');
    // The first thing on the sheet.
    expect(page.slice(0, banner?.index)).toMatch(/<div class="bg-white p-10 [^"]*">$/);

    // It looks like the credit note's.
    db.notes = [note('cn1', 'CN-1', 'INV-1')];
    setOrder([invoice('INV-1', 'issued', { buyer_name: 'Frozen Traders', buyer_gstin: FROZEN_GSTIN })]);
    expect(banner?.[1]).toBe(bannerTag(await open(AccountCreditNote), 'TEST CREDIT NOTE: not a GST document')?.[1]);
  });

  it('is not on a live invoice, nor on one that does not say', async () => {
    for (const extra of [{ is_test: false }, {}]) {
      setOrder([invoice('INV-1', 'issued', extra)]);
      const page = await open(AccountInvoice);
      expect(page).toContain('Tax Invoice');
      expect(page).not.toContain('TEST INVOICE');
    }
  });
});
