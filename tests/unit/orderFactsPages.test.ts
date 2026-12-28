import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SA-09 · the order page and /track say what the order's own rows say.
 *
 * No DOM: the same small hook runtime as keepLoadedAccountData.test.ts. The
 * fake database and payment route answer when a test says so.
 */

type Slot = { value?: unknown; deps?: unknown[]; stop?: unknown };
const rt = vi.hoisted(() => ({ on: false, slots: [] as Slot[], at: 0, due: [] as (() => void)[] }));
const route = vi.hoisted(() => ({ params: {} as Record<string, string> }));
const auth = vi.hoisted(() => ({ user: null as { id: string } | null }));
const db = vi.hoisted(() => ({ read: (() => null) as (table: string, filters: Record<string, unknown>) => unknown, reads: [] as string[], selects: [] as string[] }));

vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  const next = (make: () => Slot) => (rt.slots[rt.at++] ??= make());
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
      if (s.deps && deps && !deps.some((v, i) => !Object.is(v, s.deps![i]))) return undefined;
      s.deps = deps;
      rt.due.push(() => {
        if (typeof s.stop === 'function') s.stop();
        s.stop = fn();
      });
      return undefined;
    },
  };
});

const navigate = vi.hoisted(() => () => {});
vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => navigate,
  useParams: () => route.params,
}));
vi.mock('../../src/context/AuthContext', () => ({
  AuthPending: () => null,
  useAuth: () => ({ user: auth.user, profile: null, loading: false, signingOut: false }),
}));
vi.mock('../../src/lib/storeConfig', async (original) => ({
  ...(await original<typeof import('../../src/lib/storeConfig')>()),
  useStoreConfig: () => ({ returnWindowDays: 7 }),
}));
vi.mock('../../src/lib/supabase', () => ({
  API_URL: '',
  isSupabaseConfigured: true,
  supabase: {
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const run = () => { db.reads.push(table); return Promise.resolve(db.read(table, filters)); };
      const b: Record<string, unknown> = {
        select: (columns: string) => { db.selects.push(columns); return b; },
        maybeSingle: run,
        then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => run().then(ok, no),
      };
      for (const m of ['eq', 'in']) b[m] = (col: string, v: unknown) => { filters[col] = v; return b; };
      for (const m of ['order', 'limit', 'is']) b[m] = () => b;
      return b;
    },
    auth: { getSession: async () => ({ data: { session: { access_token: 'made-up' } } }) },
  },
}));

const { AccountOrderDetail } = await import('../../src/pages/AccountOrderDetail');
const { Account } = await import('../../src/pages/Account');
const { Track } = await import('../../src/pages/Track');
const { PaymentResult } = await import('../../src/components/PaymentResult');
const { LoadFailed } = await import('../../src/components/LoadFailed');
const { TRACK_NOT_FOUND, TRACK_SIGN_IN } = await import('../../src/content/accountCopy');

const PAYMENT_FAILED = "Payment details couldn't load. Please refresh the page.";
const MANUAL_NOTE = 'We update this page as your order moves.';
const REAL_TIME = 'Track your shipment in real time.';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const ADDRESS = { name: 'Asha Rao', line1: '1 Test Lane', line2: null, city: 'Test City', state: 'Test State', pincode: '500001' };
const ITEM = { qty: 2, unit_price_paise: 52500, sku_code: 'C36-1', variant: { size_label: '500 g', product: { name: 'Cocoa powder', brand: 'Test Brand' } } };

const order = (extra: Record<string, unknown> = {}) => ({
  id: A, order_number: 'SO-1', status: 'shipped', payment_method: 'prepaid', channel: 'M', ship_method: 'courier', placed_at: '2026-12-08T06:00:00Z',
  cancel_reason: null, subtotal_paise: 105000, shipping_paise: 0, total_paise: 105000, items: [ITEM], shipping: ADDRESS, shipment: [], invoice: [], bill: null, ...extra,
});
const shipment = (awb: string, extra: Record<string, unknown> = {}) => ({ awb, courier: 'Test Courier', status: 'in_transit', shiprocket_shipment_id: null, ...extra });
const ok = (data: unknown) => ({ data, error: null });
const failed = { data: null, error: { message: 'made-up failure' } };
const cash = { gateway: 'offline', method: 'cash', status: 'captured' };

let tables: Record<string, (filters: Record<string, unknown>) => unknown>;
/** What GET /api/account/invoice-payment answers, and the orders it was asked for. */
let payments: (orderId: string) => unknown;
let asked: string[];
const rows = (list: unknown[]) => new Response(JSON.stringify({ payments: list }));
const down = () => new Response('{}', { status: 503 });

const props = (el: ReactElement) => el.props as Record<string, unknown> & { children?: unknown };
function elements(node: unknown, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) node.forEach((n) => elements(n, out));
  else if (isValidElement(node)) { out.push(node); elements(props(node).children, out); }
  return out;
}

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
    /** Press the first Retry on the page. */
    async retry() {
      (props(elements(tree).find((el) => el.type === LoadFailed)!).onRetry as () => void)();
      await settle();
    },
  };
}
const orderPage = async (extra: Record<string, unknown> = {}) => {
  tables.orders = () => ok(order(extra));
  return (await open(AccountOrderDetail)).html();
};
/** The text of the Payment block. */
const paymentLine = (html: string) => /Payment<\/h2><div[^>]*><p[^>]*>([^<]*)<\/p>/.exec(html)?.[1];

function slow<T>() {
  let answer!: (v: T) => void;
  const promise = new Promise<T>((resolve) => { answer = resolve; });
  return { promise, answer };
}

beforeEach(() => {
  route.params = { id: A };
  auth.user = { id: 'u1' };
  Object.assign(db, { reads: [], selects: [] });
  tables = { orders: () => ok(order()), order_events: () => ok([]), shipments: () => ok(null), credit_notes: () => ok([]) };
  db.read = (table, filters) => tables[table](filters);
  asked = [];
  payments = () => rows([cash]);
  vi.stubGlobal('fetch', async (url: string) => {
    const at = new URL(url, 'http://localhost');
    if (at.pathname !== '/api/account/invoice-payment') return down();
    asked.push(at.searchParams.get('orderId') ?? '');
    return payments(asked.at(-1)!);
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('payment line', () => {
  const owed = { gateway: 'offline', method: 'credit', status: 'pending' };
  it.each([
    ['prepaid', [cash], 'Paid by cash'],
    ['prepaid', [{ ...cash, method: 'upi' }], 'Paid by UPI'],
    ['prepaid', [{ ...cash, method: 'bank_transfer' }], 'Paid by bank transfer'],
    ['credit', [owed], 'Credit · Unpaid'],
    ['credit', [{ ...owed, status: 'cancelled' }, { ...cash, method: 'upi' }], 'Credit · Paid by UPI'],
    // Refunded in full after it was paid.
    ['credit', [{ ...cash, method: 'upi', status: 'refunded' }], 'Credit · Paid by UPI'],
    ['prepaid', [{ ...cash, status: 'refunded' }], 'Paid by cash'],
  ])('a manual %s order with %j reads "%s"', async (payment_method, list, line) => {
    payments = () => rows(list);
    for (const channel of ['M', 'B', null]) {
      expect(paymentLine(await orderPage({ payment_method, channel }))).toBe(line);
    }
    expect(asked).toEqual([A, A, A]);
  });

  it.each([
    ['is refused', down],
    ['throws', () => { throw new Error('made-up'); }],
    ['is empty', () => rows([])],
  ])('a manual order whose read %s says so, with the rest of the page there', async (_name, answer) => {
    payments = answer;
    for (const payment_method of ['prepaid', 'credit', 'cod']) {
      const html = await orderPage({ payment_method });
      expect(paymentLine(html)).toBe(PAYMENT_FAILED);
      expect(html).toContain('On its way.');
      expect(html).toContain('Cocoa powder');
      expect(html).toContain('1 Test Lane');
    }
  });

  it.each([['prepaid', 'Online · Razorpay'], ['cod', 'Cash on Delivery']])('a web %s order reads "%s" and asks for nothing', async (payment_method, line) => {
    expect(paymentLine(await orderPage({ payment_method, channel: 'W', ship_method: null }))).toBe(line);
    expect(asked).toEqual([]);
  });

  it('says Loading… until the rows answer, and the rest of the page does not wait', async () => {
    const answer = slow<Response>();
    payments = () => answer.promise;
    const shop = await open(AccountOrderDetail);
    expect(shop.html()).toContain('Cocoa powder');
    expect(paymentLine(shop.html())).toBe('Loading…');
    answer.answer(rows([cash]));
    await shop.settle();
    expect(paymentLine(shop.html())).toBe('Paid by cash');
  });

  it("another order's or shopper's late answer never lands on this one", async () => {
    for (const change of [() => { route.params = { id: B }; }, () => { auth.user = { id: 'u2' }; }]) {
      route.params = { id: A };
      auth.user = { id: 'u1' };
      tables.orders = (f) => ok(order({ id: f.id }));
      const first = slow<Response>();
      const second = slow<Response>();
      payments = () => first.promise;
      const shop = await open(AccountOrderDetail);
      payments = () => second.promise;
      change();
      await shop.settle();
      first.answer(rows([cash]));
      await shop.settle();
      expect(paymentLine(shop.html())).toBe('Loading…');
      second.answer(rows([{ ...cash, method: 'upi' }]));
      await shop.settle();
      expect(paymentLine(shop.html())).toBe('Paid by UPI');
    }
  });

  it('a loaded line is cleared when the order changes', async () => {
    tables.orders = (f) => ok(order({ id: f.id }));
    const shop = await open(AccountOrderDetail);
    expect(paymentLine(shop.html())).toBe('Paid by cash');
    payments = down;
    route.params = { id: B };
    await shop.settle();
    expect(paymentLine(shop.html())).toBe(PAYMENT_FAILED);
  });

  // A cancelled order whose refund read failed has a Retry, which reads everything again.
  const cancelled = { status: 'cancelled' };

  it.each([['refused', down], ['empty', () => rows([])]])('a loaded line stays when the next read is %s', async (_name, answer) => {
    tables.orders = () => ok(order(cancelled));
    const shop = await open(AccountOrderDetail);
    payments = answer;
    await shop.retry();
    expect(asked).toHaveLength(2);
    expect(paymentLine(shop.html())).toBe('Paid by cash');
    tables.orders = () => failed;
    await shop.retry();
    expect(paymentLine(shop.html())).toBe('Paid by cash');
  });

  it('a line that failed loads on Retry', async () => {
    tables.orders = () => ok(order(cancelled));
    payments = down;
    const shop = await open(AccountOrderDetail);
    expect(paymentLine(shop.html())).toBe(PAYMENT_FAILED);
    const answer = slow<Response>();
    payments = () => answer.promise;
    await shop.retry();
    expect(paymentLine(shop.html())).toBe('Loading…');
    answer.answer(rows([cash]));
    await shop.settle();
    expect(paymentLine(shop.html())).toBe('Paid by cash');
  });

  it('never stays on Loading… when Retry stops a slow read and the order read then fails', async () => {
    tables.orders = () => ok(order(cancelled));
    payments = () => new Promise(() => {});
    const shop = await open(AccountOrderDetail);
    tables.orders = () => failed;
    await shop.retry();
    expect(shop.html()).toContain('SO-1');
    expect(paymentLine(shop.html())).toBe(PAYMENT_FAILED);
  });
});

describe('cancel reason', () => {
  const CODE = [{ order_id: A, reason_code: 'ADM_OUT_OF_STOCK' }];
  const row = { status: 'cancelled', cancel_reason: 'Stock unavailable' };
  const events = (answer: () => unknown) => { tables.order_events = (f) => (f.type === 'cancel_reason' ? answer() : ok([])); };

  // The refund read fails throughout, so the page has a Retry.
  it.each([
    ['order page', AccountOrderDetail, () => ok(order(row))],
    ['orders list', Account, () => ok([order(row)])],
  ])('%s: a reason on screen stays when its code cannot be read again, and only then', async (_name, page, read) => {
    tables.orders = read;
    tables.addresses = () => ok([]);
    events(() => ok(CODE));
    const shop = await open(page);
    expect(shop.html()).toContain('Cancelled by us');
    for (const broken of [() => failed, () => { throw new Error('made-up'); }]) {
      events(broken);
      await shop.retry();
      expect(shop.html()).toContain('Cancelled by us');
    }
    // Read, and no code there: the label alone does not say who cancelled.
    events(() => ok([]));
    await shop.retry();
    expect(shop.html()).toContain('SO-1');
    expect(shop.html()).not.toContain('Cancelled by us');
    // Never read: nothing to keep.
    events(() => failed);
    expect((await open(page)).html()).not.toContain('Cancelled by us');
  });

  it('the checkout result screen drops a label it does not know and keeps the refund line', () => {
    const screen = (cancelReason: string) => renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(PaymentResult, { phase: 'cancelled', orderNumber: 'SO-1', totalPaise: 105000, cancelReason })));
    const unknown = screen('Stock unavailable');
    expect(unknown).toContain('This order was cancelled.');
    expect(unknown).toContain('Order cancelled. COCO36 will review your refund of ₹1,050.');
    expect(unknown).not.toMatch(/Cancelled by us|Cancelled at your request|Stock unavailable/);
    expect(screen('Payment not completed in time; stock released')).toContain('Payment not completed in time');
  });
});

describe('courier card', () => {
  it('asks for the columns it needs', async () => {
    await orderPage();
    for (const column of ['channel', 'ship_method', 'sku_code', 'shiprocket_shipment_id']) expect(db.selects[0]).toContain(column);
  });

  it.each(['PICK-SO-1', 'hand-SO-1', 'Test-1'])('%s has no card', async (awb) => {
    const html = await orderPage({ shipment: [shipment(awb)] });
    expect(html).not.toContain(awb);
    expect(html).not.toContain('Track shipment');
  });

  it('an AWB typed in by hand has the note, not "real time"', async () => {
    const html = await orderPage({ shipment: [shipment('AWB1')] });
    expect(html).toContain('AWB AWB1');
    expect(html).toContain('href="/track/AWB1"');
    expect(html).toContain(MANUAL_NOTE);
    expect(html).not.toContain(REAL_TIME);
  });

  it('a booked shipment reads as before', async () => {
    const html = await orderPage({ shipment: [shipment('AWB1', { shiprocket_shipment_id: 42 })] });
    expect(html).toContain('Test Courier · AWB AWB1');
    expect(html).toContain('href="/track/AWB1"');
    expect(html).toContain(REAL_TIME);
    expect(html).not.toContain(MANUAL_NOTE);
  });

  it('after a re-ship shows the live AWB, whichever row comes first', async () => {
    const old = shipment('OLD-AWB', { status: 'cancelled' });
    const live = shipment('LIVE-AWB');
    for (const rowsIn of [[old, live], [live, old]]) {
      const html = await orderPage({ shipment: rowsIn });
      expect(html).toContain('LIVE-AWB');
      expect(html).not.toContain('OLD-AWB');
    }
    expect(await orderPage({ shipment: [old] })).not.toContain('Track shipment');
  });
});

describe('pickup and hand delivery', () => {
  it('a collected order says so and has no delivery address', async () => {
    const html = await orderPage({ ship_method: 'pickup', shipment: [shipment('PICK-SO-1')] });
    expect(html).toContain('Collected.');
    expect(html).not.toContain('Delivering to');
    expect(html).not.toContain('1 Test Lane');
    expect(await orderPage({ ship_method: 'pickup', status: 'packed' })).not.toContain('Delivering to');
  });
  it.each(['hand', 'courier', null])('ship method %s keeps "On its way." and the address', async (ship_method) => {
    const html = await orderPage({ ship_method });
    expect(html).toContain('On its way.');
    expect(html).toContain('Delivering to');
    expect(html).toContain('1 Test Lane');
  });
});

describe('items', () => {
  /** [name, line under it] of the only item. */
  const item = async (extra: Record<string, unknown>) => {
    const html = await orderPage({ items: [{ ...ITEM, ...extra }] });
    return /Items<\/h2>.*?<p[^>]*>([^<]*)<\/p><p[^>]*>([^<]*)<\/p>/.exec(html)?.slice(1);
  };
  it('in the shop reads as before', async () => {
    expect(await item({})).toEqual(['Cocoa powder', 'Test Brand · 500 g · qty 2']);
  });
  it.each([['no product', { size_label: '500 g', product: null }], ['no pack', null]])('%s: the SKU as sold and the quantity', async (_name, variant) => {
    expect(await item({ variant })).toEqual(['Item no longer in the shop', 'SKU C36-1 · qty 2']);
    expect(await item({ variant, sku_code: null })).toEqual(['Item no longer in the shop', 'qty 2']);
    expect(await item({ variant, sku_code: '' })).toEqual(['Item no longer in the shop', 'qty 2']);
  });
});

describe('/track', () => {
  const track = async (awb: string, row: unknown) => {
    route.params = { awb };
    tables.shipments = () => ok(row);
    return (await open(Track)).html();
  };
  const reached = (html: string) => html.split('bg-brand-leaf text-white').length - 1;

  it.each(['PICK-SO-1', 'hand-so-1', 'TEST-1'])('%s is not found, also for its own customer', async (awb) => {
    const html = await track(awb, { ...shipment(awb), order: { status: 'shipped' } });
    expect(html).toContain(TRACK_NOT_FOUND);
    expect(html).not.toContain('In Transit');
    auth.user = null;
    expect(await track(awb, null)).toContain(TRACK_SIGN_IN);
  });

  it('a failed delivery has one status line above the steps, and no current step', async () => {
    const html = await track('AWB1', { ...shipment('AWB1', { status: 'ndr', shiprocket_shipment_id: 42 }), order: { status: 'shipped' } });
    expect(html).toMatch(/<p[^>]*role="status"[^>]*>The courier could not deliver your parcel yet\.<\/p>.*<ol/);
    expect(html.split('role="status"')).toHaveLength(2);
    expect(html).not.toContain('Current Status');
    expect(html).not.toContain('ndr');
    expect(reached(html)).toBe(3);
  });

  it('a parcel that came back undelivered is not Delivered', async () => {
    const html = await track('AWB1', { ...shipment('AWB1', { status: 'rto_delivered', shiprocket_shipment_id: 42 }), order: { status: 'returned' } });
    expect(html).toContain('This parcel came back to us.');
    expect(html).not.toContain('This order was returned.');
    expect(html).not.toContain('Current Status');
    expect(reached(html)).toBe(2);
  });

  it('a shipment on its way and a returned order read as before', async () => {
    const moving = await track('AWB1', { ...shipment('AWB1'), order: { status: 'shipped' } });
    expect(moving).toContain('Current Status');
    expect(moving).not.toContain('role="status"');
    const returned = await track('AWB1', { ...shipment('AWB1'), order: { status: 'returned' } });
    expect(returned).toContain('This order was returned.');
    expect(reached(returned)).toBe(4);
  });
});
