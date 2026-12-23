import { isValidElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SF-09 · what checkout posts is the same before and after the field changes.
 *
 * The shopper types a name and a phone number on the real Checkout page and
 * presses the button; the test reads the request body, as text, at both
 * endpoints: POST /api/checkout/start (online) and POST /api/orders/create
 * (cash on delivery). The expected bodies are literals, and this file passes
 * unchanged on the commit before SF-09 (c1b8ea2).
 *
 * The suite has no DOM (see sf10aAccountTrack.test.ts): the page's own hooks
 * are run by hand and the fields are found by their label in the element tree.
 */

type Effect = { fn: () => unknown; deps?: unknown[]; ran?: unknown[]; pending: boolean };
const hooks = vi.hoisted(() => ({ on: false, at: 0, slots: [] as unknown[] }));
const sent = vi.hoisted(() => ({ requests: [] as { url: string; method?: string; body?: string }[] }));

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
      return [v, (next: unknown) => { hooks.slots[k] = typeof next === 'function' ? (next as (p: unknown) => unknown)(hooks.slots[k]) : next; }];
    },
    useRef: (init: unknown) => (hooks.on ? slot(() => ({ current: init })).v : real.useRef(init)),
    useMemo: (fn: () => unknown, deps: unknown[]) => (hooks.on ? fn() : real.useMemo(fn, deps)),
    useCallback: (fn: () => unknown, deps: unknown[]) => (hooks.on ? fn : real.useCallback(fn, deps)),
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
  useLocation: () => ({ key: 'visit-1' }),
}));

const VARIANT = '22222222-2222-4222-8222-222222222222';
const HOME = { id: 'addr-1', label: 'Home', name: 'Asha Rao', line1: '1 Test Lane', line2: null, city: 'Test City', state: 'Test State', pincode: '500001', gstin: null, is_default: true, created_at: '2026-12-01T06:00:00Z' };
const account = vi.hoisted(() => ({ profile: null as Record<string, unknown> | null }));

vi.mock('../../src/context/CartContext', () => ({
  useCart: () => ({
    items: [{ productId: 'p1', sizeId: '22222222-2222-4222-8222-222222222222', quantity: 2, name: 'Vanilla Beans', sizeLabel: '5 beans', unitPriceInPaise: 89_900, image: '', sku: 'VAN-5' }],
    clear: () => {}, changeItems: () => {}, subtotal: 179_800, stock: null, setMaxQty: () => {}, refreshStock: () => {},
    removedLines: [], dismissRemovedLines: () => {},
  }),
}));
vi.mock('../../src/context/AuthContext', () => ({
  AuthPending: () => null,
  useAuth: () => ({ user: { id: 'u1', email: 'asha@example.test' }, profile: account.profile, loading: false }),
}));
vi.mock('../../src/lib/supabase', () => ({ API_URL: 'https://admin.example.test', RAZORPAY_KEY_ID: 'rzp_test_x', isSupabaseConfigured: true, supabase: {} }));
vi.mock('../../src/lib/apiAuth', async (original) => ({
  ...(await original<typeof import('../../src/lib/apiAuth')>()),
  authHeader: async () => ({ Authorization: 'Bearer test-token' }),
}));
vi.mock('../../src/lib/storeConfig', async (original) => {
  const real = await original<typeof import('../../src/lib/storeConfig')>();
  return { ...real, useStoreConfig: () => ({ ...real.DEFAULT_CONFIG, codEnabled: true, orderingOpen: true }) };
});
vi.mock('../../src/lib/addresses', async (original) => ({
  ...(await original<typeof import('../../src/lib/addresses')>()),
  listAddresses: async () => [HOME],
}));
vi.mock('../../src/lib/delivery', async (original) => ({
  ...(await original<typeof import('../../src/lib/delivery')>()),
  checkDelivery: async () => ({ deliverable: true, codAllowed: true }),
  rememberPincode: () => {},
}));
vi.mock('../../src/lib/codGate', async (original) => ({
  ...(await original<typeof import('../../src/lib/codGate')>()),
  fetchCodEnabled: async () => true,
}));
vi.mock('../../src/lib/checkout', async (original) => ({
  ...(await original<typeof import('../../src/lib/checkout')>()),
  newIdempotencyKey: () => 'key-1',
}));
vi.mock('../../src/lib/analytics', () => ({ trackBeginCheckout: () => {}, trackPurchase: () => {} }));
vi.mock('../../src/lib/userStorage', async (original) => ({
  ...(await original<typeof import('../../src/lib/userStorage')>()),
  browserStores: () => ({ local: null, session: null }),
}));
vi.mock('../../src/pages/useCheckoutResume', () => ({ useCheckoutResume: () => ({ notice: null, checking: null }) }));
vi.mock('../../src/pages/usePrepaidCheckout', () => {
  const here = { current: new AbortController() };
  return {
    finishedOnReturn: () => false,
    usePrepaidCheckout: () => ({ result: null, here, load: () => [], save: () => {}, forget: () => {}, settle: () => {}, confirming: () => {} }),
  };
});

const { Checkout } = await import('../../src/pages/Checkout');
const { PHONE_INVALID_MESSAGE, PHONE_REQUIRED_MESSAGE } = await import('../../src/lib/phone');

type Props = Record<string, unknown> & { children?: unknown };
const props = (el: ReactElement) => el.props as Props;
const tick = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };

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

function render(): ReactElement | null {
  hooks.on = true;
  hooks.at = 0;
  try { return (Checkout as () => ReactElement | null)(); } finally { hooks.on = false; }
}
/** Render, then run the effects whose inputs changed, until the page settles. */
async function settle(): Promise<ReactElement | null> {
  for (let pass = 0; pass < 6; pass++) {
    render();
    const due = (hooks.slots as Effect[]).filter((s) => s && typeof s === 'object' && 'pending' in s && s.pending);
    if (!due.length) break;
    for (const e of due) { e.pending = false; e.ran = e.deps ?? []; e.fn(); }
    await tick();
  }
  return render();
}

const field = (tree: ReactElement | null, label: string) => {
  const el = elements(tree).find((e) => props(e).label === label);
  if (!el) throw new Error(`no "${label}" field on the checkout page`);
  return props(el) as { value: string; onChange: (v: string) => void };
};
const alertText = (tree: ReactElement | null) => text(elements(tree).find((e) => props(e).role === 'alert'));

/** Type the contact details, choose how to pay, press the button. Returns the page afterwards. */
async function checkOut(contact: { name: string; phone: string }, pay: 'online' | 'cod'): Promise<ReactElement | null> {
  let tree = await settle();
  field(tree, 'Full Name').onChange(contact.name);
  tree = render();
  field(tree, 'Phone').onChange(contact.phone);
  tree = render();
  if (pay === 'cod') {
    const cod = elements(tree).find((e) => props(e).testId === 'payment-cod');
    (props(cod!).onSelect as () => void)();
    tree = await settle();
  }
  const button = elements(tree).find((e) => e.type === 'button' && /^(Pay|Place order) — /.test(text(e).trim()));
  await (props(button!).onClick as () => Promise<void>)();
  await tick();
  return render();
}

const posted = (path: string) => sent.requests.filter((r) => r.url === `https://admin.example.test${path}`);

beforeEach(() => {
  Object.assign(hooks, { on: false, at: 0, slots: [] });
  sent.requests = [];
  account.profile = null;
  vi.stubGlobal('window', { Razorpay: class {} });
  vi.stubGlobal('fetch', async (input: unknown, init?: { method?: string; body?: string }) => {
    sent.requests.push({ url: String(input), method: init?.method, body: init?.body });
    // The server refuses: the test only reads what was sent.
    return new Response(JSON.stringify({ error: 'Refused by the test.' }), { status: 400, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

/** The same number, the ways shoppers type it. Each was accepted before SF-09. */
const TYPED = ['9848022338', '+91 98480 22338', '+919848022338', '98480 22338', '098480-22338', '919848022338', '(98480) 22338'];

describe('online payment: POST /api/checkout/start', () => {
  it.each(TYPED)('typing %j posts the same body as before', async (phone) => {
    await checkOut({ name: 'Asha Rao', phone }, 'online');
    const [req, ...more] = posted('/api/checkout/start');
    expect(more).toEqual([]);
    expect(req.method).toBe('POST');
    expect(req.body).toBe(`{"items":[{"variantId":"${VARIANT}","qty":2}],"shipAddressId":"addr-1","billAddressId":"addr-1","customerName":"Asha Rao","customerPhone":"9848022338"}`);
    expect(posted('/api/orders/create')).toEqual([]);
  });
});

describe('cash on delivery: POST /api/orders/create', () => {
  it.each(TYPED)('typing %j posts the same body as before', async (phone) => {
    await checkOut({ name: 'Asha Rao', phone }, 'cod');
    const [req, ...more] = posted('/api/orders/create');
    expect(more).toEqual([]);
    expect(req.method).toBe('POST');
    expect(req.body).toBe(`{"items":[{"variantId":"${VARIANT}","qty":2}],"shipAddressId":"addr-1","billAddressId":"addr-1","customerName":"Asha Rao","customerPhone":"9848022338","paymentMethod":"cod","idempotencyKey":"key-1"}`);
    expect(posted('/api/checkout/start')).toEqual([]);
  });
});

describe('a number that is not an Indian mobile is still refused, and nothing is posted', () => {
  it.each([
    ['12345', PHONE_INVALID_MESSAGE],
    ['5848022338', PHONE_INVALID_MESSAGE],
    ['9999999999', PHONE_INVALID_MESSAGE],
    ['', PHONE_REQUIRED_MESSAGE],
  ])('typing %j', async (phone, message) => {
    for (const pay of ['online', 'cod'] as const) {
      Object.assign(hooks, { at: 0, slots: [] });
      const tree = await checkOut({ name: 'Asha Rao', phone }, pay);
      expect(alertText(tree)).toBe(message);
    }
    expect(posted('/api/checkout/start')).toEqual([]);
    expect(posted('/api/orders/create')).toEqual([]);
  });
});

describe('the phone saved on the account', () => {
  it('is posted as it was before when the shopper does not touch the field', async () => {
    account.profile = { id: 'u1', name: 'Asha Rao', phone: '9848022338', email: 'asha@example.test' };
    const tree = await settle();
    const button = elements(tree).find((e) => e.type === 'button' && /^Pay — /.test(text(e).trim()));
    await (props(button!).onClick as () => Promise<void>)();
    await tick();
    expect(posted('/api/checkout/start').map((r) => r.body)).toEqual([
      `{"items":[{"variantId":"${VARIANT}","qty":2}],"shipAddressId":"addr-1","billAddressId":"addr-1","customerName":"Asha Rao","customerPhone":"9848022338"}`,
    ]);
  });
});
