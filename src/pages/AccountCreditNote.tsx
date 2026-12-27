import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { AuthPending, useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { loadInvoiceSettings, sellerHeaderReady } from '../lib/invoiceHeader';
import { creditNoteGstin, creditNoteInvoice, loadOwnCreditNote, showCreditNotes, type NoteInvoice } from '../lib/creditNotes';
import { creditNoteReconciles, type CreditNoteDoc } from '../lib/credit-note-types';
import { LoadFailed } from '../components/LoadFailed';
import { useResetOnChange } from '../hooks/useResetOnChange';
import { InvoicePrintButton, SellerDetailsUnavailable } from '../components/InvoiceTemplate';
import { CreditNoteTemplate } from '../components/CreditNoteTemplate';
import { buyerSnapshot, type Embed } from '../lib/invoices';
import type { InvoiceSettings } from '../lib/invoice-types';
import { DocumentTabTitle, documentTitle } from '../lib/documentTitle';
import { DOCUMENT_HEADING_CLASS, DocumentScrollBox } from '../components/DocumentScrollBox';

type Party = { name?: string | null; email?: string | null; phone?: string | null; gstin?: string | null };
type Addr = { gstin?: string | null; name?: string | null; line1?: string | null; line2?: string | null; city?: string | null; state?: string | null; pincode?: string | null };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HEADING_ID = 'credit-note-heading';
/** The page's heading wherever the credit note itself, with its number, is not on screen. */
const PAGE_HEADING = <h1 className="sr-only">Credit note</h1>;

/**
 * /account/orders/:id/credit-notes/:cnId — the shopper's printable GST credit
 * note (P25). Read with the shopper's own session; RLS returns only credit
 * notes on their own orders. Seller block from customer_invoice_header(), as
 * on the invoice; without it the note is not rendered.
 */
export const AccountCreditNote = () => {
  const { id, cnId } = useParams<{ id: string; cnId: string }>();
  const { user, loading: authLoading } = useAuth();
  const uid = user?.id;
  const navigate = useNavigate();
  const [doc, setDoc] = useState<CreditNoteDoc | null>(null);
  const [party, setParty] = useState<{ customer: Party; addr: Addr; ship: Addr; codes: { seller: string | null; buyer: string | null } } | null>(null);
  const [settings, setSettings] = useState<InvoiceSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useResetOnChange(`${uid} ${id} ${cnId}`, () => {
    setDoc(null);
    setParty(null);
    setFailed(false);
    setLoading(true);
  });

  useEffect(() => {
    if (authLoading) return;
    if (!uid) {
      navigate(`/auth?redirect=${encodeURIComponent(`/account/orders/${id}/credit-notes/${cnId}`)}`, { replace: true });
      return;
    }
    if (!id || !cnId) return;
    if (!UUID_RE.test(id) || !UUID_RE.test(cnId)) {
      setLoading(false);
      return;
    }
    // A later run (another note, another user, Retry) wins over a slower earlier one.
    let cancelled = false;
    (async () => {
      let noteFailed = false;
      const [note, orderRes, chrome] = await Promise.all([
        loadOwnCreditNote(supabase, id, cnId, () => { noteFailed = true; }),
        supabase
          .from('orders')
          .select(`id,
            customer:customers(name, email, phone, gstin),
            bill:addresses!bill_address_id(name, line1, line2, city, state, pincode, gstin),
            ship:addresses!ship_address_id(name, line1, line2, city, state, pincode),
            invoice:invoices(invoice_number, status, gst_breakup, buyer_name, buyer_gstin, buyer_state, buyer_state_code)`)
          .eq('id', id)
          .eq('customer_id', uid)
          .maybeSingle(),
        loadInvoiceSettings().catch(() => ({ seller: null, storeName: 'COCO36' })),
      ]);
      if (cancelled) return;
      if (noteFailed || orderRes.error) {
        // A note already on screen stays.
        setFailed(true);
        setLoading(false);
        return;
      }
      setFailed(false);
      const row = (orderRes.data ?? null) as { customer?: Party | Party[]; bill?: Addr | Addr[]; ship?: Addr | Addr[]; invoice?: Embed<NoteInvoice> } | null;
      // Business buyers only (a GSTIN on the invoice this note names); others ask support.
      const gstin = note && creditNoteGstin(row, note.invoiceNumber);
      if (!note || !showCreditNotes(gstin)) {
        setDoc(null);
        setParty(null);
        setSettings(chrome);
        setLoading(false);
        return;
      }
      const one = <T,>(v: T | T[] | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
      const bill = one(row?.bill);
      setDoc(note);
      const ship = one(row?.ship) ?? {};
      const invoice = creditNoteInvoice(row?.invoice, note.invoiceNumber);
      const breakup = invoice?.gst_breakup;
      // Buyer name and state codes as on that invoice (buyer = place of supply); seller falls back to the GSTIN prefix.
      const sellerGstin = chrome.seller?.gstin ?? '';
      const codes = {
        seller: breakup?.sellerStateCode ?? (/^[0-9]{2}/.test(sellerGstin) ? sellerGstin.slice(0, 2) : null),
        buyer:  breakup?.buyerStateCode ?? null,
      };
      const customer = one(row?.customer) ?? {};
      const name = buyerSnapshot(invoice ?? {})?.name ?? customer.name;
      setParty(row ? { customer: { ...customer, name, gstin }, addr: (bill && bill.line1 ? bill : ship), ship, codes } : null);
      setSettings(chrome);
      setLoading(false);
    })().catch(() => {
      if (cancelled) return;
      setFailed(true);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [authLoading, id, cnId, uid, attempt, navigate]);

  if (authLoading) return <AuthPending />;
  if (!user) return null;
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-brand-paper">
        {PAGE_HEADING}
        <p className="text-sm text-brand-muted">Loading credit note…</p>
      </div>
    );
  }
  if (failed && !doc) {
    return (
      <div className="min-h-screen pt-24 px-6 max-w-2xl mx-auto text-center">
        {PAGE_HEADING}
        <div className="mb-6">
          <LoadFailed onRetry={() => { setLoading(true); setAttempt((n) => n + 1); }} />
        </div>
        <Link to={`/account/orders/${id}`} className="text-sm font-bold text-brand-leaf hover:underline">
          ← Back to order
        </Link>
      </div>
    );
  }
  if (!doc || !party || !settings || !creditNoteReconciles(doc)) {
    return (
      <div className="min-h-screen pt-24 px-6 max-w-2xl mx-auto text-center">
        {PAGE_HEADING}
        <p className="text-sm text-brand-ink bg-brand-surface border border-brand-ink/10 px-4 py-3 mb-6">
          Credit note not available here. For a copy, contact support with your order number.
        </p>
        <Link to={id ? `/account/orders/${id}` : '/account'} className="text-sm font-bold text-brand-leaf hover:underline">
          ← Back to order
        </Link>
      </div>
    );
  }

  const canPrint = sellerHeaderReady(settings.seller);
  const c = party.customer;
  const a = party.addr;
  return (
    // The site header is fixed and 80px tall: the page starts below it, and the bar sticks below it.
    <div className="pt-20 print:pt-0">
      {canPrint ? <DocumentTabTitle title={documentTitle('Credit note', doc.number)} /> : PAGE_HEADING}
      <div className="print:hidden bg-brand-paper border-b border-brand-ink/10 px-6 py-3 flex items-center justify-between sticky top-20 z-10">
        <Link to={`/account/orders/${id}`} className="flex items-center gap-2 min-h-11 text-sm text-brand-muted hover:text-brand-ink transition-colors">
          <ArrowLeft size={14} /> Back to order
        </Link>
        {canPrint ? (
          <div className="flex items-center gap-3">
            <h1 id={HEADING_ID} className={DOCUMENT_HEADING_CLASS}>
              Credit note <span className="font-mono font-bold text-brand-ink">{doc.number}</span>
            </h1>
            <InvoicePrintButton />
          </div>
        ) : null}
      </div>
      {canPrint && settings.seller ? (
        <DocumentScrollBox labelledBy={HEADING_ID}>
          <CreditNoteTemplate
            doc={doc}
            seller={settings.seller}
            customer={{
              name: c.name ?? a.name ?? '', email: c.email ?? '', phone: c.phone ?? '', gstin: c.gstin ?? null,
              line1: a.line1 ?? '', line2: a.line2 ?? '', city: a.city ?? '', state: a.state ?? '', pincode: a.pincode ?? '',
            }}
            ship={{
              name: party.ship.name ?? '', line1: party.ship.line1 ?? '', line2: party.ship.line2 ?? '',
              city: party.ship.city ?? '', state: party.ship.state ?? '', pincode: party.ship.pincode ?? '',
            }}
            codes={party.codes}
          />
        </DocumentScrollBox>
      ) : (
        <SellerDetailsUnavailable onRetry={() => window.location.reload()} />
      )}
    </div>
  );
};
