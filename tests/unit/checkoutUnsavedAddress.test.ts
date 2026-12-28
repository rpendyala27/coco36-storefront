import { isValidElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Checkout: an address typed but not saved. Pay used to look only at the
 * chosen saved address, so the order went there without a word.
 *
 * No DOM here: the page's hooks are run by hand, as in sa14CheckoutScreen.test.ts.
 * The page is told by each form whether something in it was changed (`onChanged`);
 * the last block tests that the form tells it right.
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
  /** What saving a new address answers. */
  added: null as unknown,
  /** How often Razorpay's script was asked for. */
  scripts: 0,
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
vi.mock('../../src/lib/razorpayScript', () => ({ loadRazorpay: async () => { world.scripts++; return true; } }));
vi.mock('../../src/lib/livePrices', () => ({ readLiveVariants: async () => null }));
vi.mock('../../src/lib/addresses', async (original) => ({
  ...(await original<typeof import('../../src/lib/addresses')>()),
  listAddresses: async () => world.addresses,
  replaceAddress: async (_uid: string, oldId: string) => world.replace(oldId),
  addAddress: async () => world.added,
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
/** Press the button without waiting for what it starts. */
const press = () => { void (props(payButton()).onClick as () => Promise<void>)(); };
const tap = async (ms = 0) => { press(); await wait(ms); await settle(); };

const { AddNewCard } = await import('../../src/pages/checkoutFields');
const { AddressForm } = await import('../../src/components/AddressForm');
const { refusalTarget } = await import('../../src/pages/checkoutFocus');

const SHIPPING = 'Save the address you typed, or cancel it to use the one you chose.';
const BILLING = 'Save the billing address you typed, or cancel it to use the one you chose.';
const NO_SHIPPING = 'Choose a shipping address, or fill in a new one and save it.';
const NO_BILLING = 'Choose a billing address, or tick "Same as shipping address".';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let sent: { path: string; body: string }[];

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(hooks, { on: false, at: 0, slots: [] });
  here.current = new AbortController();
  Object.assign(world, {
    items: [{ productId: 'p1', sizeId: VARIANT, quantity: 2, name: 'Vanilla Beans', sizeLabel: '5 beans', unitPriceInPaise: 89_900, image: 'https://img.example.test/v.jpg', sku: 'VAN-5' }],
    stock: null, cleared: 0, uid: 'u1', profile: { id: 'u1', name: 'Asha Rao', phone: '9848022338' },
    addresses: [row('addr-1', '500001', true), row('addr-2', '500002')],
    auth: async () => ({ Authorization: 'Bearer test-token' }), codEnabled: true, maxQty: undefined, storage: new Map(), keys: 0,
    order: async () => ({ data: null, error: null }), lookups: [], delivery: async () => ({ deliverable: true, codAllowed: true }), problems: [], config: null, visit: 'visit-1', purchases: [],
    replace: async () => ({ created: row('addr-9', '500009', true), oldRemoved: true }), added: row('addr-9', '500009'), scripts: 0,
  });
  sent = [];
  vi.stubGlobal('window', { Razorpay: class { on() {} open() {} close() {} } });
  vi.stubGlobal('fetch', async (input: unknown, init?: { body?: string }) => {
    const path = String(input).replace('https://admin.example.test', '');
    if (path === '/api/public/config') return json(200, { codEnabled: world.codEnabled });
    sent.push({ path, body: init?.body ?? '' });
    return json(400, { error: 'Refused by the test.' });
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

type Form = { submitLabel: string; onSubmit: (input: unknown) => Promise<void>; onCancel?: () => void; onChanged: (changed: boolean) => void };
type Card = { a: { id: string }; name: string; selected: boolean; onSelect: () => void; onEdit?: () => void };
const all = <T,>(match: (e: ReactElement) => boolean) => elements(render()).filter(match).map((e) => props(e) as unknown as T);
const forms = () => all<Form>((e) => e.type === AddressForm);
const card = (list: 'shipping' | 'billing', id: string) => all<Card>((e) => props(e).name === `checkout-${list}` && (props(e).a as { id: string })?.id === id)[0];
const addNew = () => all<{ onClick: () => void }>((e) => e.type === AddNewCard);
const sameAsShipping = (checked: boolean) => all<{ onChange: (e: unknown) => void }>((e) => e.type === 'input' && props(e).type === 'checkbox')[0].onChange({ target: { checked } });
/** What the shopper sees as refused: the block, and the sentence. */
const refused = () => elements(render()).filter((e) => props(e).role === 'alert').map((e) => [props(e)['data-part'], text(e)]);
const cash = async () => { all<{ onSelect: () => void }>((e) => props(e).testId === 'payment-cod')[0].onSelect(); await settle(); };
/** The addresses of the one request that carries them. */
const sentTo = () => {
  const orders = sent.filter((s) => s.body.includes('shipAddressId'));
  expect(orders).toHaveLength(1);
  const { shipAddressId, billAddressId } = JSON.parse(orders[0].body);
  return [shipAddressId, billAddressId];
};
/** Tap Pay. The script is also asked for when the page opens: count only what the tap asks. */
const pay = async () => { world.scripts = 0; sent = []; await tap(); };
const nothingStarted = () => { expect(sent).toEqual([]); expect(world.scripts).toBe(0); };

const openShipping = async () => { await settle(); addNew()[0].onClick(); await settle(); return forms()[0]; };
const editShipping = async (id = 'addr-1') => { await settle(); card('shipping', id).onEdit!(); await settle(); return forms()[0]; };
const separateBilling = async () => { await settle(); sameAsShipping(false); await settle(); };
const openBilling = async () => { await separateBilling(); addNew()[1].onClick(); await settle(); return forms()[0]; };
const editBilling = async (id = 'addr-1') => { await separateBilling(); card('billing', id).onEdit!(); await settle(); return forms()[0]; };

describe('Pay refuses while an address that matters is typed and not saved', () => {
  const cases: [string, () => Promise<Form>, string, string][] = [
    ['a new shipping address', openShipping, 'shipping', SHIPPING],
    ['an edit of the chosen shipping address', editShipping, 'shipping', SHIPPING],
    ['a new billing address', openBilling, 'billing', BILLING],
    ['an edit of the chosen billing address', editBilling, 'billing', BILLING],
  ];
  describe.each(cases)('%s', (_what, open, part, sentence) => {
    it.each(['online', 'cash'])('%s: the message is at its block, nothing is sent, Razorpay is not asked for', async (method) => {
      const form = await open();
      if (method === 'cash') await cash();
      form.onChanged(true);
      await settle();
      await pay();
      expect(refused()).toEqual([[part, sentence]]);
      nothingStarted();
      expect(forms()).toHaveLength(1);
    });

    it('open but untouched: Pay goes on, to the chosen address', async () => {
      const form = await open();
      form.onChanged(false);
      await settle();
      await pay();
      expect(sentTo()).toEqual(['addr-1', 'addr-1']);
    });

    it('emptied: the message goes, does not come back while typing again, and Pay goes on', async () => {
      const form = await open();
      form.onChanged(true);
      await settle();
      await pay();
      form.onChanged(false);
      await settle();
      expect(refused()).toEqual([]);
      form.onChanged(true);
      await settle();
      expect(refused()).toEqual([]);
      form.onChanged(false);
      await settle();
      await pay();
      expect(sentTo()).toEqual(['addr-1', 'addr-1']);
    });

    it('cancelled: the message goes and the order goes to the address chosen before', async () => {
      const form = await open();
      form.onChanged(true);
      await settle();
      await pay();
      forms()[0].onCancel!();
      await settle();
      expect(refused()).toEqual([]);
      await pay();
      expect(sentTo()).toEqual(['addr-1', 'addr-1']);
    });

    it('saved: the message goes and the order goes to the saved address', async () => {
      const form = await open();
      form.onChanged(true);
      await settle();
      await pay();
      world.addresses = [row('addr-9', '500009', true), row('addr-2', '500002')];
      await forms()[0].onSubmit({});
      await settle();
      expect(refused()).toEqual([]);
      expect(forms()).toEqual([]);
      await pay();
      expect(sentTo()[part === 'shipping' ? 0 : 1]).toBe('addr-9');
    });
  });

  it('a save that failed: still refused, and the form is still there', async () => {
    const form = await openShipping();
    form.onChanged(true);
    world.added = null;
    await forms()[0].onSubmit({});
    await settle();
    await pay();
    expect(refused()).toContainEqual(['shipping', SHIPPING]);
    nothingStarted();
  });

  it('editing, in the billing list, the address chosen for shipping only: refused where the form is', async () => {
    await separateBilling();
    card('billing', 'addr-2').onSelect();
    await settle();
    card('billing', 'addr-1').onEdit!();
    await settle();
    forms()[0].onChanged(true);
    await settle();
    await pay();
    expect(refused()).toEqual([['billing', BILLING]]);
    nothingStarted();
  });

  it('editing, in the shipping list, the address chosen for billing only: refused where the form is', async () => {
    await separateBilling();
    card('billing', 'addr-2').onSelect();
    await settle();
    card('shipping', 'addr-2').onEdit!();
    await settle();
    forms()[0].onChanged(true);
    await settle();
    await pay();
    expect(refused()).toEqual([['shipping', SHIPPING]]);
    nothingStarted();
  });
});

describe('what does not matter for this order does not block', () => {
  it('a typed billing address while "Same as shipping address" is ticked', async () => {
    const form = await openBilling();
    form.onChanged(true);
    await settle();
    sameAsShipping(true);
    await settle();
    await pay();
    expect(sentTo()).toEqual(['addr-1', 'addr-1']);
  });

  it('ticking "Same as shipping address" takes the billing message away', async () => {
    const form = await openBilling();
    form.onChanged(true);
    await settle();
    await pay();
    expect(refused()).toEqual([['billing', BILLING]]);
    sameAsShipping(true);
    await settle();
    expect(refused()).toEqual([]);
  });

  it('an edit of an address that is not chosen', async () => {
    const form = await editShipping('addr-2');
    form.onChanged(true);
    await settle();
    await pay();
    expect(sentTo()).toEqual(['addr-1', 'addr-1']);
  });

  it('an edit of an address chosen for billing before "Same as shipping address" was ticked again', async () => {
    await separateBilling();
    card('billing', 'addr-2').onSelect();
    await settle();
    sameAsShipping(true);
    await settle();
    card('shipping', 'addr-2').onEdit!();
    await settle();
    forms()[0].onChanged(true);
    await settle();
    await pay();
    expect(sentTo()).toEqual(['addr-1', 'addr-1']);
  });
});

describe('the other checks keep their place', () => {
  it('an unanswered cash order is still looked up first, and shown', async () => {
    await settle();
    await cash();
    vi.stubGlobal('fetch', async (input: unknown) => {
      if (String(input).endsWith('/api/public/config')) return json(200, { codEnabled: true });
      throw new Error('made-up: no answer');
    });
    await pay();
    addNew()[0].onClick();
    await settle();
    forms()[0].onChanged(true);
    await settle();
    world.lookups = [];
    world.order = async () => ({ data: { id: 'o-1', order_number: 'C36-1001', total_paise: 179_800, status: 'processing', payment_method: 'cod' }, error: null });
    await pay();
    expect(world.lookups.length).toBeGreaterThan(0);
    expect(props(render()!)).toMatchObject({ phase: 'confirmed', orderNumber: 'C36-1001' });
  });

  it('no name: that comes first', async () => {
    const form = await openShipping();
    form.onChanged(true);
    all<{ label: string; onChange: (v: string) => void }>((e) => props(e).label === 'Full Name')[0].onChange('');
    await settle();
    await pay();
    expect(refused()).toEqual([]);
    nothingStarted();
  });

  it('no saved address yet, so no Cancel: the sentence stays as it was', async () => {
    world.addresses = [];
    await settle();
    forms()[0].onChanged(true);
    await settle();
    await pay();
    expect(refused()).toEqual([['shipping', NO_SHIPPING]]);
    nothingStarted();
  });

  it('no billing address chosen yet: the sentence stays as it was', async () => {
    let arrive!: (rows: unknown[]) => void;
    world.addresses = new Promise((r) => { arrive = r; }) as never;
    await settle();
    sameAsShipping(false);
    arrive([row('addr-1', '500001')]);
    await settle();
    addNew()[1].onClick();
    await settle();
    forms()[0].onChanged(true);
    await settle();
    await pay();
    expect(refused()).toEqual([['billing', NO_BILLING]]);
    nothingStarted();
  });
});

describe('no saved address yet, and both forms typed', () => {
  const both = async () => {
    world.addresses = [];
    await settle();
    sameAsShipping(false);
    await settle();
    expect(forms()).toHaveLength(2);
    forms().forEach((f) => f.onChanged(true));
    await settle();
  };

  it('billing is saved first: the typed shipping address stays, and the order does not go to the billing address', async () => {
    await both();
    world.addresses = [world.added];
    await forms()[1].onSubmit({});
    await settle();
    expect(forms()).toHaveLength(1);
    expect(forms()[0].onCancel).toBeTypeOf('function');
    await pay();
    expect(refused()).toEqual([['shipping', SHIPPING]]);
    nothingStarted();
  });

  it('shipping is saved first: the typed billing address stays', async () => {
    await both();
    world.addresses = [world.added];
    await forms()[0].onSubmit({});
    await settle();
    expect(forms()).toHaveLength(1);
    await pay();
    expect(refused().map(([part]) => part)).toEqual(['billing']);
    nothingStarted();
  });
});

describe('focus goes to the form that is not saved', () => {
  const pin = { name: 'pincode', required: true, value: '' };
  const save = { type: 'submit' };
  const block = (...boxes: unknown[]) => ({ querySelector: (sel: string) => (sel === 'form' ? { elements: boxes } : null) });
  const areas = (billing: unknown) => ({ contact: null, shipping: null, shippingHeading: null, billing, billingSame: 'same as shipping' }) as never;

  it('billing: the first empty required box, else Save', () => {
    expect(refusalTarget('billing', areas(block({ required: true, value: 'Asha' }, pin, save)))).toBe(pin);
    expect(refusalTarget('billing', areas(block({ required: true, value: 'Asha' }, save)))).toBe(save);
  });

  it('billing with no unsaved form: the "Same as shipping address" box, as before', () => {
    expect(refusalTarget('billing', areas(null))).toBe('same as shipping');
  });

  it('the page moves focus into the billing form, again on a second tap, and the message stands under that form', async () => {
    const form = await openBilling();
    form.onChanged(true);
    await settle();
    const focused: string[] = [];
    const box = { required: true, value: '', focus: () => { focused.push('pin'); }, scrollIntoView: () => {} };
    const area = elements(render()).find((e) => e.type === 'div' && props(e).ref && elements(props(e).children).some((c) => props(c).id === 'checkout-billing-heading'))!;
    (props(area).ref as { current: unknown }).current = block(box);
    await pay();
    await pay();
    expect(focused).toEqual(['pin', 'pin']);
    const page = elements(render());
    expect(page.findIndex((e) => props(e).role === 'alert')).toBeGreaterThan(page.findIndex((e) => e.type === AddressForm));
  });
});

describe('the form says whether something in it was changed', () => {
  type Initial = Parameters<typeof AddressForm>[0]['initial'];
  const HOME = { id: 'addr-1', name: 'Asha Rao', line1: '1 Test Lane', line2: '2nd floor', city: 'Hyderabad', state: 'Telangana', pincode: '500034' };
  let initial: Initial;
  let last: boolean | undefined;
  let nameGiven: string;
  const form = () => {
    hooks.on = true;
    hooks.at = 0;
    try { return AddressForm({ initial, defaultName: nameGiven, onSubmit: () => {}, onChanged: (c) => { last = c; } }); } finally { hooks.on = false; }
  };
  /** Draw the form, and let it tell the page. */
  const told = () => {
    const teller = elements(form()).find((e) => props(e).onChanged)!;
    const kept = { slots: hooks.slots, at: hooks.at };
    Object.assign(hooks, { on: true, at: 0, slots: [] });
    try { (teller.type as (p: unknown) => unknown)(teller.props); (hooks.slots as Effect[])[0].fn(); } finally { Object.assign(hooks, { on: false, ...kept }); }
    return last;
  };
  const type = (label: string, v: string) => (props(elements(form()).find((e) => props(e).label === label)!).onChange as (v: string) => void)(v);

  beforeEach(() => {
    initial = undefined;
    last = undefined;
    nameGiven = 'Asha Rao';
    vi.stubGlobal('fetch', async () => json(200, [{ PostOffice: [{ District: 'Bengaluru', State: 'Karnataka' }] }]));
  });

  it('a prefilled name is not a change, also when the name on the page changes later', () => {
    expect(told()).toBe(false);
    nameGiven = 'Asha R';
    expect(told()).toBe(false);
  });

  it.each([['Nickname (optional)', 'Home'], ['Full Name', 'Ravi'], ['Pincode', '5'], ['Address Line 1', '1 Test Lane'], ['Address Line 2 (optional)', 'x'], ['City', 'Hyderabad'], ['State', 'Telangana'], ['GSTIN (optional — for a GST invoice)', '3']])('a new address, typed in %s: changed', (label, value) => {
    told();
    type(label, value);
    expect(told()).toBe(true);
  });

  it('a new address emptied again: not changed, also when the prefilled name went and the PIN had filled the city', async () => {
    type('Pincode', '560001');
    await wait();
    type('Full Name', '');
    expect(told()).toBe(true);
    type('Pincode', '');
    expect(told()).toBe(false);
  });

  it('spaces only are nothing typed', () => {
    type('Address Line 1', '  ');
    expect(told()).toBe(false);
  });

  it('an edit: untouched is no change, a cleared box is one, and the old value typed back is none', () => {
    initial = HOME;
    expect(told()).toBe(false);
    type('Address Line 2 (optional)', '');
    expect(told()).toBe(true);
    type('Address Line 2 (optional)', '2nd floor');
    expect(told()).toBe(false);
  });

  it('the default mark is a change', () => {
    initial = HOME;
    const box = elements(form()).find((e) => props(e).type === 'checkbox')!;
    (props(box).onChange as (e: unknown) => void)({ target: { checked: true } });
    expect(told()).toBe(true);
  });

  it('Account passes nothing, and gets the form it had', () => {
    hooks.on = true;
    hooks.at = 0;
    const plain = AddressForm({ onSubmit: () => {} });
    hooks.on = false;
    expect(elements(plain).filter((e) => 'onChanged' in props(e))).toEqual([]);
  });
});
