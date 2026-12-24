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

/**
 * Digits only, with a complete +91 / 91 / 0 prefix taken off. What a
 * ten-digit phone field shows for a number however it was typed or saved.
 */
export function mobileDigits(input: string): string {
  const d = (input ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d;
}

export function normaliseIndianMobile(input: string): string | null {
  const d = mobileDigits(input);
  if (!INDIAN_MOBILE_RE.test(d)) return null;
  if (/^(\d)\1{9}$/.test(d)) return null;
  return d;
}

/**
 * A ten-digit phone field after an edit (typed, pasted or autofilled).
 * An edit that would not fit is refused and the field keeps `current`, as
 * `maxLength` does. It is never cut: a digit typed at the front of a full
 * field would push the last one off and leave a different, valid-looking
 * number. (`maxLength` itself is no use here: the browser cuts a pasted or
 * autofilled "+91 98480 22338" before this runs.)
 *
 * After "91" there is room for eleven: the twelfth digit completes the
 * number and the 91 comes off.
 *
 * `current` can itself be too long: the field before this one took any
 * text, and a draft or profile row may still hold it. An edit that leaves
 * fewer digits than `current` is always taken, so such a number can be
 * deleted key by key.
 */
export function mobileFieldEdit(typed: string, current: string): string {
  const d = mobileDigits(typed);
  if (d.length <= (d.startsWith('91') ? 11 : 10)) return d;
  return d.length < current.replace(/\D/g, '').length ? d : current;
}

export function isIndianMobile(input: string): boolean {
  return normaliseIndianMobile(input) !== null;
}
