import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PayDeps, PayEvent, PendingCheckout, StatusRead } from '../../src/lib/prepaidCheckout';
import type { CartItem } from '../../src/types';

/**
 * Razorpay's callbacks can be lost, for example when a phone switches to a UPI
 * app. While its window is open the page also asks the server. Razorpay, the
 * API, the browser events and the clock are faked here.
 */

vi.mock('../../src/lib/supabase', () => ({ API_URL: 'https://admin.example.test', supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));

const { ACCOUNT_CHANGED, LAST_READ_RETRY_MS, payPrepaid, wakingSleep, WINDOW_CHECK_MS, WINDOW_GRACE_MS } = await import('../../src/lib/prepaidCheckout');
const { usePrepaidCheckout } = await import('../../src/pages/usePrepaidCheckout');
const { PAYMENT_WINDOW_CLOSED_MESSAGE } = await import('../../src/lib/checkout');
const { takePaid } = await import('../../src/lib/cartCheck');

const V1 = '11111111-1111-4111-8111-111111111111';
const V2 = '22222222-2222-4222-8222-222222222222';
const LINES = [{ variantId: V1, qty: 2 }];
const order = { id: 'o1', orderNumber: 'SO-W-1', totalPaise: 54900 };
const ok = (state: string): StatusRead =>
  ({ kind: 'ok', status: { state, order: ['waiting', 'expired', 'replaced'].includes(state) ? null : order } } as StatusRead);
/** 20 minutes of hold leaves a 10-minute window. */
const WINDOW_MS = 600_000;
const closedEvent = { type: 'error', message: PAYMENT_WINDOW_CLOSED_MESSAGE, retry: 'Pay again' };

let page: EventTarget & { visibilityState: string };
let win: EventTarget & { localStorage?: unknown; sessionStorage?: unknown };

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-24T10:00:00.000Z') });
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const kept = new Map<string, string>();
  const localStorage = {
    get length() { return kept.size; }, key: (i: number) => [...kept.keys()][i] ?? null,
    getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); },
  };
  win = Object.assign(new EventTarget(), { localStorage, sessionStorage: localStorage });
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', win);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const cartItem = (sizeId: string, quantity: number) => ({ sizeId, quantity } as CartItem);
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Taps Pay on a page that uses the real hook, storage and cart rule. `dismissOnClose`: Razorpay calls ondismiss when we close it. */
async function pay({ dismissOnClose = true, open }: { dismissOnClose?: boolean; open?: PayDeps['open'] } = {}) {
  let hook!: ReturnType<typeof usePrepaidCheckout>;
  const s = {
    cart: [cartItem(V1, 2)],
    purchases: [] as string[],
    events: [] as PayEvent[],
    answer: ok('waiting') as StatusRead,
    window: null as Parameters<PayDeps['open']>[0] | null,
    readStatus: vi.fn(async (): Promise<StatusRead> => s.answer),
    close: vi.fn(() => { if (dismissOnClose) s.window!.onClosed(); }),
    leave: new AbortController(),
    get pending(): PendingCheckout[] { return hook.load(); },
    hook: () => hook,
  };
  function Page() {
    hook = usePrepaidCheckout({
      uid: 'u1', submitLock: { current: false }, visit: 'v', onUnpaid: () => {},
      onConfirmed: (o, paid) => { s.purchases.push(o.orderNumber); s.cart = takePaid(s.cart, paid); },
    });
    return null;
  }
  renderToStaticMarkup(createElement(Page));
  const run = payPrepaid({
    lines: LINES, load: hook.load, save: hook.save, forget: hook.forget, readStatus: s.readStatus,
    start: async () => ({ ok: true, checkoutId: 'c1', razorpayOrderId: 'order_1', amount: 54900, holdExpiresAt: new Date(Date.now() + 1_200_000).toISOString() }),
    confirmTotal: async () => true,
    open: open ?? ((w) => { s.window = w; return s.close; }),
    emit: (e) => { s.events.push(e); if (e.type === 'settled') hook.settle(e.checkoutId, e.status); },
    now: Date.now, clockOffset: async () => 0, signal: s.leave.signal, sleeper: wakingSleep,
  });
  await run.catch(() => { s.events.push({ type: 'error', message: 'start failed' }); });
  await tick(0);
  return s;
}
const goAway = () => { page.visibilityState = 'hidden'; page.dispatchEvent(new Event('visibilitychange')); };
const comeBack = () => {
  page.visibilityState = 'visible';
  page.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(new Event('pageshow'));
  win.dispatchEvent(new Event('focus'));
};

describe('paid, but Razorpay never tells the page', () => {
  it.each(['confirmed', 'paid_cancelled', 'paid_under_review'])('%s: shows that within one interval and closes the window', async (state) => {
    const s = await pay();
    await tick(20_000);
    expect(s.events).toEqual([]);
    s.answer = ok(state);
    await tick(WINDOW_CHECK_MS);
    expect(s.events).toEqual([{ type: 'settled', checkoutId: 'c1', status: { state, order } }]);
    expect(s.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('takes the paid items out of the cart once and keeps what was added since; one purchase event', async () => {
    const s = await pay();
    s.cart = [cartItem(V1, 3), cartItem(V2, 1)];
    s.answer = ok('confirmed');
    await tick(WINDOW_CHECK_MS);
    s.window!.onPaid();
    await tick(60_000);
    expect(s.cart).toEqual([cartItem(V1, 1), cartItem(V2, 1)]);
    expect(s.purchases).toEqual(['SO-W-1']);
    expect(s.pending).toEqual([]);
  });

  it('a window that fails to close does not hide the result', async () => {
    const s = await pay();
    s.close.mockImplementation(() => { throw new Error('gone'); });
    s.answer = ok('confirmed');
    await tick(WINDOW_CHECK_MS);
    expect(s.events.map((e) => e.type)).toEqual(['settled']);
  });

  it.each(['onPaid', 'onFailed', 'onClosed'] as const)('a late %s changes nothing', async (late) => {
    const s = await pay({ dismissOnClose: false });
    s.answer = ok('confirmed');
    await tick(WINDOW_CHECK_MS);
    s.window![late]({ code: 'GATEWAY_ERROR' });
    await tick(60_000);
    expect(s.events.map((e) => e.type)).toEqual(['settled']);
    expect(s.purchases).toHaveLength(1);
    expect(s.pending).toEqual([]);
  });

  it('another tab settled it first: shows the order, and leaves the cart and the purchase event to that tab', async () => {
    const s = await pay();
    s.hook().forget('c1');
    s.answer = ok('confirmed');
    await tick(WINDOW_CHECK_MS);
    expect(s.events.map((e) => e.type)).toEqual(['settled']);
    expect(s.purchases).toEqual([]);
    expect(s.cart).toEqual([cartItem(V1, 2)]);
  });
});

describe('coming back to the page', () => {
  it('asks at once, and only once for the events of one return', async () => {
    const s = await pay();
    goAway();
    await tick(1_000);
    expect(s.readStatus).toHaveBeenCalledTimes(1);
    s.answer = ok('waiting');
    comeBack();
    await tick(0);
    expect(s.readStatus).toHaveBeenCalledTimes(2);
    goAway();
    await tick(2_000);
    s.answer = ok('confirmed');
    comeBack();
    await tick(0);
    expect(s.events.map((e) => e.type)).toEqual(['settled']);
  });

  it('never has two reads running: a return during a read asks again right after it', async () => {
    const s = await pay();
    let finish!: (r: StatusRead) => void;
    s.readStatus.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    await tick(WINDOW_CHECK_MS);
    expect(s.readStatus).toHaveBeenCalledTimes(2);
    comeBack();
    await tick(8_000);
    expect(s.readStatus).toHaveBeenCalledTimes(2);
    s.answer = ok('confirmed');
    finish(ok('waiting'));
    await tick(0);
    expect(s.readStatus).toHaveBeenCalledTimes(3);
    expect(s.events.map((e) => e.type)).toEqual(['settled']);
  });

  it('timers were held back past the end: one read decides, paid or not', async () => {
    for (const state of ['confirmed', 'expired']) {
      const s = await pay();
      goAway();
      vi.setSystemTime(Date.now() + 3_600_000); // the clock moves, the timers do not
      s.answer = ok(state);
      comeBack();
      await tick(0);
      expect(s.close).toHaveBeenCalledTimes(1);
      if (state === 'confirmed') expect(s.events.map((e) => e.type)).toEqual(['settled']);
      else expect(s.events).toEqual([closedEvent]);
    }
  });

  it('the read that was cut off by the sleep is not the last word', async () => {
    const s = await pay();
    let finish!: (r: StatusRead) => void;
    s.readStatus.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    await tick(WINDOW_CHECK_MS);
    vi.setSystemTime(Date.now() + 3_600_000);
    s.answer = ok('confirmed');
    finish({ kind: 'unavailable' });
    await tick(0);
    expect(s.events.map((e) => e.type)).toEqual(['settled']);
  });
});

describe('not paid', () => {
  it.each([ok('waiting'), ok('expired'), ok('replaced'), { kind: 'gone' }, { kind: 'signed_out' }, { kind: 'unavailable' }] as StatusRead[])(
    '%o: nothing changes on screen while the window can still take a payment', async (answer) => {
      const s = await pay();
      s.answer = answer;
      await tick(WINDOW_MS);
      expect(s.events).toEqual([]);
      expect(s.close).not.toHaveBeenCalled();
      expect(s.pending[0].stage).toBe('open');
      expect(s.readStatus.mock.calls.length).toBeLessThanOrEqual(WINDOW_MS / WINDOW_CHECK_MS + 1);
    });

  it('time is over: closes the window, says so once, and remembers the checkout for the next tap', async () => {
    const s = await pay();
    await tick(WINDOW_MS + WINDOW_GRACE_MS - 1);
    expect(s.events).toEqual([]);
    await tick(1);
    expect(s.close).toHaveBeenCalledTimes(1);
    expect(s.events).toEqual([closedEvent]);
    expect(s.pending).toMatchObject([{ checkoutId: 'c1', stage: 'closed' }]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('time is over, then Razorpay says paid after all: believes it, so nobody pays twice', async () => {
    const s = await pay();
    await tick(WINDOW_MS + WINDOW_GRACE_MS);
    s.window!.onFailed({ code: 'GATEWAY_ERROR' });
    s.window!.onPaid();
    expect(s.events).toEqual([closedEvent, { type: 'confirming', checkoutId: 'c1' }]);
    expect(s.pending[0].stage).toBe('paid');
  });

  it('time is over, but another tab saw the payment: goes to confirming', async () => {
    const s = await pay();
    s.hook().save({ ...s.pending[0], stage: 'paid', paidAt: Date.now() });
    await tick(WINDOW_MS + WINDOW_GRACE_MS);
    expect(s.events).toEqual([{ type: 'confirming', checkoutId: 'c1' }]);
  });
});

describe('the status cannot be read when the time is over', () => {
  it.each(['unavailable', 'signed_out'] as const)('%s, then the network is back: shows the paid order', async (kind) => {
    const s = await pay();
    goAway();
    vi.setSystemTime(Date.now() + 3_600_000);
    s.answer = { kind };
    comeBack();
    await tick(10_000);
    expect(s.events).toEqual([]);
    expect(s.close).not.toHaveBeenCalled();
    s.answer = ok('confirmed');
    await tick(3_000);
    expect(s.events.map((e) => e.type)).toEqual(['settled']);
    expect(s.cart).toEqual([]);
  });

  it('still not after a short while: frees Pay with the usual message', async () => {
    const s = await pay();
    s.answer = { kind: 'unavailable' };
    await tick(WINDOW_MS + WINDOW_GRACE_MS + LAST_READ_RETRY_MS - 1);
    expect(s.events).toEqual([]);
    await tick(1);
    expect(s.events).toEqual([closedEvent]);
    expect(s.pending[0].stage).toBe('closed');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('another shopper signs in while the window is open', () => {
  it('closes the window and stops, keeping the checkout for its own shopper', async () => {
    const s = await pay();
    s.leave.abort(ACCOUNT_CHANGED);
    s.answer = ok('confirmed');
    await tick(WINDOW_MS * 2);
    expect(s.close).toHaveBeenCalledTimes(1);
    expect(s.readStatus).toHaveBeenCalledTimes(1);
    expect(s.pending).toMatchObject([{ checkoutId: 'c1', stage: 'closed' }]);
    expect(s.events).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('late callbacks show the new shopper nothing and leave the cart alone; a payment is still noted for the first one', async () => {
    const s = await pay({ dismissOnClose: false });
    s.leave.abort(ACCOUNT_CHANGED);
    s.window!.onFailed({ code: 'GATEWAY_ERROR' });
    s.window!.onClosed();
    s.window!.onPaid();
    await tick(60_000);
    expect(s.events).toEqual([]);
    expect(s.cart).toEqual([cartItem(V1, 2)]);
    expect(s.pending).toMatchObject([{ checkoutId: 'c1', stage: 'paid' }]);
  });

  it.each(['start', 'the question about the total'])('during %s: the window never opens, and nothing new is asked', async (when) => {
    const leave = new AbortController();
    const open = vi.fn(() => () => {});
    const emit = vi.fn();
    const confirmTotal = vi.fn(async () => { leave.abort(ACCOUNT_CHANGED); return true; });
    await payPrepaid({
      lines: LINES, load: () => [], save: () => {}, forget: () => {}, readStatus: async () => ok('waiting'),
      start: async () => { if (when === 'start') leave.abort(ACCOUNT_CHANGED); return { ok: true, checkoutId: 'c1', razorpayOrderId: 'order_1', amount: 1, holdExpiresAt: new Date(Date.now() + 1_200_000).toISOString() }; },
      confirmTotal, open, emit, now: Date.now, clockOffset: async () => 0, signal: leave.signal, sleeper: wakingSleep,
    });
    expect(confirmTotal).toHaveBeenCalledTimes(when === 'start' ? 0 : 1);
    expect(open).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe('page wiring (source, as in checkoutScreens.test.ts)', () => {
  const read = (file: string) => readFileSync(path.resolve(__dirname, '../../src/pages', file), 'utf8').replace(/\r\n/g, '\n');
  const checkout = read('Checkout.tsx');
  const hook = read('usePrepaidCheckout.ts');

  it('a failed try with the window still open does not unlock Pay', () => {
    expect(checkout).toMatch(/const onPayEvent = [^\n]*\n[^\n]*\n    if \(e\.type !== 'error' \|\| !e\.windowOpen\) \{\n      submitLock\.current = lockHeldAfter\('error'\);\n      setSubmitting\(false\);\n    \}\n    switch/);
  });

  it('the wait gets the page\'s signal, which ends on leaving and on an account change', () => {
    expect(checkout).toContain('signal: prepaid.here.current.signal, sleeper: wakingSleep,');
    expect(hook).toContain('here.current.abort(ACCOUNT_CHANGED);\n    here.current = new AbortController();\n  }, [uid]);');
    expect(hook).toContain('useEffect(() => () => here.current.abort(), []);');
  });

  it('an account change frees Pay for the new shopper, and the old payment cannot free it again', () => {
    expect(checkout).toMatch(/if \(signal\.reason !== ACCOUNT_CHANGED\) return;\n\s+handedOver = true;\n\s+submitLock\.current = lockHeldAfter\('error'\);\n\s+setSubmitting\(false\);/);
    expect(checkout).toContain("if (!razorpayOpen && !handedOver) submitLock.current = lockHeldAfter('error');");
  });
});

describe('the wait ends', () => {
  it('not on a failed try: Pay stays locked, and a second try in the same window is still seen', async () => {
    const s = await pay();
    s.window!.onFailed({ code: 'BAD_REQUEST_ERROR' });
    expect(s.events).toMatchObject([{ type: 'error', retry: 'Try again', windowOpen: true }]);
    s.answer = ok('confirmed');
    await tick(WINDOW_CHECK_MS);
    expect(s.events.map((e) => e.type)).toEqual(['error', 'settled']);
  });

  it.each(['onPaid', 'onClosed', 'leave'] as const)('on %s: no more timers, reads or listeners, and a read on its way is ignored', async (end) => {
    const s = await pay();
    let finish!: (r: StatusRead) => void;
    s.readStatus.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    await tick(WINDOW_CHECK_MS);
    if (end === 'leave') s.leave.abort(); else s.window![end]();
    const seen = s.events.length;
    finish(ok('confirmed'));
    await tick(0);
    expect(vi.getTimerCount()).toBe(0);
    comeBack();
    await tick(WINDOW_MS * 2);
    expect(s.readStatus).toHaveBeenCalledTimes(2);
    expect(s.events).toHaveLength(seen);
    expect(s.events.some((e) => 'windowOpen' in e)).toBe(false);
    expect(s.close).not.toHaveBeenCalled();
  });

  it('at once while it is pausing', async () => {
    const s = await pay();
    expect(vi.getTimerCount()).toBe(1);
    s.leave.abort();
    await tick(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(s.readStatus).toHaveBeenCalledTimes(1);
  });

  it('a window that cannot open: frees the button, starts no wait and leaves no open checkout', async () => {
    const s = await pay({ open: () => { throw new Error('blocked'); } });
    expect(s.events).toEqual([{ type: 'error', message: 'start failed' }]);
    expect(s.pending).toMatchObject([{ checkoutId: 'c1', stage: 'closed' }]);
    expect(vi.getTimerCount()).toBe(0);
    expect(s.readStatus).not.toHaveBeenCalled();
  });
});
