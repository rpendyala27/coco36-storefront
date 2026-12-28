import { isValidElement, type ReactElement } from 'react';
import { AuthRetryableFetchError } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SA-13 · everything around the checkout page on a bad connection: the time
 * limits, the words, the PIN box, the drawer's checkout button and the return
 * request. The page itself is in sa13Checkout.test.ts. No DOM: each
 * component's hooks are run by hand, on a fake clock.
 */

type Slot = { value?: unknown; deps?: unknown[]; stop?: unknown };
const rt = vi.hoisted(() => ({ on: false, slots: [] as Slot[], at: 0, due: [] as (() => void)[] }));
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
    useId: () => (rt.on ? `id-${rt.at++}` : real.useId()),
    useEffect: (fn: () => unknown, deps?: unknown[]) => {
      if (!rt.on) return real.useEffect(fn as () => void, deps);
      const s = next(() => ({}));
      if (s.deps && deps && !deps.some((v, i) => !Object.is(v, s.deps![i]))) return undefined;
      s.deps = deps;
      rt.due.push(() => { if (typeof s.stop === 'function') s.stop(); s.stop = fn(); });
      return undefined;
    },
  };
});

vi.mock('react-dom', async (original) => ({ ...(await original<typeof import('react-dom')>()), createPortal: (node: unknown) => node }));

const world = vi.hoisted(() => ({
  session: null as unknown as () => Promise<unknown>,
  went: [] as string[],
  isOpen: true,
  stock: null as unknown as () => Promise<unknown>,
  problems: [] as unknown[],
}));
vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => (to: string) => { world.went.push(to); },
  useParams: () => ({ id: '11111111-1111-4111-8111-111111111111' }),
}));
const user = vi.hoisted(() => ({ id: 'u1', email: 'asha@example.test' }));
vi.mock('../../src/context/AuthContext', () => ({ AuthPending: () => null, useAuth: () => ({ user, loading: false }) }));
vi.mock('../../src/context/CartContext', () => ({
  useCart: () => ({ items: [], isOpen: world.isOpen, checkStock: () => world.stock(), changeItems: () => {} }),
}));
vi.mock('../../src/lib/supabase', () => {
  const order = {
    id: '11111111-1111-4111-8111-111111111111', order_number: 'SO-A', status: 'delivered', payment_method: 'prepaid', channel: 'W', placed_at: '2026-12-08T06:00:00Z',
    subtotal_paise: 1, shipping_paise: 0, total_paise: 1, items: [], shipping: null, shipment: null, invoice: [], bill: null,
  };
  const q: Record<string, unknown> = { maybeSingle: async () => ({ data: order, error: null }) };
  for (const m of ['select', 'eq']) q[m] = () => q;
  return { API_URL: 'https://admin.example.test', isSupabaseConfigured: true, supabase: { from: () => q, auth: { getSession: () => world.session(), updateUser: async () => ({}) } } };
});
vi.mock('../../src/lib/sentry', () => ({ reportCheckoutProblem: (...p: unknown[]) => { world.problems.push(p); } }));

const { authHeader } = await import('../../src/lib/apiAuth');
const { fetchCodEnabled } = await import('../../src/lib/codGate');
const { checkDelivery, forgetPincode, joinWaitlist, rememberPincode, savedPincode } = await import('../../src/lib/delivery');
const { sendEnquiry } = await import('../../src/lib/enquiryForm');
const { findPlacedOrder } = await import('../../src/lib/checkout');
const { payPrepaid, startCheckout } = await import('../../src/lib/prepaidCheckout');
const { loadOwnSettlementLines } = await import('../../src/lib/accountSettlement');
const { updateOwnProfile } = await import('../../src/lib/profile');
const { keepsOrderKey, leavesOrderUnknown, shopperError } = await import('../../src/lib/shopperErrors');
const { withTimeLimit } = await import('../../src/lib/timeLimit');
const { AddressForm } = await import('../../src/components/AddressForm');
const { CheckDelivery, DeliveryAnswer } = await import('../../src/components/CheckDelivery');
const { CheckoutButton } = await import('../../src/components/CheckoutButton');
const { NotifyMe } = await import('../../src/components/NotifyMe');
const { NOTIFY_UNAVAILABLE } = await import('../../src/content/notifyCopy');
const { AccountOrderDetail } = await import('../../src/pages/AccountOrderDetail');

type Props = Record<string, any>;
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
/** Put a component on screen; `see()` is what it shows now. */
async function show(component: (p: any) => unknown, p: Props = {}) {
  Object.assign(rt, { slots: [], at: 0, due: [] });
  const see = (): unknown => { rt.on = true; rt.at = 0; try { return component(p); } finally { rt.on = false; } };
  const settle = async () => {
    for (let i = 0; i < 6; i++) { see(); for (const e of rt.due.splice(0)) e(); await wait(); }
  };
  await settle();
  const find = (ok: (el: ReactElement) => boolean) => elements(see()).find(ok);
  return {
    settle, find, all: () => elements(see()),
    button: (label: string) => find((e) => e.type === 'button' && text(e).includes(label)),
    leave: () => { for (const s of rt.slots) if (typeof s.stop === 'function') s.stop(); },
  };
}

const never = () => new Promise<never>(() => {});
const lost = async () => { throw new TypeError('Failed to fetch'); };
const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
const signedIn = async () => ({ data: { session: { access_token: 'tok' } }, error: null });
const offline = async () => ({ data: { session: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) });

let answer: (url: string) => Promise<Response>;
let sent: { url: string; body?: string; signal?: AbortSignal }[];
beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(world, { session: signedIn, went: [], isOpen: true, stock: async () => null, problems: [] });
  answer = never;
  sent = [];
  vi.stubGlobal('fetch', (url: unknown, init?: { body?: string; signal?: AbortSignal }) => {
    sent.push({ url: String(url), body: init?.body, signal: init?.signal });
    return answer(String(url));
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('withTimeLimit', () => {
  it('stops waiting at the limit, also for work that ignores the signal, and tells the work', async () => {
    let signal!: AbortSignal;
    const done = vi.fn();
    withTimeLimit(5_000, (s) => { signal = s; return never(); }).catch(done);
    await wait(4_999);
    expect(done).not.toHaveBeenCalled();
    await wait(1);
    expect(done).toHaveBeenCalledOnce();
    expect(signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves no timer after an answer or an error', async () => {
    expect(await withTimeLimit(5_000, async () => 7)).toBe(7);
    await expect(withTimeLimit(5_000, lost)).rejects.toThrow('Failed to fetch');
    expect(vi.getTimerCount()).toBe(0);
  });
});

const PAY = { items: [{ variantId: 'v', qty: 2 }], shipAddressId: 's', billAddressId: 'b', customerName: 'Asha', customerPhone: '9848022338' };
const ENQUIRY = { source: 'trade', name: 'Asha Rao', email: 'asha@example.test', message: 'Hello.' } as const;
const NOT_STARTED = "We couldn't start the payment. Nothing was charged. Please try again.";
const said = (p: Promise<unknown>) => p.catch((e: Error) => e.message);

describe('a call that never answers', () => {
  it.each([
    ['checkout/start', 15_000, async () => { const r = await startCheckout(PAY); return (r as unknown as { event: { message: string } }).event.message; }, NOT_STARTED],
    ['an enquiry', 15_000, () => sendEnquiry(ENQUIRY), "We couldn't send this. Please try again in a minute."],
    ['the PIN waitlist', 15_000, () => said(joinWaitlist('asha@example.test', '500001')), "We couldn't save that. Please try again."],
    ['a delivery check', 5_000, () => said(checkDelivery('500001')), "We couldn't check delivery right now. Please try again."],
    ['cod.enabled', 5_000, () => fetchCodEnabled(), false],
  ] as const)('%s gives up at its limit, and the retry sends the same', async (_what, ms, call, result) => {
    for (let round = 0; round < 2; round++) {
      const done = vi.fn();
      void (call() as Promise<unknown>).then(done);
      await wait(ms - 1);
      expect(done).not.toHaveBeenCalled();
      await wait(1);
      expect(done).toHaveBeenCalledWith(result);
      expect(vi.getTimerCount()).toBe(0);
    }
    expect(sent).toHaveLength(2);
    expect(sent[0].signal!.aborted).toBe(true);
    expect([sent[1].url, sent[1].body]).toEqual([sent[0].url, sent[0].body]);
  });

  it('the PIN lookup in the address form: 5 seconds, then type it yourself', async () => {
    const form = await show(AddressForm, { onSubmit: () => {}, busy: false, submitLabel: 'Save' });
    const hint = () => text(form.all().filter((e) => props(e).role === 'status'));
    (props(form.find((e) => props(e).name === 'postal-code' || /PIN/i.test(props(e).label ?? ''))!).onChange as (v: string) => void)('500001');
    await wait(4_999);
    const before = hint();
    await wait(1);
    expect(hint()).not.toBe(before);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('"Notify me" on a product: its own sentence, and a button that works', async () => {
    vi.stubGlobal('document', { body: { style: {} }, documentElement: { style: {} }, addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal('window', { scrollY: 0, scrollTo() {} });
    const box = await show(NotifyMe, { productKey: 'vanilla', productName: 'Vanilla' });
    const form = () => box.all().map(props).find((p) => typeof p.onChange === 'function' && p.fields)!;
    props(box.all().find((e) => e.type === 'button')!).onClick({ preventDefault() {}, stopPropagation() {} });
    await box.settle();
    form().onChange({ email: 'asha@example.test', phone: '9848022338' });
    form().onSubmit();
    expect(form().status).toBe('submitting');
    await wait(15_000);
    expect(form().status).toBe('error');
    expect(form().message).toBe(NOTIFY_UNAVAILABLE);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the return request', () => {
  const NOT_SENT = "We couldn't send your request. Check your connection and try again.";
  const open = async () => {
    answer = json(200, {});
    const page = await show(AccountOrderDetail);
    props(page.button('Request Return')!).onClick();
    await page.settle();
    sent = [];
    return page;
  };
  it.each([
    ['no answer', never, signedIn, 15_000],
    ['a lost connection', lost, signedIn, 0],
    ['an HTML page', async () => new Response('<html>', { status: 404 }), signedIn, 0],
    ['a 503 page that is not from the API', async () => new Response('<html>', { status: 503 }), signedIn, 0],
    ['a 500', json(500, { error: 'internal text' }), signedIn, 0],
    ['a token that hangs', never, never, 15_000],
    ['a token that cannot be refreshed', never, offline, 0],
  ])('%s: one sentence, a working button, and the same body on the retry', async (_what, reply, session, ms) => {
    const page = await open();
    answer = reply;
    world.session = session;
    for (let round = 0; round < 2; round++) {
      props(page.button('Submit Request')!).onClick();
      await wait(ms);
      expect(page.all().map(text)).toContain(NOT_SENT);
      expect(props(page.button('Submit Request')!).disabled).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    }
    expect(new Set(sent.map((r) => r.body)).size).toBeLessThanOrEqual(1);
  });

  it.each([
    ['its own sentence', 'We could not check this order just now. Please try again in a few minutes.'],
    ['a text that is not for shoppers', 'internal text'],
  ])('a 503 from the API says it could not check the order, not that the connection is bad: %s', async (_what, error) => {
    const page = await open();
    const note = () => page.find((e) => e.type === 'textarea')!;
    props(note()).onChange({ target: { value: 'Two packs were open.' } });
    answer = json(503, { error });
    props(page.button('Submit Request')!).onClick();
    await wait();
    const shown = page.all().map(text);
    expect(shown).toContain('We could not check this order just now. Please try again in a few minutes.');
    for (const wrong of [NOT_SENT, 'internal text']) expect(shown).not.toContain(wrong);
    expect(props(note()).value).toBe('Two packs were open.');
    expect(props(page.button('Submit Request')!).disabled).toBe(false);
  });

  it('a refusal keeps the server\'s sentence, and signed out still says so', async () => {
    const page = await open();
    answer = json(400, { error: 'The return window is over.' });
    props(page.button('Submit Request')!).onClick();
    await wait();
    expect(page.all().map(text)).toContain('The return window is over.');
    world.session = async () => ({ data: { session: null }, error: null });
    props(page.button('Submit Request')!).onClick();
    await wait();
    expect(page.all().map(text)).toContain('Your session has expired. Please sign in again.');
  });
});

describe('the token', () => {
  it('null when signed out, a throw when it could not be refreshed', async () => {
    world.session = async () => ({ data: { session: null }, error: null });
    expect(await authHeader()).toBeNull();
    world.session = offline;
    await expect(authHeader()).rejects.toThrow();
  });

  it('offline: the profile says it was not saved, refunds are unknown and never "no refund"', async () => {
    world.session = offline;
    expect(await updateOwnProfile({ name: 'Asha', phone: '9848022338' })).toEqual({ ok: false, error: 'Could not save your profile. Please try again.' });
    const client = { from: () => { const q: any = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok) }; for (const m of ['select', 'in', 'eq', 'order']) q[m] = () => q; return q; } };
    const lines = await loadOwnSettlementLines(client as never, [{ id: 'o1', cancelReason: null, totalPaise: 100 }]);
    expect(lines.o1.refundsUnknown).toBe(true);
  });
});

describe('findPlacedOrder', () => {
  const client = (reply: () => Promise<unknown>) => {
    const asked: unknown[] = [];
    const q: any = { select: () => q, eq: (c: string, v: string) => { asked.push([c, v]); return q; }, maybeSingle: reply };
    return { asked, from: (t: string) => { asked.push(t); return q; } };
  };
  it('reads the own row by its key', async () => {
    const c = client(async () => ({ data: { id: 'o', order_number: 'C36-1', total_paise: '100', status: 'placed' }, error: null }));
    expect(await findPlacedOrder(c, 'k', 'u1')).toEqual({ kind: 'placed', orderId: 'o', orderNumber: 'C36-1', totalPaise: 100 });
    expect(c.asked).toEqual(['orders', ['idempotency_key', 'k'], ['customer_id', 'u1']]);
  });
  it('without a token it does not read: a guest sees no rows, and that is not "no order"', async () => {
    const c = client(async () => ({ data: null, error: null }));
    expect(await findPlacedOrder(c, 'k', 'u1')).toEqual({ kind: 'none' });
    world.session = async () => ({ data: { session: null }, error: null });
    expect(await findPlacedOrder(c, 'k', 'u1')).toEqual({ kind: 'signed_out' });
    world.session = offline;
    expect(await findPlacedOrder(c, 'k', 'u1')).toEqual({ kind: 'unreadable' });
  });
  it('an error, a throw or no answer in 5 seconds is unreadable', async () => {
    expect(await findPlacedOrder(client(async () => ({ data: null, error: { message: 'x' } })), 'k', 'u1')).toEqual({ kind: 'unreadable' });
    expect(await findPlacedOrder(client(lost), 'k', 'u1')).toEqual({ kind: 'unreadable' });
    const done = vi.fn();
    void findPlacedOrder(client(never), 'k', 'u1').then(done);
    await wait(5_000);
    expect(done).toHaveBeenCalledWith({ kind: 'unreadable' });
  });
});

describe('the words for a refusal', () => {
  const S = 'The sentence of the server.';
  const OURS = 'Our own sentence.';
  const SIGN_IN = 'Your session has expired. Please sign in again to place the order.';
  const WAIT = 'Too many tries. Please wait a few minutes and try again.';
  it.each([
    // Every code in admin lib/orders/db-errors.ts (ordering_closed and checkout_expired never get here).
    [400, 'invalid_items', "Something in your cart can't be ordered. Check your cart and try again."],
    [400, 'invalid_payment_method', OURS],
    [400, 'address_not_found', "We can't find that address any more. Choose or add another one."],
    [400, 'unsupported_country', S], [400, 'invalid_pincode', S], [400, 'unknown_state', S],
    [409, 'variant_unavailable', S], [409, 'insufficient_stock', S], [409, 'product_tax_incomplete', S],
    [409, 'not_deliverable', S], [409, 'item_not_deliverable', S], [409, 'cod_unavailable', S],
    [409, 'cannot_cancel', OURS], [500, 'unknown', OURS],
    // The rest of the list.
    [400, 'max_qty_per_item', S], [409, 'blocked', S], [409, 'no_zone', S], [409, 'item_restricted', S], [409, 'not_serviceable', S],
    [503, 'courier_error', S], [400, 'invalid_gstin', S], [502, 'gateway_error', S], [429, 'rate_limited', S],
    // No code: it could be internal text.
    [400, undefined, OURS], [401, undefined, SIGN_IN], [429, undefined, WAIT], [500, undefined, OURS], [503, undefined, OURS],
  ])('%i %s', (status, code, words) => {
    expect(shopperError({ status, body: { error: S, code } }, OURS)).toBe(words);
  });

  it('a 401, a 429 and a 5xx keep the key of a cash order; nothing else does', () => {
    expect([400, 401, 403, 404, 409, 422, 429, 500, 502, 503].filter(keepsOrderKey)).toEqual([401, 429, 500, 502, 503]);
  });

  it('a 5xx that says nothing about the order leaves it unknown', () => {
    expect(leavesOrderUnknown({ status: 500, body: { error: S, code: 'unknown' } })).toBe(true);
    expect(leavesOrderUnknown({ status: 502, body: {} })).toBe(true);
    expect(leavesOrderUnknown({ status: 502, body: { error: S, code: 'gateway_error' } })).toBe(false);
    expect(leavesOrderUnknown({ status: 503, body: { error: S } })).toBe(false);
    expect(leavesOrderUnknown({ status: 409, body: { error: S, code: 'unknown' } })).toBe(false);
  });

  it.each([
    [400, 'message too long', 'Your message is too long. Please shorten it and try again.'],
    [400, 'invalid email', 'Enter an email address like name@example.com.'],
    [429, 'Too many requests', WAIT],
    [502, 'Email delivery failed', "We couldn't send this. Please try again in a minute."],
  ])('an enquiry: %i %s', async (status, error, words) => {
    answer = json(status, { error });
    expect(await sendEnquiry(ENQUIRY)).toBe(words);
  });
});

describe('what checkout/start tells us about itself', () => {
  it.each([
    ['a 500 with a code', json(500, { error: 'Asha Rao', code: 'unknown' }), [['checkout/start failed', { status: 500, code: 'unknown' }]]],
    ['an HTML page', async () => new Response('<html>', { status: 502 }), [['checkout/start failed', { status: 502, code: undefined }]]],
    ['a yes without a checkout', json(200, {}), [['checkout/start failed', { status: 200, code: undefined }]]],
    ['a lost connection', lost, []],
    ['a refusal', json(409, { error: 'x', code: 'no_zone' }), []],
    ['a closed shop', json(503, { error: 'x', code: 'ordering_closed' }), []],
  ])('%s', async (_what, reply, reported) => {
    answer = reply;
    expect((await startCheckout(PAY)).ok).toBe(false);
    expect(world.problems).toEqual(reported);
  });

  it.each([[10_000, 5_000], [10_500, undefined]])('the paid lines keep their price only when the total is the one on the page (%i)', async (amount, price) => {
    const saved: any[] = [];
    await payPrepaid({
      lines: [{ variantId: 'v', qty: 2, unitPricePaise: 5_000 }], linesTotal: 10_000,
      load: () => [], save: (p) => { saved.push(p); }, forget: () => {}, readStatus: async () => ({ kind: 'signed_out' }),
      start: async () => ({ ok: true, checkoutId: 'c', razorpayOrderId: 'r', amount, holdExpiresAt: new Date(Date.now() + 30 * 60_000).toISOString() }),
      confirmTotal: async () => true, open: () => () => {}, signal: new AbortController().signal, sleeper: () => never, emit: () => {}, now: Date.now, clockOffset: async () => 0,
    });
    expect(saved[0].lines).toEqual([{ variantId: 'v', qty: 2, ...(price && { unitPricePaise: price }) }]);
  });
});

describe('the PIN box', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
    vi.stubGlobal('window', { localStorage });
    vi.stubGlobal('localStorage', localStorage);
  });
  const open = async () => {
    const box = await show(CheckDelivery);
    const type = (v: string) => props(box.find((e) => e.type === 'input')!).onChange({ target: { value: v } });
    const check = () => { void props(box.find((e) => e.type === 'form')!).onSubmit({ preventDefault() {} }); };
    const shown = () => { const a = box.find((e) => e.type === DeliveryAnswer); return a && [props(a).pin, props(a).result.message]; };
    return { ...box, type, check, shown };
  };
  /** Answers per PIN, given by the test. */
  const held = () => {
    const give: Record<string, (body: unknown) => Promise<void>> = {};
    answer = (url) => new Promise((r) => {
      give[/(\d{6})/.exec(url)![1]] = async (body) => { r(new Response(JSON.stringify(body))); await wait(); };
    });
    return give;
  };
  const no = (reason: string) => ({ deliverable: false, codAllowed: false, reason, message: reason });

  it.each([[['500001', '500002']], [['500002', '500001']]])('two questions, answers in the order %j: only the newest shows', async (order) => {
    const give = held();
    const box = await open();
    for (const pin of ['500001', '500002']) { box.type(pin); box.check(); await wait(); }
    for (const pin of order) await give[pin](no(`for ${pin}`));
    expect(box.shown()).toEqual(['500002', 'for 500002']);
  });

  it('the answer goes while another PIN is typed, and belongs to the PIN it was asked for', async () => {
    const give = held();
    const box = await open();
    box.type('500001');
    box.check();
    await give['500001'](no('blocked'));
    expect(box.shown()).toEqual(['500001', 'blocked']);
    box.type('50000');
    expect(box.shown()).toBeUndefined();
  });

  it('a new PIN starts an empty email form', () => {
    const form = (pin: string) => elements(DeliveryAnswer({ pin, result: no('no_zone') as never })).find((e) => typeof e.type === 'function' && props(e).pin)!;
    expect(form('500001').key).toBe('500001');
    expect(form('500002').key).toBe('500002');
  });

  it.each([['courier_error', '500001'], ['blocked', '']])('%s: the saved PIN is then %j', async (reason, left) => {
    const give = held();
    rememberPincode('500001');
    const box = await open();
    box.type('500001');
    box.check();
    await give['500001'](no(reason));
    expect(savedPincode()).toBe(left);
    forgetPincode();
  });

  it('a yes without cash on delivery', () => {
    expect(text(DeliveryAnswer({ pin: '500001', result: { deliverable: true, codAllowed: false } as never }))).toContain(' · pay online only');
  });
});

describe('the checkout button', () => {
  const tapSlowly = async () => {
    let arrive!: (v: unknown) => void;
    world.stock = () => new Promise((r) => { arrive = r; });
    const button = await show(CheckoutButton, { className: '', children: 'Checkout' });
    props(button.button('Checkout')!).onClick();
    await wait();
    return { ...button, arrive: async () => { arrive(null); await wait(); } };
  };
  it('goes to checkout when the check is done', async () => {
    const b = await tapSlowly();
    await b.arrive();
    expect(world.went).toEqual(['/checkout']);
  });
  it('the drawer closed during the check: the page stays, and the button works again', async () => {
    const b = await tapSlowly();
    world.isOpen = false;
    await b.settle();
    await b.arrive();
    expect(world.went).toEqual([]);
    world.isOpen = true;
    await b.settle();
    world.stock = async () => null;
    props(b.button('Checkout')!).onClick();
    await wait();
    expect(world.went).toEqual(['/checkout']);
  });
  it('gone during the check: nothing happens', async () => {
    const b = await tapSlowly();
    b.leave();
    await b.arrive();
    expect(world.went).toEqual([]);
  });
  it('on the cart page, where no drawer is open, it works', async () => {
    world.isOpen = false;
    const b = await tapSlowly();
    await b.arrive();
    expect(world.went).toEqual(['/checkout']);
  });
});
