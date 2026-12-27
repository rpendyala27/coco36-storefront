/**
 * A7a · payment rows for the customer's tax invoice.
 *
 * payments has RLS and no customer policy, so the browser cannot read it. This
 * route checks the shopper's Supabase access token, confirms with the service
 * role that the order is theirs, then returns gateway, method and status of
 * that order's payments. Ids, amounts and gateway references stay here.
 */

import type { InvoicePayment } from '../src/lib/invoicePaymentLabel.js';
import { serviceCredentials, type ServiceEnv } from './notifyStore.js';
import { READ_TIMEOUT_MS, userIdFromBearer } from './accountRefunds.js';
import { reportServerException } from './sentry.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Columns the service role may read from payments. */
export const PAYMENT_SELECT = 'gateway,method,status';

async function rest(env: ServiceEnv, path: string, fetchImpl: typeof fetch): Promise<unknown> {
  const creds = serviceCredentials(env);
  if (!creds) throw new Error('unconfigured');
  const res = await fetchImpl(`${creds.url}/rest/v1/${path}`, {
    headers: { apikey: creds.key, Authorization: `Bearer ${creds.key}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`account/invoice-payment: PostgREST ${res.status}`);
  return res.json();
}

const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function project(row: unknown): InvoicePayment | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  return { gateway: text(r.gateway), method: text(r.method), status: text(r.status) };
}

export interface InvoicePaymentRequest {
  authorization?: string;
  orderId: string | null;
  env: ServiceEnv;
  fetchImpl?: typeof fetch;
}

type Result =
  | { status: 200; body: { payments: InvoicePayment[] } }
  | { status: 400 | 401 | 404 | 503; body: { error: string } };

export async function handleAccountInvoicePayment(req: InvoicePaymentRequest): Promise<Result> {
  const raw = req.orderId ?? '';
  if (!UUID.test(raw)) return { status: 400, body: { error: 'Check the order and try again.' } };
  const fetchImpl = req.fetchImpl ?? fetch;
  const who = await userIdFromBearer(req.authorization, req.env, fetchImpl);
  if ('status' in who) return { status: who.status, body: who.body };
  // Postgres matches a uuid in any case and returns it lower-case.
  const orderId = raw.toLowerCase();
  if (!serviceCredentials(req.env)) {
    // A manual order's tax invoice cannot print without this read: say why.
    console.error('[account/invoice-payment] SUPABASE_SERVICE_ROLE_KEY or SUPABASE_URL is not set');
    return { status: 503, body: { error: 'Payment details are not available yet.' } };
  }
  try {
    const id = encodeURIComponent(orderId);
    const orders = await rest(
      req.env,
      `orders?select=id&id=eq.${id}&customer_id=eq.${encodeURIComponent(who.userId)}&deleted_at=is.null`,
      fetchImpl,
    );
    const owned = Array.isArray(orders) && orders.some((row) => (row as { id?: unknown } | null)?.id === orderId);
    if (!owned) return { status: 404, body: { error: 'Order not found.' } };
    const rows = await rest(req.env, `payments?select=${PAYMENT_SELECT}&order_id=eq.${id}`, fetchImpl);
    if (!Array.isArray(rows)) throw new Error('shape');
    return { status: 200, body: { payments: rows.flatMap((row) => project(row) ?? []) } };
  } catch (err) {
    await reportServerException(err);
    return { status: 503, body: { error: 'Payment details are not available yet.' } };
  }
}
