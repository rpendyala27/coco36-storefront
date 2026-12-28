import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Package, Truck, MapPin, CreditCard, RotateCcw, FileText } from 'lucide-react';
import { AuthPending, useAuth } from '../context/AuthContext';
import { supabase, API_URL } from '../lib/supabase';
import { authHeader } from '../lib/apiAuth';
import { RETURN_REASON_LABELS } from '../lib/order-status';
import { formatMoney } from '../lib/currency';
import { formatIndiaDate } from '../lib/indiaDate';
import { customerOrderHeadline } from '../lib/orderHeadline';
import { keepShownReason, loadOwnSettlementLines } from '../lib/accountSettlement';
import type { SettlementCopy } from '../lib/refundCopy';
import { LoadFailed } from '../components/LoadFailed';
import { PAYMENT_DETAILS_UNAVAILABLE } from '../components/InvoiceTemplate';
import { OrderStatusNotes } from '../components/OrderStatusNotes';
import { SupportContactLink } from '../components/SupportContact';
import { ITEM_GONE, REFUND_STATUS_FAILED, TRACK_MANUAL_NOTE } from '../content/accountCopy';
import { returnsLine } from '../content/orderFacts';
import { useResetOnChange } from '../hooks/useResetOnChange';
import { useStoreConfig } from '../lib/storeConfig';
import { creditNoteGstin, loadOwnCreditNotes, showCreditNotes, type NoteInvoice, type OwnCreditNote } from '../lib/creditNotes';
import { currentInvoice, invoiceRows } from '../lib/invoices';
import { loadOwnInvoicePayments } from '../lib/accountInvoicePayment';
import { invoicePaymentLabel, type InvoicePayment } from '../lib/invoicePaymentLabel';
import { isOwnReference, liveShipment } from '../lib/shipments';
import { ANSWER_LIMIT_MS, fetchJson, withTimeLimit } from '../lib/timeLimit';

interface OrderDetail {
  id:             string;
  order_number:   string;
  status:         string;
  payment_method: string;
  /** W, B or M. Only a web (W) order's payment line needs no payment rows. */
  channel:        string | null;
  /** courier, pickup or hand. Null on web orders. */
  ship_method:    string | null;
  subtotal_paise: number;
  shipping_paise: number;
  total_paise:    number;
  placed_at:      string;
  cancel_reason:  string | null;
  items: {
    qty:                number;
    unit_price_paise:   number;
    /** The SKU as sold. Empty on old rows. */
    sku_code:           string | null;
    /** Null parts: shoppers cannot read an archived product or pack. */
    variant:            { size_label: string; product: { name: string; brand: string } | null } | null;
  }[];
  shipping: { name: string; line1: string; line2: string | null; city: string; state: string; pincode: string } | null;
  /** The one that is not cancelled. */
  shipment: { awb: string | null; courier: string | null; status: string; shiprocket_shipment_id: number | null } | null;
  /** An issued invoice row (RLS: own orders only). */
  has_invoice: boolean;
}

const RETURN_NOT_SENT = "We couldn't send your request. Check your connection and try again.";
/** A 503: the API was reached but could not check the order. The same sentence as its own (coco36-next, returns/create); its other 503 text is not for shoppers. */
const RETURN_NOT_CHECKED = 'We could not check this order just now. Please try again in a few minutes.';

const NO_SETTLEMENT: SettlementCopy = { reason: null, refunds: [] };

/** /account/orders/:id — full order detail, gated on the order being the
 *  caller's own (enforced by RLS via auth.uid() = customer_id). */
export const AccountOrderDetail = () => {
  const { id } = useParams<{ id: string }>();
  const { user, loading: authLoading } = useAuth();
  const uid = user?.id;
  const navigate = useNavigate();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [settlement, setSettlement] = useState<SettlementCopy>(NO_SETTLEMENT);
  const [creditNotes, setCreditNotes] = useState<OwnCreditNote[]>([]);
  // Undefined until answered, null when the read failed or found no rows.
  const [payments, setPayments] = useState<InvoicePayment[] | null | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The read failed, which says nothing about whether the order is there.
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The report window in the return text is the store setting (fallback: the default policy).
  const policy = useStoreConfig();

  // Return-request UI state
  const [returnFormOpen, setReturnFormOpen] = useState(false);
  const [returnReason, setReturnReason]   = useState('damaged');
  const [returnNote, setReturnNote]       = useState('');
  /** The order id a return is being sent for, was requested for, or failed for. */
  const [returnSubmitting, setReturnSubmitting] = useState<string | null>(null);
  const [returnSubmitted,  setReturnSubmitted]  = useState<string | null>(null);
  const [returnError, setReturnError]     = useState<{ orderId: string; message: string } | null>(null);

  useResetOnChange(`${uid} ${id}`, () => {
    setOrder(null);
    setSettlement(NO_SETTLEMENT);
    setCreditNotes([]);
    setPayments(undefined);
    setError(null);
    setFailed(false);
    setLoading(true);
    setReturnFormOpen(false);
    setReturnReason('damaged');
    setReturnNote('');
    setReturnError(null);
  });

  const retry = () => {
    setLoading(true);
    setPayments((shown) => shown ?? undefined);
    setAttempt((n) => n + 1);
  };

  async function submitReturn() {
    if (!order || !user) return;
    setReturnSubmitting(order.id);
    setReturnError(null);
    try {
      const problem = await withTimeLimit(ANSWER_LIMIT_MS, async (signal) => {
        // The API identifies the shopper from this token (never from the body).
        const auth = await authHeader();
        if (!auth) return 'Your session has expired. Please sign in again.';
        const { ok, status, body } = await fetchJson(`${API_URL}/api/returns/create`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...auth },
          body: JSON.stringify({
            orderId:      order.id,
            reasonCode:   returnReason,
            customerNote: returnNote || undefined,
          }),
          signal,
        });
        if (body && status === 503) return RETURN_NOT_CHECKED;
        if (!body || status >= 500) return RETURN_NOT_SENT;
        return ok ? null : body.error ?? 'Could not submit return';
      }).catch(() => RETURN_NOT_SENT);
      if (problem === null) setReturnSubmitted(order.id);
      else setReturnError({ orderId: order.id, message: problem });
    } finally {
      setReturnSubmitting((sending) => (sending === order.id ? null : sending));
    }
  }

  useEffect(() => {
    if (authLoading) return;
    if (!uid) {
      navigate(`/auth?redirect=${encodeURIComponent('/account/orders/' + id)}`, { replace: true });
      return;
    }
    if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      setError('Order not found.');
      setLoading(false);
      return;
    }
    // A later run (another order, another user, Retry) wins over a slower earlier one.
    let cancelled = false;

    (async () => {
      const { data, error: err } = await supabase
        .from('orders')
        .select(`
          id, order_number, status, payment_method, channel, ship_method, cancel_reason,
          subtotal_paise, shipping_paise, total_paise, placed_at,
          items:order_items (
            qty, unit_price_paise, sku_code,
            variant:product_variants ( size_label,
              product:products ( name, brand )
            )
          ),
          shipping:addresses!ship_address_id ( name, line1, line2, city, state, pincode ),
          shipment:shipments ( awb, courier, status, shiprocket_shipment_id ),
          invoice:invoices ( id, status, invoice_number, buyer_name, buyer_gstin, buyer_state, buyer_state_code ),
          bill:addresses!bill_address_id ( gstin )
        `)
        .eq('id', id)
        .eq('customer_id', uid)
        .maybeSingle();

      if (cancelled) return;
      if (err) {
        // An order already on screen stays.
        setFailed(true);
      } else if (!data) {
        setOrder(null);
        setFailed(false);
        setError('Order not found.');
      } else {
        setError(null);
        setFailed(false);
        const row = data as any;
        const next = {
          ...row,
          cancel_reason: typeof row.cancel_reason === 'string' ? row.cancel_reason : null,
          shipment: liveShipment(row.shipment),
          has_invoice: currentInvoice(row.invoice) !== null,
        };
        setOrder(next);
        // Not a web order: its payment rows say how it was paid. The page does not wait for them.
        if (next.channel !== 'W') {
          void loadOwnInvoicePayments(next.id).catch(() => null).then((rows) => {
            if (cancelled) return;
            // A line already on screen stays when a later read fails or finds nothing.
            setPayments((shown) => (rows?.length ? rows : shown ?? null));
          });
        }
        // P25: GST credit notes (own session, RLS), only for a business buyer:
        // each note by the GSTIN on the invoice it names. A failed read shows none.
        const shows = (invoiceNumber: string) => showCreditNotes(creditNoteGstin(row, invoiceNumber));
        if (invoiceRows<NoteInvoice>(row.invoice).some((i) => shows(String(i.invoice_number)))) {
          const notes = await loadOwnCreditNotes(supabase, next.id, shows);
          if (cancelled) return;
          // Issued notes are never removed, so an empty answer on a re-read is a failed one.
          setCreditNotes((shown) => (notes.length ? notes : shown));
        }
        if (next.status === 'cancelled') {
          const lines = await loadOwnSettlementLines(supabase, [{
            id: next.id,
            cancelReason: next.cancel_reason,
            totalPaise: next.total_paise,
          }]);
          if (cancelled) return;
          setSettlement((shown) => keepShownReason(lines[next.id] ?? NO_SETTLEMENT, shown));
        } else {
          setSettlement(NO_SETTLEMENT);
        }
      }
      setLoading(false);
    })().catch(() => {
      if (cancelled) return;
      setFailed(true);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [authLoading, id, uid, attempt, navigate]);

  if (authLoading) return <AuthPending />;
  if (!user) return null;

  // A failed order re-read never asks for the payment rows, so it is their answer too.
  const paymentsFailed = payments === null || (failed && !loading);

  return (
    <div className="bg-brand-paper min-h-screen pt-20 md:pt-24">
      <div className="max-w-4xl mx-auto px-6 md:px-10 lg:px-16 py-12 space-y-8">

        <Link
          to="/account"
          className="inline-flex items-center gap-2 text-[10px] uppercase tracking-widest font-bold text-brand-muted hover:text-brand-ink transition-colors group"
        >
          <ArrowLeft size={14} className="group-hover:-translate-x-1 transition-transform" /> Back to Account
        </Link>

        {loading && !order && <p className="text-sm text-brand-muted">Loading order…</p>}
        {failed && !loading && !order && <LoadFailed onRetry={retry} />}
        {error && (
          <div className="bg-red-50 border border-red-200 p-6">
            <p className="text-sm text-red-700">{error}</p>
          </div>
        )}

        {order && (
          <>
            {/* ── Header ─────────────────────────────────────────────────── */}
            <header className="border-b border-brand-ink/10 pb-8 flex flex-col md:flex-row md:items-end justify-between gap-2">
              <div>
                <p className="text-[10px] uppercase tracking-[0.3em] text-brand-leaf font-bold mb-2">
                  Order {order.order_number}
                </p>
                <h1 className="text-3xl md:text-4xl">
                  {customerOrderHeadline(order.status, order.payment_method, order.ship_method)}
                </h1>
                <OrderStatusNotes reason={settlement.reason} refunds={settlement.refunds} />
                {settlement.refundsUnknown && (
                  <div className="mt-2">
                    {loading
                      ? <p className="text-sm text-brand-muted">Loading…</p>
                      : <LoadFailed message={REFUND_STATUS_FAILED} onRetry={retry} />}
                  </div>
                )}
                <p className="text-sm text-brand-muted mt-2">
                  Placed {formatIndiaDate(order.placed_at, 'long')}
                </p>
              </div>
            </header>

            {/* ── Status + Tracking ──────────────────────────────────────── */}
            {(order.status === 'shipped' || order.status === 'delivered') && order.shipment?.awb && !isOwnReference(order.shipment.awb) && (
              <section className="bg-brand-surface border border-brand-ink/10 p-6">
                <div className="flex items-start gap-4">
                  <Truck size={20} strokeWidth={1.5} className="text-brand-leaf mt-1" />
                  <div className="flex-1">
                    <p className="text-[10px] uppercase tracking-widest font-bold text-brand-ink mb-1">
                      {order.shipment.courier ?? 'Courier'} · AWB {order.shipment.awb}
                    </p>
                    <p className="text-sm text-brand-muted mb-1">
                      {order.shipment.shiprocket_shipment_id == null ? TRACK_MANUAL_NOTE : 'Track your shipment in real time.'}
                    </p>
                    <Link
                      to={`/track/${order.shipment.awb}`}
                      className="inline-flex min-h-11 items-center text-sm uppercase tracking-widest font-bold text-brand-leaf hover:underline"
                    >
                      Track shipment →
                    </Link>
                  </div>
                </div>
              </section>
            )}

            {/* ── Invoice link (only once an invoice was issued) ─────────── */}
            {order.has_invoice && (
              <Link
                to={`/account/orders/${order.id}/invoice`}
                className="block bg-brand-ink text-white p-6 hover:bg-brand-ink/90 transition-colors group"
              >
                <div className="flex items-start gap-4">
                  <FileText size={20} strokeWidth={1.5} className="text-brand-gold mt-1" />
                  <div className="flex-1">
                    <p className="text-[10px] uppercase tracking-widest font-bold text-white/60 mb-1">Tax Invoice</p>
                    <p className="text-sm font-bold flex items-center justify-between">
                      View &amp; download invoice
                      <span className="text-brand-gold group-hover:translate-x-1 transition-transform">→</span>
                    </p>
                  </div>
                </div>
              </Link>
            )}

            {/* ── Credit notes (P25: issued when a return refund is processed) ─ */}
            {creditNotes.map((cn) => (
              <Link
                key={cn.id}
                to={`/account/orders/${order.id}/credit-notes/${cn.id}`}
                className="block bg-white border border-brand-ink/10 p-6 hover:bg-brand-surface transition-colors group"
                data-testid="credit-note-link"
              >
                <div className="flex items-start gap-4">
                  <FileText size={20} strokeWidth={1.5} className="text-brand-leaf mt-1" />
                  <div className="flex-1">
                    <p className="text-xs uppercase tracking-widest font-bold text-brand-muted mb-1">
                      Credit note{cn.cancelled ? ' (cancelled)' : ''}
                    </p>
                    <p className="text-sm font-bold text-brand-ink flex items-center justify-between">
                      <span>
                        <span className="font-mono">{cn.number}</span> · {formatMoney(cn.totalPaise)} · View &amp; download
                      </span>
                      <span className="text-brand-leaf group-hover:translate-x-1 transition-transform">→</span>
                    </p>
                  </div>
                </div>
              </Link>
            ))}

            {/* ── Items ───────────────────────────────────────────────────── */}
            <section>
              <h2 className="flex items-center gap-2 text-[11px] uppercase tracking-widest font-bold text-brand-ink mb-4">
                <Package size={14} className="text-brand-leaf" /> Items
              </h2>
              <div className="bg-white border border-brand-ink/10 divide-y divide-brand-ink/5">
                {order.items.map((it, i) => (
                  <div key={i} className="flex items-center justify-between gap-4 p-5">
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm text-brand-ink">{it.variant?.product?.name || ITEM_GONE}</p>
                      <p className="text-xs text-brand-muted">
                        {it.variant?.product?.name
                          ? <>{it.variant.product.brand} · {it.variant.size_label} · qty {it.qty}</>
                          : <>{it.sku_code && `SKU ${it.sku_code} · `}qty {it.qty}</>}
                      </p>
                    </div>
                    <span className="font-bold text-brand-ink whitespace-nowrap">
                      {formatMoney(it.unit_price_paise * it.qty)}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {/* ── Totals ─────────────────────────────────────────────────── */}
            <section className="bg-white border border-brand-ink/10 p-6 space-y-3">
              <Row label="Subtotal" value={formatMoney(order.subtotal_paise)} />
              <Row label="Shipping" value={order.shipping_paise === 0 ? 'Free' : formatMoney(order.shipping_paise)} />
              <div className="border-t border-brand-ink/10 pt-3 flex justify-between items-baseline">
                <span className="text-[11px] uppercase tracking-widest font-bold">Total</span>
                <span className="text-2xl font-bold text-brand-ink">{formatMoney(order.total_paise)}</span>
              </div>
            </section>

            {/* ── Shipping address ───────────────────────────────────────── */}
            {order.shipping && order.ship_method !== 'pickup' && (
              <section>
                <h2 className="flex items-center gap-2 text-[11px] uppercase tracking-widest font-bold text-brand-ink mb-4">
                  <MapPin size={14} className="text-brand-leaf" /> Delivering to
                </h2>
                <div className="bg-white border border-brand-ink/10 p-6">
                  <p className="font-bold text-brand-ink mb-1">{order.shipping.name}</p>
                  <p className="text-sm text-brand-muted leading-relaxed">
                    {order.shipping.line1}
                    {order.shipping.line2 && <>, {order.shipping.line2}</>}<br />
                    {order.shipping.city}, {order.shipping.state} {order.shipping.pincode}
                  </p>
                </div>
              </section>
            )}

            {/* ── Payment ────────────────────────────────────────────────── */}
            <section>
              <h2 className="flex items-center gap-2 text-[11px] uppercase tracking-widest font-bold text-brand-ink mb-4">
                <CreditCard size={14} className="text-brand-leaf" /> Payment
              </h2>
              <div className="bg-white border border-brand-ink/10 p-6">
                {order.channel !== 'W' && !payments && !paymentsFailed ? (
                  <p className="text-sm text-brand-muted">Loading…</p>
                ) : (
                  <p className="text-sm text-brand-ink">
                    {order.channel === 'W'
                      ? order.payment_method === 'cod' ? 'Cash on Delivery' : 'Online · Razorpay'
                      : payments ? invoicePaymentLabel(order, payments) : PAYMENT_DETAILS_UNAVAILABLE}
                  </p>
                )}
              </div>
            </section>

            {/* ── Request Return (delivered orders only) ───────────────── */}
            {order.status === 'delivered' && (
              <section>
                <h2 className="flex items-center gap-2 text-[11px] uppercase tracking-widest font-bold text-brand-ink mb-4">
                  <RotateCcw size={14} className="text-brand-leaf" /> Return this order
                </h2>
                <div className="bg-white border border-brand-ink/10 p-6">
                  {returnSubmitted === order.id ? (
                    <div>
                      <p className="text-sm font-bold text-green-700 mb-1">Return request submitted.</p>
                      <p className="text-xs text-brand-muted">
                        Our team will review and reach out via email within 24 hours.
                      </p>
                    </div>
                  ) : !returnFormOpen ? (
                    <div>
                      <p className="text-sm text-brand-muted mb-4">
                        {returnsLine(policy)}
                      </p>
                      <button
                        onClick={() => setReturnFormOpen(true)}
                        className="px-5 py-3 border border-brand-ink/20 text-[10px] uppercase tracking-widest font-bold hover:bg-brand-ink hover:text-brand-paper transition-all"
                      >
                        Request Return
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-[10px] uppercase tracking-widest text-brand-muted font-bold mb-2">
                          Reason
                        </label>
                        <select
                          value={returnReason}
                          onChange={(e) => setReturnReason(e.target.value)}
                          className="w-full border border-brand-ink/20 bg-transparent px-3 py-2 text-sm focus:outline-none focus:border-brand-leaf"
                        >
                          {Object.entries(RETURN_REASON_LABELS).map(([code, label]) => (
                            <option key={code} value={code}>{label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase tracking-widest text-brand-muted font-bold mb-2">
                          Note (optional)
                        </label>
                        <textarea
                          value={returnNote}
                          onChange={(e) => setReturnNote(e.target.value)}
                          rows={3}
                          placeholder="Tell us a bit more so we can help…"
                          className="w-full border border-brand-ink/20 bg-transparent px-3 py-2 text-sm focus:outline-none focus:border-brand-leaf"
                        />
                      </div>
                      {returnError?.orderId === order.id && (
                        <p className="text-xs text-red-700 bg-red-50 border border-red-200 px-3 py-2">{returnError.message}</p>
                      )}
                      <div className="flex gap-3">
                        <button
                          onClick={submitReturn}
                          disabled={returnSubmitting === order.id}
                          className="px-5 py-3 bg-brand-leaf text-white text-[10px] uppercase tracking-widest font-bold hover:bg-brand-leaf/90 transition-colors disabled:opacity-50"
                        >
                          {returnSubmitting === order.id ? 'Submitting…' : 'Submit Request'}
                        </button>
                        <button
                          onClick={() => setReturnFormOpen(false)}
                          className="px-5 py-3 border border-brand-ink/20 text-[10px] uppercase tracking-widest font-bold hover:border-brand-ink transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Same help line as /track. */}
            <p className="text-sm text-brand-muted text-center">
              Need help?{' '}
              <SupportContactLink className="inline-flex min-h-11 items-center text-brand-leaf hover:underline font-bold" />
            </p>
          </>
        )}
      </div>
    </div>
  );
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-brand-muted">{label}</span>
      <span className="font-semibold text-brand-ink">{value}</span>
    </div>
  );
}
