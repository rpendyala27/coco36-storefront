import { createClient } from '@supabase/supabase-js';
import { readAuthLink, stripAuthErrorParams, type AuthLinkState } from './authLink';

/**
 * Browser Supabase client for the COCO36 storefront (Vite, on Vercel).
 *
 * Reads:
 *   - Products + variants + images (public read via RLS)
 *   - Customer profile + addresses (auth user only)
 *
 * Writes:
 *   - Customer signup/login (Supabase Auth)
 *
 * Orders are not made here. The admin API sets the prices and makes them:
 * `/api/orders/create` for cash; `/api/checkout/start` starts an online
 * payment, and the order is made when the payment arrives.
 */
const supabaseUrl     = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/**
 * Whether real credentials were supplied at build time.
 *
 * Callers use this to skip doomed requests. `main.tsx` uses it to refuse to
 * boot a production build without credentials — see the note below.
 */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

if (!isSupabaseConfigured) {
  // eslint-disable-next-line no-console
  console.error(
    '[supabase] Missing env vars — set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY ' +
    'in .env.local (copy .env.example). The catalogue falls back to the static ' +
    'demo data in src/data/products.ts; auth and checkout will not work.',
  );
}

/**
 * createClient() THROWS on an empty url ("supabaseUrl is required"), and this
 * module is imported by AuthContext, which main.tsx mounts above everything.
 * An unconfigured build therefore used to die during module evaluation — React
 * never mounted and the #app-boot spinner in index.html span forever, with no
 * error visible to anyone but a developer with the console open.
 *
 * So when credentials are absent we hand createClient a syntactically valid
 * placeholder instead. Nothing throws, the real client interface is preserved
 * exactly (no hand-written stub to drift out of sync), and the app boots far
 * enough for the fallbacks that already exist downstream to do their job.
 */
const PLACEHOLDER_URL = 'https://unconfigured.invalid';

/** The localStorage key supabase-js gives this project's session (its default
 *  name; the client below does not set `storageKey`). Sign-out removes it. */
export const AUTH_STORAGE_KEY = `sb-${new URL(supabaseUrl || PLACEHOLDER_URL).hostname.split('.')[0]}-auth-token`;

/**
 * A reset / confirmation email link's result, read from the URL BEFORE the
 * client below is created (it strips the tokens, and announces a recovery
 * session only after a tick). See src/lib/authLink.ts.
 */
export const initialAuthLink: AuthLinkState =
  typeof window === 'undefined' ? { recovery: false, error: null, signupConfirmed: false } : readAuthLink(window.location.href);

// A used or expired link lands as #error=…&error_code=…&error_description=….
// Strip that before the client is created. detectSessionInUrl treats those
// params as an implicit callback and then skips loading the real session, and
// the hash would keep the address bar on the failed link. The shopper-facing
// message is already in initialAuthLink; the description itself is not kept.
if (typeof window !== 'undefined' && initialAuthLink.error) {
  const next = stripAuthErrorParams(window.location.href);
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next !== current) window.history.replaceState(window.history.state, '', next);
}

export const supabase = createClient(
  supabaseUrl || PLACEHOLDER_URL,
  supabaseAnonKey || 'unconfigured-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      // Implicit is the supabase-js default and matches email confirmation /
      // password-reset links, which land as #access_token=… (see authLink.ts).
      // PKCE would switch those links to ?code= and break recovery detection.
      // Google OAuth also returns hash tokens under this flow; detectSessionInUrl
      // picks the session up after the redirect back to /auth.
      flowType: 'implicit',
      detectSessionInUrl: true,
    },
  },
);

/** The endpoint that hosts our order-creation API + webhooks. */
export const API_URL = (import.meta.env.VITE_API_URL as string) ?? '';

/** Razorpay client-side key (publishable, not secret). */
export const RAZORPAY_KEY_ID = import.meta.env.VITE_RAZORPAY_KEY_ID as string;
