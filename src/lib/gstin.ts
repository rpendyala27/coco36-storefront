/** The buyer GSTIN rule. Admin refuses the same at Pay: coco36-next `lib/validation/common.ts`. */
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export const GSTIN_INVALID_MESSAGE = 'Enter a valid 15-character GSTIN';

/** What is saved: trimmed and upper case, or null when nothing was typed. */
export function cleanGstin(typed: string): string | null {
  return typed.trim().toUpperCase() || null;
}

/** What is wrong with a typed GSTIN, or null. It is optional, so blank is fine. */
export function gstinProblem(typed: string): string | null {
  const gstin = cleanGstin(typed);
  return gstin && !GSTIN_RE.test(gstin) ? GSTIN_INVALID_MESSAGE : null;
}
