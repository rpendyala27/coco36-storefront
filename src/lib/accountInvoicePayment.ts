import { authHeader } from './apiAuth';
import type { InvoicePayment } from './invoicePaymentLabel';

/**
 * A7a · GET /api/account/invoice-payment. Null when signed out or the read
 * fails: the invoice page then prints no tax invoice rather than a wrong
 * payment line (as the admin invoice does).
 */
export async function fetchInvoicePayments(
  orderId: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<InvoicePayment[] | null> {
  if (!orderId || !token) return null;
  try {
    const res = await fetchImpl(`/api/account/invoice-payment?orderId=${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const body = await res.json() as { payments?: unknown };
    if (!Array.isArray(body.payments)) return null;
    const text = (v: unknown) => (typeof v === 'string' ? v : null);
    return body.payments.flatMap((row) => {
      if (!row || typeof row !== 'object') return [];
      const r = row as Record<string, unknown>;
      return [{ gateway: text(r.gateway), method: text(r.method), status: text(r.status) }];
    });
  } catch {
    return null;
  }
}

/** For the signed-in shopper's current session. */
export async function loadOwnInvoicePayments(orderId: string): Promise<InvoicePayment[] | null> {
  const auth = await authHeader().catch(() => null);
  const token = auth?.Authorization.startsWith('Bearer ') ? auth.Authorization.slice('Bearer '.length) : '';
  return fetchInvoicePayments(orderId, token);
}
