import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { AuthPending, useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { loadInvoiceSettings, sellerHeaderReady } from '../lib/invoiceHeader';
import { LoadFailed } from '../components/LoadFailed';
import { useResetOnChange } from '../hooks/useResetOnChange';
import { InvoicePrintButton, InvoiceTemplate, PAYMENT_DETAILS_UNAVAILABLE, SellerDetailsUnavailable } from '../components/InvoiceTemplate';
import { loadOwnInvoicePayments } from '../lib/accountInvoicePayment';
import { invoicePaymentLabel, type InvoicePayment } from '../lib/invoicePaymentLabel';
import { buyerSnapshot, currentInvoice, type Embed } from '../lib/invoices';
import type { InvoiceBreakup, InvoiceSettings } from '../lib/invoice-types';
import { INVOICE_CANCELLED_NONE, INVOICE_CANCELLED_NOTE, INVOICE_NOT_YET } from '../content/accountCopy';
import { DocumentTabTitle, documentTitle } from '../lib/documentTitle';
import { DOCUMENT_BAR_ACTIONS_CLASS, DOCUMENT_BAR_CLASS, DOCUMENT_HEADING_CLASS, DocumentScrollBox } from '../components/DocumentLayout';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HEADING_ID = 'invoice-heading';
/** The page's heading wherever the invoice itself, with its number, is not on screen. */
const PAGE_HEADING = <h1 className="sr-only">Invoice</h1>;

interface InvoiceRow {
  id:             string;
  invoice_number: string;
  issued_at:      string;
  gst_breakup:    InvoiceBreakup;
  status:         string;
  is_test:        boolean;
  buyer_name:       string | null;
  buyer_gstin:      string | null;
  buyer_state:      string | null;
  buyer_state_code: string | null;
}

interface OrderRow {
  id:             string;
  order_number:   string;
  status:         string;
  payment_method: string;
  /** W web, M manual (P47). Only a non-web order's payment line needs its payment rows. */
  channel:        string | null;
  placed_at:      string;
  customer:       { name: string; email: string; phone: string | null; gstin: string | null } | null;
  ship:           { name: string; line1: string; line2: string | null; city: string; state: string; pincode: string } | null;
  invoice:        Embed<InvoiceRow>;
}

/**
 * /account/orders/:id/invoice
 *
 * Customer's printable tax invoice. Gated by Supabase RLS — only the
 * order's owning customer can SELECT the invoice row.
 *
 * The seller block is public.customer_invoice_header() (legal name, address,
 * GSTIN, FSSAI once set). It is not read from settings. store.name is still
 * a public settings row. If the header call fails, returns null, or is
 * missing the legal name, address line 1, city, state, PIN or GSTIN, the tax
 * invoice is not rendered and Print stays hidden.
 *
 * A7a: the payment line is the admin's invoicePaymentLabel. A web order's line
 * follows from payment_method alone (prepaid or cod, Razorpay or COD rows
 * only), so it prints as before. A manual order's line needs its payment rows
 * (cash, UPI, bank transfer, credit paid or owed); payments has no customer
 * policy, so they come from /api/account/invoice-payment. If that read fails,
 * the tax invoice is not rendered and Print stays hidden.
 *
 * Browser print (File → Print → Save as PDF) gives the customer a takeaway PDF.
 *
 * The invoice is issued when the order ships (P22a-1, invoice at AWB). Before
 * that, or for an order cancelled before it shipped, there is no invoice and
 * the page says so instead of a confusing 404. A cancelled order that does
 * have an invoice keeps it, with a note above it. A cancelled invoice is never
 * shown: only the issued one (admin P25r can cancel and reissue).
 */
export const AccountInvoice = () => {
  const { id } = useParams<{ id: string }>();
  const { user, loading: authLoading } = useAuth();
  const uid = user?.id;
  const navigate = useNavigate();

  const [order, setOrder]       = useState<OrderRow | null>(null);
  const [settings, setSettings] = useState<InvoiceSettings | null>(null);
  // A7a: null until read, or when a manual order's read failed. Then no tax invoice prints.
  const [payments, setPayments] = useState<InvoicePayment[] | null>(null);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState<string | null>(null);
  // The read failed, which says nothing about whether the order is there.
  const [failed, setFailed]     = useState(false);
  const [attempt, setAttempt]   = useState(0);

  useResetOnChange(`${uid} ${id}`, () => {
    setOrder(null);
    setPayments(null);
    setError(null);
    setFailed(false);
    setLoading(true);
  });

  useEffect(() => {
    if (authLoading) return;
    if (!uid) {
      navigate(`/auth?redirect=${encodeURIComponent('/account/orders/' + id + '/invoice')}`, { replace: true });
      return;
    }
    if (!id) return;
    if (!UUID_RE.test(id)) {
      setError('Order not found.');
      setLoading(false);
      return;
    }
    // A later run (another order, another user) wins over a slower earlier one.
    let cancelled = false;

    (async () => {
      try {
        // Order + invoice (RLS gates the read to this customer's orders).
        // Seller header is a separate RPC and must not fail this read.
        const orderQuery = supabase
          .from('orders')
          .select(`
            id, order_number, status, payment_method, channel, placed_at,
            customer:customers(name, email, phone, gstin),
            ship:addresses!ship_address_id(name, line1, line2, city, state, pincode),
            invoice:invoices(id, invoice_number, issued_at, gst_breakup, status, is_test, buyer_name, buyer_gstin, buyer_state, buyer_state_code)
          `)
          .eq('id', id)
          .eq('customer_id', uid)
          .maybeSingle();

        const [orderRes, chrome] = await Promise.all([
          orderQuery,
          // A header failure must not fail the invoice. The loader already
          // returns a null seller; this catch covers an unexpected throw.
          loadInvoiceSettings().catch(() => ({ seller: null, storeName: 'COCO36' })),
        ]);

        if (cancelled) return;
        if (orderRes.error) {
          // An invoice already on screen stays.
          setFailed(true);
          setLoading(false);
          return;
        }
        if (!orderRes.data) {
          setOrder(null);
          setFailed(false);
          setError('Order not found.');
          setLoading(false);
          return;
        }

        // A7a: a manual order's payment rows, read by the account route for
        // the order id the database returned. Not for a web order, and not
        // before there is an invoice.
        const loaded = orderRes.data as unknown as OrderRow;
        const rows = !currentInvoice(loaded.invoice)
          ? null
          : loaded.channel === 'W'
            ? []
            : await loadOwnInvoicePayments(loaded.id).catch(() => null);
        if (cancelled) return;

        setOrder(orderRes.data as any);
        setSettings(chrome);
        setPayments(rows);
        setError(null);
        setFailed(false);
        setLoading(false);
      } catch {
        if (cancelled) return;
        setFailed(true);
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // The id, not the user object: a new object for the same shopper must not
    // reload a shown invoice.
  }, [authLoading, id, uid, attempt, navigate]);

  if (authLoading) return <AuthPending />;
  if (!user) return null;

  // ── Loading ────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-brand-paper">
        {PAGE_HEADING}
        <p className="text-sm text-brand-muted">Loading invoice…</p>
      </div>
    );
  }

  // ── Could not load ─────────────────────────────────────────────────────
  if (failed && !order) {
    return (
      <div className="min-h-screen pt-24 px-6 max-w-2xl mx-auto text-center">
        {PAGE_HEADING}
        <div className="mb-6">
          <LoadFailed onRetry={() => { setLoading(true); setAttempt((n) => n + 1); }} />
        </div>
        <Link to="/account" className="text-[10px] uppercase tracking-widest font-bold text-brand-leaf hover:underline">
          ← Back to Account
        </Link>
      </div>
    );
  }

  // ── Error / no access ─────────────────────────────────────────────────
  if (error || !order || !settings) {
    return (
      <div className="min-h-screen pt-24 px-6 max-w-2xl mx-auto text-center">
        {PAGE_HEADING}
        <p className="text-sm text-red-700 bg-red-50 border border-red-200 px-4 py-3 mb-6">
          {error ?? 'Could not load invoice.'}
        </p>
        <Link to="/account" className="text-[10px] uppercase tracking-widest font-bold text-brand-leaf hover:underline">
          ← Back to Account
        </Link>
      </div>
    );
  }

  const invoice = currentInvoice(order.invoice);
  // A7a: a tax invoice needs the seller header and, for a manual order, its
  // payment rows. Without them an offline or credit order would print "Paid online".
  const canPrint = sellerHeaderReady(settings.seller) && payments !== null;

  const cancelled = order.status === 'cancelled';

  // ── Invoice not issued (not shipped yet, or cancelled before it shipped) ─
  if (!invoice) {
    return (
      <div className="min-h-screen pt-24 px-6 max-w-2xl mx-auto text-center">
        <div className="bg-white border border-brand-ink/10 p-10">
          <h1 className="text-2xl font-bold text-brand-ink mb-3">
            {cancelled ? 'No invoice for this order' : 'Invoice not yet issued'}
          </h1>
          <p className="text-sm text-brand-muted leading-relaxed mb-6">
            {cancelled ? INVOICE_CANCELLED_NONE : INVOICE_NOT_YET}
          </p>
          <Link
            to={`/account/orders/${order.id}`}
            className="text-[10px] uppercase tracking-widest font-bold text-brand-leaf hover:underline"
          >
            Back to Order →
          </Link>
        </div>
      </div>
    );
  }

  // ── Invoice ready ──────────────────────────────────────────────────────
  // Null on an invoice issued before the snapshot: print the profile, as then.
  const buyer = buyerSnapshot(invoice);
  return (
    // The site header is fixed and 80px tall: the page starts below it, and the bar sticks below it.
    <div className="pt-20 print:pt-0">
      {canPrint ? <DocumentTabTitle title={documentTitle('Invoice', invoice.invoice_number)} /> : PAGE_HEADING}
      {/* Toolbar — hidden on print */}
      <div className={DOCUMENT_BAR_CLASS}>
        <Link
          to={`/account/orders/${order.id}`}
          className="flex items-center gap-2 min-h-11 shrink-0 text-sm text-brand-muted hover:text-brand-ink transition-colors"
        >
          <ArrowLeft size={14} /> Back to order
        </Link>
        <div className={DOCUMENT_BAR_ACTIONS_CLASS}>
          {canPrint ? (
            <>
              <h1 id={HEADING_ID} className={DOCUMENT_HEADING_CLASS}>
                Invoice <span className="font-mono font-bold text-brand-ink">{invoice.invoice_number}</span>
              </h1>
              <InvoicePrintButton />
            </>
          ) : null}
        </div>
      </div>

      {cancelled && (
        <p className="print:hidden max-w-4xl mx-auto mt-6 px-6 py-3 text-sm text-brand-ink bg-brand-surface border border-brand-ink/10" role="status">
          {INVOICE_CANCELLED_NOTE}
        </p>
      )}

      {canPrint ? (
        <DocumentScrollBox labelledBy={HEADING_ID}>
          <InvoiceTemplate
            invoiceNumber={invoice.invoice_number}
            invoiceDate={new Date(invoice.issued_at)}
            orderNumber={order.order_number}
            orderDate={new Date(order.placed_at)}
            isTest={invoice.is_test}
            paymentLabel={invoicePaymentLabel({ payment_method: order.payment_method }, payments ?? [])}
            customer={{
              name:  buyer?.name ?? order.customer?.name ?? '',
              email: order.customer?.email ?? '',
              phone: order.customer?.phone ?? '',
              gstin: buyer ? buyer.gstin : order.customer?.gstin ?? null,
            }}
            ship={{
              name:    order.ship?.name    ?? '',
              line1:   order.ship?.line1   ?? '',
              line2:   order.ship?.line2   ?? '',
              city:    order.ship?.city    ?? '',
              state:   order.ship?.state   ?? '',
              pincode: order.ship?.pincode ?? '',
            }}
            breakup={invoice.gst_breakup}
            settings={settings}
          />
        </DocumentScrollBox>
      ) : (
        <SellerDetailsUnavailable
          onRetry={() => window.location.reload()}
          message={sellerHeaderReady(settings.seller) ? PAYMENT_DETAILS_UNAVAILABLE : undefined}
        />
      )}
    </div>
  );
};
