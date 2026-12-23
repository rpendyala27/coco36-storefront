/**
 * Indian mobile numbers (F49). Same rule as the admin API
 * (`normaliseIndianMobile`, lib/validation/common.ts): strip formatting, drop
 * a +91 / 91 / 0 prefix, then `^[6-9]\d{9}$`.
 *
 * Tighter than the API in one way: ten identical digits (9999999999) are a
 * placeholder, not a number. Couriers reject them, so we stop them here.
 */
export const INDIAN_MOBILE_RE = /^[6-9]\d{9}$/;

export const PHONE_REQUIRED_MESSAGE = 'Enter your phone number.';
export const PHONE_INVALID_MESSAGE = 'Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9.';

/** Digits only, with a complete +91 / 91 / 0 prefix taken off. */
function nationalDigits(input: string): string {
  const d = (input ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d;
}

export function normaliseIndianMobile(input: string): string | null {
  const d = nationalDigits(input);
  if (!INDIAN_MOBILE_RE.test(d)) return null;
  if (/^(\d)\1{9}$/.test(d)) return null;
  return d;
}

/**
 * What a ten-digit phone field holds for whatever was typed, pasted or
 * autofilled into it: digits only, prefix off, ten at most. It never changes
 * what `normaliseIndianMobile` makes of a number it accepts.
 *
 * A number being typed after "91" may reach eleven digits: the twelfth
 * completes it and the 91 comes off. Cutting at ten would silently keep
 * "9198480223" for someone typing 91 98480 22338.
 */
export function mobileDigits(input: string): string {
  const d = nationalDigits(input);
  return d.slice(0, d.startsWith('91') ? 11 : 10);
}

export function isIndianMobile(input: string): boolean {
  return normaliseIndianMobile(input) !== null;
}
