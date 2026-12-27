import { useEffect, useRef, useState } from 'react';

/**
 * What the enquiry forms (Trade, Partnerships, Request a product) share:
 * the checks behind the message under a field, and moving to the first field
 * that needs fixing. What is sent is each page's own business.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** `message` when nothing but spaces was typed. */
export const missing = (value: string, message: string): string | null => (value.trim() ? null : message);

/** `emptyMessage` for an empty box, a fixed message for an address that cannot be right. */
export const emailProblem = (value: string, emptyMessage: string): string | null =>
  missing(value, emptyMessage) ?? (EMAIL_RE.test(value.trim()) ? null : 'Enter an email address like name@example.com.');

/** The fields with something wrong, by key. An empty object means the form can be sent. */
export function problems<K extends string>(checks: Record<K, string | null>): Partial<Record<K, string>> {
  return Object.fromEntries(Object.entries(checks).filter(([, message]) => message)) as Partial<Record<K, string>>;
}

/**
 * After a refused submit, put the cursor in the first field marked invalid, so
 * a keyboard or screen-reader user lands on what to fix. Returns the ref for
 * the form and the function to call when a submit is refused.
 */
export function useFirstInvalidFocus() {
  const form = useRef<HTMLFormElement>(null);
  const [refused, setRefused] = useState(0);
  useEffect(() => {
    if (refused) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [refused]);
  return [form, () => setRefused((n) => n + 1)] as const;
}

/** What the admin endpoint (`/api/enquiry`) takes in a one-line field, and in the phone. */
export const LINE_LIMIT = 200;
export const PHONE_LIMIT = 40;
/**
 * The visitor's own message. The endpoint takes 4,000 characters in all, and a
 * page puts lines of its own above the message: on /trade up to five labelled
 * lines of 200, which with the message at 2,900 come to 3,977.
 */
export const MESSAGE_LIMIT = 2900;

/** A count as the forms show it: "2,900". */
export const count = (n: number): string => n.toLocaleString('en-IN');

/**
 * `message` is checked here, not by a `maxLength` on the box: the browser
 * would cut a pasted brief at the limit without a word.
 */
export const tooLong = (value: string): string | null =>
  (value.length > MESSAGE_LIMIT ? `Keep this under ${count(MESSAGE_LIMIT)} characters.` : null);
