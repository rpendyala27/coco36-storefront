import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleAccountInvoicePayment } from '../../server/accountInvoicePayment.js';
import type { ServiceEnv } from '../../server/notifyStore.js';
import { withSentry } from '../../server/sentry.js';

/**
 * GET /api/account/invoice-payment?orderId=<uuid>
 * Gateway, method and status of the signed-in shopper's payments for their own
 * order, for the payment line on the tax invoice (A7a). The shopper comes from
 * the bearer token only. See server/accountInvoicePayment.ts.
 */
async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }
  const url = new URL(req.url ?? '/', 'http://localhost');
  const result = await handleAccountInvoicePayment({
    authorization: header(req, 'authorization'),
    orderId: url.searchParams.get('orderId'),
    env: process.env as ServiceEnv,
  });
  res.statusCode = result.status;
  res.end(JSON.stringify(result.body));
}

export default withSentry(handler);

function header(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}
