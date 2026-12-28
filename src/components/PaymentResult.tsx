import { useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { formatMoney } from '../lib/currency';
import { SupportContactLink } from './SupportContact';
import {
  CHECKING_LAST_PAYMENT_MESSAGE,
  CONFIRMING_PAYMENT_MESSAGE,
  ORDER_CONFIRMED_EMAIL,
  ORDER_CONFIRMED_HEADING,
  PAYMENT_STILL_CHECKING_MESSAGE,
  orderConfirmedThanks,
  type PaymentConfirmPhase,
} from '../lib/checkout';
import {
  cancelReasonPlain,
  formatRefundRupees,
  refundProcessingMessage,
} from '../lib/refundCopy';

/**
 * Prepaid success screen. "Order confirmed" is shown only after orders.status
 * is confirmed (or later). Until then we say we are confirming, and if the
 * status has not moved within the poll we tell the shopper not to pay again.
 *
 * One layout for every phase: the block starts at the top, the tick's circle
 * and the order number keep their room when they are not shown, and every
 * heading has one size. So the heading never moves when the phase changes.
 */
const HEADING = 'text-3xl md:text-4xl mb-6 leading-snug';

export function PaymentResult({
  phase,
  orderId,
  orderNumber,
  totalPaise,
  cancelReason = null,
  onCheckAgain,
}: {
  phase: PaymentConfirmPhase;
  /** Once there is an order: the confirmed screen links to its page. */
  orderId?: string;
  orderNumber: string;
  totalPaise: number;
  /** orders.cancel_reason for a late payment on an already cancelled order. */
  cancelReason?: string | null;
  /** While still checking: ask the server again. */
  onCheckAgain?: () => void;
}) {
  // It replaces the checkout form, where the shopper was down at the Pay button.
  const screen = useRef<HTMLDivElement>(null);
  useEffect(() => {
    screen.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);
  const still = useReducedMotion();
  const reason = phase === 'cancelled' ? cancelReasonPlain({ cancelReason }) : null;
  const refund = phase === 'cancelled' && totalPaise > 0
    ? refundProcessingMessage(formatRefundRupees(totalPaise))
    : null;
  const viewOrder = phase === 'confirmed' && orderId ? `/account/orders/${encodeURIComponent(orderId)}` : null;
  return (
    <div ref={screen} tabIndex={-1} className="outline-none min-h-screen pt-32 pb-20 px-6 flex flex-col items-center text-center max-w-xl mx-auto">
      <div className="w-20 h-20 mb-10">
        {phase === 'confirmed' && (
          <motion.div
            initial={still ? false : { scale: 0, rotate: -90 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 200, damping: 15 }}
            className="size-full rounded-full bg-brand-leaf/10 text-brand-leaf flex items-center justify-center"
          >
            <Check size={36} strokeWidth={1.5} aria-hidden />
          </motion.div>
        )}
      </div>
      <p className="min-h-4 text-xs uppercase tracking-[0.3em] text-brand-leaf font-bold mb-4">
        {orderNumber ? `Order ${orderNumber}` : null}
      </p>
      <div aria-live="polite" data-testid={`payment-${phase}`}>
        {phase === 'confirming' && (
          <h1 className={HEADING}>{CONFIRMING_PAYMENT_MESSAGE}</h1>
        )}
        {phase === 'probing' && (
          <h1 className={HEADING}>{CHECKING_LAST_PAYMENT_MESSAGE}</h1>
        )}
        {phase === 'confirmed' && (
          <>
            <h1 className={HEADING}>{ORDER_CONFIRMED_HEADING}</h1>
            <p className="text-lg text-brand-muted font-display italic mb-2 leading-relaxed">
              {orderConfirmedThanks(formatMoney(totalPaise))}
            </p>
            <p className="text-sm text-brand-muted mb-12">{ORDER_CONFIRMED_EMAIL}</p>
          </>
        )}
        {phase === 'checking' && (
          <h1 className={HEADING}>{PAYMENT_STILL_CHECKING_MESSAGE}</h1>
        )}
        {phase === 'paid_cancelled' && (
          <>
            <h1 className={HEADING}>Your items sold out before your payment reached us.</h1>
            <p className="text-base text-brand-muted mb-4 leading-relaxed">
              We received {formatMoney(totalPaise)}, but this order is cancelled. COCO36 will review your refund.
            </p>
          </>
        )}
        {phase === 'paid_under_review' && (
          <>
            <h1 className={HEADING}>We received your payment and are checking it.</h1>
            <p className="text-base text-brand-muted mb-4 leading-relaxed">
              Your order isn&apos;t confirmed yet. Don&apos;t pay again. COCO36 is reviewing it.
            </p>
          </>
        )}
        {phase === 'cancelled' && (
          <>
            <h1 className={HEADING}>This order was cancelled.</h1>
            {reason && <p className="text-sm text-brand-muted mb-3">{reason}</p>}
            {refund && <p className="text-base text-brand-muted mb-12 leading-relaxed">{refund}</p>}
          </>
        )}
      </div>
      {(phase === 'checking' || phase === 'paid_cancelled' || phase === 'paid_under_review') && (
        <p className="text-sm text-brand-muted mb-10">
          Questions? Contact us at <SupportContactLink className="underline hover:text-brand-forest" />.
        </p>
      )}
      {phase !== 'confirming' && phase !== 'probing' && (
        <div className="flex flex-col sm:flex-row gap-4">
          {onCheckAgain && (
            <button type="button" onClick={onCheckAgain} className="btn-primary !px-8 !py-4">Check again</button>
          )}
          {viewOrder && (
            <Link to={viewOrder} className="btn-primary !px-8 !py-4">View your order</Link>
          )}
          <Link to="/shop" className={`${onCheckAgain || viewOrder ? 'btn-ghost' : 'btn-primary'} !px-8 !py-4`}>
            Continue shopping
          </Link>
          <Link to="/" className="btn-ghost !px-8 !py-4">
            Back to home
          </Link>
        </div>
      )}
    </div>
  );
}
