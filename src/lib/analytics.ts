/**
 * Google Analytics 4 (gtag.js) for the Vite storefront.
 *
 * gtag.js is not in the server HTML. This module injects it only after
 * Allow analytics, and only once per page. The head may contain a
 * consent-default stub with no script src (server/gaSnippet.ts). The loader
 * queues gtag('js', new Date()) once, before config; without that command
 * the library never sends collect hits. Until Allow analytics, trackPageView
 * is a no-op. Cookie settings revokes that grant for the rest of the page.
 *
 * 2. SPA-AWARE, WITHOUT DOUBLE COUNTING. gtag config uses send_page_view:
 *    false, so the initial config does not emit a page_view. App.tsx calls
 *    trackPageView on each route change (including the landing route and
 *    query-string changes). We do not also listen for history events here;
 *    that would count the same navigation twice. Enhanced measurement
 *    "browser history" in the GA4 property is a separate switch in the GA
 *    admin and is not turned on by this code.
 *
 * 3. CLEAN ADDRESSES ONLY. This module never passes the raw page address.
 *    page_view carries the cleaned one, and gtag('set') holds it for events
 *    that name no page of their own (cleanAddress.ts).
 *
 * Quiet in local dev — same philosophy as lib/sentry.ts — so localhost traffic
 * never lands in the production property. Set VITE_GA_DEV=true to override.
 * An explicit empty VITE_GA_ID disables the tag. The dev server does not run
 * the SSR injector, so in dev this module is the only loader, and only when
 * VITE_GA_DEV=true.
 */

import {
  type GaLine,
  addToCartParams,
  beginCheckoutParams,
  purchaseParams,
  purchaseStorageKey,
  viewItemParams,
} from './gaCommerce';
import { readGaIdEnv } from './gaId';
import { cleanAddress, type CleanAddress } from './cleanAddress';
import { isPageTitlePending } from './pageTitle';
import { staticPageMeta } from '../seo/meta';
import { BRAND } from '../seo/site';

/** VERCEL_ENV, baked in at build time (vite.config.ts). Empty outside Vercel. */
declare const __SENTRY_ENVIRONMENT__: string | undefined;

function clientGaEnv(): { VITE_GA_ID?: string; VITE_GA_MEASUREMENT_ID?: string; VERCEL_ENV?: string } {
  const env: { VITE_GA_ID?: string; VITE_GA_MEASUREMENT_ID?: string; VERCEL_ENV?: string } = {};
  if (typeof __SENTRY_ENVIRONMENT__ === 'string') env.VERCEL_ENV = __SENTRY_ENVIRONMENT__;
  const id = import.meta.env.VITE_GA_ID as string | undefined;
  const legacy = import.meta.env.VITE_GA_MEASUREMENT_ID as string | undefined;
  if (id !== undefined) env.VITE_GA_ID = id;
  if (legacy !== undefined) env.VITE_GA_MEASUREMENT_ID = legacy;
  return env;
}

const MEASUREMENT_ID = readGaIdEnv(clientGaEnv());

type GtagFn = (...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: IArguments[];
    gtag?: GtagFn;
  }
}

let loaded = false;
/** gtag('js') is queued once per page. Cookie settings does not clear this. */
let gtagJsCommandSent = false;
/** A gtag.js tag was found or appended. Cookie settings does not clear this. */
let gtagScriptInjected = false;

/** Orders already sent as `purchase` this tab. sessionStorage covers a refresh. */
const purchaseMemory = new Set<string>();

/** Prod only, unless explicitly opted in for local debugging. */
const enabled = (): boolean =>
  MEASUREMENT_ID !== null &&
  (import.meta.env.PROD || import.meta.env.VITE_GA_DEV === 'true');

const GTAG_SRC = 'www.googletagmanager.com/gtag/js';

function gtagScriptSrc(id: string): string {
  return `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
}

function readScriptSrc(script: HTMLScriptElement): string {
  if (script.src) return script.src;
  if (typeof script.getAttribute === 'function') return script.getAttribute('src') || '';
  return '';
}

/** True when this document already has a gtag.js tag (same src, or the same path). */
function snippetPresent(src: string): boolean {
  const list = document.scripts;
  if (list) {
    for (let i = 0; i < list.length; i++) {
      const current = readScriptSrc(list[i]);
      if (current === src || current.includes(GTAG_SRC)) return true;
    }
  }
  if (typeof document.querySelector !== 'function') return false;
  return !!document.querySelector(`script[src*="${GTAG_SRC}"]`);
}

/**
 * gtag.js drops /g/collect hits until this command is on the dataLayer, and
 * the command has to be ahead of config. Once per page: a second Allow,
 * Cookie settings, or a route change must not push it again.
 */
function sendGtagJsCommand(): void {
  if (gtagJsCommandSent) return;
  const fn = window.gtag;
  if (!fn) return;
  gtagJsCommandSent = true;
  fn('js', new Date());
}

/** One gtag.js request per page. A tag already in the head counts. */
function injectGtagScript(id: string): void {
  if (gtagScriptInjected || typeof document === 'undefined') return;
  const src = gtagScriptSrc(id);
  if (snippetPresent(src)) {
    gtagScriptInjected = true;
    return;
  }
  gtagScriptInjected = true;
  const s = document.createElement('script');
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

/**
 * The canonical gtag shim. It must push the raw `arguments` object — gtag.js
 * reads the dataLayer entries as Arguments, not as plain arrays.
 */
const gtag: GtagFn = function () {
  (window.dataLayer = window.dataLayer || []).push(arguments);
} as GtagFn;

/** Fetch gtag.js only after Allow analytics. The SSR head never includes that src. */
function load(): void {
  if (loaded || !enabled() || typeof document === 'undefined' || !MEASUREMENT_ID) return;
  loaded = true;

  const alreadyBooted = typeof window.gtag === 'function';
  if (!window.gtag) window.gtag = gtag;

  if (alreadyBooted) {
    // Consent-default stub, or a previous grant in this tab. Grant storage,
    // then the one-time js command, then config. send_page_view stays off.
    window.gtag('consent', 'update', {
      ad_storage:         'denied',
      ad_user_data:       'denied',
      ad_personalization: 'denied',
      analytics_storage:  'granted',
    });
    sendGtagJsCommand();
    setPageAddress(window.location.pathname + window.location.search);
    window.gtag('config', MEASUREMENT_ID, {
      send_page_view: false,
      anonymize_ip:   true,
    });
  } else {
    sendGtagJsCommand();
    gtag('consent', 'default', {
      ad_storage:            'denied',
      ad_user_data:          'denied',
      ad_personalization:    'denied',
      analytics_storage:     'granted',
      functionality_storage: 'granted',
      security_storage:      'granted',
    });
    setPageAddress(window.location.pathname + window.location.search);
    gtag('config', MEASUREMENT_ID, {
      send_page_view: false,
      anonymize_ip:   true,
    });
  }

  injectGtagScript(MEASUREMENT_ID);
}

/**
 * Called once at boot (main.tsx). Loads GA only if the visitor already
 * accepted in a previous session; otherwise waits for the banner. No pageview
 * here: App.tsx's route effect fires on mount and records the landing page.
 */
export function initAnalytics(consent: 'accepted' | 'rejected' | null): void {
  if (consent !== 'accepted') return;
  load();
}

/**
 * Called by the cookie banner when the visitor chooses. On acceptance we load
 * and immediately record the page they accepted on — otherwise their first
 * pageview is lost until they navigate. A page still waiting for its title is
 * left to App.tsx, which records it once the title is set.
 */
export function setAnalyticsConsent(choice: 'accepted' | 'rejected'): void {
  if (choice === 'rejected') {
    // Stop our page_view and ecommerce calls for the rest of this page,
    // including a visitor who accepted earlier and then chose Essential only.
    loaded = false;
    if (typeof window !== 'undefined' && window.gtag) {
      window.gtag('consent', 'update', {
        ad_storage:         'denied',
        ad_user_data:       'denied',
        ad_personalization: 'denied',
        analytics_storage:  'denied',
      });
    }
    return;
  }
  load();
  if (!isPageTitlePending()) trackPageView(window.location.pathname + window.location.search);
}

/** `path` is this site's pathname plus query. */
function cleanPage(path: string): CleanAddress {
  return cleanAddress(cleanAddress(window.location.href).origin + path);
}

/** Account and tracking pages: the tab title can name one order, so it is never sent. */
function fixedTitle(path: string): string | undefined {
  const pathname = cleanPage(path).path.split('?', 1)[0].toLowerCase();
  if (!/^\/(account|track)(\/|$)/.test(pathname)) return undefined;
  return staticPageMeta(pathname)?.title ?? BRAND;
}

/**
 * The address (and, on private pages, the title) for events that carry none of
 * their own: our shop events and Google's automatic ones. It sends nothing by
 * itself. It keeps working after consent is withdrawn, because gtag.js is then
 * still on the page. `page_title: undefined` hands the title back to the tab,
 * once the page on screen has set its own.
 */
export function setPageAddress(path: string): void {
  if (!gtagJsCommandSent) return;
  gtag('set', {
    page_location: cleanPage(path).href,
    page_referrer: document.referrer ? cleanAddress(document.referrer).href : '',
    page_title:    fixedTitle(path) ?? (isPageTitlePending() ? BRAND : undefined),
  });
}

/** Record a pageview. No-ops until consent has loaded GA. */
export function trackPageView(path: string, title?: string): void {
  if (!loaded) return;
  const page = cleanPage(path);
  gtag('event', 'page_view', {
    page_path:     page.path,
    page_title:    fixedTitle(path) ?? title ?? document.title,
    page_location: page.href,
  });
}

/** Record a custom event (add_to_cart, begin_checkout, …). No-ops without consent. */
export function trackEvent(name: string, params: Record<string, unknown> = {}): void {
  if (!loaded) return;
  gtag('event', name, params);
}

function sendCommerce(name: string, params: Record<string, unknown> | null): void {
  if (!loaded || !params) return;
  gtag('event', name, params);
}

/** Product page. No-op until Accept, and when the pack has no SKU. */
export function trackViewItem(line: GaLine): void {
  sendCommerce('view_item', viewItemParams(line));
}

/** Quantity is the number of packs just added, not the new cart total. */
export function trackAddToCart(line: GaLine): void {
  sendCommerce('add_to_cart', addToCartParams(line));
}

/** Once per checkout visit. `subtotalPaise` is the sellable cart total. */
export function trackBeginCheckout(lines: readonly GaLine[], subtotalPaise: number): void {
  sendCommerce('begin_checkout', beginCheckoutParams(lines, subtotalPaise));
}

function purchaseAlreadySent(orderNumber: string): boolean {
  if (purchaseMemory.has(orderNumber)) return true;
  try {
    return window.sessionStorage.getItem(purchaseStorageKey(orderNumber)) === '1';
  } catch {
    return false;
  }
}

function rememberPurchase(orderNumber: string): void {
  purchaseMemory.add(orderNumber);
  try {
    window.sessionStorage.setItem(purchaseStorageKey(orderNumber), '1');
  } catch {
    /* Private mode: the in-memory set still stops a second call this tab. */
  }
}

/**
 * Razorpay success only. No-op until Accept, and a second call for the same
 * order number (refresh, revisit, or a double handler) does not send again.
 * The payload is transaction id, value in rupees, INR, and item rows. No
 * email, phone, name, or address.
 */
export function trackPurchase(order: { orderNumber: string; totalPaise: number; lines: readonly GaLine[]; shippingPaise?: number }): void {
  if (!loaded) return;
  const orderNumber = order.orderNumber.trim();
  if (!orderNumber) return;
  if (purchaseAlreadySent(orderNumber)) return;
  const params = purchaseParams({ ...order, orderNumber });
  if (!params) return;
  rememberPurchase(orderNumber);
  gtag('event', 'purchase', params);
}

/** Test hook. Production code does not call this. */
export function resetAnalyticsForTests(): void {
  loaded = false;
  gtagJsCommandSent = false;
  gtagScriptInjected = false;
  purchaseMemory.clear();
}
