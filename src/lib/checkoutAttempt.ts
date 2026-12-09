import type { CheckoutAttempt } from './checkout';

/** Same shape the admin API accepts for an idempotency key. */
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;

const ATTEMPT_KEYS = new Set([
  'key', 'signature', 'placedAt', 'paymentMethod', 'orderId', 'orderNumber', 'amount', 'holdExpiresAt',
]);

/** JSON for localStorage. Only the attempt fields; email and tokens are dropped. */
export function serialiseAttempt(attempt: CheckoutAttempt): string {
  const out: Record<string, string | number> = { key: attempt.key, signature: attempt.signature };
  if (typeof attempt.placedAt === 'number' && Number.isFinite(attempt.placedAt)) out.placedAt = attempt.placedAt;
  if (attempt.paymentMethod === 'prepaid' || attempt.paymentMethod === 'cod') out.paymentMethod = attempt.paymentMethod;
  if (typeof attempt.orderId === 'string' && attempt.orderId) out.orderId = attempt.orderId;
  if (typeof attempt.orderNumber === 'string' && attempt.orderNumber) out.orderNumber = attempt.orderNumber;
  if (typeof attempt.amount === 'number' && Number.isInteger(attempt.amount) && attempt.amount >= 0) out.amount = attempt.amount;
  if (typeof attempt.holdExpiresAt === 'string' && Number.isFinite(Date.parse(attempt.holdExpiresAt))) {
    out.holdExpiresAt = attempt.holdExpiresAt;
  }
  return JSON.stringify(out);
}

/** Stored attempt, or null when the payload is malformed. Never throws. */
export function parseAttempt(raw: string): CheckoutAttempt | null {
  try {
    if (typeof raw !== 'string') return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (!ATTEMPT_KEYS.has(key)) return null;
    }
    if (typeof record.key !== 'string' || !IDEMPOTENCY_KEY_RE.test(record.key)) return null;
    if (typeof record.signature !== 'string') return null;
    const attempt: CheckoutAttempt = { key: record.key, signature: record.signature };
    if ('placedAt' in record) {
      if (typeof record.placedAt !== 'number' || !Number.isFinite(record.placedAt)) return null;
      attempt.placedAt = record.placedAt;
    }
    if ('paymentMethod' in record) {
      if (record.paymentMethod !== 'prepaid' && record.paymentMethod !== 'cod') return null;
      attempt.paymentMethod = record.paymentMethod;
    }
    if ('orderId' in record) {
      if (typeof record.orderId !== 'string' || !record.orderId) return null;
      attempt.orderId = record.orderId;
    }
    if ('orderNumber' in record) {
      if (typeof record.orderNumber !== 'string' || !record.orderNumber) return null;
      attempt.orderNumber = record.orderNumber;
    }
    if ('amount' in record) {
      if (typeof record.amount !== 'number' || !Number.isInteger(record.amount) || record.amount < 0) return null;
      attempt.amount = record.amount;
    }
    if ('holdExpiresAt' in record) {
      if (typeof record.holdExpiresAt !== 'string' || !Number.isFinite(Date.parse(record.holdExpiresAt))) return null;
      attempt.holdExpiresAt = record.holdExpiresAt;
    }
    return attempt;
  } catch {
    return null;
  }
}
