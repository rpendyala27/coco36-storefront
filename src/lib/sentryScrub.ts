/**
 * Scrub shopper emails, phone numbers, postal addresses, PIN codes, and secrets out of Sentry events
 * and breadcrumbs before they leave the process. Used by the browser SDK
 * and the Node server function. No I/O.
 */

const REDACTED = '[Redacted]';

/**
 * Substring match for the long, specific names. Short names (`tel`, `token`,
 * `pin`, `zip`, `city`, `line1`) are bounded so `hotel`, `product_key`,
 * `spin`, `mapping`, `unzip` and `capacity` stay intact. camelCase is split
 * first, so `zipCode` and `pinCode` are bounded like `zip_code`.
 */
function isSensitiveKey(key: string): boolean {
  if (/email|e-mail|phone|mobile|whatsapp|telephone|authorization|api[-_]?key|cookie|password|secret|credential|service[-_]?role|sentry[-_]test/i.test(key)) {
    return true;
  }
  if (/address|street|pincode|pin[-_]code|postal|postcode|post[-_]code|zipcode/i.test(key)) {
    return true;
  }
  const split = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2');
  return /(^|[^a-z])(tel|token|pin|zip|city|line[-_]?[12])([^a-z0-9]|$)/i.test(split);
}

/**
 * Named values in an address, also when that address is percent-encoded inside
 * another one (%3F, %26, %23, %3D). The name must start the text or follow ?, &
 * or #, so `error_code=` stays readable.
 */
const SIGN_IN_VALUE = /(^|[?&#]|%(?:25)*(?:3F|26|23))(access_token|refresh_token|provider_token|provider_refresh_token|token_hash|code)(=|%(?:25)*3D)(?:(?!%(?:25)*(?:26|23))[^&#\s"'<>])+/gi;

/**
 * Order, credit-note and tracking pages, in plain text or percent-encoded (also
 * twice). The page stays readable: /account/orders/:id/credit-notes/:id.
 */
const SLASH = '(?:/|%(?:25)*2F)+';
const PART = '(?:(?!%(?:25)*(?:2F|3F|23|26))[^/?#&\\s"\'<>])+';
const ORDER_PAGE = new RegExp(`(account${SLASH}orders${SLASH})${PART}(?:(${SLASH}credit-notes${SLASH})${PART})?`, 'gi');
const TRACK_PAGE = new RegExp(`((?:\\b|%(?:25)*2F)track(?:ing)?${SLASH})${PART}`, 'gi');

/** The same documents in our own requests: database filters and /api/account/… */
const DOCUMENT_QUERY = /(^|[?&#]|%3F|%26|%23)((?:id|order_id|credit_note_id|awb)(?:=|%3D)(?:eq|in)\.|orderIds?(?:=|%3D))(?:(?!%26|%23)[^&#\s"'<>])+/gi;

function redactString(value: string): string {
  return redactPhones(
    stripSentryTestQuery(value)
      .replace(SIGN_IN_VALUE, `$1$2$3${REDACTED}`)
      .replace(ORDER_PAGE, (_match, page: string, note?: string) => `${page}:id${note ? `${note}:id` : ''}`)
      .replace(TRACK_PAGE, '$1:awb')
      .replace(DOCUMENT_QUERY, `$1$2${REDACTED}`)
      .replace(/\b(?:sb_secret_|sntrys_|sntryu_|re_)[A-Za-z0-9_-]{8,}/g, REDACTED)
      .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, REDACTED)
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, REDACTED),
  );
}

/** A phone number, not an order id or a commit SHA buried in a longer string. */
function redactPhones(value: string): string {
  return value.replace(/\+?\d[\d\s().-]{8,}\d/g, (match) => {
    const digits = match.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) return match;
    const formatted = /[+\s().-]/.test(match);
    const whole = value.trim() === match.trim();
    return formatted || whole ? REDACTED : match;
  });
}

function stripSentryTestQuery(value: string): string {
  return value
    .replace(/([?&#])sentry_test=[^&#]*/gi, '$1')
    .replace(/(^|[?&])sentry_test=[^&#]*/gi, '$1')
    .replace(/\?&/g, '?')
    .replace(/[?&](?=#|$)/g, '')
    .replace(/^&/, '');
}

function scrub(value: unknown, seen: WeakSet<object>): void {
  if (!value || typeof value !== 'object') return;
  if (seen.has(value as object)) return;
  seen.add(value as object);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const item = value[i];
      if (typeof item === 'string') value[i] = redactString(item);
      else scrub(item, seen);
    }
    return;
  }

  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (isSensitiveKey(key)) {
      record[key] = REDACTED;
      continue;
    }
    const child = record[key];
    if (typeof child === 'string') record[key] = redactString(child);
    else scrub(child, seen);
  }
}

/** Mutates and returns the event or breadcrumb. Non-objects pass through. */
export function scrubSentryEvent<T>(event: T): T {
  if (!event || typeof event !== 'object') return event;
  scrub(event, new WeakSet());
  return event;
}
