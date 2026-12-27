import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { invoicePaymentLabel } from '../../src/lib/invoicePaymentLabel';
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('../../src/lib/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: session.token ? { access_token: session.token } : null } }) } },
  isSupabaseConfigured: true,
  API_URL: '',
}));

import { fetchInvoicePayments, loadOwnInvoicePayments } from '../../src/lib/accountInvoicePayment';
import {
  PAYMENT_SELECT,
  handleAccountInvoicePayment,
} from '../../server/accountInvoicePayment';

/**
 * A7a · the payment line on the customer's tax invoice is the admin's
 * (admin lib/orders/manual-status.ts invoicePaymentLabel, P48 S12). payments
 * has RLS and no customer policy, so the rows come from
 * GET /api/account/invoice-payment, which checks the shopper's token and reads
 * with the service role only that shopper's order.
 */

const USER = '11111111-1111-4111-8111-111111111111';
const OWN = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';

const ENV = {
  SUPABASE_URL: 'https://db.example.test',
  SUPABASE_ANON_KEY: 'anon-public',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-test',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('invoice payment label: the same cases and words as the admin invoice', () => {
  it('online, COD, offline methods and credit', () => {
    expect(invoicePaymentLabel({ payment_method: 'prepaid' }, [{ gateway: 'razorpay', method: 'card', status: 'captured' }])).toBe('Paid online');
    expect(invoicePaymentLabel({ payment_method: 'cod' }, [{ gateway: 'cod', status: 'created' }])).toBe('Cash on Delivery');
    expect(invoicePaymentLabel({ payment_method: 'prepaid' }, [{ gateway: 'offline', method: 'cash', status: 'captured' }])).toBe('Paid by cash');
    expect(invoicePaymentLabel({ payment_method: 'prepaid' }, [{ gateway: 'offline', method: 'upi', status: 'captured' }])).toBe('Paid by UPI');
    expect(invoicePaymentLabel({ payment_method: 'prepaid' }, [{ gateway: 'offline', method: 'bank_transfer', status: 'captured' }])).toBe('Paid by bank transfer');
    expect(invoicePaymentLabel({ payment_method: 'credit' }, [{ gateway: 'offline', method: 'credit', status: 'created' }])).toBe('Credit · Unpaid');
    expect(invoicePaymentLabel({ payment_method: 'credit' }, [{ gateway: 'offline', method: 'bank_transfer', status: 'captured' }])).toBe('Credit · Paid by bank transfer');
    expect(invoicePaymentLabel({ payment_method: 'credit' }, [{ gateway: 'offline', method: 'cash', status: 'captured' }])).toBe('Credit · Paid by cash');
    expect(invoicePaymentLabel({ payment_method: 'credit' }, [{ gateway: 'offline', method: 'upi', status: 'captured' }])).toBe('Credit · Paid by UPI');
  });

  it('a paid order that was refunded in full still says how it was paid', () => {
    const upi = { gateway: 'offline', method: 'upi', status: 'refunded' };
    expect(invoicePaymentLabel({ payment_method: 'credit' }, [upi])).toBe('Credit · Paid by UPI');
    expect(invoicePaymentLabel({ payment_method: 'credit' }, [{ gateway: 'offline', method: 'credit', status: 'cancelled' }, upi])).toBe('Credit · Paid by UPI');
    expect(invoicePaymentLabel({ payment_method: 'credit' }, [upi, { ...upi, method: 'cash', status: 'captured' }])).toBe('Credit · Paid by cash');
    expect(invoicePaymentLabel({ payment_method: 'prepaid' }, [upi])).toBe('Paid by UPI');
    expect(invoicePaymentLabel({ payment_method: 'prepaid' }, [{ gateway: 'razorpay', method: 'card', status: 'refunded' }])).toBe('Paid online');
    // Owed and then cancelled was never paid.
    expect(invoicePaymentLabel({ payment_method: 'credit' }, [{ gateway: 'offline', method: 'credit', status: 'cancelled' }])).toBe('Credit · Unpaid');
  });

  it('no payment row keeps the old rule', () => {
    expect(invoicePaymentLabel({ payment_method: 'cod' }, [])).toBe('Cash on Delivery');
    expect(invoicePaymentLabel({ payment_method: 'prepaid' }, [])).toBe('Paid online');
  });

  it('a failed or cancelled row does not decide the line', () => {
    expect(invoicePaymentLabel({ payment_method: 'prepaid' }, [
      { gateway: 'razorpay', method: 'card', status: 'failed' },
      { gateway: 'offline', method: 'upi', status: 'captured' },
    ])).toBe('Paid by UPI');
    expect(invoicePaymentLabel({ payment_method: 'credit' }, [
      { gateway: 'offline', method: 'credit', status: 'cancelled' },
      { gateway: 'offline', method: 'credit', status: 'created' },
    ])).toBe('Credit · Unpaid');
  });
});

describe('GET /api/account/invoice-payment', () => {
  function fakeDb(opts: { owner?: string; payments?: unknown[]; userId?: string | null; paymentsStatus?: number } = {}) {
    const calls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? '';
      if (url.endsWith('/auth/v1/user')) {
        if (opts.userId === null || auth !== 'Bearer good-token') return json({ msg: 'bad jwt' }, 401);
        return json({ id: opts.userId ?? USER });
      }
      expect(auth).toBe('Bearer service-role-test');
      if (url.includes('/rest/v1/orders?')) {
        const u = new URL(url);
        const owner = opts.owner ?? USER;
        const own = u.searchParams.get('customer_id') === `eq.${owner}` && u.searchParams.get('id') === `eq.${OWN}`;
        return json(own ? [{ id: OWN }] : []);
      }
      if (url.includes('/rest/v1/payments?')) {
        if (opts.paymentsStatus) return json({ message: 'boom' }, opts.paymentsStatus);
        return json(opts.payments ?? []);
      }
      return json({ message: 'unexpected' }, 500);
    }) as typeof fetch;
    return { calls, fetchImpl };
  }

  it('returns only gateway, method and status for the shopper\'s own order', async () => {
    const { calls, fetchImpl } = fakeDb({
      payments: [{ gateway: 'offline', method: 'cash', status: 'captured', gateway_payment_id: 'pay_secret', amount_paise: 1050 }],
    });
    const res = await handleAccountInvoicePayment({ authorization: 'Bearer good-token', orderId: OWN, env: ENV, fetchImpl });
    expect(res).toEqual({ status: 200, body: { payments: [{ gateway: 'offline', method: 'cash', status: 'captured' }] } });
    const ordersRead = new URL(calls.find((c) => c.includes('/rest/v1/orders?'))!);
    expect(ordersRead.searchParams.get('select')).toBe('id');
    expect(ordersRead.searchParams.get('customer_id')).toBe(`eq.${USER}`);
    // As RLS customers_read_own_orders: a deleted order is not theirs to read.
    expect(ordersRead.searchParams.get('deleted_at')).toBe('is.null');
    const paymentsRead = new URL(calls.find((c) => c.includes('/rest/v1/payments?'))!);
    expect(paymentsRead.searchParams.get('select')).toBe('gateway,method,status');
    expect(paymentsRead.searchParams.get('order_id')).toBe(`eq.${OWN}`);
  });

  it('an upper-case order id is the same order (Postgres returns uuids lower-case)', async () => {
    const HEX = 'abcdef12-3456-4789-8abc-def012345678';
    const asked: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/user')) return json({ id: USER });
      asked.push(url);
      if (url.includes('/rest/v1/orders?')) return json([{ id: HEX }]);
      return json([{ gateway: 'offline', method: 'upi', status: 'captured' }]);
    }) as typeof fetch;
    const res = await handleAccountInvoicePayment({ authorization: 'Bearer good-token', orderId: HEX.toUpperCase(), env: ENV, fetchImpl });
    expect(res).toEqual({ status: 200, body: { payments: [{ gateway: 'offline', method: 'upi', status: 'captured' }] } });
    expect(asked.every((url) => url.includes(HEX) && !url.includes(HEX.toUpperCase()))).toBe(true);
  });

  it('names its columns: no *, no ids, no amounts', () => {
    expect(PAYMENT_SELECT).toBe('gateway,method,status');
  });

  it('404 for an order the token does not own, and the payments table is not read', async () => {
    const { calls, fetchImpl } = fakeDb({ owner: OTHER });
    const res = await handleAccountInvoicePayment({ authorization: 'Bearer good-token', orderId: OWN, env: ENV, fetchImpl });
    expect(res.status).toBe(404);
    expect(calls.some((c) => c.includes('/rest/v1/payments'))).toBe(false);
  });

  it('401 without a valid token, before any database read', async () => {
    for (const authorization of [undefined, '', 'Bearer bad-token', 'Basic good-token']) {
      const { calls, fetchImpl } = fakeDb();
      const res = await handleAccountInvoicePayment({ authorization, orderId: OWN, env: ENV, fetchImpl });
      expect(res.status).toBe(401);
      expect(calls.some((c) => c.includes('/rest/v1/'))).toBe(false);
    }
  });

  it('400 for an order id that is not a uuid', async () => {
    for (const orderId of [null, '', 'SO-0001', `${OWN},${OTHER}`, `${OWN}&customer_id=eq.${OTHER}`]) {
      const { calls, fetchImpl } = fakeDb();
      const res = await handleAccountInvoicePayment({ authorization: 'Bearer good-token', orderId, env: ENV, fetchImpl });
      expect(res.status).toBe(400);
      expect(calls).toEqual([]);
    }
  });

  it('503 when the service role is missing or the read fails', async () => {
    const { fetchImpl } = fakeDb();
    const unset = await handleAccountInvoicePayment({
      authorization: 'Bearer good-token', orderId: OWN, env: { ...ENV, SUPABASE_SERVICE_ROLE_KEY: '' }, fetchImpl,
    });
    expect(unset.status).toBe(503);
    const broken = fakeDb({ paymentsStatus: 500 });
    const failed = await handleAccountInvoicePayment({ authorization: 'Bearer good-token', orderId: OWN, env: ENV, fetchImpl: broken.fetchImpl });
    expect(failed.status).toBe(503);
  });

  it('the user id comes only from the token: nothing in the request names it', () => {
    const route = readFileSync(path.resolve(__dirname, '../../api/account/invoice-payment.ts'), 'utf8');
    expect(route).toMatch(/searchParams\.get\('orderId'\)/);
    expect(route).not.toMatch(/customer_id|userId|user_id|customerId/);
    const vercel = JSON.parse(readFileSync(path.resolve(__dirname, '../../vercel.json'), 'utf8'));
    expect(vercel.functions['api/account/invoice-payment.ts']).toEqual({ maxDuration: 10 });
  });
});

describe('fetchInvoicePayments (browser)', () => {
  it('sends the bearer token and keeps only gateway, method and status', async () => {
    let seen: { url: string; auth: string } | null = null;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seen = { url: String(input), auth: (init?.headers as Record<string, string>).Authorization };
      return json({ payments: [{ gateway: 'offline', method: 'upi', status: 'captured', extra: 'x' }, 'junk'] });
    }) as typeof fetch;
    expect(await fetchInvoicePayments(OWN, 'tok', fetchImpl)).toEqual([{ gateway: 'offline', method: 'upi', status: 'captured' }]);
    expect(seen).toEqual({ url: `/api/account/invoice-payment?orderId=${OWN}`, auth: 'Bearer tok' });
  });

  it('null (do not print) when signed out, refused, failed or malformed', async () => {
    const reply = (body: unknown, status = 200) => (async () => json(body, status)) as typeof fetch;
    expect(await fetchInvoicePayments(OWN, '', reply({ payments: [] }))).toBeNull();
    expect(await fetchInvoicePayments(OWN, 'tok', reply({ error: 'x' }, 404))).toBeNull();
    expect(await fetchInvoicePayments(OWN, 'tok', reply({ error: 'x' }, 503))).toBeNull();
    expect(await fetchInvoicePayments(OWN, 'tok', reply({ payments: 'nope' }))).toBeNull();
    expect(await fetchInvoicePayments(OWN, 'tok', (async () => { throw new Error('offline'); }) as typeof fetch)).toBeNull();
    expect(await fetchInvoicePayments(OWN, 'tok', reply({ payments: [] }))).toEqual([]);
  });
});

describe('loadOwnInvoicePayments (browser, signed-in session)', () => {
  it('sends the session token; signed out it asks nothing and returns null', async () => {
    const seen: string[] = [];
    vi.stubGlobal('fetch', (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seen.push((init?.headers as Record<string, string>).Authorization);
      return json({ payments: [{ gateway: 'offline', method: 'cash', status: 'captured' }] });
    }) as typeof fetch);
    try {
      session.token = 'session-token';
      expect(await loadOwnInvoicePayments(OWN)).toEqual([{ gateway: 'offline', method: 'cash', status: 'captured' }]);
      expect(seen).toEqual(['Bearer session-token']);
      session.token = null;
      expect(await loadOwnInvoicePayments(OWN)).toBeNull();
      expect(seen).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
