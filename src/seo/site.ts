/**
 * Site-wide facts used in meta tags, JSON-LD and the server-rendered snapshot.
 * Pure constants — shared by the Vite app and the Vercel render function.
 *
 * Everything here should be something COCO36 can stand behind. Business facts
 * mirror the admin `settings` table (seller.*, shipping.*, returns.*).
 */
import { formatMoney } from '../lib/currency.js';

/** The ONE canonical origin. www and http both 301 here (see vercel.json). */
export const SITE_ORIGIN = 'https://coco36.com';
export const SITE_HOST   = 'coco36.com';

export const BRAND       = 'COCO36';
export const LEGAL_NAME  = 'COCO36 Foods Private Limited';
export const LOGO_URL    = `${SITE_ORIGIN}/coco36-floral.png`;   // 256×250
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/og.png`;          // 1200×630

/**
 * Statutory details (D5, approved by Rohan on 22 Dec 2026). These are the only
 * copies: pages and the server snapshot read them through
 * src/content/statutory.ts. Do not repeat a value as a literal.
 *
 * The registered office is the seller address on the tax invoice (admin
 * Settings, seller.*). It appears on /terms, /contact and in the legal footer,
 * and nowhere in marketing copy. If the address changes, change it here.
 */
export const REGISTERED_OFFICE_LINE =
  'Registered office: Flat 502, Vihar Apartment, Vedika Function Hall Road, Visakhapatnam, Andhra Pradesh 530045, India';
export const GSTIN = '37AANCC9084G1Z4';
/** Shown as text only. No FSSAI logo, badge or product tag (src/lib/fssai.ts). */
export const FSSAI_LICENCE_NO = '10126999000679';
export const GRIEVANCE_OFFICER = {
  name: 'Rohan Pendyala',
  designation: 'Director',
  email: 'Pendyalarohan27@gmail.com',
  phoneDisplay: '+91 9944213233',
  phoneTel: 'tel:+919944213233',
} as const;

/**
 * Official social profiles: Organization.sameAs + the footer links.
 * Canonical profile URLs only — no share/tracking params, no /share/ redirect
 * links (they can expire and aren't the profile's address).
 * TODO(owner): add YouTube once live.
 */
export const SOCIAL_LINKS: readonly { label: string; url: string }[] = [
  { label: 'Instagram', url: 'https://www.instagram.com/coco36official/' },
  { label: 'Facebook',  url: 'https://www.facebook.com/profile.php?id=61580777662218' },
];
export const SOCIAL_PROFILES: readonly string[] = SOCIAL_LINKS.map((s) => s.url);

/** Public courier wording. The aggregator is not named on the storefront. */
export const CARRIER       = 'our courier partners';

/**
 * Fallback dispatch window, used only when `delivery_zones.handling_days`
 * for the enabled India country row cannot be read. Matches that live value.
 * Do not also edit HANDLING_DAYS_MAX: it is derived from this string.
 */
export const DISPATCH_WINDOW = '1';

/** Numeric bounds for structured data. "2" stays min 0 / max 2. "2–4" is min 2 / max 4. */
export function dispatchDayBounds(window: string = DISPATCH_WINDOW): { min: number; max: number } {
  const nums = window.split(/[–-]/).map((part) => Number(part.trim())).filter((n) => Number.isFinite(n) && n > 0);
  if (nums.length === 0) return { min: 0, max: 2 };
  if (nums.length === 1) return { min: 0, max: nums[0] };
  return { min: Math.min(...nums), max: Math.max(...nums) };
}

/** Highest dispatch day, derived from DISPATCH_WINDOW (the fallback). */
export const HANDLING_DAYS_MAX = dispatchDayBounds().max;

/** Singular only for exactly 1. Ranges ("2–4") and every other count stay plural. */
export function isSingularDispatch(window: string): boolean {
  return window.trim() === '1';
}

/** "1 business day" or "2 business days" or "2–4 business days". */
export function businessDayPhrase(window: string = DISPATCH_WINDOW): string {
  return `${window} business ${isSingularDispatch(window) ? 'day' : 'days'}`;
}

/** Live handling_days when the policy has one; otherwise the fallback window. */
export function dispatchWindow(policy?: { handlingDays?: number } | null): string {
  const n = policy?.handlingDays;
  if (typeof n === 'number' && Number.isInteger(n) && n >= 1) return String(n);
  return DISPATCH_WINDOW;
}

/**
 * Delivery estimates published on /shipping. They are estimates, not
 * guarantees: 3–5 business days to metro cities, up to 10 for remote areas.
 * Product JSON-LD uses that full envelope as transitTime.
 */
export const TRANSIT_DAYS_MIN = 3;
export const TRANSIT_DAYS_MAX = 10;

/**
 * Store policy defaults = the live `settings` values. The storefront refreshes
 * them from the admin API (lib/storeConfig) and the render function reads the
 * `settings` table, so these only matter if both of those fail.
 */
export interface StorePolicy {
  freeShippingPaise: number;   // shipping.free_threshold_paise
  flatShippingPaise: number;   // shipping.standard_fee_paise
  codSurchargePaise: number;   // shipping.cod_extra_paise
  returnWindowDays:  number;   // returns.window_days
  /** delivery_zones.handling_days for country IN. Fallback: DISPATCH_WINDOW. */
  handlingDays: number;
  /**
   * settings `cod.enabled`. True only when that JSON boolean is true.
   * Missing, false, or any other value keeps cash on delivery off.
   */
  codEnabled: boolean;
  /**
   * Which of the trust-band numbers were present on the live read.
   * Absent means those lines stay hidden instead of using the defaults.
   */
  sourced?: {
    handlingDays: boolean;
    freeShippingPaise: boolean;
    returnWindowDays: boolean;
  };
}

export const DEFAULT_POLICY: StorePolicy = {
  freeShippingPaise: 120000, // ₹1,200
  flatShippingPaise: 9900,   // ₹99
  codSurchargePaise: 5000,   // ₹50
  returnWindowDays:  7,
  handlingDays: Number(DISPATCH_WINDOW),
  codEnabled: false,
};

/** ₹ amount for copy: 120000 → "₹1,200", 9950 → "₹99.50". */
export function rupees(paise: number): string {
  return formatMoney(paise, { code: 'INR' });
}

/** Absolute URL on the canonical origin. */
export function absUrl(path: string): string {
  return path.startsWith('http') ? path : `${SITE_ORIGIN}${path.startsWith('/') ? '' : '/'}${path}`;
}
