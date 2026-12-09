import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { KeyStore } from '../../src/lib/userStorage';

/**
 * A reload, a killed tab, or a UPI app switch must reuse the same checkout
 * attempt. These tests cover the pure rules; Checkout.tsx only stores and
 * applies them. There is no DOM here.
 */

vi.mock('../../src/lib/supabase', () => ({
  API_URL: 'https://admin.example.test',
  supabase: {},
}));

const {
  attemptExpired, attemptForCart, lockHeldAfter, parseAttempt, planOrderResume, planStoredAttempt,
  resumeDecision, serialiseAttempt, tryBeginSubmit, unfinishedPaymentNotice, withCreatedOrder,
} = await import('../../src/lib/checkout');
const {
  CHECKOUT_ATTEMPT_PREFIX, checkoutAttemptKey, clearCheckoutAttempt, readCheckoutAttempt,
  writeCheckoutAttempt,
} = await import('../../src/lib/userStorage');

const read = (rel: string) => readFileSync(path.resolve(__dirname, '../..', rel), 'utf8');

const KEY = 'chk_abcdefghij';

function attempt(over: Record<string, unknown> = {}) {
  return { key: KEY, signature: 'cart', ...over };
}

class FakeStore implements KeyStore {
  m = new Map<string, string>();
  get length() { return this.m.size; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
}

describe('serialiseAttempt / parseAttempt', () => {
  it('round-trips the attempt and stores nothing but its own fields', () => {
    const full = attempt({
      placedAt: 1_700_000_000_000,
      paymentMethod: 'prepaid' as const,
      orderId: 'ord-1',
      orderNumber: 'C36-1001',
      amount: 315400,
      holdExpiresAt: '2026-12-09T10:30:00.000Z',
    });
    const raw = serialiseAttempt(Object.assign({ ...full }, { email: 'shopper@example.com', token: 'sekret' }));
    expect(parseAttempt(raw)).toEqual(full);
    expect(raw).not.toContain('shopper@example.com');
    expect(raw).not.toContain('sekret');
    expect(parseAttempt(serialiseAttempt({ key: KEY, signature: '' }))).toEqual({ key: KEY, signature: '' });
  });

  it('returns null for garbage, wrong types, a bad key, or another user id, and never throws', () => {
    const junk = [
      '',
      '{',
      'null',
      '[]',
      '0',
      '"chk_abcdefghij"',
      'coco36.checkout-attempt:someone-else',
      JSON.stringify({ key: 'short', signature: 'cart' }),
      JSON.stringify({ key: 'has space', signature: 'cart' }),
      JSON.stringify({ key: 'x'.repeat(65), signature: 'cart' }),
      JSON.stringify({ key: KEY, signature: 1 }),
      JSON.stringify({ key: KEY, signature: 'cart', amount: '100' }),
      JSON.stringify({ key: KEY, signature: 'cart', placedAt: '1' }),
      JSON.stringify({ key: KEY, signature: 'cart', orderId: 12 }),
      JSON.stringify({ key: KEY, signature: 'cart', paymentMethod: 'upi' }),
      JSON.stringify({ key: KEY, signature: 'cart', holdExpiresAt: 123 }),
      JSON.stringify({ key: KEY, signature: 'cart', uid: 'someone-else' }),
      JSON.stringify({ key: KEY, signature: 'cart', email: 'a@b.c' }),
    ];
    for (const raw of junk) {
      expect(() => parseAttempt(raw)).not.toThrow();
      expect(parseAttempt(raw)).toBeNull();
    }
    expect(() => parseAttempt(undefined as unknown as string)).not.toThrow();
    expect(parseAttempt(undefined as unknown as string)).toBeNull();
  });
});

describe('attemptExpired', () => {
  const placedAt = Date.parse('2026-12-09T10:00:00.000Z');
  const holdExpiresAt = '2026-12-09T10:30:00.000Z';
  const expires = Date.parse(holdExpiresAt);

  it('is false before holdExpiresAt and true at and after it', () => {
    const stored = attempt({ placedAt, holdExpiresAt });
    expect(attemptExpired(stored, expires - 1)).toBe(false);
    expect(attemptExpired(stored, expires)).toBe(true);
    expect(attemptExpired(stored, expires + 1)).toBe(true);
  });

  it('uses holdExpiresAt even when placedAt plus the hold would still be open', () => {
    const stored = attempt({ placedAt: expires, holdExpiresAt });
    expect(attemptExpired(stored, expires, 120)).toBe(true);
  });

  it('falls back to placedAt plus the default hold when the server sent no expiry', () => {
    const stored = attempt({ placedAt });
    expect(attemptExpired(stored, placedAt + 30 * 60_000 - 1)).toBe(false);
    expect(attemptExpired(stored, placedAt + 30 * 60_000)).toBe(true);
  });

  it('uses a custom hold in minutes for that fallback, and 30 when the minutes are not a real hold', () => {
    const stored = attempt({ placedAt });
    expect(attemptExpired(stored, placedAt + 10 * 60_000 - 1, 10)).toBe(false);
    expect(attemptExpired(stored, placedAt + 10 * 60_000, 10)).toBe(true);
    expect(attemptExpired(stored, placedAt + 45 * 60_000 - 1, 45)).toBe(false);
    expect(attemptExpired(stored, placedAt + 45 * 60_000, 45)).toBe(true);
    expect(attemptExpired(stored, placedAt + 30 * 60_000 - 1, 9)).toBe(false);
    expect(attemptExpired(stored, placedAt + 30 * 60_000, 9)).toBe(true);
  });

  it('is not expired when the order has not been placed yet', () => {
    expect(attemptExpired(attempt(), placedAt)).toBe(false);
  });

  it('falls back to placedAt when holdExpiresAt is not a time', () => {
    const stored = attempt({ placedAt, holdExpiresAt: 'soon' });
    expect(attemptExpired(stored, placedAt + 30 * 60_000 - 1)).toBe(false);
    expect(attemptExpired(stored, placedAt + 30 * 60_000)).toBe(true);
  });
});

describe('resumeDecision', () => {
  const stored = attempt({ orderId: 'ord-1' });

  it('keeps a placed order as placed', () => {
    expect(resumeDecision({ status: 'placed', cancelReason: null }, stored)).toBe('placed');
  });

  it('treats confirmed and every later status, including returned, as confirmed', () => {
    for (const status of ['confirmed', 'packed', 'shipped', 'delivered', 'returned']) {
      expect(resumeDecision({ status, cancelReason: null }, stored)).toBe('confirmed');
    }
  });

  it('treats a cancelled order as cancelled', () => {
    expect(resumeDecision({ status: 'cancelled', cancelReason: 'Payment not completed in time' }, stored)).toBe('cancelled');
  });

  it('is unknown when the read failed or the status is not one we know', () => {
    expect(resumeDecision(null, stored)).toBe('unknown');
    expect(resumeDecision({ status: 'nope', cancelReason: null }, stored)).toBe('unknown');
    expect(resumeDecision({ status: 'placed', cancelReason: null }, null)).toBe('unknown');
  });
});

describe('resume plan', () => {
  const placedAt = Date.parse('2026-12-09T10:00:00.000Z');
  const stored = attempt({ placedAt, orderId: 'ord-1', orderNumber: 'C36-1001', amount: 1000 });

  it('reads an open attempt that has an order, keeps one that does not, and drops an expired one', () => {
    expect(planStoredAttempt(null, placedAt)).toEqual({ action: 'ignore' });
    expect(planStoredAttempt(attempt({ placedAt }), placedAt).action).toBe('keep');
    expect(planStoredAttempt(stored, placedAt).action).toBe('read');
    expect(planStoredAttempt(stored, placedAt + 30 * 60_000)).toEqual({ action: 'clear', key: KEY });
    expect(planStoredAttempt(stored, placedAt + 10 * 60_000, 10)).toEqual({ action: 'clear', key: KEY });
  });

  it('polls a placed order before telling the shopper to pay again', () => {
    const order = { status: 'placed', cancelReason: null };
    expect(planOrderResume(order, stored)).toBe('poll');
    expect(planOrderResume(order, stored, 'pending')).toBe('pay-again');
    expect(planOrderResume(order, stored, 'confirmed')).toBe('confirmed');
    expect(planOrderResume(order, stored, 'cancelled')).toBe('clear');
    expect(planOrderResume(order, stored, 'stopped')).toBe('keep');
  });

  it('confirms, clears, or keeps from the first read without polling', () => {
    expect(planOrderResume({ status: 'shipped', cancelReason: null }, stored)).toBe('confirmed');
    expect(planOrderResume({ status: 'cancelled', cancelReason: null }, stored)).toBe('clear');
    expect(planOrderResume(null, stored)).toBe('keep');
  });
});

describe('withCreatedOrder', () => {
  it('keeps the key and adds only the order fields the server returned', () => {
    const next = withCreatedOrder(attempt({ signature: 'sig', placedAt: 5 }), {
      orderId: 'ord-9',
      orderNumber: 'C36-9',
      amount: 1500,
      holdExpiresAt: '2026-12-09T10:30:00.000Z',
      email: 'a@b.c',
      razorpayOrderId: 'order_rzp',
    });
    expect(next).toEqual(attempt({
      signature: 'sig',
      placedAt: 5,
      orderId: 'ord-9',
      orderNumber: 'C36-9',
      amount: 1500,
      holdExpiresAt: '2026-12-09T10:30:00.000Z',
    }));
  });

  it('leaves a previous amount in place when the payload field is the wrong type', () => {
    const next = withCreatedOrder(attempt({ amount: 10 }), { amount: '10', orderId: '' });
    expect(next.amount).toBe(10);
    expect(next.orderId).toBeUndefined();
  });
});

describe('unfinished payment notice', () => {
  it('names the order and tells the shopper not to pay twice', () => {
    expect(unfinishedPaymentNotice('C36-1001')).toBe(
      "You have an unfinished payment for order C36-1001. Tap Pay again to continue; don't pay twice.",
    );
  });
});

describe('submit lock', () => {
  const exits = ['validation', 'refusal', 'error', 'dismiss', 'failed', 'success'] as const;

  it('a second call while the lock is held does not start', () => {
    const first = tryBeginSubmit(false);
    expect(first).toEqual({ held: true, started: true });
    expect(tryBeginSubmit(first.held)).toEqual({ held: true, started: false });
  });

  it('releases after validation, refusal, a thrown error, dismiss, payment failure, and success', () => {
    for (const exit of exits) {
      const begun = tryBeginSubmit(false);
      expect(begun.started).toBe(true);
      expect(lockHeldAfter(exit)).toBe(false);
      expect(tryBeginSubmit(lockHeldAfter(exit)).started).toBe(true);
    }
  });

  it('stays held while the Razorpay window is open', () => {
    expect(lockHeldAfter('modal-open')).toBe(true);
    expect(tryBeginSubmit(true).started).toBe(false);
  });
});

describe('attemptForCart', () => {
  it('mints a new key when the signature changes and drops the stored order', () => {
    const next = attemptForCart(attempt({
      signature: 'old',
      placedAt: 5,
      paymentMethod: 'prepaid' as const,
      orderId: 'ord-1',
      orderNumber: 'C36-1',
      amount: 100,
      holdExpiresAt: '2026-12-09T10:30:00.000Z',
    }), 'new-sig');
    expect(next.key).not.toBe(KEY);
    expect(next.signature).toBe('new-sig');
    expect(next.orderId).toBeUndefined();
    expect(next.orderNumber).toBeUndefined();
    expect(next.amount).toBeUndefined();
    expect(next.holdExpiresAt).toBeUndefined();
    expect(next.placedAt).toBeUndefined();
    expect(next.paymentMethod).toBeUndefined();
  });
});

describe('checkout attempt storage', () => {
  const full = attempt({
    placedAt: 50,
    paymentMethod: 'cod' as const,
    orderId: 'ord-1',
    orderNumber: 'C36-1',
    amount: 200,
    holdExpiresAt: '2026-12-09T10:30:00.000Z',
  });

  it('is keyed by user id in localStorage and one user never reads another', () => {
    const local = new FakeStore();
    writeCheckoutAttempt(local, 'owner', full);
    expect(checkoutAttemptKey('owner')).toBe(`${CHECKOUT_ATTEMPT_PREFIX}:owner`);
    expect(CHECKOUT_ATTEMPT_PREFIX).toBe('coco36.checkout-attempt');
    expect(readCheckoutAttempt(local, 'owner')).toEqual(full);
    expect(readCheckoutAttempt(local, 'other')).toBeNull();
    expect(readCheckoutAttempt(local, null)).toBeNull();
    expect(local.getItem(checkoutAttemptKey('owner'))).not.toContain('@');
    clearCheckoutAttempt(local, 'other');
    expect(readCheckoutAttempt(local, 'owner')).toEqual(full);
    clearCheckoutAttempt(local, 'owner');
    expect(readCheckoutAttempt(local, 'owner')).toBeNull();
  });

  it('does not throw when storage rejects the read, write, or clear', () => {
    const quota = new FakeStore();
    quota.setItem = () => { throw new Error('QuotaExceededError'); };
    quota.getItem = () => { throw new Error('SecurityError'); };
    expect(() => writeCheckoutAttempt(quota, 'u1', full)).not.toThrow();
    expect(readCheckoutAttempt(quota, 'u1')).toBeNull();
    const blocked = new FakeStore();
    blocked.removeItem = () => { throw new Error('blocked'); };
    expect(() => clearCheckoutAttempt(blocked, 'u1')).not.toThrow();
    expect(() => writeCheckoutAttempt(null, 'u1', full)).not.toThrow();
  });
});

describe('checkout wiring', () => {
  const src = read('src/pages/Checkout.tsx');

  it('persists the attempt after the signature is applied and clears it wherever a new key is minted', () => {
    const start = src.indexOf('const handleSubmit');
    const submit = src.slice(start, src.indexOf('if (authLoading)', start));
    const saved = submit.indexOf('attempt.current = attemptForCart(attempt.current, sig);');
    expect(saved).toBeGreaterThan(-1);
    expect(submit.indexOf('writeCheckoutAttempt(browserStores().local, uid, attempt.current);', saved)).toBeGreaterThan(saved);
    expect(submit).toContain('withCreatedOrder(attempt.current');
    expect(src).toContain('clearCheckoutAttempt(browserStores().local, uid)');
    const fresh = src.slice(src.indexOf('const freshAttempt'), src.indexOf('const freshAttempt') + 240);
    expect(fresh).toContain('clearCheckoutAttempt(browserStores().local, uid)');
  });

  it('takes the submit lock before any await and releases it on every exit', () => {
    const start = src.indexOf('const handleSubmit');
    const submit = src.slice(start, src.indexOf('if (authLoading)', start));
    const claimAt = submit.indexOf('tryBeginSubmit(submitLock.current)');
    const authAt = submit.indexOf('await authHeader()');
    expect(claimAt).toBeGreaterThan(-1);
    expect(authAt).toBeGreaterThan(claimAt);
    expect(submit.indexOf('setError(null)')).toBeGreaterThan(claimAt);
    expect(submit).toContain('if (!claim.started) return;');
    expect(submit).toContain("submitLock.current = lockHeldAfter('dismiss')");
    expect(submit).toContain("submitLock.current = lockHeldAfter('failed')");
    expect(submit).toContain("submitLock.current = lockHeldAfter('success')");
    expect(submit).toContain("submitLock.current = lockHeldAfter('error')");
    expect(src).not.toContain('too_many_open_orders');
  });

  it('resumes from localStorage with the existing order read and confirm poll before the pay-again notice', () => {
    const hook = read('src/pages/useCheckoutResume.ts');
    expect(src).toContain('useCheckoutResume(');
    expect(src).toContain('phase="checking"');
    expect(src).toContain('{resume.notice ? (');
    expect(hook).toContain('readCheckoutAttempt(browserStores().local, uid)');
    expect(hook).toContain('readOwnOrderCheckout(supabase,');
    expect(hook).toContain('pollUntilPaymentConfirmed(');
    expect(hook).toContain('unfinishedPaymentNotice(');
    expect(hook).toContain('planOrderResume(');
    expect(hook).toContain('planStoredAttempt(');
    expect(hook).not.toContain('timeoutMs');
    expect(hook).toContain('browserStores().local');
    expect(hook).not.toContain('browserStores().session');
  });
});
