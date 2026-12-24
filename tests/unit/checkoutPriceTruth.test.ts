import { isValidElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SF-S2/S6 on the real Checkout page: fresh settings on arrival, and no order
 * or Razorpay window at a total the shopper has not seen. The page's hooks are
 * run by hand, as in sf09CheckoutFields.test.ts (the suite has no DOM).
 * All money in paise.
 */

type Effect = { fn: () => unknown; deps?: unknown[]; ran?: unknown[]; pending: boolean };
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
      return [v, (next: unknown) => { hooks.slots[k] = typeof next === 'function' ? (next as (p: unknown) => unknown)(hooks.slots[k]) : next; }];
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
  useLocation: () => ({ key: shop.visit }),
}));

const VARIANT = '22222222-2222-4222-8222-222222222222';
const ITEM = { productId: 'p1', sizeId: VARIANT, quantity: 2, name: 'Vanilla Beans', sizeLabel: '5 beans', unitPriceInPaise: 40_000, image: '', sku: 'VAN-5' };
const HOME = { id: 'addr-1', label: 'Home', name: 'Asha Rao', line1: '1 Test Lane', line2: null, city: 'Test City', state: 'Test State', pincode: '500001', gstin: null, is_default: true, created_at: '2026-12-01T06:00:00Z' };
const shop = vi.hoisted(() => ({
  visit: 'visit-1',
  items: [] as unknown[],
  prices: null as Map<string, number> | null,
  stored: null as Record<string, unknown> | null,
  attempt: null as { current: Record<string, unknown> } | null,
  lock: null as { current: boolean } | null,
  here: { current: new AbortController() },
  purchases: [] as Record<string, unknown>[],
  prepaid: null as { onConfirmed(o: unknown, paid: unknown[]): void } | null,
}));

vi.mock('../../src/context/CartContext', () => ({
  useCart: () => ({
    items: shop.items, clear: () => {}, subtotal: 80_000, stock: null, setMaxQty: () => {}, refreshStock: () => {},
    changeItems: (fn: (i: unknown[]) => unknown[]) => { shop.items = fn(shop.items); }, removedLines: [], dismissRemovedLines: () => {},
  }),
}));
vi.mock('../../src/lib/livePrices', () => ({ readLiveVariants: async () => shop.prices }));
const USER = { id: 'u1', email: 'asha@example.test' };
const PROFILE = { id: 'u1', name: 'Asha Rao', phone: '9848022338', email: 'asha@example.test' };
vi.mock('../../src/context/AuthContext', () => ({ AuthPending: () => null, useAuth: () => ({ user: USER, profile: PROFILE, loading: false }) }));
const supabase = vi.hoisted(() => () => ({ API_URL: 'https://admin.example.test', RAZORPAY_KEY_ID: 'rzp_test_x', isSupabaseConfigured: true, supabase: {} }));
vi.mock('../../src/lib/supabase', supabase);
vi.mock('../../src/lib/supabase.js', supabase);
vi.mock('../../src/lib/apiAuth', async (original) => ({ ...(await original<object>()), authHeader: async () => ({ Authorization: 'Bearer test-token' }) }));
vi.mock('../../src/lib/addresses', async (original) => ({ ...(await original<object>()), listAddresses: async () => [HOME] }));
vi.mock('../../src/lib/delivery', async (original) => ({
  ...(await original<object>()), checkDelivery: async () => ({ deliverable: true, codAllowed: true }), rememberPincode: () => {},
}));
vi.mock('../../src/lib/analytics', () => ({ trackBeginCheckout: () => {}, trackPurchase: (o: Record<string, unknown>) => { shop.purchases.push(o); } }));
vi.mock('../../src/lib/userStorage', async (original) => ({ ...(await original<object>()), browserStores: () => ({ local: null, session: null }) }));
vi.mock('../../src/pages/useCheckoutResume', () => ({
  useCheckoutResume: (a: { attempt: { current: Record<string, unknown> }; submitLock: { current: boolean } }) => {
    if (shop.stored) { a.attempt.current = shop.stored; shop.stored = null; }
    shop.attempt = a.attempt;
    shop.lock = a.submitLock;
    return { notice: null, checking: null };
  },
}));
vi.mock('../../src/pages/usePrepaidCheckout', () => ({
  usePrepaidCheckout: (a: typeof shop.prepaid) => {
    shop.prepaid = a;
    return { result: null, here: shop.here, load: () => [], save: () => {}, forget: () => {}, settle: () => {}, confirming: () => {} };
  },
}));

const { Checkout } = await import('../../src/pages/Checkout');
const { TotalChangedDialog } = await import('../../src/components/ConfirmDialog');
const { attemptSignature } = await import('../../src/lib/checkout');
const { loadStoreConfig, resetStoreConfigCache, ORDERING_CLOSED_MESSAGE } = await import('../../src/lib/storeConfig');
const { shippingInTotal } = await import('../../src/lib/cartSummary');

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
async function settle(): Promise<ReactElement | null> {
  for (let pass = 0; pass < 8; pass++) {
    render();
    const due = (hooks.slots as Effect[]).filter((s) => s && typeof s === 'object' && 'pending' in s && s.pending);
    if (!due.length) break;
    for (const e of due) { e.pending = false; e.ran = e.deps ?? []; e.fn(); }
    await tick();
  }
  return render();
}
const button = (tree: ReactElement | null) => elements(tree).find((e) => e.type === 'button' && /^(Pay|Place order) — /.test(text(e).trim()));
const dialog = () => {
  const el = elements(render()).find((e) => e.type === TotalChangedDialog);
  return el ? (props(el) as unknown as { totalPaise: number; onAgree(): void; onClose(): void }) : null;
};
const press = async () => { void (props(button(render())!).onClick as () => Promise<void>)(); await tick(); };
const chooseCod = async () => {
  (props(elements(render()).find((e) => props(e).testId === 'payment-cod')!).onSelect as () => void)();
  await settle();
};

const ADMIN = { freeShippingPaise: 120_000, flatShippingPaise: 9_900, codSurchargePaise: 5_000, returnWindowDays: 7, orderingOpen: true, maxQtyPerItem: null };
const PAGE_ONLINE = 89_900; // 2 × 40,000 + 9,900
const PAGE_COD = 94_900;    // + 5,000
let admin: () => Response;
let codOn: boolean;
let order: Record<string, unknown>;
let orders: Record<string, unknown>[];
let windows: { amount: number; handler(): void }[];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  Object.assign(hooks, { on: false, at: 0, slots: [] });
  Object.assign(shop, { visit: 'visit-1', items: [ITEM], prices: new Map([[VARIANT, 40_000]]), stored: null, here: { current: new AbortController() }, purchases: [] });
  resetStoreConfigCache();
  admin = () => json(ADMIN);
  codOn = true;
  orders = [];
  windows = [];
  order = { orderId: 'o1', orderNumber: 'C36-1', amount: PAGE_COD, payment_method: 'cod' };
  vi.stubGlobal('window', {
    setTimeout, clearTimeout,
    Razorpay: class { o: { amount: number; handler(): void }; constructor(o: { amount: number; handler(): void }) { this.o = o; } on() {} open() { windows.push(this.o); } },
  });
  vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
    if (url === 'https://admin.example.test/api/public/config') return admin();
    if (url === '/api/public/config') return json({ handlingDays: 1, codEnabled: codOn });
    if (url === 'https://admin.example.test/api/orders/create') { orders.push(JSON.parse(init!.body!)); return json(order); }
    throw new Error(`unexpected request: ${url}`);
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('opening checkout reads the settings again', () => {
  it('open to closed: the shopper sees the closed page', async () => {
    await loadStoreConfig();
    admin = () => json({ ...ADMIN, orderingOpen: false });
    expect(text(await settle())).toContain(ORDERING_CLOSED_MESSAGE);
  });

  it('closed to open: the form comes back', async () => {
    admin = () => json({ ...ADMIN, orderingOpen: false });
    await loadStoreConfig();
    admin = () => json(ADMIN);
    expect(button(await settle())).toBeTruthy();
  });

  it('the new fee is in the total, and the form stays up while it loads', async () => {
    await loadStoreConfig();
    admin = () => json({ ...ADMIN, flatShippingPaise: 14_900 });
    expect(text(button(render()))).toContain('899');
    expect(text(button(await settle()))).toContain('949');
  });

  it('the drawer\'s Checkout button, tapped on checkout itself, reads them again too', async () => {
    expect(text(button(await settle()))).toContain('899');
    admin = () => json({ ...ADMIN, flatShippingPaise: 14_900 });
    expect(text(button(await settle()))).toContain('899'); // the same visit reads once
    shop.visit = 'visit-2'; // the page stays up: only the location key changes
    expect(text(button(await settle()))).toContain('949');
  });
});

describe('an older unpaid order, paid again', () => {
  const resumed = async (amount: number) => {
    shop.stored = {
      key: 'old-key-1', orderId: 'o1', orderNumber: 'C36-1', amount, placedAt: Date.now(), paymentMethod: 'prepaid',
      signature: attemptSignature({ items: [ITEM], shipAddressId: 'addr-1', billAddressId: 'addr-1', paymentMethod: 'prepaid', name: 'Asha Rao', phone: '9848022338' }),
    };
    order = { orderId: 'o1', orderNumber: 'C36-1', razorpayOrderId: 'order_1', amount, payment_method: 'prepaid' };
    await settle();
    await press();
  };

  it('same amount: Razorpay opens without a question', async () => {
    await resumed(PAGE_ONLINE);
    expect(dialog()).toBeNull();
    expect(windows.map((w) => w.amount)).toEqual([PAGE_ONLINE]);
  });

  it('another amount: asks first. No opens nothing, frees the button and keeps the order', async () => {
    await resumed(79_900);
    expect(dialog()?.totalPaise).toBe(79_900);
    expect(windows).toEqual([]);
    dialog()!.onClose();
    await tick();
    expect(dialog()).toBeNull();
    expect(windows).toEqual([]);
    expect(shop.lock!.current).toBe(false);
    expect(text(button(render()))).toMatch(/^\s*Pay — /);
    expect(shop.attempt!.current).toMatchObject({ key: 'old-key-1', orderId: 'o1' });
    // The next tap sends the same key: the same order, never a second one.
    await press();
    expect(orders.map((o) => o.idempotencyKey)).toEqual(['old-key-1', 'old-key-1']);
  });

  it('Yes opens Razorpay once, at the order\'s own amount; the purchase uses that amount', async () => {
    await resumed(84_900);
    dialog()!.onAgree();
    await tick();
    expect(windows.map((w) => w.amount)).toEqual([84_900]);
    windows[0].handler();
    expect(shop.purchases).toHaveLength(1);
    expect(shop.purchases[0]).toMatchObject({ orderNumber: 'C36-1', totalPaise: 84_900, shippingPaise: 4_900 });
  });

  it('signing out during the question closes it and opens nothing', async () => {
    await resumed(79_900);
    shop.here.current.abort('account changed');
    await tick();
    expect(dialog()).toBeNull();
    expect(windows).toEqual([]);
    expect(shop.lock!.current).toBe(false);
  });
});

describe('cash on delivery', () => {
  const placeCod = async () => { await settle(); await chooseCod(); };

  it('same total: posts without a question, and sends no purchase event', async () => {
    await placeCod();
    await press();
    expect(dialog()).toBeNull();
    expect(orders).toHaveLength(1);
    expect(shop.purchases).toEqual([]);
  });

  it('a new price: asks before any POST. No sends nothing; Yes posts once', async () => {
    await placeCod();
    shop.prices = new Map([[VARIANT, 45_000]]);
    await press();
    expect(dialog()?.totalPaise).toBe(PAGE_COD + 10_000);
    expect(orders).toEqual([]);
    dialog()!.onClose();
    await tick();
    expect(orders).toEqual([]);
    expect(shop.lock!.current).toBe(false);
    await press();
    dialog()!.onAgree();
    await tick();
    expect(orders).toHaveLength(1);
  });

  it('a new COD fee: asks too', async () => {
    await placeCod();
    admin = () => json({ ...ADMIN, codSurchargePaise: 7_500 });
    await press();
    expect(dialog()?.totalPaise).toBe(PAGE_COD + 2_500);
    expect(orders).toEqual([]);
  });

  it('prices and settings can\'t be read: the order still goes to the server', async () => {
    await placeCod();
    shop.prices = null;
    admin = () => json({}, 500);
    await press();
    expect(dialog()).toBeNull();
    expect(orders).toHaveLength(1);
  });

  it('switched off, or the shop closed, since the page opened: nothing is posted', async () => {
    await placeCod();
    admin = () => json({ ...ADMIN, orderingOpen: false });
    await press();
    expect(orders).toEqual([]);
    expect(shop.lock!.current).toBe(false);
    admin = () => json(ADMIN);
    await loadStoreConfig();
    Object.assign(hooks, { at: 0, slots: [] });
    await placeCod();
    codOn = false;
    await press();
    expect(orders).toEqual([]);
  });
});

describe('shipping in a purchase event', () => {
  it('is what the server total holds above the goods, never below 0', () => {
    expect(shippingInTotal(89_900, [{ unitPricePaise: 40_000, quantity: 2 }])).toBe(9_900);
    expect(shippingInTotal(80_000, [{ unitPricePaise: 40_000, quantity: 2 }])).toBe(0);
    expect(shippingInTotal(70_000, [{ unitPricePaise: 40_000, quantity: 2 }])).toBe(0);
  });

  it('the newer online path sends the same thing as before', async () => {
    await settle();
    shop.prepaid!.onConfirmed({ id: 'o2', orderNumber: 'C36-2', totalPaise: 49_900 }, [{ variantId: VARIANT, qty: 1 }]);
    expect(shop.purchases).toEqual([expect.objectContaining({ orderNumber: 'C36-2', totalPaise: 49_900, shippingPaise: 9_900 })]);
  });
});
