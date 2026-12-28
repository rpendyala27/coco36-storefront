import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { PaymentConfirmPhase } from '../lib/checkout';
import {
  ACCOUNT_CHANGED, afterSettled, isSettled, LAST_PAYMENT_CHECK_MS, pollCheckoutStatus, readCheckoutStatus, resumePlan,
  type CheckoutOrder, type PaidLine, type PendingCheckout, type SettledCheckout,
} from '../lib/prepaidCheckout';
import { browserStores, forgetPendingCheckout, readPendingCheckouts, savePendingCheckout } from '../lib/userStorage';

/** `orderId`: once there is an order. For SA-14; nothing shows it yet. */
export interface PrepaidResult { checkoutId: string; phase: PaymentConfirmPhase; orderId?: string; orderNumber: string; totalPaise: number }

const screen = (checkoutId: string, phase: PaymentConfirmPhase, order?: CheckoutOrder): PrepaidResult =>
  ({ checkoutId, phase, orderId: order?.id, orderNumber: order?.orderNumber ?? '', totalPaise: order?.totalPaise ?? 0 });

/** Results with nothing left to wait for: they make way when the shopper goes to checkout again. */
export const finishedOnReturn = (phase: PaymentConfirmPhase) => phase === 'confirmed' || phase === 'paid_cancelled';

/**
 * What became of this shopper's online checkouts: waits for the
 * confirmation after a payment, and picks that up again after a reload or a
 * closed tab. `result` is the screen to show instead of the form.
 */
export function usePrepaidCheckout(args: {
  uid: string | null;
  submitLock: MutableRefObject<boolean>;
  /** Changes on every navigation, also from /checkout to /checkout (the cart drawer's button). */
  visit: string;
  /** Called once per confirmed order, with what was paid for. */
  onConfirmed: (order: CheckoutOrder, paid: PaidLine[]) => void;
  /** The tab closed during a payment and no payment arrived. */
  onUnpaid: () => void;
}) {
  const { uid, submitLock } = args;
  const latest = useRef(args);
  latest.current = args;
  const [result, setResult] = useState<PrepaidResult | null>(null);

  /** This shopper on this page. Aborted on leaving it, or with ACCOUNT_CHANGED on sign-out or account change. */
  const here = useRef(new AbortController());
  useEffect(() => {
    here.current.abort(ACCOUNT_CHANGED);
    here.current = new AbortController();
  }, [uid]);
  useEffect(() => () => here.current.abort(), []);

  const load = () => readPendingCheckouts(browserStores().local, uid);
  const save = (p: PendingCheckout) => savePendingCheckout(browserStores().local, uid, p);
  const forget = (checkoutId: string) => forgetPendingCheckout(browserStores().local, uid, checkoutId);
  const find = (checkoutId: string) => load().find((p) => p.checkoutId === checkoutId);

  const settle = (checkoutId: string, { state, order }: SettledCheckout) => {
    const last = find(checkoutId);
    if (last) {
      const keep = afterSettled(last, state, Date.now());
      if (keep) save(keep); else forget(checkoutId);
      if (state === 'confirmed') latest.current.onConfirmed(order, last.lines);
    }
    setResult(screen(checkoutId, state, order));
  };
  const confirming = (checkoutId: string) => setResult(screen(checkoutId, 'confirming'));

  useEffect(() => {
    setResult(null);
    const { plan, ids } = resumePlan(load(), Date.now());
    if (plan === 'confirming') { confirming(ids[0]); return undefined; }
    if (plan === 'probe') { setResult(screen(ids[0], 'probing')); return undefined; }
    let live = true;
    ids.forEach((id) => void readCheckoutStatus(id).then((r) => {
      if (live && !submitLock.current && r.kind === 'ok' && isSettled(r.status)) settle(id, r.status);
    }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per shopper
  }, [uid]);

  useEffect(() => { setResult((r) => (r && finishedOnReturn(r.phase) ? null : r)); }, [args.visit]);

  const waitingFor = result?.phase === 'confirming' || result?.phase === 'probing' ? result : null;
  useEffect(() => {
    if (!waitingFor) return undefined;
    const { checkoutId, phase } = waitingFor;
    let live = true;
    void pollCheckoutStatus(() => readCheckoutStatus(checkoutId), {
      shouldStop: () => !live,
      timeoutMs: phase === 'probing' ? LAST_PAYMENT_CHECK_MS : undefined,
    }).then((r) => {
      if (!live || r === 'stopped') return;
      if (r !== 'pending') { settle(checkoutId, r); return; }
      if (phase === 'confirming') { setResult(screen(checkoutId, 'checking')); return; }
      const last = find(checkoutId);
      if (last) save({ ...last, stage: 'closed' });
      setResult(null);
      latest.current.onUnpaid();
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one poll per wait
  }, [waitingFor]);

  return { result, here, load, save, forget, settle, confirming };
}
