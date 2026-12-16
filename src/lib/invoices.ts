/** An order embeds one invoice as an object (one per order) or as an array (since admin P25r). */
export type Embed<T> = T | T[] | null | undefined;

export function invoiceRows<T>(embed: Embed<T>): T[] {
  return Array.isArray(embed) ? embed : embed ? [embed] : [];
}

/** The order's issued invoice, or null. A customer never opens a cancelled one. */
export function currentInvoice<T extends { status?: unknown }>(embed: Embed<T>): T | null {
  return invoiceRows(embed).find((row) => row.status === 'issued') ?? null;
}

export type BuyerSnapshot = { name: string | null; gstin: string | null; state: string | null; stateCode: string | null };

/**
 * The buyer frozen on the invoice when it was issued, or null on an older
 * invoice with none. A snapshot with no GSTIN is used as it is: that invoice was
 * issued without one. Same rule as buyerSnapshot in coco36-next lib/invoices/load.ts.
 */
export function buyerSnapshot(row: { buyer_name?: unknown; buyer_gstin?: unknown; buyer_state?: unknown; buyer_state_code?: unknown }): BuyerSnapshot | null {
  const t = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const snap = { name: t(row.buyer_name), gstin: t(row.buyer_gstin), state: t(row.buyer_state), stateCode: t(row.buyer_state_code) };
  return snap.name || snap.gstin || snap.state || snap.stateCode ? snap : null;
}
