import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PayDeps, PayEvent, PendingCheckout, StartResult, StatusRead } from '../../src/lib/prepaidCheckout';

/**
 * Checkout before payment (PR 3 of 3): tapping Pay makes no order. The server
 * holds stock, Razorpay opens with the server's amount, and only
 * GET /api/checkout/status says what became of the payment.
 * Contract: coco36-next #181. Razorpay and the API are faked here.
 */

vi.mock('../../src/lib/supabase', () => ({
  API_URL: 'https://admin.example.test',
  RAZORPAY_KEY_ID: 'rzp_test',
  supabase: { auth: { getSession: async () => ({ data: { session: token ? { access_token: token } : null } }) } },
}));
let token: string | null = 'tok';

const {
  checkoutWindowSeconds, payPrepaid, pollCheckoutStatus, readCheckoutStatus, resumePlan, afterSettled, startCheckout,
  anyPaid, lastCheckoutClear, readClockOffset, LAST_PAYMENT_UNKNOWN_MESSAGE, PAY_TIME_OVER_MESSAGE, SIGN_IN_AGAIN_MESSAGE, PAID_WAIT_MS,
} = await import('../../src/lib/prepaidCheckout');
const { forgetPendingCheckout, readPendingCheckouts, savePendingCheckout } = await import('../../src/lib/userStorage');
const { PAYMENT_WINDOW_CLOSED_MESSAGE } = await import('../../src/lib/checkout');

const NOW = Date.parse('2026-12-24T10:00:00.000Z');
const V1 = '11111111-1111-4111-8111-111111111111';
const LINES = [{ variantId: V1, qty: 2 }];
const order = { id: 'o1', orderNumber: 'SO-W-1', totalPaise: 54900 };
const ok = (state: string, o: typeof order | null = null): StatusRead =>
  ({ kind: 'ok', status: { state, order: o } } as StatusRead);
const started: StartResult = {
  ok: true, checkoutId: 'c2', razorpayOrderId: 'order_2', amount: 54900, holdExpiresAt: '2026-12-24T10:20:00.000Z',
};

/** A fake shop: what the shopper sees is `events`, what is on disk is `all` (`pending` is the newest). */
function shop(over: Partial<PayDeps> = {}, ...earlier: PendingCheckout[]) {
  const events: PayEvent[] = [];
  const store = new Map<string, string>();
  const disk = {
    get length() { return store.size; }, key: (i: number) => [...store.keys()][i] ?? null,
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); },
  };
  const s = {
    get all() { return readPendingCheckouts(disk, 'u1'); },
    get pending() { return this.all.at(-1) ?? null; },
    events,
    windows: [] as Parameters<PayDeps['open']>[0][],
    window: null as Parameters<PayDeps['open']>[0] | null,
    start: vi.fn(async () => started),
    readStatus: vi.fn(async () => ok('waiting')),
    now: NOW,
    deps: null as unknown as PayDeps,
  };
  s.deps = {
    lines: LINES,
    load: () => s.all,
    save: (p) => savePendingCheckout(disk, 'u1', p, s.now),
    forget: (id) => forgetPendingCheckout(disk, 'u1', id),
    readStatus: s.readStatus,
    start: s.start,
    confirmTotal: async () => true,
    open: (w) => { s.window = w; s.windows.push(w); return () => {}; },
    signal: new AbortController().signal,
    // The status reads while the window is open are tested in paymentFallback.test.ts.
    sleeper: () => () => new Promise(() => {}),
    emit: (e) => { events.push(e); },
    now: () => s.now,
    clockOffset: async () => 0,
    ...over,
  };
  earlier.forEach((p) => savePendingCheckout(disk, 'u1', p, NOW));
  return s;
}

afterEach(() => { vi.unstubAllGlobals(); token = 'tok'; });

describe('tapping Pay', () => {
  it('opens Razorpay with the server\'s amount and reference, and remembers the checkout first', async () => {
    const s = shop();
    await payPrepaid(s.deps);
    expect(s.window).toMatchObject({ amount: 54900, razorpayOrderId: 'order_2', checkoutId: 'c2', timeout: 600 });
    expect(s.pending).toEqual({ checkoutId: 'c2', lines: LINES, stage: 'open', startedAt: NOW });
    expect(s.events).toEqual([]);
  });

  it('closed window: no order, "Payment not completed", Pay again', async () => {
    const s = shop();
    await payPrepaid(s.deps);
    s.window!.onClosed();
    expect(s.events).toEqual([{ type: 'error', message: PAYMENT_WINDOW_CLOSED_MESSAGE, retry: 'Pay again' }]);
    expect(PAYMENT_WINDOW_CLOSED_MESSAGE).toMatch(/^Payment not completed\./);
    expect(s.pending?.stage).toBe('closed');
  });

  it('failed payment: gives Razorpay\'s reason and Try again, also after the window closes', async () => {
    const s = shop();
    await payPrepaid(s.deps);
    s.window!.onFailed({ code: 'BAD_REQUEST_ERROR', reason: 'payment_failed', description: 'Insufficient funds' });
    s.window!.onClosed();
    expect(s.events).toHaveLength(2);
    for (const e of s.events) {
      expect(e).toMatchObject({ type: 'error', retry: 'Try again' });
      expect((e as { message: string }).message).toContain('Insufficient funds');
    }
  });

  it('success callback is not proof: it only starts confirming, even after an earlier failure in that window', async () => {
    const s = shop();
    await payPrepaid(s.deps);
    s.window!.onFailed({ code: 'GATEWAY_ERROR' });
    s.window!.onPaid();
    s.window!.onClosed();
    expect(s.events.map((e) => e.type)).toEqual(['error', 'confirming']);
    expect(s.events[1]).toEqual({ type: 'confirming', checkoutId: 'c2' });
    expect(s.pending).toEqual({ checkoutId: 'c2', lines: LINES, stage: 'paid', startedAt: NOW, paidAt: NOW });
  });

  it('a changed total is confirmed before Razorpay opens; declining opens nothing', async () => {
    const confirmTotal = vi.fn(async () => false);
    const s = shop({ confirmTotal });
    await payPrepaid(s.deps);
    expect(confirmTotal).toHaveBeenCalledWith(54900);
    expect(s.window).toBeNull();
    expect(s.pending).toBeNull();
    expect(s.events).toEqual([{ type: 'idle' }]);
  });

  it('does not open a window when the hold has run out while the shopper was reading the new total', async () => {
    const s = shop();
    s.deps.confirmTotal = async () => { s.now = NOW + 19 * 60_000; return true; };
    await payPrepaid(s.deps);
    expect(s.window).toBeNull();
    expect(s.events).toEqual([{ type: 'error', message: PAY_TIME_OVER_MESSAGE, retry: 'Pay again' }]);
  });
});

describe('the payment window follows holdExpiresAt', () => {
  const at = (min: number) => new Date(NOW + min * 60_000).toISOString();
  it('always ends before the hold, for any length of hold', () => {
    for (const min of [2, 5, 10, 14, 15, 16, 20, 30, 120]) {
      const w = checkoutWindowSeconds(at(min), NOW)!;
      expect(w).toBeGreaterThanOrEqual(60);
      expect(w).toBeLessThan(min * 60);
    }
    expect(checkoutWindowSeconds(at(30), NOW)).toBe(20 * 60);
    expect(checkoutWindowSeconds(at(10), NOW)).toBe(5 * 60);
  });
  it('more hold never means less time to pay', () => {
    let last = 0;
    for (let min = 2; min <= 40; min += 1) {
      const w = checkoutWindowSeconds(at(min), NOW)!;
      expect(w).toBeGreaterThanOrEqual(last);
      last = w;
    }
  });
  it('is null when the hold is over, nearly over or unreadable', () => {
    expect(checkoutWindowSeconds(at(-1), NOW)).toBeNull();
    expect(checkoutWindowSeconds(at(1), NOW)).toBeNull();
    expect(checkoutWindowSeconds('soon', NOW)).toBeNull();
  });
});

describe('before another payment, the last checkout is checked', () => {
  const closed: PendingCheckout = { checkoutId: 'c1', lines: LINES, stage: 'closed', startedAt: NOW - 60_000 };
  const paid: PendingCheckout = { checkoutId: 'c1', lines: LINES, stage: 'paid', startedAt: NOW - 60_000, paidAt: NOW - 5_000 };

  it.each(['confirmed', 'paid_cancelled', 'paid_under_review'])('already %s: shows that and starts nothing', async (state) => {
    const s = shop({ readStatus: async () => ok(state, order) }, closed);
    await payPrepaid(s.deps);
    expect(s.start).not.toHaveBeenCalled();
    expect(s.events).toEqual([{ type: 'settled', checkoutId: 'c1', status: { state, order } }]);
  });

  it.each(['waiting', 'expired', 'replaced'])('paid but still %s: goes back to confirming, starts nothing', async (state) => {
    const s = shop({ readStatus: async () => ok(state) }, paid);
    await payPrepaid(s.deps);
    expect(s.start).not.toHaveBeenCalled();
    expect(s.events).toEqual([{ type: 'confirming', checkoutId: 'c1' }]);
  });

  it.each(['waiting', 'expired', 'replaced'])('no payment seen and %s: pays again', async (state) => {
    const s = shop({ readStatus: async () => ok(state) }, closed);
    await payPrepaid(s.deps);
    expect(s.window).not.toBeNull();
    expect(s.pending?.checkoutId).toBe('c2');
  });

  it('cannot check: does not start a second payment', async () => {
    for (const [kind, message] of [['unavailable', LAST_PAYMENT_UNKNOWN_MESSAGE], ['signed_out', SIGN_IN_AGAIN_MESSAGE]] as const) {
      const s = shop({ readStatus: async () => ({ kind }) }, closed);
      await payPrepaid(s.deps);
      expect(s.start).not.toHaveBeenCalled();
      expect(s.events).toEqual([{ type: 'error', message }]);
      expect(s.pending).toEqual(closed);
    }
  });

  it('a checkout the server does not know is forgotten', async () => {
    const s = shop({ readStatus: async () => ({ kind: 'gone' }) }, closed);
    expect(await lastCheckoutClear(s.deps)).toBe(true);
    expect(s.pending).toBeNull();
  });

  it('a success callback with no payment a day later stops blocking the shopper', async () => {
    const s = shop({}, { ...paid, paidAt: NOW - PAID_WAIT_MS });
    expect(await lastCheckoutClear(s.deps)).toBe(true);
  });

  it('no earlier checkout: asks nothing', async () => {
    const s = shop();
    expect(await lastCheckoutClear(s.deps)).toBe(true);
    expect(s.readStatus).not.toHaveBeenCalled();
  });
});

describe('several checkouts can still be paid', () => {
  /** Each Pay starts a new checkout, as after a changed cart. */
  const changing = () => {
    let n = 0;
    const paidIds = new Set<string>();
    const s = shop({
      start: async () => { n += 1; return { ...started, checkoutId: `c${n}`, razorpayOrderId: `order_${n}` } as StartResult; },
      readStatus: async (id) => (paidIds.has(id) ? ok('confirmed', order) : ok('replaced')),
    });
    return { s, paidIds };
  };

  it('the first is paid after the second was started: the third tap shows that order and starts nothing', async () => {
    const { s, paidIds } = changing();
    await payPrepaid(s.deps); s.windows[0].onClosed();
    await payPrepaid(s.deps); s.windows[1].onClosed();
    paidIds.add('c1');
    await payPrepaid(s.deps);
    expect(s.windows).toHaveLength(2);
    expect(s.events.at(-1)).toMatchObject({ type: 'settled', checkoutId: 'c1' });
  });

  it('a payment in one tab still knows its own lines after another tab started a checkout', async () => {
    const { s } = changing();
    await payPrepaid(s.deps);
    await payPrepaid({ ...s.deps, lines: [{ variantId: V1, qty: 9 }] });
    s.windows[0].onPaid();
    expect(s.all.find((p) => p.checkoutId === 'c1')).toMatchObject({ lines: LINES, stage: 'paid' });
    await payPrepaid(s.deps);
    expect(s.windows).toHaveLength(2);
  });

  it('closing the same checkout in another tab does not undo "paid"', async () => {
    const s = shop();
    await payPrepaid(s.deps);
    await payPrepaid(s.deps);
    s.windows[0].onPaid();
    s.windows[1].onClosed();
    expect(s.pending).toMatchObject({ stage: 'paid', paidAt: NOW });
  });

  it('closing the window after another tab confirmed that order does not bring it back', async () => {
    const s = shop();
    await payPrepaid(s.deps);
    s.deps.forget('c2');
    s.window!.onClosed();
    expect(s.all).toEqual([]);
  });

  it('a success callback after another tab confirmed that order shows it, without bringing the checkout back', async () => {
    const s = shop();
    await payPrepaid(s.deps);
    s.deps.forget('c2');
    s.window!.onPaid();
    expect(s.all).toEqual([]);
    expect(s.events).toEqual([{ type: 'confirming', checkoutId: 'c2' }]);
  });

  it('paid and already confirmed in another tab while the new total was on screen: shows that order', async () => {
    const s = shop({}, { checkoutId: 'c1', lines: LINES, stage: 'closed', startedAt: NOW });
    s.deps.confirmTotal = async () => { s.deps.forget('c1'); return true; };
    await payPrepaid(s.deps);
    expect(s.window).toBeNull();
    expect(s.events).toEqual([{ type: 'confirming', checkoutId: 'c1' }]);
  });

  it('paid in another tab while the new total was on screen: opens nothing', async () => {
    const s = shop({}, { checkoutId: 'c1', lines: LINES, stage: 'open', startedAt: NOW });
    s.deps.confirmTotal = async () => { s.deps.save({ checkoutId: 'c1', lines: LINES, stage: 'paid', startedAt: NOW, paidAt: NOW }); return true; };
    await payPrepaid(s.deps);
    expect(s.window).toBeNull();
    expect(s.events).toEqual([{ type: 'confirming', checkoutId: 'c1' }]);
  });

  it('knows when the cart still holds something already bought', async () => {
    const p: PendingCheckout = { checkoutId: 'c1', lines: LINES, stage: 'closed', startedAt: NOW };
    expect(await anyPaid([], NOW)).toBe(false);
    expect(await anyPaid([p], NOW, async () => ok('expired'))).toBe(false);
    expect(await anyPaid([p], NOW, async () => ok('confirmed', order))).toBe(true);
    expect(await anyPaid([{ ...p, stage: 'paid', paidAt: NOW }], NOW, async () => ({ kind: 'unavailable' }))).toBe(true);
  });
});

describe('a device clock that is wrong', () => {
  it.each([-60, -15, 15, 60])('%i minutes out: the window still ends before the hold', async (min) => {
    const s = shop({ clockOffset: async () => -min * 60_000 });
    s.now = NOW + min * 60_000;
    await payPrepaid(s.deps);
    expect(s.window?.timeout).toBe(600);
  });

  it('reads the server time from our own site; 0 when it cannot', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { headers: { date: new Date(Date.now() + 900_000).toUTCString() } }));
    expect(Math.abs(await readClockOffset() - 900_000)).toBeLessThan(2_000);
    vi.stubGlobal('fetch', async () => new Response(null));
    expect(await readClockOffset()).toBe(0);
    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    expect(await readClockOffset()).toBe(0);
  });
});

describe('after a reload or a closed tab', () => {
  const p = (over: Partial<PendingCheckout>): PendingCheckout => ({ checkoutId: 'c1', lines: LINES, stage: 'open', startedAt: NOW - 60_000, ...over });
  it('paid: keeps confirming; window was open: checks for a moment; closed: one quiet read', () => {
    expect(resumePlan([], NOW)).toEqual({ plan: 'read', ids: [] });
    const plan = (over: Partial<PendingCheckout>) => resumePlan([p(over)], NOW).plan;
    expect(plan({ stage: 'paid', paidAt: NOW - 1000 })).toBe('confirming');
    expect(plan({ stage: 'open' })).toBe('probe');
    expect(plan({ stage: 'closed' })).toBe('read');
    expect(plan({ stage: 'paid', paidAt: NOW - PAID_WAIT_MS })).toBe('read');
    expect(resumePlan([p({ checkoutId: 'c0', stage: 'closed' }), p({ stage: 'paid', paidAt: NOW }), p({ checkoutId: 'c3' })], NOW)).toEqual({ plan: 'confirming', ids: ['c1'] });
    expect(resumePlan([p({ checkoutId: 'c0', stage: 'closed' }), p({ stage: 'closed' })], NOW).ids).toEqual(['c0', 'c1']);
  });
  it('is forgotten once settled, except while COCO36 reviews the amount', () => {
    const c = p({ stage: 'closed' });
    expect(afterSettled(c, 'confirmed', NOW)).toBeNull();
    expect(afterSettled(c, 'paid_cancelled', NOW)).toBeNull();
    expect(afterSettled(c, 'paid_under_review', NOW)).toEqual({ ...c, stage: 'paid', paidAt: NOW });
  });
  it('the review stops blocking after a day', () => {
    expect(afterSettled(p({ stage: 'paid', paidAt: NOW - PAID_WAIT_MS }), 'paid_under_review', NOW)).toBeNull();
  });
});

describe('waiting for confirmation', () => {
  const poll = (reads: StatusRead[], timeoutMs?: number) => {
    let now = 0; let i = 0;
    return pollCheckoutStatus(async () => reads[Math.min(i++, reads.length - 1)], {
      now: () => now, sleep: async (ms) => { now += ms; }, timeoutMs,
    }).then((result) => ({ result, waited: now }));
  };
  it('expired and replaced before confirmed are not an answer', async () => {
    const { result, waited } = await poll([ok('waiting'), ok('expired'), ok('replaced'), { kind: 'unavailable' }, ok('confirmed', order)]);
    expect(result).toEqual({ state: 'confirmed', order });
    expect(waited).toBe(12_000);
  });
  it.each(['paid_cancelled', 'paid_under_review'])('%s ends the wait', async (state) => {
    expect((await poll([ok(state, order)])).result).toEqual({ state, order });
  });
  it('stops after a minute', async () => {
    expect(await poll([ok('waiting')])).toEqual({ result: 'pending', waited: 60_000 });
  });
});

describe('GET /api/checkout/status', () => {
  const answer = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
  it('sends the token and reads each state', async () => {
    for (const state of ['waiting', 'expired', 'replaced']) {
      answer(200, { checkoutId: 'c1', state, holdExpiresAt: null, order: null });
      expect(await readCheckoutStatus('c1')).toEqual(ok(state));
    }
    for (const state of ['confirmed', 'paid_cancelled', 'paid_under_review']) {
      answer(200, { checkoutId: 'c1', state, holdExpiresAt: null, order });
      expect(await readCheckoutStatus('c1')).toEqual(ok(state, order));
    }
    expect(fetch).toHaveBeenCalledWith('https://admin.example.test/api/checkout/status?checkoutId=c1', { headers: { Authorization: 'Bearer tok' } });
  });
  it('404 and 400 are gone, 401 is signed out, anything else is unknown', async () => {
    answer(404, {}); expect(await readCheckoutStatus('c1')).toEqual({ kind: 'gone' });
    answer(400, {}); expect(await readCheckoutStatus('c1')).toEqual({ kind: 'gone' });
    answer(401, {}); expect(await readCheckoutStatus('c1')).toEqual({ kind: 'signed_out' });
    answer(503, {}); expect(await readCheckoutStatus('c1')).toEqual({ kind: 'unavailable' });
    answer(200, { state: 'something_new' }); expect(await readCheckoutStatus('c1')).toEqual({ kind: 'unavailable' });
    answer(200, { state: 'confirmed', order: null }); expect(await readCheckoutStatus('c1')).toEqual({ kind: 'unavailable' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect(await readCheckoutStatus('c1')).toEqual({ kind: 'unavailable' });
  });
  it('gives up on a request that never answers, so the wait still ends', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
      const seen = vi.fn();
      void readCheckoutStatus('c1').then(seen);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(seen).toHaveBeenCalledWith({ kind: 'unavailable' });
      const waited = vi.fn();
      void pollCheckoutStatus(() => readCheckoutStatus('c1')).then(waited);
      await vi.advanceTimersByTimeAsync(75_000);
      expect(waited).toHaveBeenCalledWith('pending');
    } finally { vi.useRealTimers(); }
  });
  it('signed out: asks nobody', async () => {
    token = null; answer(200, {});
    expect(await readCheckoutStatus('c1')).toEqual({ kind: 'signed_out' });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('POST /api/checkout/start', () => {
  const body = { items: LINES, shipAddressId: 's', billAddressId: 'b', customerName: 'Asha', customerPhone: '9848022338' };
  const answer = (status: number, payload: unknown) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(typeof payload === 'string' ? payload : JSON.stringify(payload), { status })));
  const refused = async (status: number, payload: unknown) => {
    answer(status, payload);
    const r = await startCheckout(body);
    expect(r.ok).toBe(false);
    return (r as { event: PayEvent }).event;
  };

  it('returns the server\'s checkout', async () => {
    answer(200, { checkoutId: 'c2', razorpayOrderId: 'order_2', amount: 54900, currency: 'INR', holdExpiresAt: '2026-12-24T10:20:00.000Z', reused: false });
    expect(await startCheckout(body)).toEqual(started);
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('https://admin.example.test/api/checkout/start');
    expect(init).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer tok' } });
    expect(JSON.parse(init!.body as string)).toEqual(body);
  });

  it.each([
    [409, 'insufficient_stock', [{ variantId: V1, available: 1 }], [{ variantId: V1, qty: 1, why: 'stock' }]],
    [409, 'variant_unavailable', [{ variantId: V1, available: 0 }], [{ variantId: V1, qty: 0, why: 'stock' }]],
    [400, 'max_qty_per_item', [{ variantId: V1, maxQty: 20 }], [{ variantId: V1, qty: 20, why: 'limit' }]],
  ])('%i %s names the lines to change', async (status, code, items, lines) => {
    expect(await refused(status, { error: 'E', code, items })).toEqual({ type: 'change_cart', message: 'E', lines });
  });

  it.each([
    [400, { error: 'The shipping address needs a valid 6-digit PIN code.', code: 'invalid_pincode' }],
    [409, { error: "We can't deliver to this address yet.", code: 'no_zone' }],
    [429, { error: 'Too many tries. Please wait a few minutes and try again.', code: 'rate_limited' }],
    [502, { error: "We couldn't open the payment page. Nothing was charged. Please try again.", code: 'gateway_error' }],
  ])('%i shows the server\'s words: %o', async (status, payload) => {
    expect(await refused(status, payload)).toEqual({ type: 'error', message: payload.error });
  });

  // SA-13: a text without a code we know may be internal.
  it.each([
    [400, { error: 'Invalid item in cart' }],
    [503, { error: "We couldn't confirm delivery right now. Please try again in a minute." }],
    [500, { error: 'Something went wrong placing your order. Please try again.' }],
  ])('%i without a code shows our own words: %o', async (status, payload) => {
    expect(await refused(status, payload)).toEqual({ type: 'error', message: "We couldn't start the payment. Nothing was charged. Please try again." });
  });

  it('ordering closed, signed out, a broken answer and no network', async () => {
    expect(await refused(503, { error: 'x', code: 'ordering_closed' })).toEqual({ type: 'shop_closed' });
    expect(await refused(401, { error: 'x' })).toEqual({ type: 'error', message: SIGN_IN_AGAIN_MESSAGE });
    expect(await refused(500, '<html>')).toMatchObject({ type: 'error', message: expect.stringContaining('Nothing was charged') });
    expect(await refused(200, { checkoutId: 'c2' })).toMatchObject({ type: 'error', message: expect.stringContaining('Nothing was charged') });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect(await startCheckout(body)).toMatchObject({ ok: false, event: { type: 'error' } });
    token = null;
    expect(await startCheckout(body)).toEqual({ ok: false, event: { type: 'error', message: SIGN_IN_AGAIN_MESSAGE } });
  });
});
