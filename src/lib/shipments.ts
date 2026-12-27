import { invoiceRows, type Embed } from './invoices';

/** Our own delivery references, not courier AWBs. Same rule as the admin's mails. */
export function isOwnReference(awb: string | null | undefined): boolean {
  return /^(TEST|PICK|HAND)-/i.test(awb ?? '');
}

/** The order's shipment that is not cancelled (the database allows one), or null. */
export function liveShipment<T extends { status?: unknown }>(embed: Embed<T>): T | null {
  return invoiceRows(embed).find((row) => row.status !== 'cancelled') ?? null;
}
