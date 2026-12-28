/**
 * What a shopper reads when checkout/start or orders/create refuses. The
 * server's own sentence only for codes whose sentence is written for shoppers;
 * anything else could be internal text.
 */
export const SIGN_IN_AGAIN_MESSAGE = 'Your session has expired. Please sign in again to place the order.';
export const PAYMENT_START_FAILED_MESSAGE = "We couldn't start the payment. Nothing was charged. Please try again.";
export const PAYMENT_PAGE_FAILED_MESSAGE = "We couldn't load the payment page. Nothing was charged. Check your connection and try again.";
export const CASH_ORDER_FAILED_MESSAGE = "We couldn't place your order. Please try again.";
export const CASH_ORDER_NOT_SENT_MESSAGE = "We couldn't place your order. Nothing was sent. Check your connection and try again.";
export const CASH_ORDER_UNANSWERED_MESSAGE =
  "We didn't get an answer, so your order may already be placed. Tap Place order again without changing anything: it won't be ordered twice.";
export const TOO_MANY_TRIES_MESSAGE = 'Too many tries. Please wait a few minutes and try again.';

const SERVER_SENTENCE = new Set([
  'max_qty_per_item', 'variant_unavailable', 'insufficient_stock', 'product_tax_incomplete',
  'not_deliverable', 'item_not_deliverable', 'blocked', 'no_zone', 'item_restricted', 'not_serviceable', 'courier_error',
  'unknown_state', 'unsupported_country', 'invalid_pincode', 'invalid_gstin',
  'cod_unavailable', 'gateway_error', 'rate_limited',
]);
const OUR_SENTENCE = new Map([
  ['address_not_found', "We can't find that address any more. Choose or add another one."],
  ['invalid_items', "Something in your cart can't be ordered. Check your cart and try again."],
]);

/** An answer with an error status. `body` is whatever came with it. */
export interface Refusal { status: number; body: any }

export function shopperError({ status, body }: Refusal, otherwise: string): string {
  if (status === 401) return SIGN_IN_AGAIN_MESSAGE;
  const ours = OUR_SENTENCE.get(body?.code);
  if (ours) return ours;
  if (SERVER_SENTENCE.has(body?.code) && typeof body.error === 'string' && body.error.trim()) return body.error;
  return status === 429 ? TOO_MANY_TRIES_MESSAGE : otherwise;
}

/** After one of these a cash order may exist all the same, so its key is kept. */
export const keepsOrderKey = (status: number): boolean => status === 401 || status === 429 || status >= 500;

/**
 * A 5xx that says nothing about the order: not our API's own answer, or a
 * database call that failed in a way it doesn't know (the order may be saved).
 * What fails before the order is tried comes without a code.
 */
export function leavesOrderUnknown({ status, body }: Refusal): boolean {
  if (status < 500) return false;
  return typeof body?.error !== 'string' || (typeof body.code === 'string' && !SERVER_SENTENCE.has(body.code));
}
