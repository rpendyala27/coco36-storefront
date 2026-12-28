import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import path from 'node:path';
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
  uid: 'u1',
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
  /** What saving an edited address answers. */
  replace: null as unknown as (oldId: string) => Promise<{ created: unknown; oldRemoved: boolean }>,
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
  useAuth: () => ({ user: { id: world.uid, email: 'asha@example.test' }, profile: world.profile, loading: false }),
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
  replaceAddress: async (_uid: string, oldId: string) => world.replace(oldId),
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
    stock: null, cleared: 0, uid: 'u1', profile: { id: 'u1', name: 'Asha Rao', phone: '9848022338' }, addresses: [row('addr-1', '500001', true)],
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
    expect(field('Phone').error).toBe('Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9.');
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

// Found in review: the cause can also go without a tap on the part itself.
describe('a message goes when what it is about changes, also without a tap there', () => {
  it('the address list comes after the tap: the message about no address goes', async () => {
    let arrive!: (rows: unknown[]) => void;
    world.addresses = new Promise((r) => { arrive = r; }) as never;
    await settle();
    await tap();
    expect(alerts().map((a) => text(a))).toEqual([NO_SHIPPING]);
    arrive([row('addr-1', '500001', true)]);
    await settle();
    expect(card('addr-1').selected).toBe(true);
    expect(alerts()).toEqual([]);
  });

  it('the profile comes after the tap and fills the name: its message goes', async () => {
    world.profile = null;
    await settle();
    await tap();
    expect(field('Full Name').error).toBe('Enter your name.');
    world.profile = { id: 'u1', name: 'Asha Rao', phone: '9848022338' };
    await settle();
    expect(field('Full Name').value).toBe('Asha Rao');
    expect(field('Full Name').error ?? null).toBeNull();
  });

  it('another shopper signs in: the message of the one before is not theirs', async () => {
    await settle();
    field('Full Name').onChange('');
    await tap();
    expect(field('Full Name').error).toBe('Enter your name.');
    world.uid = 'u2';
    world.profile = null;
    await settle();
    expect(field('Full Name').value).toBe('');
    expect(field('Full Name').error ?? null).toBeNull();
  });

  it('saving an edit of another address leaves the message about the chosen one', async () => {
    world.addresses = [row('addr-1', '12', true), row('addr-2', '500002')];
    world.replace = async () => ({ created: row('addr-3', '500003'), oldRemoved: true });
    await settle();
    await tap();
    expect(alerts().map((a) => text(a))).toEqual([BAD_PIN]);
    (card('addr-2').onEdit as () => void)();
    const form = props(elements(render()).find((e) => props(e).submitLabel === 'Save changes')!);
    await (form.onSubmit as (input: unknown) => Promise<void>)({});
    await settle();
    expect(card('addr-1').selected).toBe(true);
    expect(alerts().map((a) => text(a))).toEqual([BAD_PIN]);
  });

  it('saving an edit of the chosen address takes its message away', async () => {
    world.addresses = [row('addr-1', '12', true), row('addr-2', '500002')];
    world.replace = async () => ({ created: row('addr-3', '500003', true), oldRemoved: true });
    await settle();
    await tap();
    (card('addr-1').onEdit as () => void)();
    const form = props(elements(render()).find((e) => props(e).submitLabel === 'Save changes')!);
    world.addresses = [row('addr-3', '500003', true), row('addr-2', '500002')];
    await (form.onSubmit as (input: unknown) => Promise<void>)({});
    await settle();
    expect(card('addr-3').selected).toBe(true);
    expect(alerts()).toEqual([]);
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
    let arrive!: (rows: unknown[]) => void;
    world.addresses = new Promise((r) => { arrive = r; }) as never;
    await settle();
    // Unticked before the list is there: no billing address is chosen.
    (props(sameAsShipping()).onChange as (e: unknown) => void)({ target: { checked: false } });
    arrive([row('addr-1', '500001')]);
    await settle();
    // There is no DOM here: a stand-in for the box on the page.
    (props(sameAsShipping()).ref as { current: unknown }).current = { focus: () => { focused.push('same as shipping'); }, scrollIntoView: () => {} };
    await tap();
    expect(alerts().map((a) => props(a)['data-part'])).toEqual(['billing']);
    expect(focused).toEqual(['same as shipping']);
    await tap();
    expect(focused).toEqual(['same as shipping', 'same as shipping']);
  });

  it('the page ties the name and the shipping block to the fields it moves focus to', async () => {
    const focused: string[] = [];
    const box = (what: string) => ({ focus: () => { focused.push(what); }, scrollIntoView: () => {} });
    const tied = (type: string) => props(elements(render()).find((e) => e.type === type && props(e).ref)!).ref as { current: unknown };
    world.addresses = [];
    await settle();
    // There is no DOM here: stand-ins for the Contact section, the shipping block and its heading.
    tied('section').current = { querySelector: (sel: string) => (sel === 'input[name="name"]' ? box('name') : null) };
    tied('h2').current = box('shipping heading');
    tied('div').current = { querySelector: () => null };
    field('Full Name').onChange('');
    await tap();
    expect(focused).toEqual(['name']);
    field('Full Name').onChange('Asha Rao');
    await tap();
    expect(focused).toEqual(['name', 'shipping heading']);
    tied('div').current = { querySelector: (sel: string) => (sel === 'form' ? { elements: [{ required: true, value: '', ...box('first empty box') }] } : null) };
    await tap();
    expect(focused).toEqual(['name', 'shipping heading', 'first empty box']);
  });
});

const { MemoryRouter } = await import('react-router-dom');
const { AddNewCard, AddressPickCard, LoadingCards, PaymentOption } = await import('../../src/pages/checkoutFields');
const { PaymentResult } = await import('../../src/components/PaymentResult');
const { CartChangeDialog, TotalChangedDialog } = await import('../../src/components/ConfirmDialog');
const { DeliveryAnswer } = await import('../../src/components/CheckDelivery');
const { ORDER_CONFIRMED_EMAIL } = await import('../../src/lib/checkout');

const html = (el: unknown) => renderToStaticMarkup(createElement(MemoryRouter, null, el as ReactElement)).replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
/** Every opening tag of this name, as attribute maps. */
const tags = (markup: string, name: string): Record<string, string>[] =>
  [...markup.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'g'))].map((m) =>
    Object.fromEntries([...m[1].matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((a) => [a[1].toLowerCase(), a[2] ?? ''])));
const words = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('the delivery reason stands right above Pay while Pay is off', () => {
  const reason = () => elements(render()).find((e) => props(e).id === 'checkout-pay-reason')!;

  it('a PIN we cannot serve: the same sentence, as a status, tied to the button', async () => {
    world.delivery = async () => ({ deliverable: false, codAllowed: false, message: "We don't deliver to PIN 500001 yet." });
    await settle();
    expect(props(reason()).role).toBe('status');
    expect(text(reason())).toBe("We don't deliver to PIN 500001 yet.");
    expect(props(payButton()).disabled).toBe(true);
    expect(props(payButton())['aria-describedby']).toBe('checkout-pay-reason');
    expect(place(reason())).toBeGreaterThan(place(withText('Order Summary')));
    expect(place(reason())).toBeLessThan(place(payButton()));
  });

  it('an address we serve: the status is on the page and empty, and Pay is on', async () => {
    await settle();
    expect(props(reason()).role).toBe('status');
    expect(text(reason())).toBe('');
    expect(props(payButton()).disabled).toBe(false);
    expect(props(payButton())['aria-describedby']).toBeUndefined();
  });

  it('is not said twice when a tap already put it there', async () => {
    world.delivery = async () => ({ deliverable: false, codAllowed: false, message: 'No.' });
    await settle();
    await tap();
    expect(alerts().map((a) => [props(a)['data-part'], text(a)])).toEqual([['delivery', 'No.']]);
    expect(text(reason())).toBe('');
  });
});

describe('address and payment are real radio buttons', () => {
  const HOME = { ...row('addr-1', '500001', true), label: 'Home' };
  const one = (over = {}) => html(createElement(AddressPickCard, { a: HOME as never, selected: true, onSelect: () => {}, onEdit: () => {}, name: 'ship', ...over }));

  it('an address card is a radio and its label; Edit is outside the label', () => {
    const markup = one();
    const [radio] = tags(markup, 'input');
    expect(radio).toMatchObject({ type: 'radio', name: 'ship' });
    expect(radio).toHaveProperty('checked');
    const [label] = tags(markup, 'label');
    expect(label.for).toBe(radio.id);
    const inLabel = markup.slice(markup.indexOf('<label'), markup.indexOf('</label>'));
    expect(words(inLabel)).toBe('Home Default 1 Test Lane Test City, Telangana 500001');
    expect(inLabel).not.toContain('<button');
    expect(words(markup.slice(markup.indexOf('</label>')))).toBe('Edit');
    expect(tags(one({ selected: false }), 'input')[0]).not.toHaveProperty('checked');
  });

  it('the chosen card has a tick, the others an empty ring', () => {
    const inLabel = (m: string) => m.slice(m.indexOf('<label'), m.indexOf('</label>'));
    expect(inLabel(one())).toContain('lucide-check');
    expect(inLabel(one({ selected: false }))).not.toContain('lucide-check');
  });

  it('a payment method is a radio; the label carries the test id, the title and the hint', () => {
    const markup = html(createElement(PaymentOption, { selected: false, onSelect: () => {}, title: 'Cash on Delivery', hint: 'Pay in cash when your order arrives', icon: null, testId: 'payment-cod', name: 'pay' }));
    const [radio] = tags(markup, 'input');
    expect(radio).toMatchObject({ type: 'radio', name: 'pay' });
    expect(tags(markup, 'label')[0]).toMatchObject({ for: radio.id, 'data-testid': 'payment-cod' });
    expect(words(markup)).toBe('Cash on Delivery Pay in cash when your order arrives');
    expect(markup).not.toContain('<button');
  });

  it('the page has one group per choice, named by its heading, and every radio has a label', async () => {
    world.addresses = [row('addr-1', '500001', true), row('addr-2', '500002')];
    await settle();
    (props(sameAsShipping()).onChange as (e: unknown) => void)({ target: { checked: false } });
    const markup = html(await settle());
    const groups = tags(markup, 'fieldset').map((f) => f['aria-labelledby']);
    expect(groups).toEqual(['checkout-shipping-heading', 'checkout-billing-heading', 'checkout-payment-heading']);
    for (const [id, name] of [['checkout-shipping-heading', 'Shipping Address'], ['checkout-billing-heading', 'Billing Address'], ['checkout-payment-heading', 'Payment Method']]) {
      expect(markup).toContain(`<span id="${id}">${name}</span>`);
    }
    const radios = tags(markup, 'input').filter((i) => i.type === 'radio');
    expect(radios.map((r) => r.name)).toEqual(['checkout-shipping', 'checkout-shipping', 'checkout-billing', 'checkout-billing', 'checkout-payment', 'checkout-payment']);
    const labelled = new Set(tags(markup, 'label').map((l) => l.for));
    expect(radios.filter((r) => !r.id || !labelled.has(r.id))).toEqual([]);
    expect(new Set(radios.map((r) => r.id)).size).toBe(radios.length);
  });
});

describe('until the address list has answered', () => {
  it('says "Loading addresses…" over blank cards, with no form and nothing to press', async () => {
    world.addresses = new Promise(() => {}) as never;
    const tree = await settle();
    const status = elements(tree).find((e) => props(e).role === 'status' && text(e) !== '');
    expect(text(status)).toBe('Loading addresses…');
    const markup = html(tree);
    expect(markup).not.toContain('Add a shipping address');
    expect(markup).not.toContain('Add a new address');
    expect(markup).not.toContain('<form');
    expect(tags(markup, 'input').filter((i) => i.type === 'radio' && i.name !== 'checkout-payment')).toEqual([]);
  });

  // Found in review: Retry after a failed read, with the form already open.
  it('a form that is already open keeps its place: no blank cards above it', async () => {
    const failed = Promise.reject(new Error('made-up'));
    failed.catch(() => {});
    world.addresses = failed as never;
    await settle();
    (props(elements(render()).find((e) => e.type === AddNewCard)!).onClick as () => void)();
    world.addresses = new Promise(() => {}) as never;
    (props(elements(render()).find((e) => props(e).onRetry)!).onRetry as () => void)();
    const tree = await settle();
    const status = elements(tree).find((e) => props(e).role === 'status' && text(e) === 'Loading addresses…')!;
    expect(String(props(status).className)).not.toMatch(/min-h/);
    expect(elements(tree).filter((e) => e.type === LoadingCards)).toEqual([]);
    expect(elements(tree).filter((e) => props(e).submitLabel === 'Save & use this address')).toHaveLength(1);
  });

  it('the answer "no addresses" opens the form', async () => {
    world.addresses = [];
    const markup = html(await settle());
    expect(markup).toContain('Add a shipping address');
    expect(markup).not.toContain('Loading addresses…');
  });
});

describe('the top of the page', () => {
  it('goes back to the cart, and the steps are a list that names the current one', async () => {
    const markup = html(await settle());
    expect(markup).toMatch(/<a [^>]*href="\/cart"[^>]*>[\s\S]*?Back to cart<\/a>/);
    expect(markup).not.toContain('Continue Shopping');
    const list = markup.slice(markup.indexOf('<ol'), markup.indexOf('</ol>'));
    expect(tags(list, 'ol')[0]['aria-label']).toBe('Checkout steps');
    expect(words(list)).toBe('Cart (done) Details Payment');
    expect(tags(list, 'li').map((li) => li['aria-current'])).toEqual([undefined, 'step', undefined]);
  });

  it('the three section numbers are one colour', async () => {
    const tree = await settle();
    const numbers = elements(tree).filter((e) => e.type === 'span' && ['1', '2', '3'].includes(text(e)) && String(props(e).className).includes('w-7'));
    expect(numbers.map((n) => text(n))).toEqual(['1', '2', '3']);
    expect(new Set(numbers.map((n) => props(n).className)).size).toBe(1);
  });
});

describe('the order summary', () => {
  it('prints the whole list, each line with its own note', async () => {
    world.maxQty = 20;
    world.items = Array.from({ length: 12 }, (_, i) => ({ ...world.items[0], sizeId: `22222222-2222-4222-8222-0000000000${String(i).padStart(2, '0')}`, name: `Item ${i + 1}`, quantity: i === 0 ? 25 : 1 }));
    const tree = await settle();
    const list = elements(tree).find((e) => e.type === 'ul')!;
    expect(String(props(list).className)).not.toMatch(/max-h|overflow/);
    const markup = html(tree);
    expect(markup.match(/Item \d+</g)).toHaveLength(12);
    expect(markup.match(/You can order at most 20/g)).toHaveLength(1);
    expect(tags(markup.slice(markup.indexOf('Order Summary')), 'img').map((i) => i.alt)).toEqual(Array(12).fill(''));
  });

  it('without a limit there is no such note, and the total is the same', async () => {
    world.items = [{ ...world.items[0], quantity: 25 }];
    const without = words(html(await settle()));
    expect(without).not.toContain('You can order at most');
    world.maxQty = 20;
    const withLimit = words(html(await settle()));
    expect(withLimit).toContain('You can order at most 20');
    const total = (w: string) => w.match(/Total · incl\. taxes (₹[\d,.]+)/)?.[1];
    expect(total(without)).toBeTruthy();
    expect(total(withLimit)).toBe(total(without));
  });

  it('free shipping in the total: the delivery line names no fee', () => {
    const result = { deliverable: true, codAllowed: true, shippingFeePaise: 9900, freeThresholdPaise: 120_000, etaMinDays: 3, etaMaxDays: 7 } as never;
    const withFee = words(html(createElement(DeliveryAnswer, { pin: '500001', result })));
    expect(withFee).toContain('₹99 delivery, free over ₹1,200');
    const noFee = words(html(createElement(DeliveryAnswer, { pin: '500001', result, noFee: true })));
    expect(noFee).not.toMatch(/₹|delivery,/);
    expect(withFee.startsWith(noFee)).toBe(true);
  });

  it('the page leaves the fee out only when shipping in its total is ₹0', async () => {
    const answer = () => props(elements(render()).find((e) => e.type === DeliveryAnswer)!);
    await settle();
    // 2 × ₹899 is over the free-shipping line of the default settings.
    expect(answer().noFee).toBe(true);
    world.items = [{ ...world.items[0], quantity: 1, unitPriceInPaise: 10_000 }];
    await settle();
    expect(answer().noFee).toBe(false);
  });
});

describe('words', () => {
  it.each([[1, '1 item needs attention'], [2, '2 items need attention']])('%i old item in the cart', async (n, heading) => {
    world.items = Array.from({ length: n }, (_, i) => ({ ...world.items[0], sizeId: `old-${i}` }));
    const page = words(html(await settle()));
    expect(page).toContain(`${heading} We changed our catalogue after you added them. Remove them from your cart, then add them again from the shop.`);
    expect(page).not.toMatch(/cart drawer|items? need attention.*as-is/);
  });

  it('the confirmation says where tracking will be', () => {
    expect(ORDER_CONFIRMED_EMAIL).toBe("A confirmation email is on its way. You'll find tracking details on your order page once it ships.");
  });

  it('"Report issues within N days" stands without an arrow', async () => {
    const tree = await settle();
    const line = elements(tree).find((e) => e.type === 'span' && /^Report issues within \d+ days$/.test(text(e).trim()))!;
    expect(elements(props(line).children).filter((e) => typeof e.type !== 'string')).toEqual([]);
  });
});

describe('sizes', () => {
  const read = (file: string) => readFileSync(path.resolve(__dirname, '../../src', file), 'utf8');
  it.each(['pages/Checkout.tsx', 'pages/checkoutFields.tsx', 'components/PaymentResult.tsx'])('%s has no text under 12px', (file) => {
    expect(read(file).match(/text-\[(\d|1[01])px\]/g)).toBeNull();
  });
  it('errors are 14px in red-700, and the terms line is at full strength', async () => {
    world.items = [{ ...world.items[0], sizeId: 'old-1' }];
    await settle();
    await tap();
    expect(String(props(alerts()[0]).className).split(' ')).toEqual(expect.arrayContaining(['text-sm', 'text-red-700']));
    const terms = elements(render()).find((e) => e.type === 'p' && text(e).startsWith('By placing this order'))!;
    expect(String(props(terms).className)).not.toMatch(/opacity/);
  });
});

describe('the result screen', () => {
  // The screen's tick is drawn by a library that wants a real window, or none.
  beforeEach(() => { vi.unstubAllGlobals(); });
  const PHASES = ['confirming', 'probing', 'confirmed', 'checking', 'paid_cancelled', 'paid_under_review', 'cancelled'] as const;
  const screen = (phase: typeof PHASES[number], over = {}) => html(createElement(PaymentResult, { phase, orderNumber: 'C36-1', totalPaise: 12_000, ...over }));
  const shape = (markup: string) => {
    const before = markup.slice(0, markup.indexOf('<h1'));
    return { h1: tags(markup, 'h1')[0].class, above: before.replace(/>[^<]+</g, '><').replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<div class="size-full[^>]*><\/div>/g, '').replace(/ data-testid="[^"]*"/g, '').replace(/ style="[^"]*"/g, '') };
  };

  it('every heading has one size, and what stands above it is the same in all seven states', () => {
    const shapes = PHASES.map((p) => shape(screen(p, p === 'probing' ? { orderNumber: '' } : {})));
    expect(new Set(shapes.map((s) => s.h1))).toEqual(new Set(['text-3xl md:text-4xl mb-6 leading-snug']));
    expect(new Set(shapes.map((s) => s.above)).size).toBe(1);
  });

  it('starts at the top, not in the middle', () => {
    expect(tags(screen('confirmed'), 'div')[0].class.split(' ')).not.toContain('justify-center');
  });

  it('says what was cancelled', () => {
    const page = screen('cancelled');
    expect(page).toContain('This order was cancelled.');
    expect(page).not.toContain('>Cancelled.<');
  });

  it('confirmed, with the order\'s id: "View your order" is the main button, the other two stay', () => {
    const page = screen('confirmed', { orderId: 'o-1' });
    const links = [...page.matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map((m) => [m[2], /href="([^"]*)"/.exec(m[1])?.[1], /btn-(primary|ghost)/.exec(m[1])?.[1]]);
    expect(links).toEqual([['View your order', '/account/orders/o-1', 'primary'], ['Continue shopping', '/shop', 'ghost'], ['Back to home', '/', 'ghost']]);
  });

  it('confirmed without an id, and any other state with one: as before', () => {
    for (const page of [screen('confirmed'), screen('checking', { orderId: 'o-1' }), screen('cancelled', { orderId: 'o-1' })]) {
      expect(page).not.toContain('View your order');
      expect(page).toMatch(/btn-primary[^>]*>Continue shopping</);
    }
  });

  it('the page hands the id of a cash order to the screen', async () => {
    vi.stubGlobal('window', { Razorpay: class { on() {} open() {} close() {} } });
    vi.stubGlobal('fetch', async (input: unknown) => (String(input).endsWith('/api/public/config')
      ? json(200, { codEnabled: true })()
      : json(200, { orderId: 'o-9', orderNumber: 'C36-1009', amount: 184_700, payment_method: 'cod' })()));
    await settle();
    (props(elements(render()).find((e) => props(e).testId === 'payment-cod')!).onSelect as () => void)();
    await settle();
    await tap();
    expect(props(render()!)).toMatchObject({ phase: 'confirmed', orderId: 'o-9', orderNumber: 'C36-1009' });
  });
});

describe('the pop-up', () => {
  const item = { productId: 'a', sizeId: 'a', name: 'Rice', sizeLabel: '250 g', quantity: 2, unitPriceInPaise: 10_000, image: '' };
  const buttons = (markup: string) => [...markup.matchAll(/<button [^>]*class="([^"]*)"[^>]*>([^<]*)<\/button>/g)].map((m) => [m[2], m[1]]);

  it('Cancel comes first, then the button that goes on: the browser puts focus on the first', () => {
    const stock = html(createElement(CartChangeDialog, { items: [item, { ...item, sizeId: 'b', name: 'Sugar' }] as never, changes: [{ sizeId: 'a', qty: 0, why: 'stock' }] as never, onAgree: () => {}, onClose: () => {} }));
    expect(buttons(stock).map((b) => b[0])).toEqual(['Cancel', 'Continue']);
    const total = html(createElement(TotalChangedDialog, { totalPaise: 12_000, onAgree: () => {}, onClose: () => {} }));
    expect(buttons(total)).toEqual([['Cancel', 'btn-ghost'], ['Pay ₹120', 'btn-primary']]);
  });

  it('is drawn in that order at every width: nothing reverses the row', () => {
    const total = html(createElement(TotalChangedDialog, { totalPaise: 12_000, onAgree: () => {}, onClose: () => {} }));
    expect(total).not.toMatch(/(flex-row-reverse|flex-col-reverse|[\s":]order-)/);
    expect(total).toContain('sm:justify-end');
  });
});
