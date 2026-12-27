import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * After signing in, the shopper is back on the page they came from.
 *
 * The real AuthProvider, pages and supabase-js client; only `fetch`, the clock
 * and the browser globals are faked. The suite has no DOM, so hooks are run by
 * hand (see signOutRemovesSession.test.ts), here for the provider and for the
 * page the address bar is on, over a small browser history. All tokens and ids
 * are made up.
 */

// open() loads the shop afresh in every test; on a cold, busy machine the first
// load alone can pass vitest's 5 seconds.
vi.setConfig({ testTimeout: 30_000 });

type Slot = { value?: unknown; deps?: unknown[]; stop?: unknown };
type Mounted = { slots: Slot[]; at: number; due: (() => void)[] };
const rt = vi.hoisted(() => ({
  now: null as Mounted | null,
  auth: null as unknown,
  history: [] as string[],
  at: 0,
}));

vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  const next = (make: () => Slot) => {
    const m = rt.now!;
    return (m.slots[m.at++] ??= make());
  };
  const changed = (a?: unknown[], b?: unknown[]) => !a || !b || a.some((v, i) => !Object.is(v, b[i]));
  return {
    ...real,
    useState: (init: unknown) => {
      if (!rt.now) return real.useState(init);
      const s = next(() => ({ value: typeof init === 'function' ? init() : init }));
      return [s.value, (v: unknown) => { s.value = typeof v === 'function' ? v(s.value) : v; }];
    },
    useRef: (init: unknown) => (rt.now ? next(() => ({ value: { current: init } })).value : real.useRef(init)),
    useCallback: (fn: () => void, deps: unknown[]) => {
      if (!rt.now) return real.useCallback(fn, deps);
      const s = next(() => ({}));
      if (changed(s.deps, deps)) Object.assign(s, { value: fn, deps });
      return s.value;
    },
    useEffect: (fn: () => unknown, deps?: unknown[]) => {
      if (!rt.now) return real.useEffect(fn as () => void, deps);
      const s = next(() => ({}));
      if (!changed(s.deps, deps)) return undefined;
      s.deps = deps;
      rt.now.due.push(() => {
        if (typeof s.stop === 'function') s.stop();
        s.stop = fn();
      });
      return undefined;
    },
    useContext: (context: { _currentValue: unknown }) => (rt.now ? rt.auth : real.useContext(context as never)),
  };
});

const navigate = (to: string, options?: { replace?: boolean }) => {
  if (options?.replace) rt.history[rt.at] = to;
  else { rt.history.splice(rt.at + 1, Infinity, to); rt.at += 1; }
};
const address = () => new URL(rt.history[rt.at], 'https://coco36.com');

vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => navigate,
  useSearchParams: () => [address().searchParams],
  useParams: () => {
    const [, , , id, , cnId] = address().pathname.split('/');
    return { id, cnId };
  },
}));

const KEY = 'sb-returntest-auth-token';
const ORDER = '/account/orders/11111111-1111-4111-8111-111111111111';
const wayBack = (path: string) => `/auth?redirect=${encodeURIComponent(path)}`;
const ASHA = { id: 'u1', name: 'Asha', email: 'asha@example.test', phone: '9876543210', type: 'b2c' };

function session(expiresInSeconds: number, id = 'u1') {
  return {
    access_token: `made-up-access-${id}`,
    refresh_token: `made-up-refresh-${id}`,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + expiresInSeconds,
    user: { id, email: 'asha@example.test', app_metadata: {}, user_metadata: {}, identities: [{ id: 'i1' }], aud: 'authenticated', created_at: '2026-12-01T00:00:00Z' },
  };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const after = (ms: number, answer: () => Response) => new Promise<Response>((resolve) => { setTimeout(() => resolve(answer()), ms); });
const never = () => new Promise<Response>(() => {});
const dropped = async (): Promise<Response> => { throw new TypeError('Failed to fetch'); };

type Auth = ReturnType<typeof import('../../src/context/AuthContext')['useAuth']>;
let store: Map<string, string>;
let blockedStorage: boolean;
let brokenSession: boolean;
let token: () => Promise<Response>;
let userAnswer: () => Promise<Response>;
let signUp: () => Promise<Response>;
let signUpUrls: URL[];
/** The provider's own profile reads (the customers-row sync reads other columns). */
let profileReads: number;
let readProfile: (n: number) => Response;
/** Order reads by the page on screen. */
let orderReads: number;
let close: (() => void) | null;

const memoryStorage = (map: Map<string, string>) => ({
  get length() { return map.size; },
  key: (i: number) => [...map.keys()][i] ?? null,
  getItem: (k: string) => { if (blockedStorage) throw new Error('blocked'); return map.get(k) ?? null; },
  setItem: (k: string, v: string) => { map.set(k, String(v)); },
  removeItem: (k: string) => { map.delete(k); },
});

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-26T10:00:00Z') });
  vi.stubEnv('VITE_SUPABASE_URL', 'https://returntest.supabase.invalid');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'made-up-anon-key');
  store = new Map();
  blockedStorage = false;
  brokenSession = false;
  token = async () => json(200, session(3600));
  signUp = async () => json(200, session(3600));
  userAnswer = async () => json(200, session(3600).user);
  signUpUrls = [];
  profileReads = 0;
  orderReads = 0;
  readProfile = () => json(200, [ASHA]);
  const localStorage = memoryStorage(store);
  const sessionStorage = memoryStorage(new Map());
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('sessionStorage', sessionStorage);
  vi.stubGlobal('window', {
    localStorage, sessionStorage,
    location: { href: 'https://coco36.com/', origin: 'https://coco36.com', pathname: '/', search: '', hash: '' },
    history: { state: null, replaceState: () => {} },
    addEventListener: () => {}, removeEventListener: () => {},
  });
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'https://coco36.com');
    if (url.pathname === '/auth/v1/token') return token();
    if (url.pathname === '/auth/v1/user') return userAnswer();
    if (url.pathname === '/auth/v1/signup') { signUpUrls.push(url); return signUp(); }
    if (url.pathname === '/rest/v1/customers' && url.searchParams.get('select')?.includes('type')) {
      return readProfile(++profileReads);
    }
    if (url.pathname === '/rest/v1/orders') orderReads += 1;
    return json(200, []);
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  close?.();
  close = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Open the shop with these addresses in the browser history, on the last one. */
async function open(...history: string[]) {
  vi.resetModules();
  rt.history = history;
  rt.at = history.length - 1;
  const { supabase } = await import('../../src/lib/supabase');
  if (brokenSession) vi.spyOn(supabase.auth, 'getSession').mockRejectedValue(new Error('made-up quota exceeded'));
  const { AuthProvider } = await import('../../src/context/AuthContext');
  const { AuthPage } = await import('../../src/pages/Auth');
  const { Account } = await import('../../src/pages/Account');
  const { AccountOrderDetail } = await import('../../src/pages/AccountOrderDetail');
  const { AccountInvoice } = await import('../../src/pages/AccountInvoice');
  const { AccountCreditNote } = await import('../../src/pages/AccountCreditNote');
  const pageAt = (path: string): (() => unknown) => {
    if (path === '/auth') return AuthPage;
    if (path === '/account') return Account;
    if (/^\/account\/orders\/[^/]+$/.test(path)) return AccountOrderDetail;
    if (path.endsWith('/invoice')) return AccountInvoice;
    if (path.includes('/credit-notes/')) return AccountCreditNote;
    return () => null;
  };

  const mounted = (): Mounted => ({ slots: [], at: 0, due: [] });
  const run = <T,>(m: Mounted, component: () => T): T => {
    rt.now = m;
    m.at = 0;
    let out: T;
    try { out = component(); } finally { rt.now = null; }
    for (const effect of m.due.splice(0)) effect();
    return out;
  };
  const unmount = (m: Mounted) => m.slots.forEach((s) => { if (typeof s.stop === 'function') s.stop(); });

  const provider = mounted();
  let page = mounted();
  let tree: unknown;
  let shown = '';
  /** Render until nothing moves, as React does after a change. */
  const settle = async () => {
    for (let i = 0; i < 6; i++) {
      const value = run(provider, () => AuthProvider({ children: null }) as unknown as { props: { value: Auth } });
      rt.auth = value.props.value;
      const { pathname } = address();
      if (pathname !== shown) { unmount(page); page = mounted(); shown = pathname; }
      tree = run(page, pageAt(pathname));
      await vi.advanceTimersByTimeAsync(0);
    }
  };
  close = () => { unmount(page); unmount(provider); void supabase.auth.stopAutoRefresh(); };

  const find = (node: unknown, match: (props: Record<string, unknown>) => boolean): Record<string, unknown> | null => {
    if (Array.isArray(node)) {
      for (const child of node) { const hit = find(child, match); if (hit) return hit; }
      return null;
    }
    const props = (node as { props?: Record<string, unknown> } | null)?.props;
    if (!props) return null;
    return match(props) ? props : find(props.children, match);
  };

  const shop = {
    supabase,
    auth: () => rt.auth as Auth,
    /** The props of the first element on screen that matches. */
    find: (match: (props: Record<string, unknown>) => boolean) => find(tree, match),
    address: () => rt.history[rt.at],
    /** Time passes, with the screen kept up to date every quarter second. */
    async wait(ms: number) {
      for (let left = ms; left > 0; left -= 250) {
        await vi.advanceTimersByTimeAsync(Math.min(250, left));
        await settle();
      }
    },
    async back() { rt.at -= 1; await settle(); },
    /** Fill in the form on /auth and press its button. */
    async submit(mode: 'sign in' | 'sign up') {
      if (mode === 'sign up') {
        (find(tree, (p) => typeof p.onClick === 'function' && String(p.children).includes('Sign up'))!.onClick as () => void)();
        await settle();
      }
      const type = (kind: string, value: string) =>
        (find(tree, (p) => p.type === kind)!.onChange as (e: unknown) => void)({ target: { value } });
      type('email', 'asha@example.test');
      type('password', 'made-up-Passw0rd');
      await settle();
      void (find(tree, (p) => typeof p.onSubmit === 'function')!.onSubmit as (e: unknown) => unknown)({ preventDefault() {} });
      await shop.wait(500);
    },
  };
  await settle();
  return shop;
}

const storeSession = (expiresInSeconds: number) => store.set(KEY, JSON.stringify(session(expiresInSeconds)));

describe('a stored session that is still being refreshed', () => {
  it('waits for a slow refresh instead of sending the shopper to sign-in', async () => {
    storeSession(-60);
    token = () => after(8_000, () => json(200, session(3600)));
    const shop = await open(ORDER);
    await shop.wait(7_000);
    expect(shop.auth().loading).toBe(true);
    expect(shop.address()).toBe(ORDER);
    await shop.wait(2_000);
    expect(shop.auth().loading).toBe(false);
    expect(shop.auth().user?.id).toBe('u1');
    expect(rt.history).toEqual([ORDER]);
  });

  it('stops at the outer limit when the refresh never answers', async () => {
    storeSession(-60);
    token = never;
    const shop = await open(ORDER);
    await shop.wait(34_000);
    expect(shop.auth().loading).toBe(true);
    await shop.wait(2_000);
    expect(shop.auth().loading).toBe(false);
    expect(shop.address()).toBe(wayBack(ORDER));
  });

  it('stops at once when reading the session throws', async () => {
    // For example, the refreshed session does not fit in storage.
    storeSession(-60);
    token = never;
    brokenSession = true;
    const shop = await open(ORDER);
    await shop.wait(1_000);
    expect(shop.auth().loading).toBe(false);
    expect(shop.address()).toBe(wayBack(ORDER));
  });

  it.each([
    ['nothing is stored', () => {}],
    ['storage is blocked', () => { storeSession(-60); blockedStorage = true; }],
  ])('stops after 3 seconds when %s', async (_name, prepare) => {
    // getSession() stalls: an email link's session is being read from the URL.
    Object.assign(window.location, { href: 'https://coco36.com/#access_token=a&refresh_token=b&expires_in=3600&token_type=bearer&type=signup' });
    userAnswer = never;
    prepare();
    const shop = await open('/');
    await shop.wait(2_500);
    expect(shop.auth().loading).toBe(true);
    await shop.wait(1_000);
    expect(shop.auth().loading).toBe(false);
  });

  it('brings the shopper back to the order when a later refresh succeeds', async () => {
    storeSession(-60);
    token = dropped;
    const shop = await open(ORDER);
    await shop.wait(36_000);
    expect(shop.address()).toBe(wayBack(ORDER));
    token = async () => json(200, session(3600));
    await shop.wait(120_000);
    expect(shop.auth().user?.id).toBe('u1');
    expect(rt.history).toEqual([ORDER]);
  });
});

describe('a signed-out visitor to an account page', () => {
  it.each([
    ['the account page', '/account', '/auth?redirect=/account'],
    ['an order', ORDER, wayBack(ORDER)],
    ['an invoice', `${ORDER}/invoice`, wayBack(`${ORDER}/invoice`)],
    ['a credit note', `${ORDER}/credit-notes/cn-1`, wayBack(`${ORDER}/credit-notes/cn-1`)],
  ])('%s: sign-in knows the way back, and Back does not loop', async (_name, path, signIn) => {
    const shop = await open('/shop', path);
    expect(rt.history).toEqual(['/shop', signIn]);
    await shop.back();
    await shop.wait(1_000);
    expect(shop.address()).toBe('/shop');
  });
});

describe('after the form on /auth', () => {
  it.each(['sign in', 'sign up'] as const)('%s: back where they were, and Back does not return to /auth', async (mode) => {
    const shop = await open('/shop', wayBack(ORDER));
    await shop.submit(mode);
    expect(shop.auth().user?.id).toBe('u1');
    expect(rt.history).toEqual(['/shop', ORDER]);
  });

  it.each([
    [wayBack('/checkout'), 'https://coco36.com/auth?redirect=%2Fcheckout'],
    ['/auth', 'https://coco36.com/auth'],
    [wayBack('https://other.example'), 'https://coco36.com/auth'],
    [wayBack('//other.example'), 'https://coco36.com/auth'],
  ])('sign up from %s: the confirmation email comes back to %s', async (from, link) => {
    signUp = async () => json(200, session(3600).user);
    const shop = await open(from);
    await shop.submit('sign up');
    expect(signUpUrls.map((url) => url.searchParams.get('redirect_to'))).toEqual([link]);
    expect(shop.address()).toBe(from);
  });
});

describe('sign-out from /account', () => {
  it('still ends on the home page', async () => {
    storeSession(3600);
    const shop = await open('/account');
    await shop.wait(500);
    const button = shop.find((p) => 'onClick' in p && JSON.stringify(p.children ?? '').includes('Sign out'));
    (button!.onClick as () => void)();
    await shop.wait(1_000);
    expect(shop.address()).toBe('/');
    expect(shop.auth().user).toBeNull();
  });
});

describe('a profile read that fails', () => {
  const failed = () => json(500, { message: 'made-up failure' });

  /** Signed in as Asha with her details on screen. */
  async function signedIn() {
    storeSession(3600);
    const shop = await open('/');
    await shop.wait(1_000);
    expect(shop.auth().profile).toEqual(ASHA);
    profileReads = 0;
    return shop;
  }

  it('is tried once more, so one failure still shows the new details', async () => {
    const shop = await signedIn();
    const renamed = { ...ASHA, name: 'Asha Rao' };
    readProfile = (n) => (n === 1 ? failed() : json(200, [renamed]));
    await shop.auth().refreshProfile();
    await shop.wait(1_000);
    expect(shop.auth().profile).toEqual(renamed);
    expect(profileReads).toBe(2);
  });

  it('keeps the name and phone after a token refresh, with one retry and no loop', async () => {
    const shop = await signedIn();
    readProfile = failed;
    await shop.supabase.auth.refreshSession();
    await shop.wait(10_000);
    expect(shop.auth().profile).toEqual(ASHA);
    expect(profileReads).toBe(2);
  });

  it('keeps the name and phone after a profile edit', async () => {
    const shop = await signedIn();
    readProfile = failed;
    await shop.auth().refreshProfile();
    await shop.wait(1_000);
    expect(shop.auth().profile).toEqual(ASHA);
    expect(profileReads).toBe(2);
  });

  it('no row is still no profile, and is not retried', async () => {
    const shop = await signedIn();
    readProfile = () => json(200, []);
    await shop.auth().refreshProfile();
    await shop.wait(1_000);
    expect(shop.auth().profile).toBeNull();
    expect(profileReads).toBe(1);
  });

  it("never leaves one shopper's details on another shopper's account", async () => {
    const shop = await signedIn();
    readProfile = failed;
    token = async () => json(200, session(3600, 'u2'));
    await shop.supabase.auth.signInWithPassword({ email: 'ravi@example.test', password: 'made-up-Passw0rd' });
    await shop.wait(1_000);
    expect(shop.auth().user?.id).toBe('u2');
    expect(shop.auth().profile).toBeNull();
  });
});

describe('the user object (SA-03)', () => {
  /** On an order page, signed in as u1. */
  async function onOrderPage() {
    storeSession(3600);
    const shop = await open(ORDER);
    await shop.wait(1_000);
    expect(shop.auth().user?.id).toBe('u1');
    expect(orderReads).toBe(1);
    return shop;
  }

  it('stays the same through an auth event for the same shopper, and the page does not read again', async () => {
    const shop = await onOrderPage();
    const before = shop.auth().user;
    await shop.supabase.auth.refreshSession();
    await shop.wait(1_000);
    expect(shop.auth().user).toBe(before);
    expect(orderReads).toBe(1);
  });

  it('is the new one after a change to the account, still without a second read', async () => {
    const shop = await onOrderPage();
    readProfile = () => json(200, [{ ...ASHA, name: 'Asha Rao', email: 'new@example.test' }]);
    userAnswer = async () => json(200, { ...session(3600).user, email: 'new@example.test' });
    await shop.supabase.auth.updateUser({ email: 'new@example.test' });
    await shop.wait(1_000);
    expect(shop.auth().user?.email).toBe('new@example.test');
    expect(shop.auth().profile?.name).toBe('Asha Rao');
    expect(orderReads).toBe(1);
  });

  it('is replaced by another shopper, and the page reads for them', async () => {
    const shop = await onOrderPage();
    token = async () => json(200, session(3600, 'u2'));
    await shop.supabase.auth.signInWithPassword({ email: 'ravi@example.test', password: 'made-up-Passw0rd' });
    await shop.wait(1_000);
    expect(shop.auth().user?.id).toBe('u2');
    expect(orderReads).toBe(2);
  });
});
