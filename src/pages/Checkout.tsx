import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Lock, Truck, Check, ArrowLeft, IndianRupee, Wallet, MapPin } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { AuthPending, useAuth } from '../context/AuthContext';
import { formatMoney } from '../lib/currency';
import { API_URL, RAZORPAY_KEY_ID, supabase } from '../lib/supabase';
import { authHeader } from '../lib/apiAuth';
import { newIdempotencyKey } from '../lib/checkout';
import { refreshStoreConfig, useStoreConfig, ORDERING_CLOSED_MESSAGE } from '../lib/storeConfig';
import { reportIssuesLabel } from '../content/policyLabels';
import { sellableQty, soldOutItems } from '../lib/stock';
import { trackBeginCheckout, trackPurchase } from '../lib/analytics';
import { listAddresses, addAddress, replaceAddress, withSavedAddress, ADDRESS_REMOVE_FAILED_MESSAGE, ADDRESS_SAVE_FAILED_MESSAGE, type BookAddress, type AddressInput } from '../lib/addresses';
import { AddressForm } from '../components/AddressForm';
import { imageUrl } from '../lib/img';
import { FormField } from '../components/FormField';
import { AddressSaveAlert } from '../components/AddressSaveAlert';
import { LoadFailed } from '../components/LoadFailed';
import { useResetOnChange } from '../hooks/useResetOnChange';
import { DeliveryAnswer } from '../components/CheckDelivery';
import { checkDelivery, pinProblem, rememberPincode, type DeliveryCheck } from '../lib/delivery';
import { fetchCodEnabled, refuseCodOrder, showCodPayment } from '../lib/codGate';
import { loadRazorpay } from '../lib/razorpayScript';
import { reportCheckoutProblem } from '../lib/sentry';
import {
  CASH_ORDER_FAILED_MESSAGE, CASH_ORDER_NOT_SENT_MESSAGE, CASH_ORDER_UNANSWERED_MESSAGE, keepsOrderKey, leavesOrderUnknown,
  PAYMENT_PAGE_FAILED_MESSAGE, PAYMENT_START_FAILED_MESSAGE, shopperError, SIGN_IN_AGAIN_MESSAGE,
} from '../lib/shopperErrors';
import { ANSWER_LIMIT_MS, fetchJson, READ_LIMIT_MS, withTimeLimit } from '../lib/timeLimit';
import { shippingInTotal, summarizeCart } from '../lib/cartSummary';
import { readLiveVariants } from '../lib/livePrices';
import { agreePrices, applyChanges, applyLivePrices, refusedChanges, stockChanges, takePaid, type LineChange } from '../lib/cartCheck';
import { ACCOUNT_CHANGED, lastCheckoutClear, payPrepaid, readCheckoutStatus, readClockOffset, startCheckout, wakingSleep, type CheckoutLine, type PayDeps, type PayEvent } from '../lib/prepaidCheckout';
import {
  attemptForCart, attemptLines, attemptSignature, classifyPaymentFailure, confirmingTimeoutMs, findPlacedOrder, isCheckoutExpired, isUnanswered,
  lockHeldAfter, outcomeOnDismiss, PAYMENT_WINDOW_CLOSED_MESSAGE, CHECKOUT_EXPIRED_MESSAGE, ORDER_CHANGED_MESSAGE, PAYMENT_WINDOW_ENDED_MESSAGE, checkoutPaymentError,
  paymentWindowSeconds, placedOrderMethod, pollUntilPaymentConfirmed, razorpayDisplayConfig,
  readOwnOrderCheckout, tryBeginSubmit, withCreatedOrder, type CheckoutAttempt, type PaymentConfirmPhase, type RazorpayFailure,
} from '../lib/checkout';
import { mobileDigits, mobileFieldEdit, normaliseIndianMobile, PHONE_INVALID_MESSAGE, PHONE_REQUIRED_MESSAGE } from '../lib/phone';
import { customerNameError } from '../lib/profile';
import { PriceChangeNotice, RemovedLinesNotice } from '../components/CartSummary';
import { CartChangeDialog, TotalChangedDialog } from '../components/ConfirmDialog';
import { PaymentResult } from '../components/PaymentResult';
import {
  browserStores, clearCheckoutAttempt, clearCheckoutDraft, EMPTY_CHECKOUT_DRAFT, readCheckoutAttempt, readCheckoutDraft, writeCheckoutAttempt, writeCheckoutDraft, type CheckoutDraft,
} from '../lib/userStorage';
import { useCheckoutResume } from './useCheckoutResume';
import { usePrepaidCheckout } from './usePrepaidCheckout';
import { AddNewCard, AddressPickCard, LoadingCards, PaymentOption } from './checkoutFields';
import { refusalTarget } from './checkoutFocus';


declare global {
  interface Window {
    Razorpay: any;
  }
}

type PaymentMethod = 'prepaid' | 'cod';
/** The part of the page a refusal is about. */
type CheckoutPart = 'name' | 'phone' | 'cart' | 'shipping' | 'delivery' | 'billing';
/** The parts whose message shows at the part itself. Any other refusal shows above Pay. */
const FORM_PARTS: readonly (CheckoutPart | undefined)[] = ['name', 'phone', 'shipping', 'billing'];
const NO_SHIPPING_MESSAGE = 'Choose a shipping address, or fill in a new one and save it.';
const NO_BILLING_MESSAGE = 'Choose a billing address, or tick "Same as shipping address".';
const SHIPPING_UNSAVED_MESSAGE = 'Save the address you typed, or cancel it to use the one you chose.';
const BILLING_UNSAVED_MESSAGE = 'Save the billing address you typed, or cancel it to use the one you chose.';
/** Room for the delivery answer: two lines on a phone, one from 640px. */
const DELIVERY_ROOM = 'min-h-12 sm:min-h-7';

/** The cash re-check goes on with the settings it has after this long. */
const SETTINGS_LIMIT_MS = 8_000;

export const Checkout = () => {
  const { items, clear, changeItems, subtotal, stock, maxQty, setMaxQty, refreshStock, removedLines, dismissRemovedLines } = useCart();
  const { user, profile, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const cfg = useStoreConfig();

  // Fresh stock on arrival: the cart caps lines and flags sold-out packs.
  useEffect(() => { refreshStock(); }, [refreshStock]);
  /** Changes on every navigation, also from /checkout to /checkout (the cart drawer's button). */
  const visit = useLocation().key;
  // Fresh settings too, each visit: fees, COD, the per-item limit, ordering on
  // or off. The page keeps the values it has until they arrive.
  useEffect(() => { void refreshStoreConfig(); }, [visit]);

  // One begin_checkout per visit. Cleared timeout skips the strict-mode
  // double mount. Sold-out lines are omitted; value is the sellable subtotal.
  const beganCheckout = useRef(false);
  useEffect(() => {
    if (beganCheckout.current || !user || items.length === 0) return undefined;
    const lines = items.flatMap((it) => {
      const quantity = sellableQty(it, stock);
      if (!it.sku || quantity <= 0) return [];
      return [{
        sku: it.sku,
        name: it.name,
        variant: it.sizeLabel,
        unitPricePaise: it.unitPriceInPaise,
        quantity,
      }];
    });
    const t = setTimeout(() => {
      beganCheckout.current = true;
      trackBeginCheckout(lines, subtotal);
    }, 0);
    return () => clearTimeout(t);
  }, [user, items, stock, subtotal]);
  const soldOut = soldOutItems(items, stock);

  // ordering.enabled: closed per the store config (before the form), or the
  // server refused with code ordering_closed (switch flipped since load).
  const [serverClosed, setServerClosed] = useState(false);
  const orderingClosed = cfg.orderingOpen === false || serverClosed;

  // Detect legacy items (static-catalogue sizeIds aren't valid variant UUIDs).
  // We DO NOT auto-remove them — earlier we did and it caused phantom
  // "Your cart is empty" pages when items were added during the brief warm-
  // start before Supabase products loaded. Now we just count them and show
  // a banner so the user knows to re-add from the shop.
  const legacyItemCount = items.filter((it) => !isUuid(it.sizeId)).length;

  const [step, setStep] = useState<'details' | 'confirmed'>('details');
  const [confirmedOrder, setConfirmedOrder] = useState<{
    orderId?: string;
    orderNumber: string;
    total_paise: number;
    phase: PaymentConfirmPhase;
    confirmStartedAt?: number;
    cancelReason?: string | null;
  } | null>(null);
  // To checkout again from the confirmed screen (the cart drawer's button): the
  // form, for what a found order left in the cart.
  useEffect(() => {
    if (confirmedOrder?.phase !== 'confirmed') return;
    setConfirmedOrder(null);
    setStep('details');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new visit
  }, [visit]);
  const [submitting, setSubmitting] = useState(false);
  /** `about`: what the refused part held at that moment. `unsaved`: refused for an address typed there and not saved. */
  const [problem, setProblem] = useState<{ message: string; part?: CheckoutPart; about?: unknown; unsaved?: boolean } | null>(null);
  /** Refusals about a part of the form so far. Each one moves focus to that part, also a second for the same mistake. */
  const [refusals, setRefusals] = useState(0);
  /** What a part of the form holds now: the typed name or phone, the chosen address. */
  const held = (part?: CheckoutPart) => (
    part === 'name' ? form.name
      : part === 'phone' ? form.phone
        : part === 'shipping' ? selectedShipId
          : part === 'billing' ? billSameAsShip || selectedBillId
            : undefined
  );
  const setError = (message: string | null, part?: CheckoutPart, unsaved = false) => {
    setProblem(message ? { message, part, about: held(part), unsaved } : null);
    if (message && FORM_PARTS.includes(part)) setRefusals((n) => n + 1);
  };
  /**
   * A part's message shows only while the part holds what was refused. So it goes when its cause does: typing in
   * the field, choosing or saving an address, and also an address list or a profile that comes after the tap.
   */
  const partError = (part: CheckoutPart) => (problem?.part === part && Object.is(problem.about, held(part)) ? problem.message : null);
  const payError = problem && !FORM_PARTS.includes(problem.part) ? problem.message : null;
  const contactArea = useRef<HTMLElement>(null);
  const shippingArea = useRef<HTMLDivElement>(null);
  const shippingHeading = useRef<HTMLHeadingElement>(null);
  const billingArea = useRef<HTMLDivElement>(null);
  const billingSame = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!refusals) return;
    const target = refusalTarget(problem?.part, {
      contact: contactArea.current, shipping: shippingArea.current, shippingHeading: shippingHeading.current,
      billing: problem?.unsaved ? billingArea.current : null, billingSame: billingSame.current,
    });
    if (!target) return;
    target.focus({ preventScroll: true });
    // The middle of the screen: never under the fixed header.
    target.scrollIntoView({ block: 'center' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per refusal, not when its message goes
  }, [refusals]);
  /** What the pay button says after a payment that didn't complete. */
  const [retryLabel, setRetryLabel] = useState<'Pay again' | 'Try again'>();
  /** Lines the shopper must agree to change before they can pay. */
  const [cartChanges, setCartChanges] = useState<LineChange[] | null>(null);
  /** The server's total differs from the one on the page: waiting for a yes or no. */
  const [totalAsk, setTotalAsk] = useState<{ total: number; answer: (yes: boolean) => void } | null>(null);
  const agreedTotal = useRef<number | null>(null);
  // One idempotency key per checkout attempt: a double-click or a retry after
  // a network error returns the same order instead of a second one. The key
  // is also stored for this shopper, so a reload or a UPI app switch reuses
  // it. placedAt is when this attempt's order was first placed (R08).
  const attempt = useRef<CheckoutAttempt>({ key: newIdempotencyKey(), signature: '' });
  const submitLock = useRef(false);

  // After Razorpay authorises a payment, wait until this customer's order
  // is confirmed (webhook) before saying so. RLS orders_read is own rows.
  // A cancelled order — payment captured after the hold expired — resolves
  // on that read to the refund message. If the signed-in user isn't
  // available yet, still leave "Confirming…" after 60 seconds.
  const watchId = confirmedOrder?.phase === 'confirming' ? confirmedOrder.orderId ?? null : null;
  const confirmStartedAt = confirmedOrder?.phase === 'confirming' ? confirmedOrder.confirmStartedAt ?? null : null;
  const customerId = user?.id ?? null;
  useEffect(() => {
    if (!watchId || confirmStartedAt == null) return undefined;
    let cancelled = false;
    const seenReason = { current: null as string | null };
    const apply = (result: 'confirmed' | 'pending' | 'cancelled' | 'stopped') => {
      if (cancelled || result === 'stopped') return;
      const phase = result === 'confirmed' ? 'confirmed' : result === 'cancelled' ? 'cancelled' : 'checking';
      setConfirmedOrder((prev) => (
        prev && prev.orderId === watchId && prev.phase === 'confirming'
          ? { ...prev, phase, ...(result === 'cancelled' ? { cancelReason: seenReason.current } : {}) }
          : prev
      ));
    };
    const remaining = confirmingTimeoutMs(confirmStartedAt);
    if (!customerId) {
      const timer = setTimeout(() => apply('pending'), remaining);
      return () => { cancelled = true; clearTimeout(timer); };
    }
    void pollUntilPaymentConfirmed(
      () => readOwnOrderCheckout(supabase, watchId, customerId).then((row) => {
        seenReason.current = row?.cancelReason ?? null;
        return row?.status ?? null;
      }),
      { shouldStop: () => cancelled, timeoutMs: remaining },
    ).then(apply);
    return () => { cancelled = true; };
  }, [watchId, customerId, confirmStartedAt]);

  // ── Address book ──────────────────────────────────────────────────────────
  const [addresses, setAddresses]       = useState<BookAddress[]>([]);
  // How the last read of the book went. An empty list means "no addresses" only when 'ready'.
  const [book, setBook]                 = useState<'loading' | 'failed' | 'ready'>('loading');
  const [bookAttempt, setBookAttempt]   = useState(0);
  const noAddresses = book === 'ready' && addresses.length === 0;
  const [selectedShipId, setShipId]     = useState<string | null>(null);
  const [selectedBillId, setBillId]     = useState<string | null>(null);
  const [billSameAsShip, setBillSame]   = useState(true);
  const [addingShip, setAddingShip]     = useState(false);
  const [addingBill, setAddingBill]     = useState(false);
  /** The saved address open in the form, and the list its Edit was pressed in. One at a time: a second form could save a row already replaced. */
  const [editing, setEditing]           = useState<{ a: BookAddress; from: 'ship' | 'bill' } | null>(null);
  // Whether something in the form is typed or changed. Only the form itself knows; it says so on opening too.
  const [shipTyped, setShipTyped]       = useState(false);
  const [billTyped, setBillTyped]       = useState(false);
  const [editTyped, setEditTyped]       = useState(false);
  /** The edited address is one this order would use. */
  const editMatters = editTyped && editing !== null
    && (editing.a.id === selectedShipId || (!billSameAsShip && editing.a.id === selectedBillId));
  // An address typed for this order and not saved, by the block its form is in: Pay must not quietly use the old one.
  const shipUnsaved = ((addingShip || noAddresses) && shipTyped) || (editMatters && editing.from === 'ship');
  const billUnsaved = !billSameAsShip && (((addingBill || noAddresses) && billTyped) || (editMatters && editing.from === 'bill'));
  // Saved, cancelled or emptied: that message is over, also when the shopper types again.
  useEffect(() => {
    if (problem?.unsaved && !(problem.part === 'shipping' ? shipUnsaved : billUnsaved)) setProblem(null);
  }, [problem, shipUnsaved, billUnsaved]);
  /** The card whose old row could not be hidden after an edit. */
  const [notRemoved, setNotRemoved]     = useState<{ id: string; from: 'ship' | 'bill' } | null>(null);
  const [busyAddr, setBusyAddr]         = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);

  // ── Contact + payment form ────────────────────────────────────────────────
  // Address lives in the book now; this form only holds name, phone and the
  // payment method. The email is never part of it: it is always the signed-in
  // account's own (user.email). The draft survives a refresh/back-button, is
  // keyed by user id, and is only read once the user is known (the tree now
  // renders before getSession() resolves), so another account in the same tab
  // never sees it (src/lib/userStorage.ts).
  const [form, setForm] = useState<CheckoutDraft>(EMPTY_CHECKOUT_DRAFT);
  // Whose draft `form` holds. Saving waits until it matches the user, so the
  // previous account's values are never written under the new id.
  const [draftUid, setDraftUid] = useState<string | null>(null);
  const uid = user?.id ?? null;
  /** Who is on the page now: a save that answers after another shopper took over must not touch it. */
  const uidNow = useRef(uid);
  uidNow.current = uid;
  const accountEmail = user?.email ?? profile?.email ?? '';
  const freshAttempt = () => {
    attempt.current = { key: newIdempotencyKey(), signature: '' };
    clearCheckoutAttempt(browserStores().local, uid);
  };
  const resume = useCheckoutResume({
    uid,
    attempt,
    submitLock,
    onConfirmed: (order) => {
      setConfirmedOrder({
        orderId: order.orderId,
        orderNumber: order.orderNumber,
        total_paise: order.totalPaise,
        phase: 'confirmed',
      });
      setStep('confirmed');
      setTimeout(() => clear(), 300);
    },
    onClearAttempt: freshAttempt,
  });
  const takeOut = (paid: readonly CheckoutLine[]) => changeItems((prev) => takePaid(prev, paid));
  const prepaid = usePrepaidCheckout({
    uid,
    submitLock,
    visit,
    onConfirmed: (order, paid) => {
      const lines = paid.flatMap((p) => {
        const it = items.find((i) => i.sizeId === p.variantId);
        return it ? [{ sku: it.sku ?? '', name: it.name, variant: it.sizeLabel, unitPricePaise: p.unitPricePaise ?? it.unitPriceInPaise, quantity: p.qty }] : [];
      });
      trackPurchase({ orderNumber: order.orderNumber, totalPaise: order.totalPaise, shippingPaise: shippingInTotal(order.totalPaise, lines), lines });
      takeOut(paid);
    },
    onUnpaid: () => { setError(PAYMENT_WINDOW_CLOSED_MESSAGE); setRetryLabel('Pay again'); },
  });
  // Set false when the shopper leaves the page, so Razorpay never opens over another one.
  const onPage = useRef(true);
  useEffect(() => { onPage.current = true; return () => { onPage.current = false; }; }, []);

  // New (or no) account: forget the previous account's details, address choices
  // and any address form left open, before the page is painted again.
  useResetOnChange(String(uid), () => {
    setAddresses([]);
    setBook('loading');
    setShipId(null);
    setBillId(null);
    setAddingShip(false);
    setAddingBill(false);
    setEditing(null);
    setNotRemoved(null);
    setBusyAddr(false);
    setAddressError(null);
    setForm(EMPTY_CHECKOUT_DRAFT);
    setDraftUid(null);
    setProblem(null);
  });

  /** The visit the profile filled the form in for. */
  const prefilled = useRef<string | null>(null);

  // Then start from this account's own draft.
  useEffect(() => {
    prefilled.current = null;
    if (!uid) return;
    setForm(readCheckoutDraft(browserStores().session, uid) ?? EMPTY_CHECKOUT_DRAFT);
    setDraftUid(uid);
  }, [uid]);

  // Prefill from this account's profile once per visit, when it loads (only fills
  // empties). Not again when the profile is re-read: a name the shopper cleared
  // stays empty. A profile row for another account is ignored.
  useEffect(() => {
    if (!uid || !profile || profile.id !== uid) return;
    if (prefilled.current === visit) return;
    prefilled.current = visit;
    setForm((f) => ({
      ...f,
      name:  f.name  || profile.name  || '',
      phone: f.phone || profile.phone || '',
    }));
  }, [uid, profile, visit]);

  // ── Delivery to the chosen address (Phase 2A) ─────────────────────────────
  // The server refuses an undeliverable address anyway; this tells the shopper
  // before they press Place order, and stops COD where the zone doesn't take it.
  // The global cod.enabled gate is separate: off, missing, or unreadable hides
  // the control. Per-PIN availability is unchanged once the gate is on.
  const shipAddr = addresses.find((a) => a.id === selectedShipId) ?? null;
  const codShown = showCodPayment(cfg.codEnabled, null);
  const paymentMethod: PaymentMethod = codShown && form.paymentMethod === 'cod' ? 'cod' : 'prepaid';
  const itemIds = items.map((it) => it.sizeId).join(',');
  useEffect(() => {
    if (codShown) return;
    setForm((f) => (f.paymentMethod === 'cod' ? { ...f, paymentMethod: 'prepaid' } : f));
  }, [codShown]);
  // The answer is kept with its question and used only while they match. Until
  // then Pay stays open: the server refuses a wrong address.
  const deliveryQuestion = shipAddr ? `${shipAddr.pincode}|${itemIds}|${paymentMethod}` : null;
  const [deliveryAnswer, setDeliveryAnswer] = useState<{ question: string; result?: DeliveryCheck; error?: string } | null>(null);
  const answered = deliveryAnswer?.question === deliveryQuestion ? deliveryAnswer : null;
  const delivery = answered?.result ?? null;
  const deliveryError = answered?.error ?? null;
  useEffect(() => {
    if (!shipAddr || !deliveryQuestion) return;
    let live = true;
    checkDelivery(shipAddr.pincode, { variantIds: itemIds ? itemIds.split(',') : [], cod: paymentMethod === 'cod' })
      .then((r) => { if (!live) return; setDeliveryAnswer({ question: deliveryQuestion, result: r }); if (r.deliverable) rememberPincode(shipAddr.pincode); })
      .catch((e: Error) => { if (live) setDeliveryAnswer({ question: deliveryQuestion, error: e.message }); });
    return () => { live = false; };
  }, [shipAddr?.pincode, itemIds, paymentMethod]);
  const deliveryBlock: string | null = !delivery
    ? null
    : !delivery.deliverable
      ? (delivery.message ?? "We can't deliver to this address yet.")
      : paymentMethod === 'cod' && !delivery.codAllowed
        ? "Cash on delivery isn't available for this PIN code. Please pay online."
        : null;

  // ── Login required ──────────────────────────────────────────────────────────
  // Checkout is gated so orders attach to the customer profile and the saved
  // address book works. Wait until the session is known; otherwise a signed-in
  // shopper would be sent to /auth during the getSession() window.
  useEffect(() => {
    if (authLoading) return;
    if (!user) navigate('/auth?redirect=/checkout', { replace: true });
  }, [authLoading, user, navigate]);

  // ── Load the address book ─────────────────────────────────────────────────
  // Only this customer's live rows (listAddresses filters by id). Preselect the default (or first)
  // for shipping; billing defaults to "same as shipping". After a failed read the
  // list on screen and the chosen address stay.
  useEffect(() => {
    if (!uid) return;
    let active = true;
    (async () => {
      const rows = await listAddresses(uid);
      if (!active) return;
      setAddresses(rows);
      setBook('ready');
      const preferred = rows.find((a) => a.is_default)?.id ?? rows[0]?.id ?? null;
      setShipId((prev) => prev ?? preferred);
    })().catch(() => { if (active) setBook('failed'); });
    return () => { active = false; };
  }, [uid, bookAttempt]);

  // Persist this account's contact + payment draft on every change.
  useEffect(() => {
    if (!uid || draftUid !== uid) return;
    writeCheckoutDraft(browserStores().session, uid, form);
  }, [form, uid, draftUid]);

  // ── Load Razorpay SDK ───────────────────────────────────────────────────────
  // Silently: a tap on Pay waits for it, asks again and says so if it can't.
  useEffect(() => { void loadRazorpay(); }, []);

  // ── Totals ──────────────────────────────────────────────────────────────────
  // Paise end-to-end — Supabase, cart, checkout, payment gateway all agree.
  // Same summary as the drawer and /cart (F17): sellable units only; no
  // shipping or threshold line when nothing is sellable (F19).
  const summary = useMemo(
    // maxQty only adds "You can order at most N" to a line: it changes no total.
    () => summarizeCart(items, stock, cfg, { codFeePaise: paymentMethod === 'cod' ? cfg.codSurchargePaise : 0, maxQty }),
    [items, stock, paymentMethod, cfg, maxQty],
  );
  const totals = {
    subtotal_paise: summary.subtotal,
    shipping_paise: summary.shipping,
    cod_paise:      summary.codFee,
    total_paise:    summary.total,
  };

  // ── Address-book helpers ────────────────────────────────────────────────────
  /** Add an address, or save the one being edited as a new row in its place (replaceAddress). */
  const saveBookAddress = async (input: AddressInput, edited?: typeof editing): Promise<BookAddress | null> => {
    if (!user) return null;
    setBusyAddr(true);
    setAddressError(null);
    try {
      const { created, oldRemoved } = edited
        ? await replaceAddress(user.id, edited.a.id, input)
        : { created: await addAddress(user.id, input), oldRemoved: true };
      if (uidNow.current !== uid) return null;
      if (!created) {
        setAddressError(ADDRESS_SAVE_FAILED_MESSAGE);
        return null;
      }
      // Saved: on screen now, whatever the next read of the list does.
      setAddresses((shown) => withSavedAddress(shown, created, oldRemoved ? edited?.a.id : undefined));
      setNotRemoved(edited && !oldRemoved ? { id: edited.a.id, from: edited.from } : null);
      setBookAttempt((n) => n + 1);
      return created;
    } catch {
      if (uidNow.current === uid) setAddressError(ADDRESS_SAVE_FAILED_MESSAGE);
      return null;
    } finally {
      if (uidNow.current === uid) setBusyAddr(false);
    }
  };

  const addShipAddress = async (input: AddressInput) => {
    const created = await saveBookAddress(input);
    if (!created) return;
    setShipId(created.id);
    setAddingShip(false);
  };

  const addBillAddress = async (input: AddressInput) => {
    const created = await saveBookAddress(input);
    if (!created) return;
    setBillId(created.id);
    setAddingBill(false);
  };

  /** Whatever pointed at the old row, shipping or billing, points at the new one. */
  const saveEdit = async (input: AddressInput) => {
    if (!editing) return;
    const created = await saveBookAddress(input, editing);
    if (!created) return;
    const moved = (id: string | null) => (id === editing.a.id ? created.id : id);
    setShipId(moved);
    setBillId(moved);
    setEditing(null);
  };

  // ── Online payment (no order until it succeeds) ─────────────────────────────
  const onPayEvent = (e: PayEvent) => {
    // A failed try leaves Razorpay's window open for another: Pay stays locked until that ends.
    if (e.type !== 'error' || !e.windowOpen) {
      submitLock.current = lockHeldAfter('error');
      setSubmitting(false);
    }
    switch (e.type) {
      case 'settled': prepaid.settle(e.checkoutId, e.status); break;
      case 'confirming': prepaid.confirming(e.checkoutId); break;
      case 'error': setError(e.message); setRetryLabel(e.retry); break;
      case 'shop_closed': setServerClosed(true); break;
      case 'change_cart': {
        const limit = e.lines.find((l) => l.why === 'limit');
        if (limit) setMaxQty(limit.qty);
        const changes = refusedChanges(items, e.lines);
        if (changes.length) setCartChanges(changes);
        else { setError(e.message); refreshStock(); }
        break;
      }
      case 'idle': break;
    }
  };

  const confirmTotal = (total: number): Promise<boolean> => {
    if (!onPage.current) return Promise.resolve(false);
    // `summary` is the page as it was at the tap: prices that arrived since are asked about too.
    const sameAsPage = total === summary.total && !items.some((i) => i.priceWasInPaise !== undefined);
    if (sameAsPage || total === agreedTotal.current) return Promise.resolve(true);
    // The page is behind the server: bring its prices up to date too.
    if (total !== summary.total) refreshStock();
    return new Promise((resolve) => {
      setTotalAsk({
        total,
        answer: (yes) => {
          setTotalAsk(null);
          if (yes) { agreedTotal.current = total; changeItems(agreePrices); }
          resolve(yes && onPage.current);
        },
      });
    });
  };

  /** confirmTotal for POST /api/orders/create. Leaving the page or an account change answers no. */
  const confirmOrderTotal = (total: number, signal: AbortSignal): Promise<boolean> => {
    if (signal.aborted) return Promise.resolve(false);
    return Promise.race([
      confirmTotal(total),
      new Promise<boolean>((resolve) => {
        signal.addEventListener('abort', () => { setTotalAsk(null); resolve(false); }, { once: true });
      }),
    ]);
  };

  const agreeToChanges = () => {
    if (cartChanges) changeItems((prev) => applyChanges(prev, cartChanges));
    setCartChanges(null);
  };

  // ── Submit handler ──────────────────────────────────────────────────────────
  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const claim = tryBeginSubmit(submitLock.current);
    if (!claim.started) return;
    submitLock.current = claim.held;
    let razorpayOpen = false;
    /** Another shopper signed in during this payment: the lock and the page are theirs now. */
    let handedOver = false;
    setSubmitting(true);
    try {
      setError(null);
      setRetryLabel(undefined);

      const last: Pick<PayDeps, 'load' | 'save' | 'forget' | 'readStatus' | 'emit' | 'now' | 'clockOffset' | 'signal' | 'sleeper'> = {
        load: prepaid.load, save: prepaid.save, forget: prepaid.forget, readStatus: readCheckoutStatus, emit: onPayEvent, now: Date.now,
        clockOffset: readClockOffset, signal: prepaid.here.current.signal, sleeper: wakingSleep,
      };

      // A cash order that got no answer may exist. Look for it before anything
      // else, whatever is chosen now: it must not be ordered or paid again.
      const unanswered = [attempt.current, readCheckoutAttempt(browserStores().local, uid)].find(isUnanswered);
      if (unanswered && uid) {
        attempt.current = unanswered;
        const order = await findPlacedOrder(supabase, unanswered.key, uid);
        if (last.signal.aborted) return;
        if (order.kind === 'unreadable') { setError(CASH_ORDER_UNANSWERED_MESSAGE); return; }
        if (order.kind === 'signed_out') { setError(SIGN_IN_AGAIN_MESSAGE); return; }
        if (order.kind === 'placed') {
          freshAttempt();
          setConfirmedOrder({ orderId: order.orderId, orderNumber: order.orderNumber, total_paise: order.totalPaise, phase: 'confirmed' });
          setStep('confirmed');
          clearCheckoutDraft(browserStores().session, uid);
          // The cart may have changed since: only what was ordered goes.
          takeOut(attemptLines(unanswered));
          return;
        }
        if (order.kind === 'over') freshAttempt();
      }

      // Contact is required (the page is no longer a <form>, so we check here —
      // see the <div> wrapper note below).
      const nameErr = customerNameError(form.name);
      if (nameErr) {
        setError(nameErr, 'name');
        return;
      }
      if (!form.phone.trim()) {
        setError(PHONE_REQUIRED_MESSAGE, 'phone');
        return;
      }
      // Same rule as signup and the admin API, plus no placeholder numbers (F49).
      const customerPhone = normaliseIndianMobile(form.phone);
      if (!customerPhone) {
        setError(PHONE_INVALID_MESSAGE, 'phone');
        return;
      }

      // Server-side validation will reject non-UUID variant IDs with a 400.
      // We surface a clearer error to the user before submission.
      const invalidItems = items.filter((it) => !isUuid(it.sizeId));
      if (invalidItems.length > 0) {
        setError(
          `${invalidItems.length} item${invalidItems.length === 1 ? '' : 's'} in your cart can't be checked out (${invalidItems.map((it) => it.name).join(', ')}). ` +
          'Remove them from your cart, then add them again from the shop.',
          'cart',
        );
        return;
      }

      if (soldOut.length > 0) {
        // Sold out may be because they bought it: a payment that arrived late.
        if (!(await lastCheckoutClear(last))) return;
        setCartChanges(stockChanges(items, stock));
        return;
      }

      if (!selectedShipId) {
        setError(NO_SHIPPING_MESSAGE, 'shipping');
        return;
      }
      if (shipUnsaved) {
        // Without a saved address the form has no Cancel.
        setError(noAddresses ? NO_SHIPPING_MESSAGE : SHIPPING_UNSAVED_MESSAGE, 'shipping', true);
        return;
      }
      const pinErr = shipAddr ? pinProblem(shipAddr.pincode.trim()) : null;
      if (pinErr) {
        setError(pinErr, 'shipping');
        return;
      }
      if (deliveryBlock) {
        setError(deliveryBlock, 'delivery');
        return;
      }
      const billAddressId = billSameAsShip ? selectedShipId : selectedBillId;
      if (!billAddressId) {
        setError(NO_BILLING_MESSAGE, 'billing');
        return;
      }
      if (billUnsaved) {
        setError(noAddresses ? NO_BILLING_MESSAGE : BILLING_UNSAVED_MESSAGE, 'billing', true);
        return;
      }

      if (paymentMethod === 'prepaid') {
        const loaded = await loadRazorpay();
        if (last.signal.aborted) return;
        if (!loaded) { setError(PAYMENT_PAGE_FAILED_MESSAGE); return; }
      }

      // The API identifies the shopper from this token (never from the body).
      // It throws when the token can't be read; null is a real sign-out.
      let auth: Record<string, string> | null;
      try {
        auth = await withTimeLimit(ANSWER_LIMIT_MS, async () => await authHeader());
      } catch {
        if (!last.signal.aborted) setError(paymentMethod === 'cod' ? CASH_ORDER_NOT_SENT_MESSAGE : PAYMENT_START_FAILED_MESSAGE);
        return;
      }
      if (last.signal.aborted) return;
      if (!auth) {
        setError(SIGN_IN_AGAIN_MESSAGE);
        return;
      }

      // Fresh settings read. A COD order is refused unless cod.enabled is JSON true.
      if (paymentMethod === 'cod') {
        const [codEnabled, freshCfg, prices] = await Promise.all([
          fetchCodEnabled(),
          withTimeLimit(SETTINGS_LIMIT_MS, () => refreshStoreConfig()).catch(() => cfg),
          withTimeLimit(READ_LIMIT_MS, () => readLiveVariants(items.map((it) => it.sizeId))).catch(() => null),
        ]);
        const refusal = refuseCodOrder('cod', codEnabled);
        if (refusal) {
          setError(refusal.error);
          setForm((f) => ({ ...f, paymentMethod: 'prepaid' }));
          return;
        }
        // This order is placed before the server says its total, so today's
        // total is worked out here first. What couldn't be read counts as
        // unchanged: the server still decides. A closed shop shows its own page.
        const now = summarizeCart(prices ? applyLivePrices(items, prices) : items, stock, freshCfg, { codFeePaise: freshCfg.codSurchargePaise });
        if (freshCfg.orderingOpen === false || !(await confirmOrderTotal(now.total, last.signal))) return;
      }

      const sig = attemptSignature({
        items,
        shipAddressId: selectedShipId,
        billAddressId,
        paymentMethod,
        name: form.name.trim(),
        phone: customerPhone,
      });
      // An order placed before checkout-before-payment, still unpaid, is paid
      // as that order. Any other online payment makes no order until it succeeds.
      const unpaidOrder = Boolean(attempt.current.orderId) && attempt.current.signature === sig;
      if (paymentMethod === 'prepaid' && !unpaidOrder) {
        const { signal } = last;
        if (signal.aborted) return;
        signal.addEventListener('abort', () => {
          if (signal.reason !== ACCOUNT_CHANGED) return;
          handedOver = true;
          submitLock.current = lockHeldAfter('error');
          setSubmitting(false);
          setTotalAsk(null);
          setError(null);
          setRetryLabel(undefined);
        }, { once: true });
        if (attempt.current.orderId) freshAttempt();
        const lines = items.map((it) => ({ variantId: it.sizeId, qty: it.quantity }));
        await payPrepaid({
          ...last,
          lines: items.map((it) => ({ variantId: it.sizeId, qty: it.quantity, unitPricePaise: it.unitPriceInPaise })),
          linesTotal: summary.total,
          start: () => startCheckout({ items: lines, shipAddressId: selectedShipId, billAddressId, customerName: form.name, customerPhone }),
          confirmTotal,
          open: (w) => {
            try {
              const rzp = new window.Razorpay({
                key: RAZORPAY_KEY_ID,
                amount: w.amount,
                currency: 'INR',
                name: 'COCO36',
                description: 'Your COCO36 order',
                order_id: w.razorpayOrderId,
                prefill: { name: form.name, email: accountEmail, contact: form.phone },
                notes: { checkoutId: w.checkoutId },
                theme: { color: '#4e7d24' },
                timeout: w.timeout,
                config: razorpayDisplayConfig(),
                handler: w.onPaid,
                modal: { ondismiss: w.onClosed },
              });
              rzp.on('payment.failed', (resp: { error?: RazorpayFailure } | undefined) => w.onFailed(resp?.error ?? {}));
              rzp.open();
              razorpayOpen = true;
              return () => rzp.close();
            } catch (e) {
              reportCheckoutProblem('payment window did not open');
              throw e;
            }
          },
        }).catch(() => { if (!handedOver) onPayEvent({ type: 'error', message: PAYMENT_START_FAILED_MESSAGE, retry: 'Try again' }); });
        return;
      }
      // Someone whose online payment went through must not place this again as COD.
      if (!(await lastCheckoutClear(last))) return;

      attempt.current = attemptForCart(attempt.current, sig);
      writeCheckoutAttempt(browserStores().local, uid, attempt.current);

      /** What to say when nobody knows whether the order was made. An older online order is asked for again with its own key. */
      const unknown = paymentMethod === 'cod' ? CASH_ORDER_UNANSWERED_MESSAGE : PAYMENT_START_FAILED_MESSAGE;
      try {
        const orderRes = await withTimeLimit(ANSWER_LIMIT_MS, (signal) => fetchJson(`${API_URL}/api/orders/create`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...auth },
          body: JSON.stringify({
            items: items.map((it) => ({ variantId: it.sizeId, qty: it.quantity })),
            // Reusable book rows — no per-order duplication. "Same as shipping"
            // points both at the one row. GSTIN rides on the billing address.
            shipAddressId: selectedShipId,
            billAddressId,
            customerName:  form.name,
            customerPhone,
            paymentMethod,
            idempotencyKey: attempt.current.key,
          }),
          signal,
        })).catch(() => null);

        // Another shopper signed in meanwhile: the page is theirs. The key is still stored for this one.
        if (last.signal.reason === ACCOUNT_CHANGED) return;
        const payload = orderRes?.body;
        // No whole answer: the order may exist. The key stays, so the next tap finds it or asks for the same one.
        if (!orderRes || !payload || (orderRes.ok && !(payload.orderId && payload.orderNumber))) {
          setError(unknown);
          return;
        }
        if (!orderRes.ok) {
          // That order is already cancelled. The next tap places a new one.
          if (isCheckoutExpired(orderRes.status, payload.code)) {
            freshAttempt();
            setError(CHECKOUT_EXPIRED_MESSAGE);
            return;
          }
          // The server answered: refused, so the next try is a new attempt. Not after
          // a 401, a 429 or a 5xx: this or an earlier try without an answer may have made the order.
          if (!keepsOrderKey(orderRes.status)) freshAttempt();
          if (payload.code === 'ordering_closed') {
            setServerClosed(true);
            return;
          }
          // Stock may have moved since the cart last checked; re-read it.
          if (orderRes.status === 409) refreshStock();
          setError(leavesOrderUnknown(orderRes)
            ? unknown
            : shopperError(orderRes, paymentMethod === 'cod' ? CASH_ORDER_FAILED_MESSAGE : PAYMENT_START_FAILED_MESSAGE));
          return;
        }

        const { orderId, orderNumber, razorpayOrderId, amount, unpaidHoldMinutes, holdExpiresAt } = payload;
        attempt.current = withCreatedOrder(attempt.current, { orderId, orderNumber, amount, holdExpiresAt });
        writeCheckoutAttempt(browserStores().local, uid, attempt.current);
        // Follow the order the server actually returned. A reused prepaid order
        // must not show "Order confirmed" just because the shopper then chose COD.
        const placedMethod = placedOrderMethod({
          serverPaymentMethod: payload.payment_method,
          requested: paymentMethod,
          attemptMethod: attempt.current.paymentMethod,
        });
        if (placedMethod.mismatch) {
          freshAttempt();
          setError(ORDER_CHANGED_MESSAGE);
          return;
        }
        if (!attempt.current.paymentMethod) attempt.current.paymentMethod = placedMethod.method;
        const purchaseLines = items.map((it) => ({
          sku: it.sku ?? '',
          name: it.name,
          variant: it.sizeLabel,
          unitPricePaise: it.unitPriceInPaise,
          quantity: it.quantity,
        }));

        if (placedMethod.method === 'cod') {
          freshAttempt();
          setConfirmedOrder({ orderId, orderNumber, total_paise: amount, phase: 'confirmed' });
          setStep('confirmed');
          clearCheckoutDraft(browserStores().session, uid);
          setTimeout(() => clear(), 300);
          return;
        }

        // Prepaid — open Razorpay checkout
        if (!razorpayOrderId) throw new Error('Payment gateway not initialised');

        // The window closes before the unpaid hold ends (R08). Under a minute
        // left: don't open Razorpay. This is not a completed payment attempt.
        // The same key stays until the server returns 409 checkout_expired.
        if (!attempt.current.placedAt) attempt.current.placedAt = Date.now();
        writeCheckoutAttempt(browserStores().local, uid, attempt.current);
        // An older order is paid at its own amount, which may not be the one on
        // the button. Asked before the window time is worked out: the question takes time.
        if (!(await confirmOrderTotal(amount, last.signal))) return;
        const windowSeconds = paymentWindowSeconds(attempt.current.placedAt, Date.now(), { unpaidHoldMinutes, holdExpiresAt });
        if (windowSeconds === null) {
          setError(PAYMENT_WINDOW_ENDED_MESSAGE);
          return;
        }
        // A failure earlier in this window, so closing it afterwards is not
        // reported as "cancelled" (F28).
        let lastFailure: RazorpayFailure | null = null;
        const openedAt = Date.now();

        const rzp = new window.Razorpay({
          key:      RAZORPAY_KEY_ID,
          amount,            // paise
          currency: 'INR',
          name:     'COCO36',
          description: `Order ${orderNumber}`,
          order_id: razorpayOrderId,
          prefill:  { name: form.name, email: accountEmail, contact: form.phone },
          notes:    { orderId, orderNumber },
          theme:    { color: '#4e7d24' },
          timeout:  windowSeconds,
          // Hide UPI Collect (VPA entry). Intent and QR stay.
          config:   razorpayDisplayConfig(),
          handler:  () => {
            // Razorpay JS handler fires on successful authorisation. The order
            // is confirmed only once orders.status moves; until then the screen
            // says we are confirming the payment. purchase is prepaid success
            // only; COD never reaches this handler.
            freshAttempt();
            submitLock.current = lockHeldAfter('success');
            trackPurchase({
              orderNumber,
              totalPaise: amount,
              shippingPaise: shippingInTotal(amount, purchaseLines),
              lines: purchaseLines,
            });
            setConfirmedOrder({
              orderId: typeof orderId === 'string' && orderId ? orderId : undefined,
              orderNumber,
              total_paise: amount,
              phase: typeof orderId === 'string' && orderId ? 'confirming' : 'checking',
              confirmStartedAt: Date.now(),
            });
            setStep('confirmed');
            setTimeout(() => clear(), 300);
          },
          modal: {
            // Closed without a completed payment. Keep this attempt while the
            // signature is unchanged so Pay again returns the same order and its
            // Razorpay order. A late payment can still confirm it.
            ondismiss: () => {
              attempt.current = attemptForCart(attempt.current, sig);
              writeCheckoutAttempt(browserStores().local, uid, attempt.current);
              setError(checkoutPaymentError(outcomeOnDismiss(lastFailure, openedAt, windowSeconds), lastFailure, orderNumber));
              setSubmitting(false);
              submitLock.current = lockHeldAfter('dismiss');
            },
          },
        });

        rzp.on('payment.failed', (resp: { error?: RazorpayFailure } | undefined) => {
          lastFailure = resp?.error ?? {};
          setError(checkoutPaymentError(classifyPaymentFailure(lastFailure), lastFailure, orderNumber));
          setSubmitting(false);
          submitLock.current = lockHeldAfter('failed');
        });

        rzp.open();
        razorpayOpen = true;
      } catch {
        // An older online order whose payment window would not open.
        reportCheckoutProblem('payment window did not open');
        setError(PAYMENT_START_FAILED_MESSAGE);
      }
    } finally {
      if (!razorpayOpen && !handedOver) submitLock.current = lockHeldAfter('error');
      if (!razorpayOpen && !handedOver) setSubmitting(false);
    }
  };

  // Wait for the session, then redirect unsigned visitors to /auth.
  if (authLoading) return <AuthPending />;
  if (!user) return null;

  if (resume.checking) {
    return (
      <PaymentResult
        phase="checking"
        orderNumber={resume.checking.orderNumber}
        totalPaise={resume.checking.totalPaise}
      />
    );
  }

  if (prepaid.result) {
    const { checkoutId, ...result } = prepaid.result;
    return (
      <PaymentResult
        {...result}
        onCheckAgain={result.phase === 'checking' ? () => prepaid.confirming(checkoutId) : undefined}
      />
    );
  }

  // ── Empty cart guard ────────────────────────────────────────────────────────
  if (items.length === 0 && step !== 'confirmed') {
    return (
      <div className="min-h-screen pt-32 px-6 flex flex-col items-center justify-center text-center">
        <h1 className="text-4xl mb-6">Your cart is empty.</h1>
        <Link to="/shop" className="btn-primary !px-8 !py-4">
          Browse the shop
        </Link>
      </div>
    );
  }

  // ── Confirmation step ───────────────────────────────────────────────────────
  if (step === 'confirmed' && confirmedOrder) {
    return (
      <PaymentResult
        phase={confirmedOrder.phase}
        orderId={confirmedOrder.orderId}
        orderNumber={confirmedOrder.orderNumber}
        totalPaise={confirmedOrder.total_paise}
        cancelReason={confirmedOrder.cancelReason}
      />
    );
  }

  // ── Ordering closed (ordering.enabled off) ─────────────────────────────────
  // Shown before the form so nobody fills in details for nothing. The cart is
  // kept; adding to cart stays open.
  if (orderingClosed) {
    return (
      <div className="min-h-screen pt-32 pb-20 px-6 flex flex-col items-center justify-center text-center max-w-xl mx-auto">
        <div className="w-20 h-20 rounded-full bg-brand-leaf/10 text-brand-leaf flex items-center justify-center mb-10">
          <Lock size={32} strokeWidth={1.5} />
        </div>
        <h1 className="text-4xl md:text-5xl mb-6">Checkout is closed.</h1>
        <p className="text-lg text-brand-muted mb-12 leading-relaxed">{ORDERING_CLOSED_MESSAGE}</p>
        <p className="text-sm text-brand-muted mb-12">Your cart is saved.</p>
        <Link to="/shop" className="btn-primary !px-8 !py-4">
          Continue shopping
        </Link>
      </div>
    );
  }

  const defaultName = form.name || profile?.name || '';
  /** Edit and its message, for a card in one of the two lists. Edit goes while another address is open in the form, or one is still being saved. */
  const cardEdit = (a: BookAddress, from: 'ship' | 'bill') => ({
    onEdit: editing || busyAddr ? undefined : () => { setEditing({ a, from }); setAddressError(null); setNotRemoved(null); },
    error: notRemoved?.id === a.id && notRemoved.from === from ? ADDRESS_REMOVE_FAILED_MESSAGE : null,
  });
  const editForm = editing && (
    <div className="border border-brand-line rounded-xl p-5 bg-brand-surface">
      <h3 className="text-sm font-bold mb-4">Edit address</h3>
      <AddressForm
        initial={editing.a}
        defaultName={defaultName}
        busy={busyAddr}
        submitLabel="Save changes"
        // The default mark moves to the edited address, so there is nothing to tick.
        showDefaultToggle={!editing.a.is_default}
        onSubmit={saveEdit}
        onCancel={() => { setEditing(null); setAddressError(null); }}
        onChanged={setEditTyped}
      />
      <AddressSaveAlert message={addressError} />
    </div>
  );

  // ── Checkout form ───────────────────────────────────────────────────────────
  /** The address list has not answered and none is on screen: nothing to choose from yet, and no form. */
  const bookPending = book === 'loading' && addresses.length === 0;
  /** Blank cards in place of the list. Not above a form the shopper opened after a failed read: Retry would push it down. */
  const blankCards = bookPending && !addingShip;
  /** Why Pay is off, right above it. Not a second time when a tap already put that sentence there. */
  const payReason = deliveryBlock && deliveryBlock !== payError ? deliveryBlock : null;
  return (
    <div className="min-h-screen pt-28 pb-20 px-6 md:px-10 lg:px-16 bg-brand-paper">
      <div className="max-w-7xl mx-auto">
        <Link
          to="/cart"
          className="inline-flex min-h-11 items-center gap-2 text-xs uppercase tracking-widest font-bold text-brand-muted hover:text-brand-ink transition-colors mb-4 group"
        >
          <ArrowLeft size={14} aria-hidden className="group-hover:-translate-x-1 transition-transform" />
          Back to cart
        </Link>

        <header className="mb-8 border-b border-brand-line pb-8">
          <span className="eyebrow text-brand-leaf mb-3 block">Secure Checkout</span>
          <h1 className="text-5xl md:text-6xl">Place your order.</h1>
          {/* Endowed progress — the cart step is already done, so this feels almost finished */}
          <ol aria-label="Checkout steps" className="flex items-center gap-3 mt-6 max-w-md">
            <li className="flex items-center gap-2">
              <span className="size-6 rounded-full bg-brand-leaf text-white flex items-center justify-center">
                <Check size={12} strokeWidth={3} aria-hidden />
              </span>
              <span className="text-xs font-medium text-brand-forest">Cart<span className="sr-only"> (done)</span></span>
            </li>
            <li aria-current="step" className="flex flex-1 items-center gap-2 before:h-px before:flex-1 before:mr-1 before:bg-brand-forest before:content-['']">
              <span className="size-6 rounded-full bg-brand-forest flex items-center justify-center">
                <span className="size-2 rounded-full bg-white" />
              </span>
              <span className="text-xs font-bold text-brand-forest">Details</span>
            </li>
            <li className="flex flex-1 items-center gap-2 before:h-px before:flex-1 before:mr-1 before:bg-brand-line before:content-['']">
              <span className="size-6 rounded-full border border-brand-muted" />
              <span className="text-xs font-medium text-brand-muted">Payment</span>
            </li>
          </ol>
        </header>

        {resume.notice ? (
          <p role="status" className="mb-8 text-sm leading-relaxed text-brand-ink border border-brand-line bg-brand-surface px-4 py-3">
            {resume.notice}
          </p>
        ) : null}

        {/* Not a <form>: the inline AddressForm renders its own <form>, and
            nesting forms is invalid HTML. The place-order button submits via
            onClick instead. */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
          {/* Forms */}
          <div className="lg:col-span-7 space-y-12">
            {/* Contact */}
            <section ref={contactArea}>
              <h2 className="text-2xl mb-2 flex items-center gap-3">
                <span className="w-7 h-7 rounded-full bg-brand-forest text-white text-xs flex items-center justify-center font-sans not-italic">1</span>
                Contact
              </h2>
              <p className="text-sm text-brand-muted mb-5 ml-10">
                Signed in as <span className="font-medium text-brand-forest">{accountEmail}</span>.
              </p>
              <div className="grid grid-cols-1 gap-5 mt-4">
                <FormField label="Full Name" name="name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} required autoComplete="name" error={partError('name')} />
                <FormField label="Email" name="email" type="email" value={accountEmail} onChange={() => {}} required readOnly autoComplete="email" />
                <FormField label="Phone" name="phone" type="tel" prefix="+91" inputMode="numeric" value={mobileDigits(form.phone)} onChange={(v) => setForm({ ...form, phone: mobileFieldEdit(v, mobileDigits(form.phone)) })} required autoComplete="tel" error={partError('phone')} />
              </div>
            </section>

            {/* Shipping */}
            <section>
              <h2 ref={shippingHeading} tabIndex={-1} className="text-2xl mb-6 flex items-center gap-3">
                <span className="w-7 h-7 rounded-full bg-brand-forest text-white text-xs flex items-center justify-center font-sans not-italic">2</span>
                <Truck size={18} strokeWidth={1.5} aria-hidden className="text-brand-muted" />
                <span id="checkout-shipping-heading">Shipping Address</span>
              </h2>

              <div ref={shippingArea}>
                {book === 'failed' && (
                  <div className="mb-3">
                    <LoadFailed onRetry={() => { setBook('loading'); setBookAttempt((n) => n + 1); }} />
                  </div>
                )}
                {/* Over the blank cards it takes the room the delivery line takes under the real ones, so "Billing Address" stays put. */}
                {book === 'loading' && <p role="status" className={`${blankCards ? `${DELIVERY_ROOM} ` : ''}mb-3 text-sm text-brand-muted`}>Loading addresses…</p>}
                {blankCards && <LoadingCards />}

                {!bookPending && !noAddresses && !addingShip && editing?.from !== 'ship' && (
                  <fieldset aria-labelledby="checkout-shipping-heading" className="min-w-0 mb-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {addresses.map((a) => (
                        <AddressPickCard key={a.id} name="checkout-shipping" a={a} selected={selectedShipId === a.id} onSelect={() => setShipId(a.id)} {...cardEdit(a, 'ship')} />
                      ))}
                      <AddNewCard onClick={() => setAddingShip(true)} />
                    </div>
                  </fieldset>
                )}

                {editing?.from === 'ship' && editForm}

                {shipAddr && !addingShip && editing?.from !== 'ship' && (
                  <div className={`${DELIVERY_ROOM} mb-3 text-sm`} data-testid="checkout-delivery">
                    {!answered && <p role="status" className="mt-2 text-brand-muted">Checking delivery…</p>}
                    {/* The total already says shipping is free: no fee here that could disagree with it. */}
                    {delivery && <DeliveryAnswer pin={shipAddr.pincode} result={delivery} noFee={totals.shipping_paise === 0} />}
                    {deliveryError && <p className="mt-2 text-brand-muted">{deliveryError}</p>}
                    {delivery?.deliverable && paymentMethod === 'cod' && !delivery.codAllowed && (
                      <p role="alert" className="mt-1 text-red-700">Cash on delivery isn&apos;t available for this PIN code. Please pay online.</p>
                    )}
                  </div>
                )}

                {(addingShip || noAddresses) && (
                  <div className="border border-brand-line rounded-xl p-5 bg-brand-surface">
                    <h3 className="text-sm font-bold mb-4">{noAddresses ? 'Add a shipping address' : 'New address'}</h3>
                    <AddressForm
                      defaultName={defaultName}
                      busy={busyAddr}
                      submitLabel="Save & use this address"
                      showDefaultToggle={!noAddresses}
                      onSubmit={addShipAddress}
                      onCancel={!noAddresses ? () => { setAddingShip(false); setAddressError(null); } : undefined}
                      // Open by itself while there is no address: once typed in, it stays when billing is saved first.
                      onChanged={(typed) => { setShipTyped(typed); if (noAddresses) setAddingShip(typed); }}
                    />
                    <AddressSaveAlert message={addressError} />
                  </div>
                )}

                {partError('shipping') && (
                  <p role="alert" data-part="shipping" className="mt-3 text-sm font-medium text-red-700">{partError('shipping')}</p>
                )}
              </div>

              {/* Billing */}
              <div ref={billingArea} className="mt-8 pt-6 border-t border-brand-line">
                <h3 className="text-sm font-bold mb-1 flex items-center gap-2">
                  <MapPin size={14} aria-hidden className="text-brand-muted" />
                  <span id="checkout-billing-heading">Billing Address</span>
                </h3>
                <label className="flex min-h-11 items-center gap-2 text-sm text-brand-ink cursor-pointer select-none mb-1">
                  <input
                    ref={billingSame}
                    type="checkbox"
                    checked={billSameAsShip}
                    onChange={(e) => {
                      setBillSame(e.target.checked);
                      // The billing form goes with its list.
                      if (e.target.checked && editing?.from === 'bill') setEditing(null);
                      if (!e.target.checked && !selectedBillId) {
                        setBillId(addresses.find((a) => a.is_default)?.id ?? selectedShipId);
                      }
                    }}
                    aria-describedby={partError('billing') && !problem?.unsaved ? 'checkout-billing-error' : undefined}
                    className="accent-brand-leaf size-4"
                  />
                  Same as shipping address
                </label>
                {partError('billing') && !problem?.unsaved && (
                  <p id="checkout-billing-error" role="alert" data-part="billing" className="mb-3 text-sm font-medium text-red-700">{partError('billing')}</p>
                )}

                {!billSameAsShip && (
                  <>
                    {!bookPending && !noAddresses && !addingBill && editing?.from !== 'bill' && (
                      <fieldset aria-labelledby="checkout-billing-heading" className="min-w-0 mb-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {addresses.map((a) => (
                            <AddressPickCard key={a.id} name="checkout-billing" a={a} selected={selectedBillId === a.id} onSelect={() => setBillId(a.id)} showGstin {...cardEdit(a, 'bill')} />
                          ))}
                          <AddNewCard onClick={() => setAddingBill(true)} />
                        </div>
                      </fieldset>
                    )}
                    {editing?.from === 'bill' && editForm}
                    {(addingBill || noAddresses) && (
                      <div className="border border-brand-line rounded-xl p-5 bg-brand-surface">
                        <h3 className="text-sm font-bold mb-4">New billing address</h3>
                        <AddressForm
                          defaultName={defaultName}
                          busy={busyAddr}
                          submitLabel="Save & use this address"
                          showDefaultToggle={false}
                          onSubmit={addBillAddress}
                          onCancel={!noAddresses ? () => { setAddingBill(false); setAddressError(null); } : undefined}
                          onChanged={(typed) => { setBillTyped(typed); if (noAddresses) setAddingBill(typed); }}
                        />
                        <AddressSaveAlert message={addressError} />
                      </div>
                    )}
                  </>
                )}
                {/* Under the form it is about, as in the shipping block: focus is in that form. */}
                {partError('billing') && problem?.unsaved && (
                  <p role="alert" data-part="billing" className="mt-3 text-sm font-medium text-red-700">{partError('billing')}</p>
                )}
                <p className="text-xs text-brand-muted mt-2">
                  For a GST invoice, add the GSTIN on your billing address.
                </p>
              </div>
            </section>

            {/* Payment */}
            <section>
              <h2 className="text-2xl mb-6 flex items-center gap-3">
                <span className="w-7 h-7 rounded-full bg-brand-forest text-white text-xs flex items-center justify-center font-sans not-italic">3</span>
                <Wallet size={18} strokeWidth={1.5} aria-hidden className="text-brand-muted" />
                <span id="checkout-payment-heading">Payment Method</span>
              </h2>
              <fieldset aria-labelledby="checkout-payment-heading" className="min-w-0 space-y-3">
                <PaymentOption
                  name="checkout-payment"
                  selected={paymentMethod === 'prepaid'}
                  onSelect={() => setForm({ ...form, paymentMethod: 'prepaid' })}
                  title="Online — UPI, Cards, Netbanking, Wallets"
                  hint="Powered by Razorpay"
                  icon={<IndianRupee size={18} />}
                  testId="payment-prepaid"
                />
                {codShown && (
                  <PaymentOption
                    name="checkout-payment"
                    selected={paymentMethod === 'cod'}
                    onSelect={() => setForm({ ...form, paymentMethod: 'cod' })}
                    title="Cash on Delivery"
                    hint="Pay in cash when your order arrives"
                    icon={<Truck size={18} />}
                    testId="payment-cod"
                  />
                )}
              </fieldset>
              <p className="flex items-center gap-2 text-xs text-brand-muted pt-5">
                <Lock size={12} aria-hidden className="shrink-0" /> Payments are processed by Razorpay over an encrypted connection.
              </p>
            </section>
          </div>

          {/* Order summary */}
          <aside className="lg:col-span-5">
            {/* It stays in view beside the form only while it is short: a long list would hold Pay below the screen. */}
            <div className={`${summary.lines.length <= 3 ? 'lg:sticky lg:top-28 ' : ''}border border-brand-ink/10 bg-brand-surface p-5 sm:p-8 space-y-6 rounded-2xl`}>
              <h2 className="text-2xl border-b border-brand-ink/10 pb-4">Order Summary</h2>

              <ul className="space-y-4">
                {summary.lines.map(({ item, note, soldOut: lineSoldOut }) => (
                  <li key={`${item.productId}-${item.sizeId}`} className="flex gap-4">
                    {/* The badge stands outside the box that clips the photo. */}
                    <div className="relative shrink-0">
                      <div className="w-16 h-20 bg-brand-paper overflow-hidden">
                        <img src={imageUrl(item.image, 160)} alt="" className="w-full h-full object-cover" />
                      </div>
                      <span className="absolute -top-2 -right-2 min-w-6 h-6 px-1 rounded-full bg-brand-ink text-brand-paper text-xs font-bold flex items-center justify-center">
                        {item.quantity}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-display italic text-base leading-tight">{item.name}</p>
                      <p className="text-xs uppercase tracking-wide text-brand-muted font-bold">{item.sizeLabel}</p>
                      {note ? (
                        <p className={`text-xs font-bold mt-1 ${note === 'Sold out' ? 'text-red-700' : 'text-amber-700'}`}>{note}</p>
                      ) : null}
                    </div>
                    <span className={`font-bold text-base shrink-0 ${lineSoldOut ? 'text-brand-muted line-through' : 'text-brand-ink'}`}>
                      {formatMoney(item.unitPriceInPaise * item.quantity)}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="space-y-3 pt-6 border-t border-brand-line text-sm">
                <div className="flex justify-between">
                  <span className="text-brand-muted">Subtotal</span>
                  <span className="font-semibold">{formatMoney(totals.subtotal_paise)}</span>
                </div>
                {totals.shipping_paise !== null && (
                  <div className="flex justify-between">
                    <span className="text-brand-muted">Shipping</span>
                    <span className="font-semibold">
                      {totals.shipping_paise === 0
                        ? <span className="text-brand-leaf text-xs uppercase tracking-widest font-bold">Free</span>
                        : formatMoney(totals.shipping_paise)}
                    </span>
                  </div>
                )}
                {totals.cod_paise > 0 && (
                  <div className="flex justify-between">
                    <span className="text-brand-muted">COD handling</span>
                    <span className="font-semibold">{formatMoney(totals.cod_paise)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-3 border-t border-brand-line items-baseline">
                  <span className="text-xs uppercase tracking-widest font-bold">Total · incl. taxes</span>
                  <span className="font-display font-bold text-3xl text-brand-forest">{formatMoney(totals.total_paise)}</span>
                </div>
              </div>

              {summary.freeShipping && summary.freeShipping.remaining > 0 && (
                <p className="text-xs text-brand-muted text-center bg-brand-paper py-3 border border-brand-line rounded">
                  Add <span className="text-brand-forest font-bold">{formatMoney(summary.freeShipping.remaining)}</span> more for free shipping
                </p>
              )}

              <RemovedLinesNotice removed={removedLines} onDismiss={dismissRemovedLines} />
              <PriceChangeNotice items={items} />

              {legacyItemCount > 0 && !payError && (
                <div className="text-sm text-amber-700 bg-amber-50 border border-amber-200 px-4 py-3 leading-snug">
                  <p className="font-bold mb-1">{legacyItemCount === 1 ? '1 item needs attention' : `${legacyItemCount} items need attention`}</p>
                  <p>We changed our catalogue after you added them. Remove them from your cart, then add them again from the shop.</p>
                </div>
              )}

              {payError && (
                <div role="alert" data-part={problem?.part} className="text-sm font-bold text-red-700 bg-red-50 border border-red-200 px-4 py-3 leading-snug">
                  {payError}
                </div>
              )}

              <div>
                {/* Always on the page, so a screen reader hears the reason when it arrives. */}
                <p
                  id="checkout-pay-reason"
                  role="status"
                  className={payReason ? 'mb-3 text-sm font-bold text-red-700 bg-red-50 border border-red-200 px-4 py-3 leading-snug' : 'sr-only'}
                >
                  {payReason}
                </p>
                <button
                  type="button"
                  onClick={() => handleSubmit()}
                  // aria-disabled while submitting: a disabled button loses the focus the pop-up gives back. submitLock stops a second tap.
                  aria-disabled={submitting}
                  aria-describedby={payReason ? 'checkout-pay-reason' : undefined}
                  // Also while an address is being saved: the order would go to the one it replaces.
                  disabled={Boolean(deliveryBlock) || busyAddr}
                  className="btn-primary w-full !py-5 disabled:opacity-50 aria-disabled:opacity-50"
                >
                  <Lock size={14} aria-hidden /> {submitting ? 'Processing…' : `${paymentMethod === 'cod' ? 'Place order' : retryLabel ?? 'Pay'} — ${formatMoney(totals.total_paise)}`}
                </button>
              </div>

              {/* Trust cluster — reduces amygdala-driven suspicion at the decision point */}
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs uppercase tracking-wide text-brand-muted font-medium">
                <span className="inline-flex items-center gap-1"><Lock size={11} aria-hidden /> Secure</span>
                <span>{reportIssuesLabel(cfg)}</span>
              </div>

              <p className="text-xs text-brand-muted text-center">
                By placing this order you agree to our{' '}
                <Link to="/terms" className="underline hover:text-brand-forest">terms</Link>.
              </p>
            </div>
          </aside>
        </div>
      </div>
      {cartChanges && (
        <CartChangeDialog items={items} changes={cartChanges} onAgree={agreeToChanges} onClose={() => setCartChanges(null)} />
      )}
      {totalAsk && (
        <TotalChangedDialog totalPaise={totalAsk.total} onAgree={() => totalAsk.answer(true)} onClose={() => totalAsk.answer(false)} />
      )}
    </div>
  );
};

// UUID v4-ish format check — used to gate orders from being placed with
// static-fallback cart items (which have non-UUID size IDs).
function isUuid(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}
