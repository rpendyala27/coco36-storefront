import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { PaymentConfirmPhase } from '../lib/checkout';
import {
  afterSettled, isSettled, LAST_PAYMENT_CHECK_MS, pollCheckoutStatus, readCheckoutStatus, resumePlan,
  type CheckoutLine, type CheckoutOrder, type PendingCheckout, type SettledCheckout,
} from '../lib/prepaidCheckout';
import { browserStores, readPendingCheckout, writePendingCheckout } from '../lib/userStorage';

export interface PrepaidResult { checkoutId: string; phase: PaymentConfirmPhase; orderNumber: string; totalPaise: number }

const screen = (checkoutId: string, phase: PaymentConfirmPhase, order?: CheckoutOrder): PrepaidResult =>
  ({ checkoutId, phase, orderNumber: order?.orderNumber ?? '', totalPaise: order?.totalPaise ?? 0 });

/**
 * What became of this shopper's last online checkout: waits for the
 * confirmation after a payment, and picks that up again after a reload or a
 * closed tab. `result` is the screen to show instead of the form.
 */
export function usePrepaidCheckout(args: {
  uid: string | null;
  submitLock: MutableRefObject<boolean>;
  /** Called once per confirmed order, with what was paid for. */
  onConfirmed: (order: CheckoutOrder, paid: CheckoutLine[]) => void;
  /** The tab closed during a payment and no payment arrived. */
  onUnpaid: () => void;
}) {
  const { uid, submitLock } = args;
  const latest = useRef(args);
  latest.current = args;
  const [result, setResult] = useState<PrepaidResult | null>(null);

  const load = () => readPendingCheckout(browserStores().local, uid);
  const save = (p: PendingCheckout | null) => writePendingCheckout(browserStores().local, uid, p);

  const settle = (checkoutId: string, { state, order }: SettledCheckout) => {
    const last = load();
    if (last?.checkoutId === checkoutId) {
      save(afterSettled(last, state, Date.now()));
      if (state === 'confirmed') latest.current.onConfirmed(order, last.lines);
    }
    setResult(screen(checkoutId, state, order));
  };
  const confirming = (checkoutId: string) => setResult(screen(checkoutId, 'confirming'));

  useEffect(() => {
    setResult(null);
    const last = load();
    const plan = resumePlan(last, Date.now());
    if (!last || plan === 'none') return undefined;
    if (plan === 'confirming') { confirming(last.checkoutId); return undefined; }
    if (plan === 'probe') { setResult(screen(last.checkoutId, 'probing')); return undefined; }
    let live = true;
    void readCheckoutStatus(last.checkoutId).then((r) => {
      if (live && !submitLock.current && r.kind === 'ok' && isSettled(r.status)) settle(last.checkoutId, r.status);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per shopper
  }, [uid]);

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
      const last = load();
      if (last?.checkoutId === checkoutId) save({ ...last, stage: 'closed' });
      setResult(null);
      latest.current.onUnpaid();
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one poll per wait
  }, [waitingFor]);

  return { result, load, save, settle, confirming };
}
