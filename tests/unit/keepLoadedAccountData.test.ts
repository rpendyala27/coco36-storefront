import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SA-03 · a failed read never replaces a loaded order, invoice or address, and
 * never says "not found" or "nothing yet".
 *
 * The suite has no DOM: a small runtime keeps each page's hooks between renders
 * and runs an effect only when its dependencies change, as React does. The fake
 * database answers each read when a test says so.
 */

type Slot = { value?: unknown; deps?: unknown[]; stop?: unknown };
const rt = vi.hoisted(() => ({ on: false, slots: [] as Slot[], at: 0, due: [] as (() => void)[] }));
const route = vi.hoisted(() => ({ params: {} as Record<string, string> }));
const navigate = vi.hoisted(() => () => {});
const auth = vi.hoisted(() => ({ user: null as { id: string; email: string } | null }));
type Answer = { data: unknown; error: { message: string } | null };
const db = vi.hoisted(() => ({ read: (() => {}) as unknown as (table: string, filters: Record<string, unknown>) => unknown, reads: [] as string[] }));

vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  const next = (make: () => Slot) => (rt.slots[rt.at++] ??= make());
  const changed = (a?: unknown[], b?: unknown[]) => !a || !b || a.some((v, i) => !Object.is(v, b[i]));
  return {
    ...real,
    useState: (init: unknown) => {
      if (!rt.on) return real.useState(init);
      const s = next(() => ({ value: typeof init === 'function' ? init() : init }));
      return [s.value, (v: unknown) => { s.value = typeof v === 'function' ? v(s.value) : v; }];
    },
    useRef: (init: unknown) => (rt.on ? next(() => ({ value: { current: init } })).value : real.useRef(init)),
    useEffect: (fn: () => unknown, deps?: unknown[]) => {
      if (!rt.on) return real.useEffect(fn as () => void, deps);
      const s = next(() => ({}));
      if (!changed(s.deps, deps)) return undefined;
      s.deps = deps;
      rt.due.push(() => {
        if (typeof s.stop === 'function') s.stop();
        s.stop = fn();
      });
      return undefined;
    },
  };
});

vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => navigate,
  useParams: () => route.params,
}));

vi.mock('../../src/context/AuthContext', () => ({
  AuthPending: () => null,
  useAuth: () => ({ user: auth.user, profile: null, loading: false, signingOut: false }),
}));

vi.mock('../../src/lib/customerSync', () => ({ ensureCustomer: async () => {} }));
vi.mock('../../src/lib/storeConfig', async (original) => ({
  ...(await original<typeof import('../../src/lib/storeConfig')>()),
  useStoreConfig: () => ({ returnWindowDays: 7 }),
}));

vi.mock('../../src/lib/supabase', () => {
  const from = (table: string) => {
    const filters: Record<string, unknown> = {};
    const run = () => { db.reads.push(table); return Promise.resolve(db.read(table, filters)); };
    const b: Record<string, unknown> = {
      insert: (row: unknown) => { filters.insert = row; return b; },
      update: (row: unknown) => { filters.update = row; return b; },
      maybeSingle: () => { filters.one = true; return run(); },
      single: () => run(),
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => run().then(ok, no),
    };
    for (const m of ['select', 'is', 'order', 'limit', 'neq', 'abortSignal']) b[m] = () => b;
    for (const m of ['eq', 'in']) b[m] = (col: string, v: unknown) => { filters[col] = v; return b; };
    return b;
  };
  return {
    API_URL: '',
    isSupabaseConfigured: true,
    supabase: {
      from,
      rpc: async () => ({ data: { legal_name: 'COCO36 Foods', gstin: '37AAAAA0000A1Z5', address_line1: '12 Harbour Road', city: 'Test City', state: 'Test State', pincode: '500001' }, error: null }),
      auth: { getSession: async () => ({ data: { session: { access_token: 'made-up' } } }) },
    },
  };
});

const { Account } = await import('../../src/pages/Account');
const { AccountOrderDetail } = await import('../../src/pages/AccountOrderDetail');
const { AccountInvoice } = await import('../../src/pages/AccountInvoice');
const { AccountCreditNote } = await import('../../src/pages/AccountCreditNote');
const { Track } = await import('../../src/pages/Track');
const { LoadFailed } = await import('../../src/components/LoadFailed');
const { AddressForm } = await import('../../src/components/AddressForm');
const { LOAD_FAILED, REFUND_STATUS_FAILED } = await import('../../src/content/accountCopy');

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const NOTE = '44444444-4444-4444-8444-444444444444';
const GSTIN = '29FROZN0000A1Z5';
const ADDRESS = { name: 'Asha Rao', line1: '1 Test Lane', line2: null, city: 'Test City', state: 'Test State', pincode: '500001' };
const HOME = { ...ADDRESS, id: 'addr-1', label: 'Home', gstin: null, is_default: true, created_at: '2026-12-01T06:00:00Z' };

const failed: Answer = { data: null, error: { message: 'made-up failure' } };
const ok = (data: unknown): Answer => ({ data, error: null });
const order = (id: string, number: string, extra: Record<string, unknown> = {}) => ({
  id, order_number: number, status: 'delivered', payment_method: 'prepaid', channel: 'W', placed_at: '2026-12-08T06:00:00Z', cancel_reason: null,
  subtotal_paise: 105000, shipping_paise: 0, total_paise: 105000, order_items: [], items: [], shipping: null, shipment: null,
  customer: { name: 'Asha Rao', email: 'asha@example.test', phone: null, gstin: null }, ship: ADDRESS, bill: { ...ADDRESS, gstin: null },
  invoice: [{
    id: 'inv1', status: 'issued', invoice_number: 'INV-1', issued_at: '2026-12-10T06:00:00Z', buyer_name: 'Frozen Traders', buyer_gstin: GSTIN, buyer_state: 'Karnataka', buyer_state_code: '29',
    gst_breakup: { isIntraState: false, sellerState: 'Test State', buyerState: 'Karnataka', lines: [], subtotalNetPaise: 0, totalCgstPaise: 0, totalSgstPaise: 0, totalIgstPaise: 0, totalShippingPaise: 0, totalAmountPaise: 0 },
  }],
  ...extra,
});
const cancelled = (id: string, number: string) => order(id, number, { status: 'cancelled', invoice: [] });
const NOTE_HEAD = {
  id: NOTE, credit_note_number: 'CN-1', issued_at: '2026-12-12T06:00:00Z', status: 'issued', is_test: true, reason: 'Goods returned', order_id: A, order_number: 'SO-A',
  invoice_number: 'INV-1', invoice_date: '2026-12-10T06:00:00Z', taxable_paise: 1000, cgst_paise: 25, sgst_paise: 25, igst_paise: 0, total_paise: 1050,
};
const NOTE_LINE = { line_no: 1, kind: 'goods', invoice_line_no: 1, description: 'Cocoa', gst_rate: '5.00', qty: 1, unit_price_paise: 1050, taxable_paise: 1000, cgst_paise: 25, sgst_paise: 25, igst_paise: 0, total_paise: 1050 };
const SHIPMENT = { awb: 'AWB1', courier: 'Test Courier', status: 'in_transit', order_id: A, shiprocket_shipment_id: 42, order: { status: 'shipped' } };

/** What each table answers. A test replaces one entry, with a promise to make it slow. */
let tables: Record<string, (filters: Record<string, unknown>) => unknown>;
let refunds: () => Promise<Response>;

const props = (el: ReactElement) => el.props as Record<string, unknown> & { children?: unknown };
function elements(node: unknown, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) node.forEach((n) => elements(n, out));
  else if (isValidElement(node)) { out.push(node); elements(props(node).children, out); }
  return out;
}

/** Put a page on screen. */
async function open(page: () => ReactElement | null) {
  Object.assign(rt, { slots: [], at: 0, due: [] });
  let tree: ReactElement | null = null;
  const settle = async () => {
    for (let i = 0; i < 12; i++) {
      rt.on = true;
      rt.at = 0;
      try { tree = page(); } finally { rt.on = false; }
      for (const effect of rt.due.splice(0)) effect();
      await new Promise((r) => setImmediate(r));
    }
  };
  await settle();
  return {
    settle,
    html: () => renderToStaticMarkup(createElement(MemoryRouter, null, tree)).replaceAll('&#x27;', "'"),
    /** Press Retry on the block with this sentence. */
    async retry(message = LOAD_FAILED) {
      const block = elements(tree).find((el) => el.type === LoadFailed && ((props(el).message as string | undefined) ?? LOAD_FAILED) === message);
      (props(block!).onRetry as () => void)();
      await settle();
    },
    /** Press the nth button (from 0) with this label. */
    async press(label: string, n = 0) {
      const button = elements(tree).filter((el) => el.type === 'button' && renderToStaticMarkup(el).includes(label))[n];
      (props(button).onClick as () => void)();
      await settle();
    },
    async cancelAddress() {
      (props(elements(tree).find((el) => el.type === AddressForm)!).onCancel as () => void)();
      await settle();
    },
    async saveAddress(input: Record<string, unknown>) {
      const form = elements(tree).find((el) => el.type === AddressForm);
      await (props(form!).onSubmit as (v: unknown) => unknown)(input);
      await settle();
    },
  };
}

/** A read the test answers itself. */
function slow() {
  let answer!: (a: Answer) => void;
  const promise = new Promise<Answer>((resolve) => { answer = resolve; });
  return { promise, answer };
}

beforeEach(() => {
  route.params = { id: A, cnId: NOTE, awb: 'AWB1' };
  auth.user = { id: 'u1', email: 'asha@example.test' };
  db.reads = [];
  tables = {
    orders: (f) => ok(f.one ? order(f.id as string, f.id === A ? 'SO-A' : 'SO-B') : [order(A, 'SO-A')]),
    addresses: () => ok([HOME]),
    shipments: () => ok(SHIPMENT),
    credit_notes: (f) => ok(f.one ? NOTE_HEAD : [NOTE_HEAD]),
    credit_note_lines: () => ok([NOTE_LINE]),
    order_events: () => ok([]),
    settings: () => ok(null),
  };
  db.read = (table, filters) => tables[table](filters);
  refunds = async () => new Response(JSON.stringify({ orders: [] }));
  vi.stubGlobal('fetch', async () => refunds());
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const NOTHING = /not found|No shipment found|haven't placed|No saved addresses|not available here/;

describe('row, no row, error', () => {
  const none = (f: Record<string, unknown>) => ok(f.one ? null : []);
  it.each([
    ['the order page', AccountOrderDetail, 'orders', 'Order SO-A', 'Order not found.'],
    ['the orders list', Account, 'orders', 'SO-A', "You haven't placed an order yet."],
    ['the address book', Account, 'addresses', '1 Test Lane', 'No saved addresses yet.'],
    ['tracking', Track, 'shipments', 'Test Courier', 'No shipment found for this AWB.'],
    ['the invoice', AccountInvoice, 'orders', 'INV-1', 'Order not found.'],
    ['the credit note', AccountCreditNote, 'credit_notes', 'CN-1', 'Credit note not available here.'],
    ['the credit note order', AccountCreditNote, 'orders', 'CN-1', 'Credit note not available here.'],
  ])('%s', async (_name, page, table, there, notThere) => {
    const good = tables[table];
    const loaded = (await open(page)).html();
    expect(loaded).toContain(there);
    expect(loaded).not.toContain(LOAD_FAILED);

    tables[table] = none;
    const empty = (await open(page)).html();
    expect(empty).toContain(notThere);
    expect(empty).not.toContain(LOAD_FAILED);

    for (const broken of [() => failed, () => { throw new Error('made-up'); }]) {
      tables[table] = broken;
      const shop = await open(page);
      expect(shop.html()).toContain(LOAD_FAILED);
      expect(shop.html()).not.toMatch(NOTHING);
      expect(shop.html()).not.toContain('made-up');

      // Retry says it is loading, then shows the row.
      const again = slow();
      tables[table] = () => again.promise;
      await shop.retry();
      expect(shop.html()).toMatch(/Loading|Looking up/);
      expect(shop.html()).not.toContain(LOAD_FAILED);
      expect(shop.html()).not.toMatch(NOTHING);
      again.answer(good({ one: page !== Account, id: A }) as Answer);
      await shop.settle();
      expect(shop.html()).toContain(there);
      expect(shop.html()).not.toContain(LOAD_FAILED);

      // A Retry that finds no row says so, and only that.
      tables[table] = broken;
      const gone = await open(page);
      tables[table] = none;
      await gone.retry();
      expect(gone.html()).toContain(notThere);
      expect(gone.html()).not.toContain(LOAD_FAILED);
      tables[table] = good;
    }
  });

  it('a failed credit note line read is a failed read', async () => {
    tables.credit_note_lines = () => failed;
    const html = (await open(AccountCreditNote)).html();
    expect(html).toContain(LOAD_FAILED);
    expect(html).not.toContain('CN-1');
  });

  it.each([
    ['order', AccountOrderDetail, { id: 'SO-A' }, 'Order not found.'],
    ['invoice', AccountInvoice, { id: 'SO-A' }, 'Order not found.'],
    ['credit note', AccountCreditNote, { id: A, cnId: 'CN-1' }, 'Credit note not available here.'],
  ])('a malformed %s id is not there, without a read', async (_name, page, params, words) => {
    route.params = params as Record<string, string>;
    expect((await open(page)).html()).toContain(words);
    expect(db.reads).toEqual([]);
  });

  it('signed out, tracking asks for sign-in even when the read fails', async () => {
    auth.user = null;
    tables.shipments = () => failed;
    const html = (await open(Track)).html();
    expect(html).toContain('Sign in with the account you ordered from');
    expect(html).not.toContain(LOAD_FAILED);
  });

  it('the orders list does not count orders it could not read', async () => {
    tables.orders = () => failed;
    expect((await open(Account)).html()).not.toContain('0 orders');
  });

  it('an address book read that never answers says so after 5 seconds, and Retry shows the book', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      tables.addresses = () => new Promise(() => {});
      const shop = await open(Account);
      const book = () => shop.html().slice(shop.html().indexOf('Saved Addresses'));
      expect(book()).toContain('Loading');
      expect(book()).not.toContain(LOAD_FAILED);

      await vi.advanceTimersByTimeAsync(4_999);
      await shop.settle();
      expect(book()).not.toContain(LOAD_FAILED);

      await vi.advanceTimersByTimeAsync(1);
      await shop.settle();
      expect(book()).toContain(LOAD_FAILED);
      expect(book()).not.toMatch(NOTHING);

      tables.addresses = () => ok([HOME]);
      await shop.retry();
      expect(book()).toContain('1 Test Lane');
      expect(book()).not.toContain(LOAD_FAILED);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the same shopper, a new user object', () => {
  it.each([['account', Account], ['order', AccountOrderDetail], ['invoice', AccountInvoice], ['credit note', AccountCreditNote], ['track', Track]])('the %s page does not read again', async (_name, page) => {
    const shop = await open(page);
    const reads = db.reads.length;
    auth.user = { id: 'u1', email: 'asha@example.test' };
    await shop.settle();
    expect(db.reads).toHaveLength(reads);
  });
});

describe('another order or another shopper', () => {
  it.each([
    ['order', AccountOrderDetail, 'orders', 'SO-A', () => { route.params = { id: B }; }],
    ['invoice', AccountInvoice, 'orders', 'SO-A', () => { route.params = { id: B }; }],
    ['credit note', AccountCreditNote, 'credit_notes', 'CN-1', () => { route.params = { id: B, cnId: NOTE }; }],
    ['shipment', Track, 'shipments', 'Test Courier', () => { route.params = { awb: 'AWB2' }; }],
    ['order list', Account, 'orders', 'SO-A', () => { auth.user = { id: 'u2', email: 'ravi@example.test' }; }],
    ['address', Account, 'addresses', '1 Test Lane', () => { auth.user = { id: 'u2', email: 'ravi@example.test' }; }],
    ['order, for another shopper', AccountOrderDetail, 'orders', 'SO-A', () => { auth.user = { id: 'u2', email: 'ravi@example.test' }; }],
  ])('the old %s is cleared before the new read answers, and stays cleared when it fails', async (_name, page, table, old, change) => {
    const shop = await open(page);
    expect(shop.html()).toContain(old);
    const next = slow();
    tables[table] = () => next.promise;
    change();
    await shop.settle();
    expect(shop.html()).not.toContain(old);
    expect(shop.html()).not.toMatch(NOTHING);
    next.answer(failed);
    await shop.settle();
    expect(shop.html()).not.toContain(old);
    expect(shop.html()).toContain(LOAD_FAILED);
  });

  it.each([
    ['order', AccountOrderDetail, 'orders', () => { route.params = { id: B }; }, ok(order(A, 'SO-A')), ok(order(B, 'SO-B')), 'SO-B', 'SO-A'],
    ['invoice', AccountInvoice, 'orders', () => { route.params = { id: B }; }, ok(order(A, 'SO-A')), ok(order(B, 'SO-B')), 'SO-B', 'SO-A'],
    ['credit note', AccountCreditNote, 'credit_notes', () => { route.params = { id: B, cnId: NOTE }; }, ok(NOTE_HEAD), ok({ ...NOTE_HEAD, credit_note_number: 'CN-2' }), 'CN-2', 'CN-1'],
    ['order list', Account, 'orders', () => { auth.user = { id: 'u2', email: 'ravi@example.test' }; }, ok([order(A, 'SO-A')]), ok([order(B, 'SO-B')]), 'SO-B', 'SO-A'],
  ])('a slow first %s does not land on the second', async (_name, page, table, change, firstRow, secondRow, second, first) => {
    const slowFirst = slow();
    tables[table] = () => slowFirst.promise;
    const shop = await open(page);
    tables[table] = () => secondRow;
    change();
    await shop.settle();
    expect(shop.html()).toContain(second);
    slowFirst.answer(firstRow);
    await shop.settle();
    expect(shop.html()).toContain(second);
    expect(shop.html()).not.toContain(first);
  });
});

describe('refund status', () => {
  const REVIEW = 'will review your refund';
  const down = async () => new Response('{}', { status: 503 });
  const paid = async () => new Response(JSON.stringify({ orders: [{ orderId: A, refunds: [{ amountPaise: 105000, status: 'processed', settledAt: '2026-11-27T12:00:00Z', manual: false, latePayment: true }] }] }));
  beforeEach(() => {
    tables.orders = (f) => ok(f.one ? cancelled(A, 'SO-A') : [cancelled(A, 'SO-A'), cancelled(B, 'SO-B')]);
    // Paid after the order was cancelled.
    tables.order_events = (f) => ok(f.type === 'payment_after_cancel' ? [{ order_id: A }] : []);
  });

  it.each([['order page', AccountOrderDetail], ['orders list', Account]])('%s: a failed read says so once, and Retry shows the refund', async (_name, page) => {
    refunds = down;
    const shop = await open(page);
    expect(shop.html()).toContain('SO-A');
    expect(shop.html().split(REFUND_STATUS_FAILED)).toHaveLength(2);
    expect(shop.html()).not.toContain(REVIEW);

    // The order read fails on the way: the order and the sentence both stay.
    const good = tables.orders;
    tables.orders = () => failed;
    await shop.retry(REFUND_STATUS_FAILED);
    expect(shop.html()).toContain('SO-A');
    expect(shop.html()).toContain(REFUND_STATUS_FAILED);
    expect(shop.html()).not.toContain(LOAD_FAILED);

    tables.orders = good;
    refunds = paid;
    await shop.retry(REFUND_STATUS_FAILED);
    expect(shop.html()).toContain('Refunded ₹1,050 on 27 Nov.');
    expect(shop.html()).not.toContain(REFUND_STATUS_FAILED);
  });

  it('a read that worked and found no refund row still says COCO36 will review it', async () => {
    expect((await open(AccountOrderDetail)).html()).toContain(REVIEW);
  });

  it('credit notes on screen stay through a failed re-read', async () => {
    refunds = down;
    tables.orders = () => ok(order(A, 'SO-A', { status: 'cancelled' }));
    const shop = await open(AccountOrderDetail);
    expect(shop.html()).toContain('CN-1');
    tables.credit_notes = () => failed;
    await shop.retry(REFUND_STATUS_FAILED);
    expect(shop.html()).toContain('CN-1');
  });
});

describe('saving an address on /account', () => {
  const NEW = { ...HOME, id: 'addr-2', label: 'Shop', line1: '2 Market Road', is_default: false };
  /** The insert works; every later read of the list fails. */
  const savesThenFails = () => { tables.addresses = (f) => (f.insert ? ok(NEW) : f.update ? ok([{ id: f.id }]) : failed); };

  it('that worked shows the new row, with no error, when the list cannot be read again', async () => {
    const shop = await open(Account);
    savesThenFails();
    await shop.press('Add address');
    await shop.saveAddress({ ...ADDRESS, line1: '2 Market Road', is_default: false });
    expect(shop.html()).toContain('2 Market Road');
    expect(shop.html()).toContain('1 Test Lane');
    expect(shop.html()).not.toContain("couldn't");
  });

  it('an edit shows the replacement, not the old row', async () => {
    const shop = await open(Account);
    savesThenFails();
    await shop.press('Edit');
    await shop.saveAddress({ ...ADDRESS, line1: '2 Market Road', is_default: false });
    expect(shop.html()).toContain('2 Market Road');
    expect(shop.html()).not.toContain('1 Test Lane');
    expect(shop.html()).not.toContain("couldn't");
  });

  it('with a book that never loaded, shows the row and still says the rest is missing', async () => {
    tables.addresses = () => failed;
    const shop = await open(Account);
    savesThenFails();
    await shop.press('Add address');
    await shop.saveAddress({ ...ADDRESS, line1: '2 Market Road', is_default: false });
    expect(shop.html()).toContain('2 Market Road');
    expect(shop.html()).toContain(LOAD_FAILED);
    expect(shop.html()).not.toContain("couldn't save");
  });
});

describe('a write still in flight when the shopper or the order changes', () => {
  const ravi = () => { auth.user = { id: 'u2', email: 'ravi@example.test' }; };
  const typed = { ...ADDRESS, line1: '2 Market Road', is_default: false };
  it.each([['a new', 'Add address'], ['an edited', 'Edit']])('%s address never lands in the next shopper\'s book', async (_name, button) => {
    for (const answer of [ok({ ...HOME, id: 'addr-2', line1: '2 Market Road' }), failed]) {
      auth.user = { id: 'u1', email: 'asha@example.test' };
      const insert = slow();
      tables.addresses = (f) => (f.insert ? insert.promise : f.update ? ok([{ id: f.id }]) : ok([HOME]));
      const shop = await open(Account);
      await shop.press(button);
      const saving = shop.saveAddress(typed);
      await shop.settle();
      tables.addresses = (f) => (f.insert ? insert.promise : ok(f.customer_id === 'u2' ? [{ ...HOME, id: 'addr-9', line1: '9 Hill View' }] : [HOME]));
      ravi();
      await shop.settle();
      // The next shopper's own form is open when the old save answers.
      await shop.press('Add address');
      tables.addresses = () => failed;
      insert.answer(answer);
      await saving;
      expect(shop.html()).not.toContain('2 Market Road');
      expect(shop.html()).not.toContain("couldn't save");
      expect(shop.html()).toContain('New address');
      await shop.cancelAddress();
      expect(shop.html()).toContain('9 Hill View');
    }
  });

  it('a return sent for one order does not hold up or fail the next', async () => {
    let refuse!: (r: Response) => void;
    refunds = () => new Promise((resolve) => { refuse = resolve; });
    tables.orders = (f) => ok(order(f.id as string, f.id === A ? 'SO-A' : 'SO-B', { invoice: [] }));
    const shop = await open(AccountOrderDetail);
    await shop.press('Request Return');
    await shop.press('Submit Request');
    expect(shop.html()).toContain('Submitting…');
    route.params = { id: B };
    await shop.settle();
    await shop.press('Request Return');
    expect(shop.html()).not.toContain('Submitting…');
    refuse(new Response(JSON.stringify({ error: 'Refused by the test.' }), { status: 400 }));
    await shop.settle();
    expect(shop.html()).toContain('SO-B');
    expect(shop.html()).not.toContain('Refused by the test.');
  });
});

describe('an address change that worked, then a failed read of the list', () => {
  const SHOP = { ...HOME, id: 'addr-2', label: 'Shop', line1: '2 Market Road', is_default: false };
  beforeEach(() => { tables.addresses = () => ok([HOME, SHOP]); vi.stubGlobal('window', { confirm: () => true }); });

  it('a deleted address leaves the screen', async () => {
    const shop = await open(Account);
    tables.addresses = (f) => (f.update ? ok([{ id: f.id }]) : failed);
    await shop.press('Delete');
    expect(shop.html()).not.toContain('1 Test Lane');
    expect(shop.html()).toContain('2 Market Road');
  });

  it('the new default is shown first', async () => {
    const shop = await open(Account);
    tables.addresses = (f) => (f.update ? ok([{ id: f.id }]) : failed);
    await shop.press('Set default');
    expect(shop.html().indexOf('2 Market Road')).toBeLessThan(shop.html().indexOf('1 Test Lane'));
  });

  it('a delete that failed leaves the address on screen', async () => {
    const shop = await open(Account);
    tables.addresses = () => failed;
    await shop.press('Delete');
    expect(shop.html()).toContain('1 Test Lane');
  });
});

describe('an address change that did not work says so on that card (SA-08)', () => {
  const SHOP = { ...HOME, id: 'addr-2', label: 'Shop', line1: '2 Market Road', is_default: false };
  const NEW = { ...HOME, id: 'addr-3', line1: '3 Lake View' };
  const REMOVE = "We couldn't remove this address. Please try again.";
  const DEFAULT = "We couldn't change your default address. Please try again.";
  /** The alert of each card, by the card's first line. */
  const alerts = (html: string) => Object.fromEntries(['1 Test Lane', '2 Market Road', '3 Lake View'].flatMap((line) => {
    const card = html.split('<li ').find((li) => li.includes(line));
    return card ? [[line, card.match(/role="alert"[^>]*>([^<]*)</)?.[1] ?? null]] : [];
  }));
  type Update = { is_default?: boolean; deleted_at?: string };
  /** The list, and updates that work except those `fails` picks. */
  const book = (rows: unknown[], fails: (u: Update) => boolean) => {
    tables.addresses = (f) => (f.insert ? ok(NEW) : f.update ? (fails(f.update as Update) ? failed : ok([{ id: f.id }])) : ok(rows));
  };
  beforeEach(() => { vi.stubGlobal('window', { confirm: () => true }); });

  it('a delete', async () => {
    book([HOME, SHOP], () => true);
    const shop = await open(Account);
    await shop.press('Delete', 1);
    expect(alerts(shop.html())).toEqual({ '1 Test Lane': null, '2 Market Road': REMOVE });
  });

  it('a new default, at step one', async () => {
    book([HOME, SHOP], (u) => u.is_default === true);
    const shop = await open(Account);
    await shop.press('Set default');
    expect(alerts(shop.html())).toEqual({ '1 Test Lane': null, '2 Market Road': DEFAULT });
  });

  it('a new default, at step two: both are defaults, so "Set default" is still there to try again', async () => {
    book([HOME, SHOP], (u) => u.is_default === false);
    const shop = await open(Account);
    book([{ ...SHOP, is_default: true }, HOME], (u) => u.is_default === false);
    await shop.press('Set default');
    expect(alerts(shop.html())).toEqual({ '1 Test Lane': null, '2 Market Road': DEFAULT });
    book([{ ...SHOP, is_default: true }, { ...HOME, is_default: false }], () => false);
    await shop.press('Set default');
    expect(alerts(shop.html())).toEqual({ '1 Test Lane': null, '2 Market Road': null });
    expect(shop.html().match(/> Set default</g)).toHaveLength(1);
  });

  it('an edit that could not hide the old row: the new one is saved, the old card says so', async () => {
    book([HOME], (u) => 'deleted_at' in u);
    const shop = await open(Account);
    await shop.press('Edit');
    book([NEW, { ...HOME, is_default: false }], (u) => 'deleted_at' in u);
    await shop.saveAddress({ ...ADDRESS, line1: '3 Lake View', is_default: true });
    expect(alerts(shop.html())).toEqual({ '1 Test Lane': REMOVE, '3 Lake View': null });
  });
});

describe('the block', () => {
  it('is an alert with a Retry button at least 44px tall', () => {
    const html = renderToStaticMarkup(createElement(LoadFailed, { onRetry: () => {} }));
    expect(html).toContain('role="alert"');
    expect(html).toMatch(/<button type="button" class="[^"]*\bmin-h-11\b[^"]*">Retry<\/button>/);
  });
});
