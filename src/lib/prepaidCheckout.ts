import { API_URL } from './supabase';
import { authHeader } from './apiAuth';
import {
  classifyPaymentFailure, outcomeOnDismiss, paymentMessage, pollUntil, PAYMENT_WINDOW_MARGIN_SECONDS,
  type PollOptions, type RazorpayFailure,
} from './checkout';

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

/**
 * The shopper's last checkout, kept in localStorage so a second payment never
 * starts before we know what became of the first. Ids and quantities only.
 */
export interface PendingCheckout {
  checkoutId: string;
  /** What is being paid for: this leaves the cart once the order is confirmed. */
  lines: CheckoutLine[];
  /** open: the Razorpay window is up, or the tab died with it up. closed: the shopper came back from it. paid: Razorpay said success. */
  stage: 'open' | 'closed' | 'paid';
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
  | { type: 'error'; message: string; retry?: 'Pay again' | 'Try again' }
  | { type: 'shop_closed' }
  | { type: 'change_cart'; message: string; lines: RefusedLine[] }
  | { type: 'idle' };

export type StartResult =
  | { ok: true; checkoutId: string; razorpayOrderId: string; amount: number; holdExpiresAt: string }
  | { ok: false; event: PayEvent };

export const SIGN_IN_AGAIN_MESSAGE = 'Your session has expired. Please sign in again to place the order.';
export const LAST_PAYMENT_UNKNOWN_MESSAGE =
  "We couldn't check your last payment, so we haven't started a new one. Please try again.";
export const PAY_TIME_OVER_MESSAGE = 'The time to pay ran out. Nothing was charged. Please try again in a minute or two.';
export const PAYMENT_START_FAILED_MESSAGE = "We couldn't start the payment. Nothing was charged. Please try again.";

/**
 * How long "Razorpay said success" blocks another payment when the order never
 * shows up. Razorpay resends a failed webhook for a day; after that a person
 * has the payment alert and the shopper must be able to order again.
 */
export const PAID_WAIT_MS = 24 * 60 * 60_000;

/** After a tab died with the window open: long enough for a webhook that is on its way. */
export const LAST_PAYMENT_CHECK_MS = 15_000;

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
export async function readCheckoutStatus(checkoutId: string): Promise<StatusRead> {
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
    const auth = await authHeader();
    if (!auth) return refuse({ type: 'error', message: SIGN_IN_AGAIN_MESSAGE });
    const res = await fetch(`${API_URL}/api/checkout/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify(body),
    });
    const d = await res.json();
    if (res.ok && d.checkoutId && d.razorpayOrderId && Number.isInteger(d.amount) && d.holdExpiresAt) {
      return { ok: true, checkoutId: d.checkoutId, razorpayOrderId: d.razorpayOrderId, amount: d.amount, holdExpiresAt: d.holdExpiresAt };
    }
    if (res.status === 401) return refuse({ type: 'error', message: SIGN_IN_AGAIN_MESSAGE });
    if (d.code === 'ordering_closed') return refuse({ type: 'shop_closed' });
    const message = !res.ok && d.error ? d.error : PAYMENT_START_FAILED_MESSAGE;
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

// ── What became of a checkout ───────────────────────────────────────────────
/** Ask until it is settled. waiting, expired and replaced can all show for a few seconds after a payment. */
export function pollCheckoutStatus(read: () => Promise<StatusRead>, options?: PollOptions): Promise<SettledCheckout | 'pending' | 'stopped'> {
  return pollUntil(async () => {
    const r = await read();
    return r.kind === 'ok' && isSettled(r.status) ? r.status : null;
  }, options);
}

/** What to do with the last checkout when the shopper comes back to the page. */
export function resumePlan(last: PendingCheckout | null, now: number): 'none' | 'confirming' | 'probe' | 'read' {
  if (!last) return 'none';
  if (blocksPaying(last, now)) return 'confirming';
  return last.stage === 'open' ? 'probe' : 'read';
}

/** What to remember once it is settled. An amount under review keeps blocking a second payment for a day. */
export function afterSettled(last: PendingCheckout, state: SettledState, now: number): PendingCheckout | null {
  const next: PendingCheckout = { ...last, stage: 'paid', paidAt: last.paidAt ?? now };
  return state === 'paid_under_review' && blocksPaying(next, now) ? next : null;
}

export interface PayDeps {
  lines: CheckoutLine[];
  load(): PendingCheckout | null;
  save(p: PendingCheckout | null): void;
  readStatus(checkoutId: string): Promise<StatusRead>;
  start(): Promise<StartResult>;
  /** Resolves true at once when the page already shows this total. */
  confirmTotal(amount: number): Promise<boolean>;
  open(w: {
    checkoutId: string; razorpayOrderId: string; amount: number; timeout: number;
    onPaid(): void; onFailed(err: RazorpayFailure): void; onClosed(): void;
  }): void;
  emit(e: PayEvent): void;
  now(): number;
}

/** True when nothing is known to be paid, so a new payment (or a COD order) may start. Otherwise says why not. */
export async function lastCheckoutClear(d: Pick<PayDeps, 'load' | 'save' | 'readStatus' | 'emit' | 'now'>): Promise<boolean> {
  const last = d.load();
  if (!last) return true;
  const read = await d.readStatus(last.checkoutId);
  if (read.kind === 'signed_out' || read.kind === 'unavailable') {
    d.emit({ type: 'error', message: read.kind === 'signed_out' ? SIGN_IN_AGAIN_MESSAGE : LAST_PAYMENT_UNKNOWN_MESSAGE });
    return false;
  }
  if (read.kind === 'ok' && isSettled(read.status)) {
    d.emit({ type: 'settled', checkoutId: last.checkoutId, status: read.status });
    return false;
  }
  if (read.kind === 'gone') {
    d.save(null);
  } else if (blocksPaying(last, d.now())) {
    d.emit({ type: 'confirming', checkoutId: last.checkoutId });
    return false;
  }
  return true;
}

/** The shopper tapped Pay. */
export async function payPrepaid(d: PayDeps): Promise<void> {
  if (!(await lastCheckoutClear(d))) return;
  const c = await d.start();
  if (c.ok === false) { d.emit(c.event); return; }
  if (!(await d.confirmTotal(c.amount))) { d.emit({ type: 'idle' }); return; }

  const openedAt = d.now();
  const timeout = checkoutWindowSeconds(c.holdExpiresAt, openedAt);
  if (timeout === null) { d.emit({ type: 'error', message: PAY_TIME_OVER_MESSAGE, retry: 'Pay again' }); return; }

  const pending: PendingCheckout = { checkoutId: c.checkoutId, lines: d.lines, stage: 'open' };
  d.save(pending);
  let paid = false;
  let failure: RazorpayFailure | null = null;
  const notPaid = (outcome: ReturnType<typeof classifyPaymentFailure>) => d.emit({
    type: 'error',
    message: paymentMessage(outcome, failure),
    retry: outcome === 'declined' || outcome === 'error' ? 'Try again' : 'Pay again',
  });
  d.open({
    checkoutId: c.checkoutId,
    razorpayOrderId: c.razorpayOrderId,
    amount: c.amount,
    timeout,
    onPaid: () => {
      paid = true;
      d.save({ ...pending, stage: 'paid', paidAt: d.now() });
      d.emit({ type: 'confirming', checkoutId: c.checkoutId });
    },
    // Razorpay lets the shopper try again in the same window, so this is not the end of it.
    onFailed: (err) => { failure = err; if (!paid) notPaid(classifyPaymentFailure(err)); },
    onClosed: () => {
      if (paid) return;
      d.save({ ...pending, stage: 'closed' });
      notPaid(outcomeOnDismiss(failure, openedAt, timeout, d.now()));
    },
  });
}
