import { API_URL } from './supabase';
import { authHeader } from './apiAuth';
import {
  classifyPaymentFailure, outcomeOnDismiss, paymentMessage, pollUntil, PAYMENT_WINDOW_MARGIN_SECONDS,
  type PollOptions, type RazorpayFailure,
} from './checkout';
import { reportCheckoutProblem } from './sentry';
import { PAYMENT_START_FAILED_MESSAGE, shopperError, SIGN_IN_AGAIN_MESSAGE } from './shopperErrors';
import { ANSWER_LIMIT_MS, fetchJson, withTimeLimit } from './timeLimit';

export { PAYMENT_START_FAILED_MESSAGE, SIGN_IN_AGAIN_MESSAGE };

/**
 * Checkout before payment (coco36-next #178 and #181), online payments only.
 *
 * Tapping Pay makes no order. POST /api/checkout/start holds the stock and
 * returns the amount and the Razorpay order; Razorpay's webhook makes the
 * order when the payment arrives. So only GET /api/checkout/status can say
 * "confirmed": Razorpay's success callback in the browser is not proof.
 *
 * Cash on delivery still goes through POST /api/orders/create.
 */

export interface CheckoutLine { variantId: string; qty: number }
/** With the price the shopper agreed to, when it is known. Never posted. */
export interface PaidLine extends CheckoutLine { unitPricePaise?: number }

/**
 * A checkout this shopper started, kept in localStorage until it is settled,
 * so a second payment never starts before we know what became of the first.
 * Several can be waiting: a changed cart starts a new one, and the one before
 * it can still be paid. Ids, quantities and prices only.
 */
export interface PendingCheckout {
  checkoutId: string;
  /** What is being paid for: this leaves the cart once the order is confirmed. */
  lines: PaidLine[];
  /** open: the Razorpay window is up, or the tab died with it up. closed: the shopper came back from it. paid: Razorpay said success. */
  stage: 'open' | 'closed' | 'paid';
  startedAt: number;
  paidAt?: number;
}

export type SettledState = 'confirmed' | 'paid_cancelled' | 'paid_under_review';
export type CheckoutState = 'waiting' | 'expired' | 'replaced' | SettledState;
export interface CheckoutOrder { id: string; orderNumber: string; totalPaise: number }
export interface SettledCheckout { state: SettledState; order: CheckoutOrder }
export type CheckoutStatus = SettledCheckout | { state: Exclude<CheckoutState, SettledState>; order: null };

export type StatusRead =
  | { kind: 'ok'; status: CheckoutStatus }
  /** Unknown to the server, or not this shopper's. */
  | { kind: 'gone' }
  | { kind: 'signed_out' }
  | { kind: 'unavailable' };

/** A cart line the server refused, and the quantity it would accept. */
export interface RefusedLine { variantId: string; qty: number; why: 'stock' | 'limit' }

/** What the checkout page shows next. */
export type PayEvent =
  | { type: 'settled'; checkoutId: string; status: SettledCheckout }
  | { type: 'confirming'; checkoutId: string }
  /** windowOpen: Razorpay's window can still take a payment, so Pay stays locked. */
  | { type: 'error'; message: string; retry?: 'Pay again' | 'Try again'; windowOpen?: boolean }
  | { type: 'shop_closed' }
  | { type: 'change_cart'; message: string; lines: RefusedLine[] }
  | { type: 'idle' };

export type StartResult =
  | { ok: true; checkoutId: string; razorpayOrderId: string; amount: number; holdExpiresAt: string }
  | { ok: false; event: PayEvent };

export const LAST_PAYMENT_UNKNOWN_MESSAGE =
  "We couldn't check your last payment, so we haven't started a new one. Please try again.";
export const PAY_TIME_OVER_MESSAGE = 'The time to pay ran out. Nothing was charged. Please try again in a minute or two.';

/**
 * How long "Razorpay said success" blocks another payment when the order never
 * shows up. Razorpay resends a failed webhook for a day; after that a person
 * has the payment alert and the shopper must be able to order again.
 */
export const PAID_WAIT_MS = 24 * 60 * 60_000;

/** After a tab died with the window open: long enough for a webhook that is on its way. */
export const LAST_PAYMENT_CHECK_MS = 15_000;

/**
 * While the Razorpay window is open, in case its callbacks never reach the
 * page (a phone that switched to a UPI app). The status route has no rate
 * limit of its own, but each read costs a sign-in check and up to three
 * queries, and a window can stay open for 20 minutes or more.
 */
export const WINDOW_CHECK_MS = 5_000;
/** Razorpay closes its own window at `timeout`; this long after that, we do. */
export const WINDOW_GRACE_MS = 15_000;
/** Then how long to keep asking when the status can't be read, as on a phone that woke up before its network. */
export const LAST_READ_RETRY_MS = 30_000;

/** Why `PayDeps.signal` aborted, when another shopper (or nobody) is signed in now. */
export const ACCOUNT_CHANGED = 'account changed';

export const isSettled = (s: CheckoutStatus): s is SettledCheckout => s.order !== null;
const blocksPaying = (p: PendingCheckout, now: number) => p.paidAt !== undefined && now - p.paidAt < PAID_WAIT_MS;

/**
 * Seconds for Razorpay's `timeout`, from the server's holdExpiresAt alone. It
 * closes 10 minutes before the hold ends, or halfway on a hold under 20
 * minutes, so a payment started in the window can still arrive while the
 * stock is held. Null when under a minute would be left: don't open it.
 */
export function checkoutWindowSeconds(holdExpiresAt: string, now: number): number | null {
  const left = Math.floor((Date.parse(holdExpiresAt) - now) / 1000);
  const seconds = left - Math.min(PAYMENT_WINDOW_MARGIN_SECONDS, Math.floor(left / 2));
  return seconds >= 60 ? seconds : null;
}

// ── The two API calls ───────────────────────────────────────────────────────
/** A phone that changed network can leave a request, or the token refresh before it, hanging for minutes. */
const STATUS_READ_MS = 10_000;

export function readCheckoutStatus(checkoutId: string): Promise<StatusRead> {
  return Promise.race([
    askCheckoutStatus(checkoutId),
    new Promise<StatusRead>((resolve) => { setTimeout(() => resolve({ kind: 'unavailable' }), STATUS_READ_MS); }),
  ]);
}

async function askCheckoutStatus(checkoutId: string): Promise<StatusRead> {
  try {
    const auth = await authHeader();
    if (!auth) return { kind: 'signed_out' };
    const res = await fetch(`${API_URL}/api/checkout/status?checkoutId=${encodeURIComponent(checkoutId)}`, { headers: auth });
    if (res.status === 401) return { kind: 'signed_out' };
    if (res.status === 404 || res.status === 400) return { kind: 'gone' };
    if (!res.ok) return { kind: 'unavailable' };
    const { state, order } = await res.json();
    if (state === 'waiting' || state === 'expired' || state === 'replaced') return { kind: 'ok', status: { state, order: null } };
    if ((state === 'confirmed' || state === 'paid_cancelled' || state === 'paid_under_review') && order?.orderNumber) {
      return { kind: 'ok', status: { state, order } };
    }
  } catch { /* offline, or not JSON */ }
  return { kind: 'unavailable' };
}

export async function startCheckout(body: {
  items: CheckoutLine[]; shipAddressId: string; billAddressId: string; customerName: string; customerPhone: string;
}): Promise<StartResult> {
  const refuse = (event: PayEvent): StartResult => ({ ok: false, event });
  try {
    const res = await withTimeLimit(ANSWER_LIMIT_MS, async (signal) => {
      const auth = await authHeader();
      return auth && fetchJson(`${API_URL}/api/checkout/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...auth },
        body: JSON.stringify(body),
        signal,
      });
    });
    if (!res) return refuse({ type: 'error', message: SIGN_IN_AGAIN_MESSAGE });
    const d = res.body ?? {};
    if (res.ok && d.checkoutId && d.razorpayOrderId && Number.isInteger(d.amount) && d.holdExpiresAt) {
      return { ok: true, checkoutId: d.checkoutId, razorpayOrderId: d.razorpayOrderId, amount: d.amount, holdExpiresAt: d.holdExpiresAt };
    }
    if (d.code === 'ordering_closed') return refuse({ type: 'shop_closed' });
    if (res.ok || res.status >= 500 || !res.body) reportCheckoutProblem('checkout/start failed', { status: res.status, code: d.code });
    const message = shopperError(res, PAYMENT_START_FAILED_MESSAGE);
    const lines: RefusedLine[] = (Array.isArray(d.items) ? d.items : []).flatMap((i: { variantId?: string; available?: number; maxQty?: number }) => {
      const qty = d.code === 'max_qty_per_item' ? i.maxQty : i.available;
      return i.variantId && typeof qty === 'number'
        ? [{ variantId: i.variantId, qty, why: d.code === 'max_qty_per_item' ? 'limit' as const : 'stock' as const }]
        : [];
    });
    return refuse(lines.length ? { type: 'change_cart', message, lines } : { type: 'error', message });
  } catch {
    // Safe to try again: the same cart gets the same checkout and Razorpay order.
    return refuse({ type: 'error', message: PAYMENT_START_FAILED_MESSAGE });
  }
}

/**
 * Pauses between status reads that end early when the shopper comes back to
 * the page: a phone can hold timers back while it shows the UPI app. A return
 * during a read makes the next pause end at once. Nothing is left running
 * once `stop` aborts.
 */
export function wakingSleep(stop: AbortSignal): (ms: number) => Promise<void> {
  let returned = false;
  let lastReturn = -Infinity;
  let wake: (() => void) | null = null;
  const onReturn = () => {
    // One return fires several of these events.
    if (document.visibilityState === 'hidden' || Math.abs(Date.now() - lastReturn) < 1_000) return;
    lastReturn = Date.now();
    if (wake) wake(); else returned = true;
  };
  document.addEventListener('visibilitychange', onReturn, { signal: stop });
  window.addEventListener('pageshow', onReturn, { signal: stop });
  window.addEventListener('focus', onReturn, { signal: stop });
  stop.addEventListener('abort', () => wake?.(), { once: true });
  return (ms) => new Promise((resolve) => {
    if (returned || stop.aborted) { returned = false; resolve(); return; }
    const done = () => { clearTimeout(timer); wake = null; resolve(); };
    const timer = setTimeout(done, ms);
    wake = done;
  });
}

// ── What became of a checkout ───────────────────────────────────────────────
/** Ask until it is settled. waiting, expired and replaced can all show for a few seconds after a payment. */
export function pollCheckoutStatus(read: () => Promise<StatusRead>, options?: PollOptions): Promise<SettledCheckout | 'pending' | 'stopped'> {
  return pollUntil(async () => {
    const r = await read();
    return r.kind === 'ok' && isSettled(r.status) ? r.status : null;
  }, options);
}

/** What to do about earlier checkouts when the shopper comes back to the page, and which ones. */
export function resumePlan(all: readonly PendingCheckout[], now: number): { plan: 'confirming' | 'probe' | 'read'; ids: string[] } {
  const paid = all.find((p) => blocksPaying(p, now));
  if (paid) return { plan: 'confirming', ids: [paid.checkoutId] };
  const open = all.filter((p) => p.stage === 'open').pop();
  if (open) return { plan: 'probe', ids: [open.checkoutId] };
  return { plan: 'read', ids: all.map((p) => p.checkoutId) };
}

/** True when one of these was paid for, so the cart still holds things already bought. */
export async function anyPaid(all: readonly PendingCheckout[], now: number, read = readCheckoutStatus): Promise<boolean> {
  if (all.some((p) => blocksPaying(p, now))) return true;
  const reads = await Promise.all(all.map((p) => read(p.checkoutId)));
  return reads.some((r) => r.kind === 'ok' && isSettled(r.status));
}

/** What to remember once it is settled. An amount under review keeps blocking a second payment for a day. */
export function afterSettled(last: PendingCheckout, state: SettledState, now: number): PendingCheckout | null {
  const next: PendingCheckout = { ...last, stage: 'paid', paidAt: last.paidAt ?? now };
  return state === 'paid_under_review' && blocksPaying(next, now) ? next : null;
}

export interface PayDeps {
  lines: PaidLine[];
  /** The total those prices add up to. Another total from the server means other prices: they are not kept. */
  linesTotal?: number;
  /** Every checkout not settled yet, oldest first. */
  load(): PendingCheckout[];
  /** Add or update one. Never undoes "paid": another tab may have said so. */
  save(p: PendingCheckout): void;
  forget(checkoutId: string): void;
  readStatus(checkoutId: string): Promise<StatusRead>;
  start(): Promise<StartResult>;
  /** Resolves true at once when the page already shows this total. */
  confirmTotal(amount: number): Promise<boolean>;
  /** Returns how to close the window. */
  open(w: {
    checkoutId: string; razorpayOrderId: string; amount: number; timeout: number;
    onPaid(): void; onFailed(err: RazorpayFailure): void; onClosed(): void;
  }): () => void;
  /** Aborted when the shopper leaves the page, or with ACCOUNT_CHANGED on sign-out or account change. */
  signal: AbortSignal;
  /** wakingSleep, except in tests. */
  sleeper(stop: AbortSignal): (ms: number) => Promise<void>;
  emit(e: PayEvent): void;
  now(): number;
  /** Milliseconds to add to this device's clock to get the server's. */
  clockOffset(): Promise<number>;
}

/** True when nothing is known to be paid, so a new payment (or a COD order) may start. Otherwise says why not. */
export async function lastCheckoutClear(d: Pick<PayDeps, 'load' | 'forget' | 'readStatus' | 'emit' | 'now'>): Promise<boolean> {
  const all = await Promise.all(d.load().map(async (p) => ({ p, read: await d.readStatus(p.checkoutId) })));
  for (const { p, read } of all) {
    if (read.kind === 'ok' && isSettled(read.status)) {
      d.emit({ type: 'settled', checkoutId: p.checkoutId, status: read.status });
      return false;
    }
  }
  const unknown = all.find(({ read }) => read.kind === 'signed_out' || read.kind === 'unavailable');
  if (unknown) {
    d.emit({ type: 'error', message: unknown.read.kind === 'signed_out' ? SIGN_IN_AGAIN_MESSAGE : LAST_PAYMENT_UNKNOWN_MESSAGE });
    return false;
  }
  for (const { p, read } of all) if (read.kind === 'gone') d.forget(p.checkoutId);
  return !waitingForPaid(d);
}

/**
 * One of them was paid for (in any tab): show that instead of paying. Either
 * Razorpay said so, or it was in `before` and another tab has settled it since.
 */
function waitingForPaid(d: Pick<PayDeps, 'load' | 'emit' | 'now'>, before: string[] = []): boolean {
  const all = d.load();
  const paid = all.find((p) => blocksPaying(p, d.now()))?.checkoutId ?? before.find((id) => !all.some((p) => p.checkoutId === id));
  if (paid) d.emit({ type: 'confirming', checkoutId: paid });
  return paid !== undefined;
}

/**
 * How far this device's clock is from the server's, from the Date header of
 * our own site. The hold ends by the server's clock, and phones can be
 * minutes out. 0 when it can't be read.
 */
export async function readClockOffset(): Promise<number> {
  try {
    const res = await fetch('/robots.txt', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(3_000) });
    const server = Date.parse(res.headers.get('date') ?? '');
    return Number.isFinite(server) ? server - Date.now() : 0;
  } catch {
    return 0;
  }
}

/** The shopper tapped Pay. */
export async function payPrepaid(deps: PayDeps): Promise<void> {
  const accountChanged = () => deps.signal.reason === ACCOUNT_CHANGED;
  // The page belongs to someone else after an account change: show them nothing of this payment.
  const d: PayDeps = { ...deps, emit: (e) => { if (!accountChanged()) deps.emit(e); } };
  if (!(await lastCheckoutClear(d)) || d.signal.aborted) return;
  const before = d.load().map((p) => p.checkoutId);
  const [c, offset] = await Promise.all([d.start(), d.clockOffset()]);
  // Before asking about the total: the question would replace the next shopper's own.
  if (d.signal.aborted) return;
  if (c.ok === false) { d.emit(c.event); return; }
  if (!(await d.confirmTotal(c.amount)) || d.signal.aborted) { d.emit({ type: 'idle' }); return; }
  if (waitingForPaid(d, before)) return;

  const openedAt = d.now();
  const timeout = checkoutWindowSeconds(c.holdExpiresAt, openedAt + offset);
  if (timeout === null) { d.emit({ type: 'error', message: PAY_TIME_OVER_MESSAGE, retry: 'Pay again' }); return; }

  const lines = c.amount === d.linesTotal ? d.lines : d.lines.map(({ variantId, qty }) => ({ variantId, qty }));
  const pending: PendingCheckout = { checkoutId: c.checkoutId, lines, stage: 'open', startedAt: openedAt };
  d.save(pending);
  let paid = false;
  /** Settled by the status reads: anything Razorpay says after that is old news. */
  let settled = false;
  /** Closed, by the shopper, Razorpay or us. */
  let windowOver = false;
  const watch = new AbortController();
  const stopWatch = () => watch.abort();
  // Gone when another tab already showed that order: bringing it back would empty the next cart too.
  const update = (p: PendingCheckout) => { if (d.load().some((x) => x.checkoutId === p.checkoutId)) d.save(p); };
  let failure: RazorpayFailure | null = null;
  const notPaid = (outcome: ReturnType<typeof classifyPaymentFailure>, windowOpen = false) => d.emit({
    type: 'error',
    ...(windowOpen && { windowOpen }),
    message: paymentMessage(outcome, failure),
    retry: outcome === 'declined' || outcome === 'error' ? 'Try again' : 'Pay again',
  });
  const razorpay = {
    checkoutId: c.checkoutId,
    razorpayOrderId: c.razorpayOrderId,
    amount: c.amount,
    timeout,
    // Also after our own time ran out: it is the best sign of a payment there is.
    onPaid: () => {
      if (settled) return;
      paid = true;
      stopWatch();
      update({ ...pending, stage: 'paid', paidAt: d.now() });
      d.emit({ type: 'confirming', checkoutId: c.checkoutId });
    },
    // Razorpay lets the shopper try again in the same window, so this is not the end of it.
    onFailed: (err: RazorpayFailure) => {
      if (paid || windowOver) return;
      failure = err;
      notPaid(classifyPaymentFailure(err), true);
    },
    onClosed: () => {
      if (paid || windowOver) return;
      windowOver = true;
      stopWatch();
      update({ ...pending, stage: 'closed' });
      notPaid(outcomeOnDismiss(failure, openedAt, timeout, d.now()));
    },
  };
  let close: () => void;
  try {
    close = d.open(razorpay);
  } catch (e) {
    // No window opened, so a reload must not go looking for a payment in it.
    update({ ...pending, stage: 'closed' });
    throw e;
  }

  const endWindow = () => {
    stopWatch();
    windowOver = true;
    try { close(); } catch { /* the result matters more than the window */ }
  };
  // The fallback for callbacks that never come. Runs on after this returns.
  const watchWindow = async () => {
    d.signal.addEventListener('abort', () => {
      stopWatch();
      if (!accountChanged()) return;
      // Nobody may pay this one while the next shopper pays theirs.
      endWindow();
      update({ ...pending, stage: 'closed' });
    }, { signal: watch.signal });
    const read = () => d.readStatus(c.checkoutId);
    const options: PollOptions = { sleep: d.sleeper(watch.signal), now: d.now, shouldStop: () => watch.signal.aborted };
    let found: SettledCheckout | 'unpaid' | 'pending' | 'stopped' = await pollCheckoutStatus(read, {
      ...options, intervalMs: WINDOW_CHECK_MS, timeoutMs: timeout * 1000 + WINDOW_GRACE_MS,
    });
    // The read that ran into the end may be from before the phone slept, so
    // ask again until there is an answer. A real sign-out aborts the wait.
    if (found === 'pending') {
      found = await pollUntil(async () => {
        const r = await read();
        if (r.kind === 'unavailable' || r.kind === 'signed_out') return null;
        return r.kind === 'ok' && isSettled(r.status) ? r.status : 'unpaid' as const;
      }, { ...options, timeoutMs: LAST_READ_RETRY_MS });
    }
    if (watch.signal.aborted || found === 'stopped') return;
    settled = typeof found === 'object';
    endWindow();
    if (typeof found === 'object') { d.emit({ type: 'settled', checkoutId: c.checkoutId, status: found }); return; }
    update({ ...pending, stage: 'closed' });
    if (!waitingForPaid(d, [c.checkoutId])) notPaid('timed_out');
  };
  void watchWindow();
}
