import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SA-14 · the checkout screen: each refusal shows once, at the part that is
 * wrong, and focus goes there; a real choice of address and payment; a calm
 * result screen.
 *
 * No DOM here: the page's hooks are run by hand, as in sa13Checkout.test.ts,
 * and the function that picks the element to focus is given stand-ins.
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
  maxQty: undefined as number | undefined,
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
    subtotal: 179_800, stock: world.stock, maxQty: world.maxQty, setMaxQty: () => {}, refreshStock: () => {}, removedLines: [], dismissRemovedLines: () => {},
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

const { refusalTarget } = await import('../../src/pages/checkoutFocus');

const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let sent: { path: string; body: string }[];

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(hooks, { on: false, at: 0, slots: [] });
  here.current = new AbortController();
  Object.assign(world, {
    items: [{ productId: 'p1', sizeId: VARIANT, quantity: 2, name: 'Vanilla Beans', sizeLabel: '5 beans', unitPriceInPaise: 89_900, image: 'https://img.example.test/v.jpg', sku: 'VAN-5' }],
    stock: null, cleared: 0, profile: { id: 'u1', name: 'Asha Rao', phone: '9848022338' }, addresses: [row('addr-1', '500001', true)],
    auth: async () => ({ Authorization: 'Bearer test-token' }), codEnabled: true, maxQty: undefined, storage: new Map(), keys: 0,
    order: async () => ({ data: null, error: null }), lookups: [], delivery: async () => ({ deliverable: true, codAllowed: true }), problems: [], config: null, visit: 'visit-1', purchases: [],
  });
  sent = [];
  vi.stubGlobal('window', { Razorpay: class { on() {} open() {} close() {} } });
  vi.stubGlobal('fetch', async (input: unknown, init?: { body?: string }) => {
    const path = String(input).replace('https://admin.example.test', '');
    if (path === '/api/public/config') return json(200, { codEnabled: world.codEnabled })();
    sent.push({ path, body: init?.body ?? '' });
    return json(400, { error: 'Refused by the test.' })();
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

type Field = { value: string; error?: string | null; onChange: (v: string) => void } & Props;
const field = (label: string) => props(elements(render()).find((e) => props(e).label === label)!) as Field;
const alerts = () => elements(render()).filter((e) => props(e).role === 'alert');
const card = (id: string) => props(elements(render()).find((e) => (props(e).a as { id?: string })?.id === id)!) as { onSelect: () => void; selected: boolean } & Props;
const sameAsShipping = () => elements(render()).find((e) => props(e).type === 'checkbox' && e.type === 'input')!;
/** Where an element stands on the page, counted from the top. */
const place = (el: ReactElement | undefined) => {
  if (!el) throw new Error('not on the page');
  return elements(render()).findIndex((e) => e.key === el.key && e.type === el.type && props(e).className === props(el).className && text(e) === text(el));
};
const withText = (words: string) => elements(render()).find((e) => typeof e.type === 'string' && text(e).trim() === words);

const NO_SHIPPING = 'Choose a shipping address, or fill in a new one and save it.';
const NO_BILLING = 'Choose a billing address, or tick "Same as shipping address".';
const BAD_PIN = 'Enter a valid 6-digit PIN code.';

describe('each refusal shows once, where it belongs', () => {
  it('no name: the message is the Full Name field\'s own, and nowhere else', async () => {
    await settle();
    field('Full Name').onChange('');
    await tap();
    expect(field('Full Name').error).toBe('Enter your name.');
    expect(field('Phone').error ?? null).toBeNull();
    expect(alerts()).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('no phone, then a wrong one: the message is the Phone field\'s own', async () => {
    await settle();
    field('Phone').onChange('');
    await tap();
    expect(field('Phone').error).toBe('Enter your phone number.');
    expect(field('Full Name').error ?? null).toBeNull();
    field('Phone').onChange('12345');
    await tap();
    expect(field('Phone').error).toBe('Enter a valid 10-digit Indian mobile number.');
    expect(alerts()).toEqual([]);
  });

  it('typing in the field takes its message away, typing in another does not', async () => {
    await settle();
    field('Full Name').onChange('');
    await tap();
    field('Phone').onChange('984802233');
    expect(field('Full Name').error).toBe('Enter your name.');
    field('Full Name').onChange('A');
    expect(field('Full Name').error ?? null).toBeNull();
  });

  it('no shipping address: the message ends the shipping block, under the form', async () => {
    world.addresses = [];
    await settle();
    await tap();
    const [alert, ...more] = alerts();
    expect(more).toEqual([]);
    expect(props(alert)['data-part']).toBe('shipping');
    expect(text(alert)).toBe(NO_SHIPPING);
    const form = elements(render()).find((e) => props(e).submitLabel === 'Save & use this address');
    expect(place(alert)).toBeGreaterThan(place(form));
    expect(place(alert)).toBeLessThan(place(withText('Billing Address')));
  });

  it('a saved address with a PIN that cannot be right: the message is in the shipping block, and goes when another address is chosen', async () => {
    world.addresses = [row('addr-1', '12', true), row('addr-2', '500002')];
    await settle();
    await tap();
    expect(alerts().map((a) => [props(a)['data-part'], text(a)])).toEqual([['shipping', BAD_PIN]]);
    expect(place(alerts()[0])).toBeLessThan(place(withText('Billing Address')));
    card('addr-2').onSelect();
    expect(alerts()).toEqual([]);
  });

  it('no billing address: the message is under "Same as shipping address", and goes when that is ticked', async () => {
    let arrive!: (rows: unknown[]) => void;
    world.addresses = new Promise((r) => { arrive = r; }) as never;
    await settle();
    (props(sameAsShipping()).onChange as (e: unknown) => void)({ target: { checked: false } });
    arrive([row('addr-1', '500001')]);
    await settle();
    await tap();
    const [alert, ...more] = alerts();
    expect(more).toEqual([]);
    expect(props(alert)['data-part']).toBe('billing');
    expect(text(alert)).toBe(NO_BILLING);
    expect(place(alert)).toBeGreaterThan(place(sameAsShipping()));
    expect(place(alert)).toBeLessThan(place(withText('Order Summary')));
    (props(sameAsShipping()).onChange as (e: unknown) => void)({ target: { checked: true } });
    expect(alerts()).toEqual([]);
  });

  it('the cart, and a refusal about no part, stay above Pay', async () => {
    await settle();
    world.items = [{ ...world.items[0], sizeId: 'old-1' }];
    await tap();
    let [alert, ...more] = alerts();
    expect(more).toEqual([]);
    expect(props(alert)['data-part']).toBe('cart');
    expect(place(alert)).toBeGreaterThan(place(withText('Order Summary')));
    expect(place(alert)).toBeLessThan(place(payButton()));

    world.items = [{ ...world.items[0], sizeId: VARIANT }];
    world.auth = async () => { throw new Error('made-up'); };
    await tap();
    [alert, ...more] = alerts();
    expect(more).toEqual([]);
    expect(text(alert)).toBe(NOT_STARTED);
    expect(place(alert)).toBeGreaterThan(place(withText('Order Summary')));
  });
});

describe('after a refusal, focus goes to the part that is wrong', () => {
  type Box = { name?: string; required?: boolean; value?: string; type?: string };
  const formWith = (boxes: Box[]) => ({ querySelector: (sel: string) => (sel === 'form' ? { elements: boxes } : null) });
  const nameBox = { name: 'name' };
  const phoneBox = { name: 'phone' };
  const heading = { heading: true };
  const checkbox = { type: 'checkbox' };
  const save = { type: 'submit' };
  const areas = (shipping: unknown = { querySelector: () => null }) => ({
    contact: { querySelector: (sel: string) => (sel === 'input[name="name"]' ? nameBox : sel === 'input[name="phone"]' ? phoneBox : null) },
    shipping, shippingHeading: heading, billingSame: checkbox,
  }) as never;

  it('the name and the phone: their own field', () => {
    expect(refusalTarget('name', areas())).toBe(nameBox);
    expect(refusalTarget('phone', areas())).toBe(phoneBox);
  });

  it('shipping, a form half typed: its first empty required box', () => {
    const line1 = { name: 'line1', required: true, value: ' ' };
    const boxes = [{ name: 'label', value: '' }, { name: 'name', required: true, value: 'Asha Rao' }, { name: 'pincode', required: true, value: '500001' }, line1, { name: 'city', required: true, value: '' }, save];
    expect(refusalTarget('shipping', areas(formWith(boxes)))).toBe(line1);
  });

  it('shipping, a form typed but not saved: its Save button', () => {
    const boxes = [{ name: 'label', value: '' }, { name: 'name', required: true, value: 'Asha Rao' }, { name: 'line2', value: '' }, save, { type: 'button' }];
    expect(refusalTarget('shipping', areas(formWith(boxes)))).toBe(save);
  });

  it('shipping, no form open: the heading of the block', () => {
    expect(refusalTarget('shipping', areas())).toBe(heading);
  });

  it('billing: the "Same as shipping address" box', () => {
    expect(refusalTarget('billing', areas())).toBe(checkbox);
  });

  it.each(['cart', 'delivery', undefined])('%s: nowhere, focus stays on Pay', (part) => {
    expect(refusalTarget(part, areas())).toBeNull();
  });

  it('the page moves focus on every refused tap, also the second with the same mistake', async () => {
    const focused: string[] = [];
    await settle();
    (props(sameAsShipping()).onChange as (e: unknown) => void)({ target: { checked: false } });
    world.addresses = [];
    const box = { focus: () => { focused.push('same as shipping'); }, scrollIntoView: () => {} };
    // The stand-in for the checkbox on the page: there is no DOM here.
    const plant = () => { (props(sameAsShipping()).ref as { current: unknown }).current = box; };
    await settle();
    plant();
    card('addr-1').onSelect();
    await settle();
    (hooks.slots as unknown[]).length; // keep the slots: same page
    // No billing address is chosen: "same as shipping" is off and none was picked.
    const billing = elements(render()).filter((e) => (props(e).a as { id?: string })?.id === 'addr-1' && props(e).showGstin);
    expect(billing.length).toBe(1);
    expect(props(billing[0]).selected).toBe(false);
    await tap();
    expect(alerts().map((a) => props(a)['data-part'])).toEqual(['billing']);
    expect(focused).toEqual(['same as shipping']);
    await tap();
    expect(focused).toEqual(['same as shipping', 'same as shipping']);
  });
});
