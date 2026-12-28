import { useEffect, useRef, useState } from 'react';
import type * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Package, MapPin, User, LogOut, ChevronRight, Plus, Star, Pencil, Trash2 } from 'lucide-react';
import { FileText } from 'lucide-react';
import { AuthPending, useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { formatMoney } from '../lib/currency';
import { formatIndiaDate } from '../lib/indiaDate';
import { currentInvoice } from '../lib/invoices';
import { customerStatusLabel } from '../lib/orderHeadline';
import { getOrderStatusMeta } from '../lib/order-status';
import { keepShownReason, loadOwnSettlementLines } from '../lib/accountSettlement';
import type { SettlementCopy } from '../lib/refundCopy';
import { LoadFailed } from '../components/LoadFailed';
import { OrderStatusNotes } from '../components/OrderStatusNotes';
import { REFUND_STATUS_FAILED } from '../content/accountCopy';
import { useResetOnChange } from '../hooks/useResetOnChange';
import { PHONE_INVALID_MESSAGE } from '../lib/phone';
import { customerNameError, updateOwnProfile } from '../lib/profile';
import {
  listAddresses, addAddress, replaceAddress, softDeleteAddress, setDefaultAddress, withSavedAddress,
  ADDRESS_DEFAULT_FAILED_MESSAGE, ADDRESS_REMOVE_FAILED_MESSAGE, ADDRESS_SAVE_FAILED_MESSAGE,
  type BookAddress, type AddressInput,
} from '../lib/addresses';
import { AddressForm } from '../components/AddressForm';
import { AddressSaveAlert } from '../components/AddressSaveAlert';

interface OrderRow {
  id:           string;
  order_number: string;
  status:       string;
  total_paise:  number;
  placed_at:    string;
  payment_method: string;
  cancel_reason: string | null;
  item_count?:  number;
  /** An issued invoice row (RLS: own orders only). The icon shows only then. */
  has_invoice:  boolean;
}

/**
 * /account — customer landing page.
 *
 * Three stacked sections:
 *   1. Profile  (name, email, phone)
 *   2. Orders   (recent 5, with link to /account/orders for full history)
 *   3. Addresses (saved addresses, default flagged)
 *
 * Gated on auth — if not signed in, redirect to /auth.
 */
export const Account = () => {
  const { user, profile, signOut, signingOut, refreshProfile, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const uid = user?.id;
  /** Who is on the page now: a save that answers after another shopper took over must not touch it. */
  const uidNow = useRef(uid);
  uidNow.current = uid;
  /** Null until read, and after a read that failed. */
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  const [settlement, setSettlement] = useState<Record<string, SettlementCopy>>({});
  const [addresses, setAddresses] = useState<BookAddress[]>([]);
  const [loading, setLoading] = useState(true);
  const [ordersAttempt, setOrdersAttempt] = useState(0);
  /** Until 'ready', `addresses` is not the whole book. */
  const [book, setBook] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [bookAttempt, setBookAttempt] = useState(0);

  // Address-book edit state
  const [adding, setAdding]   = useState(false);
  const [editing, setEditing] = useState<BookAddress | null>(null);
  const [busy, setBusy]       = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);
  /** What did not work on one card of the list. */
  const [cardError, setCardError] = useState<{ id: string; message: string } | null>(null);

  // Profile edit state (name + phone; email stays read-only)
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileName, setProfileName]       = useState('');
  const [profilePhone, setProfilePhone]     = useState('');
  const [profileError, setProfileError]     = useState<string | null>(null);
  const [profileBusy, setProfileBusy]       = useState(false);

  const startProfileEdit = () => {
    setProfileName(profile?.name ?? '');
    setProfilePhone(profile?.phone ?? '');
    setProfileError(null);
    setEditingProfile(true);
  };

  const cancelProfileEdit = () => {
    setEditingProfile(false);
    setProfileError(null);
    setProfileBusy(false);
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const nameErr = customerNameError(profileName);
    if (nameErr) { setProfileError(nameErr); return; }
    if (!profilePhone.trim()) { setProfileError(PHONE_INVALID_MESSAGE); return; }
    setProfileBusy(true);
    setProfileError(null);
    const result = await updateOwnProfile({ name: profileName, phone: profilePhone });
    if (uidNow.current !== uid) return;
    if ('error' in result) {
      setProfileError(result.error);
      setProfileBusy(false);
      return;
    }
    await refreshProfile();
    if (uidNow.current !== uid) return;
    setProfileBusy(false);
    setEditingProfile(false);
  };

  useResetOnChange(String(uid), () => {
    setOrders(null);
    setSettlement({});
    setLoading(true);
    setAddresses([]);
    setBook('loading');
    setAdding(false);
    setEditing(null);
    setBusy(false);
    setAddressError(null);
    setCardError(null);
    cancelProfileEdit();
  });

  const retryOrders = () => {
    setLoading(true);
    setOrdersAttempt((n) => n + 1);
  };
  /** Read the address book again. The list on screen stays until the answer. */
  const refreshAddresses = () => setBookAttempt((n) => n + 1);

  useEffect(() => {
    if (authLoading) return;
    if (!uid) {
      navigate('/auth?redirect=/account', { replace: true });
      return;
    }
    // A later run (another user, Retry) wins over a slower earlier one.
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('orders')
        .select('id, order_number, status, total_paise, placed_at, payment_method, cancel_reason, order_items(id), invoice:invoices(id, status)')
        .eq('customer_id', uid)
        .order('placed_at', { ascending: false })
        .limit(50);

      if (cancelled) return;
      // After a failed read, orders already on screen stay.
      if (!error) {
        const rows = (data ?? []).map((o: any) => ({
          id:             o.id,
          order_number:   o.order_number,
          status:         o.status,
          total_paise:    o.total_paise,
          placed_at:      o.placed_at,
          payment_method: o.payment_method,
          cancel_reason:  typeof o.cancel_reason === 'string' ? o.cancel_reason : null,
          item_count:     o.order_items?.length ?? 0,
          has_invoice:    currentInvoice(o.invoice) !== null,
        }));
        setOrders(rows);
        const lines = await loadOwnSettlementLines(supabase, rows
          .filter((o) => o.status === 'cancelled')
          .map((o) => ({ id: o.id, cancelReason: o.cancel_reason, totalPaise: o.total_paise })));
        if (cancelled) return;
        setSettlement((shown) => Object.fromEntries(
          Object.entries(lines).map(([id, line]) => [id, keepShownReason(line, shown[id])]),
        ));
      }
      setLoading(false);
    })().catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [authLoading, uid, ordersAttempt, navigate]);

  // Saved address book: only this customer's live rows.
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    listAddresses(uid).then(
      (rows) => { if (!cancelled) { setAddresses(rows); setBook('ready'); } },
      () => { if (!cancelled) setBook((b) => (b === 'ready' ? b : 'failed')); },
    );
    return () => { cancelled = true; };
  }, [uid, bookAttempt]);

  async function handleSignOut() {
    if (signingOut) return;
    await signOut();
    navigate('/');
  }

  // ── Address-book actions ───────────────────────────────────────────────────
  const handleAdd = async (input: AddressInput) => {
    if (!user) return;
    setBusy(true);
    setAddressError(null);
    try {
      const created = await addAddress(user.id, input);
      if (uidNow.current !== uid) return;
      if (!created) {
        setAddressError(ADDRESS_SAVE_FAILED_MESSAGE);
        return;
      }
      // Saved: on screen now, whatever the next read of the list does.
      setAddresses((shown) => withSavedAddress(shown, created));
      refreshAddresses();
      setAdding(false);
    } catch {
      if (uidNow.current === uid) setAddressError(ADDRESS_SAVE_FAILED_MESSAGE);
    } finally {
      if (uidNow.current === uid) setBusy(false);
    }
  };

  const handleEdit = async (input: AddressInput) => {
    if (!user || !editing) return;
    setBusy(true);
    setAddressError(null);
    try {
      // Edit = replace (new row + soft-delete old) so issued orders keep their address.
      const { created, oldRemoved } = await replaceAddress(user.id, editing.id, { ...input, is_default: input.is_default ?? editing.is_default });
      if (uidNow.current !== uid) return;
      if (!created) {
        setAddressError(ADDRESS_SAVE_FAILED_MESSAGE);
        return;
      }
      setAddresses((shown) => withSavedAddress(shown, created, oldRemoved ? editing.id : undefined));
      if (!oldRemoved) setCardError({ id: editing.id, message: ADDRESS_REMOVE_FAILED_MESSAGE });
      refreshAddresses();
      setEditing(null);
    } catch {
      if (uidNow.current === uid) setAddressError(ADDRESS_SAVE_FAILED_MESSAGE);
    } finally {
      if (uidNow.current === uid) setBusy(false);
    }
  };

  const handleDelete = async (a: BookAddress) => {
    if (!user) return;
    if (!window.confirm('Remove this address from your book?')) return;
    setCardError(null);
    const deleted = await softDeleteAddress(user.id, a.id);
    if (uidNow.current !== uid) return;
    // As with a save: on screen now, whatever the next read of the list does.
    if (deleted) setAddresses((shown) => shown.filter((b) => b.id !== a.id));
    else setCardError({ id: a.id, message: ADDRESS_REMOVE_FAILED_MESSAGE });
    refreshAddresses();
  };

  const handleSetDefault = async (a: BookAddress) => {
    if (!user) return;
    setCardError(null);
    const changed = await setDefaultAddress(user.id, a.id);
    if (uidNow.current !== uid) return;
    if (changed) setAddresses((shown) => withSavedAddress(shown, { ...a, is_default: true }));
    else setCardError({ id: a.id, message: ADDRESS_DEFAULT_FAILED_MESSAGE });
    refreshAddresses();
  };

  if (authLoading) return <AuthPending />;
  // Signed out: the move to /auth waits for that page's file. The waiting
  // screen stays until then, so the footer does not come up and go back (SA-11).
  if (!user) return <AuthPending />;

  /** A default that could not be unset: "Set default" stays, so it can be tried again. */
  const twoDefaults = addresses.filter((a) => a.is_default).length > 1;
  const refundsUnknown = Object.values<SettlementCopy>(settlement).some((s) => s.refundsUnknown);

  return (
    <div className="bg-brand-paper min-h-screen pt-20 md:pt-24">
      <div className="max-w-5xl mx-auto px-6 md:px-10 lg:px-16 py-12 space-y-12">

        {/* ── Header ───────────────────────────────────────────────────── */}
        <header className="border-b border-brand-ink/10 pb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-[10px] uppercase tracking-[0.3em] text-brand-leaf font-bold mb-2">
              Your Account
            </p>
            <h1 className="text-4xl md:text-5xl">
              Hi, {(profile?.name ?? user.email?.split('@')[0] ?? 'there').split(' ')[0]}.
            </h1>
          </div>
          <button type="button" onClick={handleSignOut} disabled={signingOut} className="btn-ghost !px-5 !py-2.5 text-sm w-fit disabled:opacity-50">
            <LogOut size={14} /> Sign out
          </button>
        </header>

        {/* ── Profile card ─────────────────────────────────────────────── */}
        <section>
          <SectionHeader
            icon={<User size={14} />}
            title="Profile"
            action={!editingProfile ? (
              <button
                type="button"
                onClick={startProfileEdit}
                className="inline-flex items-center gap-2 text-[11px] uppercase tracking-widest font-bold text-brand-leaf hover:underline"
              >
                <Pencil size={14} /> Edit
              </button>
            ) : undefined}
          />
          <div className="bg-white border border-brand-line rounded-xl overflow-hidden p-6">
            {editingProfile ? (
              <form onSubmit={saveProfile} className="grid grid-cols-1 gap-6">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                  <ProfileField
                    label="Name"
                    value={profileName}
                    onChange={setProfileName}
                    autoComplete="name"
                    required
                  />
                  <Detail label="Email" value={profile?.email ?? user.email ?? '—'} />
                  <ProfileField
                    label="Phone"
                    type="tel"
                    value={profilePhone}
                    onChange={setProfilePhone}
                    autoComplete="tel"
                    placeholder="+91 …"
                    required
                  />
                </div>
                {profileError && (
                  <p className="text-sm text-red-700" role="alert">{profileError}</p>
                )}
                <div className="flex flex-col sm:flex-row gap-3">
                  <button type="submit" disabled={profileBusy} className="btn-primary !px-6 !py-3 disabled:opacity-50 w-full sm:w-auto">
                    {profileBusy ? 'Saving…' : 'Save changes'}
                  </button>
                  <button type="button" onClick={cancelProfileEdit} disabled={profileBusy} className="btn-ghost !px-6 !py-3 w-full sm:w-auto">
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                <Detail label="Name"  value={profile?.name  ?? '—'} />
                <Detail label="Email" value={profile?.email ?? user.email ?? '—'} />
                <Detail label="Phone" value={profile?.phone ?? '—'} />
              </div>
            )}
          </div>
        </section>

        {/* ── Orders ───────────────────────────────────────────────────── */}
        <section>
          <SectionHeader icon={<Package size={14} />} title="Orders" subtitle={orders ? `${orders.length} order${orders.length === 1 ? '' : 's'}` : undefined} />
          <div className="bg-white border border-brand-line rounded-xl overflow-hidden">
            {refundsUnknown && (
              <div className="p-4 border-b border-brand-line">
                {loading
                  ? <p className="text-sm text-brand-muted">Loading…</p>
                  : <LoadFailed message={REFUND_STATUS_FAILED} onRetry={retryOrders} />}
              </div>
            )}
            {!orders ? (
              loading
                ? <div className="p-10 text-center text-sm text-brand-muted">Loading orders…</div>
                : <div className="p-6"><LoadFailed onRetry={retryOrders} /></div>
            ) : orders.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm text-brand-muted mb-4">You haven't placed an order yet.</p>
                <Link to="/shop" className="text-[10px] uppercase tracking-widest font-bold text-brand-leaf hover:underline">
                  Browse the Shop →
                </Link>
              </div>
            ) : (
              <ul className="divide-y divide-brand-ink/5">
                {orders.map((o) => (
                  // Two links side by side, never one inside the other. The card
                  // clips an outside focus ring, so both draw theirs inside.
                  <li key={o.id} className="flex items-stretch">
                    <Link
                      to={`/account/orders/${o.id}`}
                      className={`group flex min-w-0 flex-1 items-center gap-3 sm:gap-6 py-4 pl-6 hover:bg-brand-surface/50 transition-colors focus-visible:!-outline-offset-2 ${
                        o.has_invoice ? 'pr-3' : 'pr-6 sm:pr-14' /* sm: keeps the totals in line with rows that have an invoice */
                      }`}
                    >
                      {/* Phone: number, date, then status and total, stacked. From 640px: one line. */}
                      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                        <div className="min-w-0">
                          <p className="font-mono text-sm font-bold text-brand-ink whitespace-nowrap">{o.order_number}</p>
                          <p className="text-xs text-brand-muted">
                            {formatIndiaDate(o.placed_at, 'short')} · {o.item_count} item{o.item_count === 1 ? '' : 's'}
                          </p>
                          <OrderStatusNotes
                            reason={settlement[o.id]?.reason ?? null}
                            refunds={settlement[o.id]?.refunds ?? []}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:shrink-0 sm:flex-nowrap sm:gap-6">
                          <StatusBadge status={o.status} label={customerStatusLabel(o.status, o.payment_method)} />
                          <span className="font-bold text-brand-ink">{formatMoney(o.total_paise)}</span>
                        </div>
                      </div>
                      <ChevronRight size={16} className="shrink-0 text-brand-muted group-hover:text-brand-leaf transition-colors" />
                    </Link>
                    {/* Invoice icon: only when an invoice was issued (at ship), including returned or cancelled orders */}
                    {o.has_invoice ? (
                      <Link
                        to={`/account/orders/${o.id}/invoice`}
                        onClick={(e) => e.stopPropagation()}
                        className="flex min-h-11 min-w-11 shrink-0 items-center justify-center border-l border-brand-ink/5 text-brand-muted hover:bg-brand-surface/50 hover:text-brand-leaf transition-colors focus-visible:!-outline-offset-2"
                        aria-label={`View invoice for order ${o.order_number}`}
                        data-sentry-element="order-invoice-link" /* the name Sentry uses for this link */
                        title="View invoice"
                      >
                        <FileText size={16} />
                      </Link>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* ── Address book ──────────────────────────────────────────────── */}
        <section>
          <SectionHeader
            icon={<MapPin size={14} />}
            title="Saved Addresses"
            subtitle={addresses.length ? `${addresses.length} saved` : undefined}
          />
          <div className="bg-white border border-brand-line rounded-xl overflow-hidden p-6 space-y-5">
            <AddressSaveAlert message={addressError} />
            {adding ? (
              <div className="border border-brand-line rounded-xl p-5 bg-brand-paper/40">
                <h3 className="text-sm font-bold mb-4">New address</h3>
                <AddressForm
                  defaultName={profile?.name ?? ''}
                  busy={busy}
                  submitLabel="Save address"
                  onSubmit={handleAdd}
                  onCancel={() => { setAdding(false); setAddressError(null); }}
                />
              </div>
            ) : editing ? (
              <div className="border border-brand-line rounded-xl p-5 bg-brand-paper/40">
                <h3 className="text-sm font-bold mb-4">Edit address</h3>
                <AddressForm
                  initial={editing}
                  defaultName={profile?.name ?? ''}
                  busy={busy}
                  submitLabel="Save changes"
                  onSubmit={handleEdit}
                  onCancel={() => { setEditing(null); setAddressError(null); }}
                />
              </div>
            ) : (
              <>
                {book === 'failed' && <LoadFailed onRetry={() => { setBook('loading'); refreshAddresses(); }} />}
                {book === 'loading' && <p className="text-sm text-brand-muted">Loading…</p>}
                {addresses.length === 0 ? book === 'ready' && (
                  <p className="text-sm text-brand-muted">
                    No saved addresses yet. Add one to speed up checkout.
                  </p>
                ) : (
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {addresses.map((a) => (
                      <li key={a.id} className="border border-brand-line rounded-xl p-4 flex flex-col gap-3">
                        <div>
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            {a.label && <span className="text-[11px] font-bold text-brand-ink">{a.label}</span>}
                            {a.is_default && (
                              <span className="text-[9px] uppercase tracking-widest font-bold text-brand-leaf bg-brand-leaf/10 px-1.5 py-0.5 rounded">Default</span>
                            )}
                            {a.gstin && (
                              <span className="text-[9px] uppercase tracking-widest font-bold text-brand-muted bg-brand-band px-1.5 py-0.5 rounded">GST</span>
                            )}
                          </div>
                          <p className="text-sm text-brand-ink leading-snug">{a.line1}{a.line2 ? `, ${a.line2}` : ''}</p>
                          <p className="text-xs text-brand-muted mt-0.5">{a.city}, {a.state} {a.pincode}</p>
                          {a.gstin && <p className="text-[11px] text-brand-muted mt-1 font-mono">GSTIN: {a.gstin}</p>}
                        </div>
                        {/* 44px tall each. Delete sits at the far end, away from Edit. */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm mt-auto pt-1 -mb-2 border-t border-brand-line/60">
                          {(!a.is_default || twoDefaults) && (
                            <button onClick={() => handleSetDefault(a)} className="inline-flex min-h-11 items-center gap-1.5 text-brand-muted hover:text-brand-leaf transition-colors">
                              <Star size={14} /> Set default
                            </button>
                          )}
                          <button onClick={() => { setEditing(a); setCardError(null); }} className="inline-flex min-h-11 min-w-11 items-center gap-1.5 text-brand-muted hover:text-brand-ink transition-colors">
                            <Pencil size={14} /> Edit
                          </button>
                          <button onClick={() => handleDelete(a)} className="ml-auto inline-flex min-h-11 min-w-11 items-center justify-end gap-1.5 text-brand-muted hover:text-red-600 transition-colors">
                            <Trash2 size={14} /> Delete
                          </button>
                        </div>
                        <AddressSaveAlert message={cardError?.id === a.id ? cardError.message : null} />
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  onClick={() => { setEditing(null); setAdding(true); setAddressError(null); setCardError(null); }}
                  className="inline-flex items-center gap-2 text-[11px] uppercase tracking-widest font-bold text-brand-leaf hover:underline"
                >
                  <Plus size={14} /> Add address
                </button>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

// ── Helpers ──────────────────────────────────────────────────────────────────
function SectionHeader({ icon, title, subtitle, action }: { icon: React.ReactNode; title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3 mb-4">
      <h2 className="flex items-center gap-2 text-[11px] uppercase tracking-widest font-bold text-brand-ink">
        <span className="text-brand-leaf">{icon}</span> {title}
      </h2>
      <div className="flex items-center gap-3 shrink-0">
        {subtitle && <span className="text-[10px] uppercase tracking-widest text-brand-muted font-bold">{subtitle}</span>}
        {action}
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-widest text-brand-muted font-bold mb-1">{label}</p>
      <p className="text-sm text-brand-ink break-words">{value}</p>
    </div>
  );
}

function ProfileField({
  label, value, onChange, type = 'text', required, placeholder, autoComplete,
}: {
  label: string; value: string; onChange: (v: string) => void;
  type?: string; required?: boolean; placeholder?: string; autoComplete?: string;
}) {
  return (
    <div className="space-y-1 min-w-0">
      <label className="text-[10px] uppercase tracking-widest text-brand-muted font-bold block">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className="w-full bg-transparent border-b border-brand-line py-2.5 focus:outline-none focus:border-brand-leaf text-base placeholder:text-brand-muted/50"
      />
    </div>
  );
}

function StatusBadge({ status, label }: { status: string; label?: string | null }) {
  const s = getOrderStatusMeta(status);
  return (
    <span className={`text-[10px] uppercase tracking-widest font-bold px-2.5 py-1 ${s.bg} ${s.fg}`}>
      {label ?? s.label}
    </span>
  );
}
