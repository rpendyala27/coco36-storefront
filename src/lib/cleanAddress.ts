import { SITE_ORIGIN } from '../seo/site.js';

/**
 * The only page address analytics may see: origin, cleaned path, and the query
 * names listed here. Never the hash.
 *
 * A new address name is private until someone adds it to this list.
 * Every `utm_…` name is allowed as well.
 */
export const ALLOWED_QUERY_NAMES: ReadonlySet<string> = new Set([
  'q', 'tag', 'tab', 'mode', 'cat', 'category', 'oauth', 'src',
  'origin', 'max', 'sort', 'designation',
  'gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid',
]);

export type CleanAddress = {
  origin: string;
  /** Path plus the allowed part of the query. */
  path: string;
  href: string;
};

/** Words that stay readable after /account/orders/. Anything else there is an id. */
const ORDER_PAGE_WORD = /^(invoice|credit-notes)$/i;

/** The router matches the decoded path, so `/%61ccount/…` is an account page too. */
function cleanPath(pathname: string): string {
  const plain = pathname.replace(/%([2-7][0-9a-f])/gi, (_match, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  const cleaned = plain
    .replace(/(\/account\/+orders\/+)(.+)/i, (_match, head: string, rest: string) =>
      head + rest.replace(/[^/]+/g, (part) => (ORDER_PAGE_WORD.test(part) ? part : ':id')))
    .replace(/(\/track\/+)(.+)/i, (_match, head: string, rest: string) =>
      head + rest.replace(/[^/]+/g, ':awb'));
  return cleaned === plain ? pathname : cleaned;
}

/** Kept pairs stay exactly as written, so a clean address comes back unchanged. */
function cleanSearch(search: string): string {
  const kept = search.slice(1).split('&').filter((pair) => {
    const [name = ''] = new URLSearchParams(pair).keys();
    return ALLOWED_QUERY_NAMES.has(name) || name.startsWith('utm_');
  });
  return kept.length > 0 ? `?${kept.join('&')}` : '';
}

/** Full addresses only. One that cannot be read gives the site origin and `/`. */
export function cleanAddress(address: string): CleanAddress {
  let origin = SITE_ORIGIN;
  let path = '/';
  try {
    const url = new URL(address);
    if (url.host) {
      origin = `${url.protocol}//${url.host}`;
      path = cleanPath(url.pathname) + cleanSearch(url.search);
    }
  } catch {
    /* Unreadable: keep the site origin and `/`, never the raw text. */
  }
  return { origin, path, href: origin + path };
}
