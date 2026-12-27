/**
 * A7a · the payment line printed on the customer's tax invoice.
 *
 * Same rule and words as the admin invoice: coco36-next
 * lib/orders/manual-status.ts `invoicePaymentLabel` (P48, S12). Change both
 * together. It reads the payment's gateway and method, never
 * orders.payment_method alone (a paid-now manual order is 'prepaid' too):
 *   razorpay                → Paid online
 *   cod                     → Cash on Delivery
 *   offline cash/UPI/bank   → Paid by cash / UPI / bank transfer
 *   credit, owed            → Credit · Unpaid
 *   credit, then recorded   → Credit · Paid by <method>, also once refunded
 * An order with no payment row keeps the old rule (cod, else online).
 */

export interface InvoicePaymentOrder {
  payment_method?: string | null;
}

export interface InvoicePayment {
  gateway?: string | null;
  method?: string | null;
  status?: string | null;
}

const OFFLINE_METHOD_LABEL: Record<string, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
  credit: 'Credit',
};

function offlineMethodLabel(method: string | null | undefined): string {
  return OFFLINE_METHOD_LABEL[(method ?? '').trim()] ?? (method ? method.replace(/_/g, ' ') : 'Offline');
}

/** In a sentence: "cash", "UPI", "bank transfer". */
function methodWords(method: string | null | undefined): string {
  const label = offlineMethodLabel(method);
  return label === 'UPI' ? label : label.toLowerCase();
}

/** Live payments only: a cancelled credit payment no longer counts as owed. */
function livePayments(payments: readonly InvoicePayment[]): InvoicePayment[] {
  return payments.filter((p) => p && p.status !== 'cancelled' && p.status !== 'failed');
}

export function invoicePaymentLabel(order: InvoicePaymentOrder, payments: readonly InvoicePayment[]): string {
  const live = livePayments(payments);
  // A full refund turns the row to `refunded`: the money was paid all the same.
  const paid = live.find((p) => p.status === 'captured') ?? live.find((p) => p.status === 'refunded');
  const pay = paid ?? live[0] ?? payments[0] ?? null;

  if (order.payment_method === 'credit') {
    return paid ? `Credit · Paid by ${methodWords(paid.method)}` : 'Credit · Unpaid';
  }
  if (order.payment_method === 'cod' || pay?.gateway === 'cod') return 'Cash on Delivery';
  if (pay?.gateway === 'offline') return `Paid by ${methodWords(pay.method)}`;
  if (pay?.gateway === 'razorpay') return 'Paid online';
  return order.payment_method === 'cod' ? 'Cash on Delivery' : 'Paid online';
}
