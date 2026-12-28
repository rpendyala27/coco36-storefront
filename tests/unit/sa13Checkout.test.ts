import { isValidElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SA-13 · checkout on a bad connection, on the real page.
 *
 * What matters most: a lost answer never leads to a second cash order, and an
 * order that may exist is never reported as not placed. The suite has no DOM:
 * the page's hooks are run by hand, as in sf09CheckoutFields.test.ts. The
 * clock is fake, and every request is answered by the test.
 */

type Effect = { fn: () => unknown; deps?: unknown[]; ran?: unknown[]; pending: boolean; stop?: unknown };
const hooks = vi.hoisted(() => ({ on: false, at: 0, slots: [] as unknown[] }));

vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  const slot = <T,>(make: () => T): { k: number; v: T } => {
    const k = hooks.at++;
    if (!(k in hooks.slots)) hooks.slots[k] = make();
    return { k, v: hooks.slots[k] as T };
  };
  return {
    ...real,
    useState: (init: unknown) => {
      if (!hooks.on) return real.useState(init);
      const { k, v } = slot(() => (typeof init === 'function' ? (init as () => unknown)() : init));
      const { slots } = hooks;
      return [v, (next: unknown) => { slots[k] = typeof next === 'function' ? (next as (p: unknown) => unknown)(slots[k]) : next; }];
    },
    useRef: (init: unknown) => (hooks.on ? slot(() => ({ current: init })).v : real.useRef(init)),
    useMemo: (fn: () => unknown, deps: unknown[]) => (hooks.on ? fn() : real.useMemo(fn, deps)),
    useEffect: (fn: () => void, deps?: unknown[]) => {
      if (!hooks.on) return real.useEffect(fn, deps);
      const e = slot<Effect>(() => ({ fn, pending: false })).v;
      e.fn = fn;
      e.deps = deps;
      e.pending = !deps || !e.ran || deps.some((d, i) => !Object.is(d, e.ran![i]));
      return undefined;
    },
  };
});
vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => () => {},
  useLocation: () => ({ key: world.visit }),
}));

const VARIANT = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
const row = (id: string, pincode: string, is_default = false) => ({ id, label: id, name: 'Asha Rao', line1: '1 Test Lane', line2: null, city: 'Test City', state: 'Telangana', pincode, gstin: null, is_default, created_at: '2026-12-01T06:00:00Z' });

/** Everything around the page that a test can change. */
const world = vi.hoisted(() => ({
  items: [] as Record<string, unknown>[],
  stock: null as { available: Record<string, number>; maxShown: number } | null,
  cleared: 0,
  profile: null as Record<string, unknown> | null,
  addresses: [] as unknown[],
  auth: null as unknown as () => Promise<Record<string, string> | null>,
  codEnabled: true,
  storage: new Map<string, string>(),
  keys: 0,
  /** The shopper's own order, as the database would answer. */
  order: null as unknown as () => Promise<{ data: unknown; error: unknown }>,
  lookups: [] as Record<string, unknown>[],
  delivery: null as unknown as (pin: string) => Promise<unknown>,
  problems: [] as unknown[],
  config: null as unknown as () => Promise<unknown>,
  visit: 'visit-1',
  purchases: [] as { lines: { unitPricePaise: number }[] }[],
  /** What the page hands usePrepaidCheckout: called with a paid order and its lines. */
  paid: null as unknown as (order: unknown, lines: unknown[]) => void,
}));

vi.mock('../../src/context/CartContext', () => ({
  useCart: () => ({
    items: world.items, clear: () => { world.cleared++; world.items = []; },
    changeItems: (f: (i: unknown[]) => Record<string, unknown>[]) => { world.items = f(world.items); },
    subtotal: 179_800, stock: world.stock, setMaxQty: () => {}, refreshStock: () => {}, removedLines: [], dismissRemovedLines: () => {},
  }),
}));
vi.mock('../../src/context/AuthContext', () => ({
  AuthPending: () => null,
  useAuth: () => ({ user: { id: 'u1', email: 'asha@example.test' }, profile: world.profile, loading: false }),
}));
vi.mock('../../src/lib/supabase', () => ({
  API_URL: 'https://admin.example.test', RAZORPAY_KEY_ID: 'rzp_test_x', isSupabaseConfigured: true,
  supabase: {
    from: (table: string) => {
      const asked: Record<string, unknown> = { table };
      const q = {
        select: () => q,
        eq: (column: string, value: unknown) => { asked[column] = value; return q; },
        maybeSingle: () => { world.lookups.push(asked); return world.order(); },
      };
      return q;
    },
  },
}));
vi.mock('../../src/lib/apiAuth', () => ({ authHeader: () => world.auth() }));
vi.mock('../../src/lib/storeConfig', async (original) => {
  const real = await original<typeof import('../../src/lib/storeConfig')>();
  const cfg = () => ({ ...real.DEFAULT_CONFIG, codEnabled: world.codEnabled, orderingOpen: true });
  return { ...real, useStoreConfig: cfg, refreshStoreConfig: () => world.config?.() ?? Promise.resolve(cfg()) };
});
vi.mock('../../src/lib/livePrices', () => ({ readLiveVariants: async () => null }));
vi.mock('../../src/lib/addresses', async (original) => ({
  ...(await original<typeof import('../../src/lib/addresses')>()),
  listAddresses: async () => world.addresses,
}));
vi.mock('../../src/lib/delivery', async (original) => ({
  ...(await original<typeof import('../../src/lib/delivery')>()),
  checkDelivery: (pin: string) => world.delivery(pin),
  rememberPincode: () => {},
}));
vi.mock('../../src/lib/checkout', async (original) => ({
  ...(await original<typeof import('../../src/lib/checkout')>()),
  newIdempotencyKey: () => `chk_test_${++world.keys}`,
}));
vi.mock('../../src/lib/analytics', () => ({ trackBeginCheckout: () => {}, trackPurchase: (p: never) => { world.purchases.push(p); } }));
vi.mock('../../src/lib/sentry', () => ({ reportCheckoutProblem: (...p: unknown[]) => { world.problems.push(p); } }));
vi.mock('../../src/lib/userStorage', async (original) => ({
  ...(await original<typeof import('../../src/lib/userStorage')>()),
  browserStores: () => ({
    session: null,
    local: { getItem: (k: string) => world.storage.get(k) ?? null, setItem: (k: string, v: string) => { world.storage.set(k, v); }, removeItem: (k: string) => { world.storage.delete(k); } },
  }),
}));
const here = vi.hoisted(() => ({ current: new AbortController() }));
vi.mock('../../src/pages/usePrepaidCheckout', () => ({
  usePrepaidCheckout: (args: { onConfirmed: typeof world.paid }) => { world.paid = args.onConfirmed; return ({ result: null, here, load: () => [], save: () => {}, forget: () => {}, settle: () => {}, confirming: () => {} }); },
}));

const { Checkout } = await import('../../src/pages/Checkout');

const UNANSWERED = "We didn't get an answer, so your order may already be placed. Tap Place order again without changing anything: it won't be ordered twice.";
const NOT_SENT = "We couldn't place your order. Nothing was sent. Check your connection and try again.";
const NOT_STARTED = "We couldn't start the payment. Nothing was charged. Please try again.";
const SIGN_IN = 'Your session has expired. Please sign in again to place the order.';
const NO_PAYMENT_PAGE = "We couldn't load the payment page. Nothing was charged. Check your connection and try again.";

type Props = Record<string, unknown> & { children?: unknown };
const props = (el: ReactElement) => el.props as Props;
function elements(node: unknown, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) node.forEach((n) => elements(n, out));
  else if (isValidElement(node)) { out.push(node); elements(props(node).children, out); }
  return out;
}
function text(node: unknown): string {
  if (Array.isArray(node)) return node.map(text).join('');
  if (isValidElement(node)) return text(props(node).children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
function render(): ReactElement | null {
  hooks.on = true;
  hooks.at = 0;
  try { return (Checkout as () => ReactElement | null)(); } finally { hooks.on = false; }
}
/** Render, run the effects whose inputs changed, until the page is still. */
async function settle(): Promise<ReactElement | null> {
  for (let pass = 0; pass < 8; pass++) {
    render();
    const due = (hooks.slots as Effect[]).filter((s) => s && typeof s === 'object' && 'pending' in s && s.pending);
    if (!due.length) break;
    for (const e of due) { e.pending = false; if (typeof e.stop === 'function') e.stop(); e.ran = e.deps ?? []; e.stop = e.fn(); }
    await wait();
  }
  return render();
}
const payButton = () => {
  const b = elements(render()).find((e) => e.type === 'button' && props(e)['aria-disabled'] !== undefined);
  if (!b) throw new Error('no pay button');
  return b;
};
const busy = () => props(payButton())['aria-disabled'] === true;
/** Press the button without waiting for what it starts. */
const press = () => { void (props(payButton()).onClick as () => Promise<void>)(); };
const tap = async (ms = 0) => { press(); await wait(ms); await settle(); };
const alertBox = () => elements(render()).find((e) => props(e).role === 'alert');
const alertText = () => text(alertBox());
const choose = async (pay: 'cod' | 'prepaid') => {
  (props(elements(render()).find((e) => props(e).testId === `payment-${pay}`)!).onSelect as () => void)();
  await settle();
};
/** The confirmed screen, or undefined while another screen shows. */
const confirmed = () => {
  const tree = render();
  return tree && props(tree).phase ? { phase: props(tree).phase, orderNumber: props(tree).orderNumber, totalPaise: props(tree).totalPaise } : undefined;
};

const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const page = (status: number) => async () => new Response('<html>Bad gateway</html>', { status, headers: { 'content-type': 'text/html' } });
const never = () => new Promise<never>(() => {});
const lost = async () => { throw new TypeError('Failed to fetch'); };
const PLACED = { orderId: 'o-1', orderNumber: 'C36-1001', amount: 184_700, payment_method: 'cod' };
const found = (over = {}) => async () => ({ data: { id: 'o-1', order_number: 'C36-1001', total_paise: 184_700, status: 'placed', ...over }, error: null });

/** One answer per POST, in order. The last one stays. */
let answers: Record<string, (() => Promise<Response>)[]>;
let sent: { path: string; body: string }[];
const posted = (path: string) => sent.filter((r) => r.path === path).map((r) => r.body);
const orders = () => posted('/api/orders/create');
const orderKeys = () => orders().map((b) => JSON.parse(b).idempotencyKey);
const ready = async (pay: 'cod' | 'prepaid' = 'cod') => { await settle(); await choose(pay); };
/** The tab is closed and opened again: state goes, storage stays. */
const reload = async () => { Object.assign(hooks, { at: 0, slots: [] }); await settle(); };

let opened: number;
beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(hooks, { on: false, at: 0, slots: [] });
  here.current = new AbortController();
  Object.assign(world, {
    items: [{ productId: 'p1', sizeId: VARIANT, quantity: 2, name: 'Vanilla Beans', sizeLabel: '5 beans', unitPriceInPaise: 89_900, image: 'https://img.example.test/v.jpg', sku: 'VAN-5' }],
    stock: null, cleared: 0, profile: { id: 'u1', name: 'Asha Rao', phone: '9848022338' }, addresses: [row('addr-1', '500001', true)],
    auth: async () => ({ Authorization: 'Bearer test-token' }), codEnabled: true, storage: new Map(), keys: 0,
    order: async () => ({ data: null, error: null }), lookups: [], delivery: async () => ({ deliverable: true, codAllowed: true }), problems: [], config: null, visit: 'visit-1', purchases: [],
  });
  answers = {};
  sent = [];
  opened = 0;
  vi.stubGlobal('window', { Razorpay: class { on() {} open() { opened++; } close() {} } });
  vi.stubGlobal('fetch', async (input: unknown, init?: { body?: string }) => {
    const path = String(input).replace('https://admin.example.test', '');
    if (path === '/api/public/config') return json(200, { codEnabled: world.codEnabled })();
    sent.push({ path, body: init?.body ?? '' });
    const list = answers[path] ?? [json(400, { error: 'Refused by the test.' })];
    return (list.length > 1 ? list.shift()! : list[0])();
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('a cash order without an answer', () => {
  it('no answer, a JSON 503, an HTML 502, then an answer: one key, one body, one confirmed screen', async () => {
    answers['/api/orders/create'] = [never, json(503, { error: 'Something internal' }), page(502), json(200, PLACED)];
    await ready();
    press();
    await wait(14_900);
    expect(busy()).toBe(true);
    await wait(200);
    await settle();
    expect(alertText()).toBe(UNANSWERED);
    expect(busy()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);

    await tap();
    expect(alertText()).toBe("We couldn't place your order. Please try again.");
    await tap();
    expect(alertText()).toBe(UNANSWERED);
    expect(confirmed()).toBeUndefined();
    await tap();
    expect(confirmed()).toEqual({ phase: 'confirmed', orderNumber: 'C36-1001', totalPaise: 184_700 });
    expect(orders()).toHaveLength(4);
    expect(new Set(orders()).size).toBe(1);
    await wait(300);
    expect(world.cleared).toBe(1);
    expect(world.storage.size).toBe(0);
  });

  it.each([
    ['the connection drops', lost],
    ['the answer is not JSON', page(200)],
    ['the answer says yes but names no order', json(200, {})],
    ['a database call failed in a way the API does not know', json(500, { error: 'x', code: 'order_failed' })],
  ])('%s: the order may exist, and the key stays', async (_what, answer) => {
    answers['/api/orders/create'] = [answer, json(200, PLACED)];
    await ready();
    await tap();
    expect(alertText()).toBe(UNANSWERED);
    await tap();
    expect(new Set(orderKeys()).size).toBe(1);
    expect(confirmed()?.orderNumber).toBe('C36-1001');
  });

  it.each([[401, SIGN_IN], [429, 'Too many tries. Please wait a few minutes and try again.']])('a %i keeps the key', async (status, words) => {
    answers['/api/orders/create'] = [json(status, { error: 'internal' }), json(200, PLACED)];
    await ready();
    await tap();
    expect(alertText()).toBe(words);
    await tap();
    expect(new Set(orderKeys()).size).toBe(1);
  });

  it('a 409 takes a new key', async () => {
    answers['/api/orders/create'] = [json(409, { error: 'Only 1 left.', code: 'insufficient_stock' }), json(200, PLACED)];
    await ready();
    await tap();
    expect(alertText()).toBe('Only 1 left.');
    await tap();
    expect(new Set(orderKeys()).size).toBe(2);
  });
});

describe('the order was placed after all', () => {
  const loseTheAnswer = async () => {
    answers['/api/orders/create'] = [never];
    await ready();
    await tap(15_000);
    expect(alertText()).toBe(UNANSWERED);
    world.order = found();
  };
  const showsIt = () => {
    expect(confirmed()).toEqual({ phase: 'confirmed', orderNumber: 'C36-1001', totalPaise: 184_700 });
    expect(orders()).toHaveLength(1);
    expect(posted('/api/checkout/start')).toEqual([]);
    expect(opened).toBe(0);
    expect(world.lookups).toEqual([{ table: 'orders', idempotency_key: orderKeys()[0], customer_id: 'u1' }]);
    expect(world.storage.size).toBe(0);
    expect(world.items).toEqual([]);
  };

  it('the next tap shows it', async () => { await loseTheAnswer(); await tap(); showsIt(); });
  it('also after a reload', async () => { await loseTheAnswer(); await reload(); await tap(); showsIt(); });
  it('also with online payment chosen', async () => { await loseTheAnswer(); await choose('prepaid'); await tap(); showsIt(); });
  it('also after a reload with online payment chosen', async () => { await loseTheAnswer(); await reload(); await choose('prepaid'); await tap(); showsIt(); });
  it('also when it took the last of the stock', async () => { await loseTheAnswer(); world.stock = { available: { [VARIANT]: 0 }, maxShown: 10 }; await settle(); await tap(); showsIt(); });
  it('also when cash on delivery was switched off since', async () => { await loseTheAnswer(); world.codEnabled = false; await settle(); await tap(); showsIt(); });
  it('also when the phone field is empty now', async () => {
    await loseTheAnswer();
    (props(elements(render()).find((e) => props(e).label === 'Phone')!).onChange as (v: string) => void)('');
    await tap();
    showsIt();
  });

  it('what was added to the cart since stays in it', async () => {
    await loseTheAnswer();
    world.items = [{ ...world.items[0], quantity: 3 }, { ...world.items[0], sizeId: OTHER, quantity: 1 }];
    await tap();
    await wait(1_000);
    expect(world.items.map((i) => [i.sizeId, i.quantity])).toEqual([[VARIANT, 1], [OTHER, 1]]);
    expect(orders()).toHaveLength(1);
    // The drawer's Checkout button, from this same page: the form for what is left.
    world.visit = 'visit-2';
    await settle();
    expect(confirmed()).toBeUndefined();
    expect(text(render())).toContain('Place your order.');
  });

  it.each([
    ['the read fails', async () => { world.order = async () => ({ data: null, error: { message: 'x' } }); }, 0],
    ['the read never answers', async () => { world.order = never; }, 5_000],
    ['the token cannot be refreshed', async () => { world.auth = lost; }, 0],
    ['the token refresh hangs', async () => { world.auth = never; }, 5_000],
  ])('%s: the same sentence, and nothing is sent', async (_what, breakIt, ms) => {
    await loseTheAnswer();
    await breakIt();
    for (const pay of ['cod', 'prepaid'] as const) {
      await choose(pay);
      await tap(ms);
      expect(alertText()).toBe(UNANSWERED);
      expect(busy()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    }
    expect(orders()).toHaveLength(1);
    expect(posted('/api/checkout/start')).toEqual([]);
  });

  it('signed out since: it asks to sign in, never says "no order", and keeps the key', async () => {
    await loseTheAnswer();
    world.auth = async () => null;
    await tap();
    expect(alertText()).toBe(SIGN_IN);
    expect(world.lookups).toEqual([]);
    expect(world.storage.size).toBe(1);
  });

  it('cancelled since: a new order with a new key', async () => {
    await loseTheAnswer();
    world.order = found({ status: 'cancelled' });
    answers['/api/orders/create'] = [json(200, { ...PLACED, orderNumber: 'C36-1002' })];
    await tap();
    expect(confirmed()?.orderNumber).toBe('C36-1002');
    expect(new Set(orderKeys()).size).toBe(2);
  });

  const HOUR = 60 * 60_000;
  const placedAgo = (ms: number) => found({ status: 'delivered', placed_at: new Date(Date.now() - ms).toISOString() });
  it('placed more than a day ago: it is an earlier purchase, and the new order goes out with a new key', async () => {
    await loseTheAnswer();
    world.order = placedAgo(24 * HOUR + 1_000);
    answers['/api/orders/create'] = [json(200, { ...PLACED, orderNumber: 'C36-1002' })];
    await tap();
    expect(confirmed()?.orderNumber).toBe('C36-1002');
    expect(new Set(orderKeys()).size).toBe(2);
  });
  it('placed within the day: it is this order', async () => { await loseTheAnswer(); world.order = placedAgo(23 * HOUR); await tap(); showsIt(); });

  it('the shopper signed out or left during the read: nothing is sent', async () => {
    await loseTheAnswer();
    let answer!: (v: { data: unknown; error: unknown }) => void;
    world.order = () => new Promise((r) => { answer = r; });
    press();
    await wait();
    here.current.abort('account changed');
    answer({ data: null, error: null });
    await wait();
    expect(orders()).toHaveLength(1);
    expect(confirmed()).toBeUndefined();
  });

  it('a first order looks for nothing', async () => {
    answers['/api/orders/create'] = [json(200, PLACED)];
    await ready();
    await tap();
    expect(world.lookups).toEqual([]);
    expect(confirmed()?.phase).toBe('confirmed');
  });
});

describe('the sign-in token', () => {
  it.each([
    ['cod', 'cannot be refreshed', lost, 0, NOT_SENT],
    ['cod', 'hangs', never, 15_000, NOT_SENT],
    ['cod', 'is gone', async () => null, 0, SIGN_IN],
    ['prepaid', 'cannot be refreshed', lost, 0, NOT_STARTED],
    ['prepaid', 'hangs', never, 15_000, NOT_STARTED],
    ['prepaid', 'is gone', async () => null, 0, SIGN_IN],
  ] as const)('%s: it %s', async (pay, _what, auth, ms, words) => {
    await ready(pay);
    world.auth = auth;
    press();
    await wait();
    if (ms) expect(busy()).toBe(true);
    await wait(ms);
    await settle();
    expect(alertText()).toBe(words);
    expect(busy()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(sent).toEqual([]);
  });

  it('settings that never answer hold a cash order for 8 seconds, not for ever', async () => {
    answers['/api/orders/create'] = [json(200, PLACED)];
    await ready();
    world.config = never;
    press();
    await wait(7_900);
    expect(orders()).toEqual([]);
    await wait(200);
    expect(confirmed()?.phase).toBe('confirmed');
  });
});

describe('starting an online payment', () => {
  it('no answer: its sentence at 15 seconds, and the same body on the retry', async () => {
    answers['/api/checkout/start'] = [never];
    await ready('prepaid');
    press();
    await wait(14_900);
    expect(busy()).toBe(true);
    await wait(200);
    await settle();
    expect(alertText()).toBe(NOT_STARTED);
    expect(busy()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    await tap(15_000);
    expect(posted('/api/checkout/start')).toHaveLength(2);
    expect(new Set(posted('/api/checkout/start')).size).toBe(1);
    expect(world.problems).toEqual([]);
  });

  it('a window that will not open is reported, without the shopper', async () => {
    answers['/api/checkout/start'] = [json(200, { checkoutId: 'c-1', razorpayOrderId: 'order_1', amount: 184_700, holdExpiresAt: new Date(Date.now() + 30 * 60_000).toISOString() })];
    vi.stubGlobal('window', { Razorpay: class { on() {} open() { throw new Error('Asha Rao'); } } });
    await ready('prepaid');
    await tap();
    if (elements(render()).some((e) => props(e).totalPaise === 184_700 && props(e).onAgree)) {
      (props(elements(render()).find((e) => props(e).onAgree)!).onAgree as () => void)();
      await wait();
    }
    expect(alertText()).toBe(NOT_STARTED);
    expect(JSON.stringify(world.problems)).toBe('[["payment window did not open"]]');
  });
});

describe('the purchase event', () => {
  it.each([['the price the shopper agreed to', 85_000, 85_000], ["without one, the cart's", undefined, 89_900]])('%s', async (_what, agreed, sentPrice) => {
    await settle();
    world.paid({ orderNumber: 'C36-1', totalPaise: 170_000 }, [{ variantId: VARIANT, qty: 2, unitPricePaise: agreed }]);
    expect(world.purchases.map((p) => p.lines.map((l) => l.unitPricePaise))).toEqual([[sentPrice]]);
  });
});

describe("Razorpay's script", () => {
  type Tag = { src?: string; onload?: () => void; onerror?: () => void; gone?: boolean; remove: () => void };
  let tags: Tag[];
  const inPage = () => tags.filter((t) => !t.gone);
  const arrives = () => { (window as unknown as Record<string, unknown>).Razorpay = class { on() {} open() { opened++; } close() {} }; inPage()[0].onload!(); };
  beforeEach(() => {
    tags = [];
    vi.stubGlobal('window', { addEventListener() {} });
    vi.stubGlobal('document', {
      addEventListener() {},
      createElement: () => { const t: Tag = { remove: () => { t.gone = true; } }; return t; },
      body: { appendChild: (t: Tag) => { tags.push(t); } },
    });
  });
  afterEach(async () => { await wait(15_000); });

  it('blocked, then allowed: one tap says so, the next opens Razorpay', async () => {
    await ready('prepaid');
    const amount = Number(/([\d,.]+)$/.exec(text(payButton()))![1].replace(/,/g, '')) * 100;
    answers['/api/checkout/start'] = [json(200, { checkoutId: 'c-1', razorpayOrderId: 'order_1', amount, holdExpiresAt: new Date(Date.now() + 30 * 60_000).toISOString() })];
    inPage()[0].onerror!();
    await settle();
    expect(alertText()).toBe('');
    press();
    await wait();
    inPage()[0].onerror!();
    await wait();
    expect(alertText()).toBe(NO_PAYMENT_PAGE);
    expect(busy()).toBe(false);
    expect(sent).toEqual([]);
    press();
    await wait();
    expect(inPage()).toHaveLength(1);
    arrives();
    await wait();
    expect(posted('/api/checkout/start')).toHaveLength(1);
    expect(opened).toBe(1);
  });

  it('a given-up tag that fails late does not end the try after it', async () => {
    await ready('prepaid');
    const [old] = tags;
    await wait(15_000);
    press();
    await wait();
    old.onerror?.();
    await reload();
    expect(tags).toHaveLength(2);
    expect(inPage()).toHaveLength(1);
  });

  it('slow: one tag, "Processing…", and its sentence after 15 seconds', async () => {
    await ready('prepaid');
    press();
    await wait(10_000);
    expect(tags).toHaveLength(1);
    expect(text(payButton())).toContain('Processing…');
    await wait(5_000);
    expect(alertText()).toBe(NO_PAYMENT_PAGE);
    expect(inPage()).toEqual([]);
    expect(busy()).toBe(false);
  });

  it('a cash order does not wait for it', async () => {
    answers['/api/orders/create'] = [json(200, PLACED)];
    await ready('cod');
    await tap();
    expect(confirmed()?.phase).toBe('confirmed');
  });
});

describe('the delivery answer belongs to its address', () => {
  const status = () => text(elements(render()).find((e) => props(e).role === 'status'));
  const shown = () => {
    const el = elements(render()).find((e) => props(e).pin !== undefined && props(e).result !== undefined);
    return el && { pin: props(el).pin, message: (props(el).result as { message?: string }).message };
  };
  it.each([['A first', ['500001', '500002']], ['B first', ['500002', '500001']]])('%s: never A under B', async (_what, order) => {
    const waiting: Record<string, (v: unknown) => void> = {};
    world.addresses = [row('addr-1', '500001', true), row('addr-2', '500002')];
    world.delivery = (pin) => new Promise((r) => { waiting[pin] = r; });
    await settle();
    (props(elements(render()).find((e) => (props(e).a as { id?: string })?.id === 'addr-2')!).onSelect as () => void)();
    await settle();
    expect(status()).toBe('Checking delivery…');
    expect(props(payButton()).disabled).toBe(false);
    for (const pin of order) {
      waiting[pin]({ deliverable: pin === '500002', codAllowed: true, message: `Answer for ${pin}` });
      await settle();
      expect(shown()?.pin ?? '500002').toBe('500002');
      expect(shown()?.message ?? 'Answer for 500002').toBe('Answer for 500002');
      expect(props(payButton()).disabled).toBe(false);
    }
    expect(shown()?.message).toBe('Answer for 500002');
    expect(status()).toBe('');
  });

  it("an old address's no goes at once when another is chosen", async () => {
    world.addresses = [row('addr-1', '500001', true), row('addr-2', '500002')];
    world.delivery = (pin) => (pin === '500001' ? Promise.resolve({ deliverable: false, codAllowed: false, message: 'No.' }) : never());
    await settle();
    expect(props(payButton()).disabled).toBe(true);
    (props(elements(render()).find((e) => (props(e).a as { id?: string })?.id === 'addr-2')!).onSelect as () => void)();
    await settle();
    expect(shown()).toBeUndefined();
    expect(props(payButton()).disabled).toBe(false);
  });
});

describe('contact details and refusals', () => {
  const field = (label: string) => props(elements(render()).find((e) => props(e).label === label)!) as { value: string; onChange: (v: string) => void } & Props;

  it('a cleared name stays empty when the profile is read again', async () => {
    await settle();
    expect(field('Full Name').value).toBe('Asha Rao');
    field('Full Name').onChange('');
    world.profile = { ...world.profile };
    await settle();
    expect(field('Full Name').value).toBe('');
  });

  // SA-14: a refusal about the name or the phone is that field's own message.
  it.each([
    ['Full Name', 'Enter your name.'],
    ['Phone', 'Enter your phone number.'],
  ])('a refusal about an empty %s shows under that field', async (label, words) => {
    await settle();
    field(label).onChange('');
    await settle();
    await tap();
    expect(field(label).error).toBe(words);
    expect(alertBox()).toBeUndefined();
    expect(sent).toEqual([]);
  });

  it.each([
    ['cart', () => { world.items = [{ ...world.items[0], sizeId: 'old-1' }]; }, "1 item in your cart can't be checked out (Vanilla Beans). Remove them from your cart, then add them again from the shop."],
    ['shipping', () => {}, 'Choose a shipping address, or fill in a new one and save it.'],
  ])('a refusal about the %s says which part', async (part, make, words) => {
    if (part === 'shipping') world.addresses = [];
    await settle();
    make();
    await settle();
    await tap();
    expect(props(alertBox()!)['data-part']).toBe(part);
    if (words) expect(alertText()).toBe(words);
    expect(sent).toEqual([]);
  });

  it('a refusal about the billing says which part', async () => {
    let arrive!: (rows: unknown[]) => void;
    world.addresses = new Promise((r) => { arrive = r; }) as never;
    await settle();
    (props(elements(render()).find((e) => props(e).type === 'checkbox')!).onChange as (e: unknown) => void)({ target: { checked: false } });
    arrive([row('addr-1', '500001')]);
    await settle();
    await tap();
    expect(props(alertBox()!)['data-part']).toBe('billing');
    expect(alertText()).toBe('Choose a billing address, or tick "Same as shipping address".');
    expect(sent).toEqual([]);
  });

  it('a refusal about delivery says which part', async () => {
    world.delivery = async () => ({ deliverable: false, codAllowed: false, message: 'No.' });
    await settle();
    await tap();
    expect(props(alertBox()!)['data-part']).toBe('delivery');
    expect(alertText()).toBe('No.');
  });
});
