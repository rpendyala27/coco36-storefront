/**
 * Browser storage that belongs to one signed-in shopper.
 *
 * The checkout contact draft is keyed by the user's id, so a second account
 * in the same tab never sees the first one's name or phone. The email is
 * never stored: checkout always shows the signed-in account's own email.
 * The in-flight checkout attempt is keyed the same way, in localStorage,
 * so a killed tab can send the same idempotency key. Sign-out (or a switch
 * to another account) clears the drafts, the attempt, and the remembered
 * delivery PIN. The cart is deliberately kept (owner decision: most
 * shoppers use their own phone).
 */

import { parseAttempt, serialiseAttempt } from './checkoutAttempt';
import type { CheckoutAttempt } from './checkout';
import type { PendingCheckout } from './prepaidCheckout';

/** Minimal Storage surface, so tests can pass a fake. */
export interface KeyStore {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const CHECKOUT_DRAFT_PREFIX = 'coco36.checkout-draft';
/** In-flight checkout attempt, one per shopper. localStorage, not sessionStorage. */
export const CHECKOUT_ATTEMPT_PREFIX = 'coco36.checkout-attempt';
/** The remembered delivery PIN (src/lib/delivery.ts). */
export const PIN_STORAGE_KEY = 'coco36.pincode';

export type DraftPaymentMethod = 'prepaid' | 'cod';
export interface CheckoutDraft {
  name: string;
  phone: string;
  paymentMethod: DraftPaymentMethod;
}

export const EMPTY_CHECKOUT_DRAFT: CheckoutDraft = { name: '', phone: '', paymentMethod: 'prepaid' };

export function checkoutDraftKey(uid: string): string {
  return `${CHECKOUT_DRAFT_PREFIX}:${uid}`;
}

/** This user's saved draft (name, phone, payment method only), or null. */
export function readCheckoutDraft(storage: KeyStore | null | undefined, uid: string | null | undefined): CheckoutDraft | null {
  if (!storage || !uid) return null;
  try {
    const raw = storage.getItem(checkoutDraftKey(uid));
    if (!raw) return null;
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (!v || typeof v !== 'object') return null;
    return {
      name: typeof v.name === 'string' ? v.name : '',
      phone: typeof v.phone === 'string' ? v.phone : '',
      paymentMethod: v.paymentMethod === 'cod' ? 'cod' : 'prepaid',
    };
  } catch {
    return null;
  }
}

export function writeCheckoutDraft(storage: KeyStore | null | undefined, uid: string | null | undefined, draft: CheckoutDraft): void {
  if (!storage || !uid) return;
  const { name, phone, paymentMethod } = draft;
  try { storage.setItem(checkoutDraftKey(uid), JSON.stringify({ name, phone, paymentMethod })); } catch { /* quota / private mode */ }
}

/** Update the name and phone on this user's checkout draft, keeping the payment method. */
export function patchCheckoutDraftContact(
  storage: KeyStore | null | undefined,
  uid: string | null | undefined,
  contact: { name: string; phone: string },
): void {
  const existing = readCheckoutDraft(storage, uid) ?? EMPTY_CHECKOUT_DRAFT;
  writeCheckoutDraft(storage, uid, { ...existing, name: contact.name, phone: contact.phone });
}

export function clearCheckoutDraft(storage: KeyStore | null | undefined, uid: string | null | undefined): void {
  if (!storage || !uid) return;
  try { storage.removeItem(checkoutDraftKey(uid)); } catch { /* private mode */ }
}

export function checkoutAttemptKey(uid: string): string {
  return `${CHECKOUT_ATTEMPT_PREFIX}:${uid}`;
}

/** This user's stored checkout attempt, or null when it is missing or malformed. */
export function readCheckoutAttempt(
  storage: KeyStore | null | undefined,
  uid: string | null | undefined,
): CheckoutAttempt | null {
  if (!storage || !uid) return null;
  try {
    const raw = storage.getItem(checkoutAttemptKey(uid));
    if (!raw) return null;
    return parseAttempt(raw);
  } catch {
    return null;
  }
}

export function writeCheckoutAttempt(
  storage: KeyStore | null | undefined,
  uid: string | null | undefined,
  attempt: CheckoutAttempt,
): void {
  if (!storage || !uid) return;
  try { storage.setItem(checkoutAttemptKey(uid), serialiseAttempt(attempt)); } catch { /* quota / private mode */ }
}

export function clearCheckoutAttempt(storage: KeyStore | null | undefined, uid: string | null | undefined): void {
  if (!storage || !uid) return;
  try { storage.removeItem(checkoutAttemptKey(uid)); } catch { /* private mode */ }
}

/**
 * Online checkouts not settled yet, per shopper (prepaidCheckout.ts). Sign-out
 * leaves them, unlike the drafts above: they hold ids, quantities and prices only, and
 * are what stops someone who paid from paying again after signing back in.
 */
const pendingKey = (uid: string) => `coco36.checkout-pending:${uid}`;
/** A payment can still arrive on an older checkout. After this long we stop asking about it. */
const REMEMBER_MS = 7 * 24 * 60 * 60_000;
/** Used only when the browser refuses to store it (private mode, quota). */
const unsaved = new Map<string, PendingCheckout[]>();

const isPending = (p: PendingCheckout | null) => typeof p?.checkoutId === 'string' && Array.isArray(p.lines)
  && typeof p.startedAt === 'number' && ['open', 'closed', 'paid'].includes(p.stage);

/** Oldest first. */
export function readPendingCheckouts(storage: KeyStore | null | undefined, uid: string | null | undefined): PendingCheckout[] {
  if (!uid) return [];
  if (unsaved.has(uid)) return unsaved.get(uid)!;
  try {
    const all = JSON.parse(storage?.getItem(pendingKey(uid)) ?? '[]');
    return Array.isArray(all) ? all.filter(isPending) : [];
  } catch {
    return [];
  }
}

function writePendingCheckouts(storage: KeyStore | null | undefined, uid: string, all: PendingCheckout[]): void {
  unsaved.delete(uid);
  try {
    if (all.length) storage!.setItem(pendingKey(uid), JSON.stringify(all));
    else storage?.removeItem(pendingKey(uid));
  } catch {
    unsaved.set(uid, all);
  }
}

/** Add or update one. A payment another tab reported on it is never undone. */
export function savePendingCheckout(storage: KeyStore | null | undefined, uid: string | null | undefined, p: PendingCheckout, now = Date.now()): void {
  if (!uid) return;
  const all = readPendingCheckouts(storage, uid);
  const paidAt = p.paidAt ?? all.find((x) => x.checkoutId === p.checkoutId)?.paidAt;
  const others = all.filter((x) => x.checkoutId !== p.checkoutId && now - x.startedAt < REMEMBER_MS);
  writePendingCheckouts(storage, uid, [...others, paidAt === undefined ? p : { ...p, stage: 'paid', paidAt }]);
}

export function forgetPendingCheckout(storage: KeyStore | null | undefined, uid: string | null | undefined, checkoutId: string): void {
  if (!uid) return;
  writePendingCheckouts(storage, uid, readPendingCheckouts(storage, uid).filter((p) => p.checkoutId !== checkoutId));
}

function isShopperKey(key: string): boolean {
  return key === CHECKOUT_DRAFT_PREFIX || key.startsWith(`${CHECKOUT_DRAFT_PREFIX}:`)
    || key === CHECKOUT_ATTEMPT_PREFIX || key.startsWith(`${CHECKOUT_ATTEMPT_PREFIX}:`);
}

/** Remove every checkout draft (any user, plus the old unkeyed one) and the
 *  remembered PIN. Leaves the cart, cookie consent and everything else. */
export function clearPerUserStorage(local: KeyStore | null | undefined, session: KeyStore | null | undefined): void {
  for (const store of [session, local]) {
    if (!store) continue;
    try {
      const drop: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k && isShopperKey(k)) drop.push(k);
      }
      drop.forEach((k) => store.removeItem(k));
    } catch { /* private mode */ }
  }
  try { local?.removeItem(PIN_STORAGE_KEY); } catch { /* private mode */ }
}

/** window.localStorage / sessionStorage, or null where they can't be used. */
export function browserStores(): { local: KeyStore | null; session: KeyStore | null } {
  if (typeof window === 'undefined') return { local: null, session: null };
  let local: KeyStore | null = null;
  let session: KeyStore | null = null;
  try { local = window.localStorage; } catch { /* blocked */ }
  try { session = window.sessionStorage; } catch { /* blocked */ }
  return { local, session };
}
