import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { supabase } from '../lib/supabase';
import {
  planOrderResume, planStoredAttempt, pollUntilPaymentConfirmed, readOwnOrderCheckout,
  unfinishedPaymentNotice, type CheckoutAttempt,
} from '../lib/checkout';
import { browserStores, clearCheckoutAttempt, readCheckoutAttempt } from '../lib/userStorage';

type ConfirmedView = { orderId?: string; orderNumber: string; totalPaise: number };

/**
 * Put a stored attempt back when this shopper returns. The order read and the
 * confirm poll decide whether to show the paid screen, drop the attempt, or
 * ask them to pay the same order again.
 */
export function useCheckoutResume(args: {
  uid: string | null;
  attempt: MutableRefObject<CheckoutAttempt>;
  submitLock: MutableRefObject<boolean>;
  onConfirmed: (order: ConfirmedView) => void;
  onClearAttempt: () => void;
}): { notice: string | null; checking: { orderNumber: string; totalPaise: number } | null } {
  const { uid, attempt, submitLock } = args;
  const onConfirmedRef = useRef(args.onConfirmed);
  const onClearRef = useRef(args.onClearAttempt);
  onConfirmedRef.current = args.onConfirmed;
  onClearRef.current = args.onClearAttempt;

  const [notice, setNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState<{ orderNumber: string; totalPaise: number } | null>(null);
  const appliedUid = useRef<string | null>(null);
  const planRef = useRef(planStoredAttempt(null, 0));

  if (!uid) {
    appliedUid.current = null;
  } else if (appliedUid.current !== uid) {
    appliedUid.current = uid;
    const stored = readCheckoutAttempt(browserStores().local, uid);
    const plan = planStoredAttempt(stored, Date.now());
    planRef.current = plan;
    if (!submitLock.current && (plan.action === 'keep' || plan.action === 'read')) {
      attempt.current = plan.attempt;
    }
  }

  useEffect(() => {
    if (!uid) return undefined;
    const plan = planRef.current;
    let stopped = false;
    setNotice(null);
    setChecking(null);
    if (plan.action === 'ignore' || plan.action === 'keep') return undefined;
    if (plan.action === 'clear') {
      const current = readCheckoutAttempt(browserStores().local, uid);
      if (current?.key === plan.key) clearCheckoutAttempt(browserStores().local, uid);
      return undefined;
    }

    const orderId = plan.attempt.orderId;
    if (!orderId) return undefined;
    const view = (): ConfirmedView => ({
      orderId: plan.attempt.orderId,
      orderNumber: plan.attempt.orderNumber ?? '',
      totalPaise: plan.attempt.amount ?? 0,
    });
    const stillThisAttempt = () => !stopped
      && !submitLock.current
      && attempt.current.key === plan.attempt.key;

    void (async () => {
      try {
        const order = await readOwnOrderCheckout(supabase, orderId, uid);
        if (!stillThisAttempt()) return;
        const decision = planOrderResume(order, plan.attempt);
        if (decision === 'keep') return;
        if (decision === 'clear') {
          onClearRef.current();
          return;
        }
        if (decision === 'confirmed') {
          onClearRef.current();
          onConfirmedRef.current(view());
          return;
        }
        setChecking({ orderNumber: view().orderNumber, totalPaise: view().totalPaise });
        const result = await pollUntilPaymentConfirmed(
          () => readOwnOrderCheckout(supabase, orderId, uid).then((row) => row?.status ?? null),
          { shouldStop: () => stopped },
        );
        if (!stillThisAttempt()) return;
        setChecking(null);
        const after = planOrderResume(order, plan.attempt, result);
        if (after === 'confirmed') {
          onClearRef.current();
          onConfirmedRef.current(view());
          return;
        }
        if (after === 'clear') {
          onClearRef.current();
          return;
        }
        if (after === 'pay-again') {
          const number = plan.attempt.orderNumber?.trim();
          setNotice(number ? unfinishedPaymentNotice(number) : null);
        }
      } catch {
        if (stopped) return;
        setChecking(null);
      }
    })();

    return () => { stopped = true; };
  }, [uid, attempt, submitLock]);

  return { notice, checking };
}
