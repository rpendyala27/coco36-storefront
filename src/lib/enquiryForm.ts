import { useEffect, useRef, useState } from 'react';
import type { EnquirySource } from '../content/enquiryCopy';
import { shopperError } from './shopperErrors';
import { API_URL } from './supabase';
import { ANSWER_LIMIT_MS, fetchJson, withTimeLimit } from './timeLimit';

/**
 * What the enquiry forms (Trade, Partnerships, Request a product) share:
 * the checks behind the message under a field, and moving to the first field
 * that needs fixing, and sending. What is sent is each page's own business.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const EMAIL_MESSAGE = 'Enter an email address like name@example.com.';

/** `message` when nothing but spaces was typed. */
export const missing = (value: string, message: string): string | null => (value.trim() ? null : message);

/** `emptyMessage` for an empty box, a fixed message for an address that cannot be right. */
export const emailProblem = (value: string, emptyMessage: string): string | null =>
  missing(value, emptyMessage) ?? (EMAIL_RE.test(value.trim()) ? null : EMAIL_MESSAGE);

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

export interface EnquiryBody {
  source: EnquirySource;
  name: string;
  email: string;
  message: string;
  phone?: string;
  organisation?: string;
  application?: string;
}

const NOT_SENT_MESSAGE = "We couldn't send this. Please try again in a minute.";

/** Null once the enquiry is in; otherwise the sentence to show. */
export async function sendEnquiry(body: EnquiryBody): Promise<string | null> {
  const res = await withTimeLimit(ANSWER_LIMIT_MS, (signal) => fetchJson(`${API_URL}/api/enquiry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })).catch(() => null);
  if (res?.ok) return null;
  if (res?.status === 429) return shopperError(res, NOT_SENT_MESSAGE);
  switch (res?.body?.error) {
    case 'message too long': return 'Your message is too long. Please shorten it and try again.';
    case 'invalid email': return EMAIL_MESSAGE;
    default: return NOT_SENT_MESSAGE;
  }
}
