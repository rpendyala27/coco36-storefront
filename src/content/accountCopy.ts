/**
 * P37b customer-facing copy for /track, the account order pages and the
 * invoice page. One place so the pages and the tests cannot drift.
 * NEEDS ROHAN'S COPY YES before merge.
 */

// ── /track ──────────────────────────────────────────────────────────────────
export const TRACK_SIGN_IN = 'Sign in with the account you ordered from to track this shipment.';
export const TRACK_NOT_FOUND = 'No shipment found for this AWB.';
export const TRACK_CANCELLED = 'This shipment was cancelled.';
export const TRACK_RETURNED = 'This order was returned.';
/** Manual (non-Shiprocket) AWB: no live courier feed, the page follows the order status. */
export const TRACK_MANUAL_NOTE = 'We update this page as your order moves.';
/** A delivery that failed or came back (SA-09). Never the courier's own text. */
export const TRACK_NDR = 'The courier could not deliver your parcel yet.';
export const TRACK_PROBLEM = 'There is a problem with this shipment. Contact us and we will look into it.';
export const TRACK_LOST = 'The courier has reported this parcel lost. Contact us and we will sort it out.';
export const TRACK_COMING_BACK = 'This parcel is on its way back to us.';
export const TRACK_CAME_BACK = 'This parcel came back to us.';

// ── Order page (SA-09) ──────────────────────────────────────────────────────
export const ITEM_GONE = 'Item no longer in the shop';

// ── A read that failed (SA-03) ──────────────────────────────────────────────
export const LOAD_FAILED = "We couldn't load this. Try again.";
export const REFUND_STATUS_FAILED = "We couldn't load the refund status. Try again.";

// ── Invoice page ────────────────────────────────────────────────────────────
export const INVOICE_NOT_YET = 'Your tax invoice will be ready here once your order ships.';
export const INVOICE_CANCELLED_NONE = 'This order was cancelled before it shipped, so no tax invoice was issued.';
export const INVOICE_CANCELLED_NOTE = 'This order was cancelled. This invoice is kept for your records.';
export const INVOICE_FOOTER = 'This is a computer-generated invoice and does not need a signature.';
