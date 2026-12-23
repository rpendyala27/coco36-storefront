import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Sign out takes the session out of this browser whatever Supabase Auth answers.
 *
 * The real AuthProvider and the real supabase-js client; only `fetch` and the
 * browser globals are faked. The suite has no DOM, so the provider's hooks are
 * run by hand (see sf10aAccountTrack.test.ts). All tokens are made up.
 */

const hooks = vi.hoisted(() => ({ on: false, at: 0, state: [] as unknown[], effects: [] as (() => unknown)[] }));

vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  const slot = (init: unknown) => {
    const k = hooks.at++;
    if (!(k in hooks.state)) hooks.state[k] = typeof init === 'function' ? init() : init;
    return k;
  };
  return {
    ...real,
    useState: (init: unknown) => {
      if (!hooks.on) return real.useState(init);
      const k = slot(init);
      return [hooks.state[k], (v: unknown) => { hooks.state[k] = typeof v === 'function' ? v(hooks.state[k]) : v; }];
    },
    useRef: (init: unknown) => (hooks.on ? hooks.state[slot({ current: init })] : real.useRef(init)),
    useEffect: (fn: () => void, deps?: unknown[]) => (hooks.on ? void hooks.effects.push(fn) : real.useEffect(fn, deps)),
  };
});

const KEY = 'sb-signouttest-auth-token';
const CART = 'coco36-cart';
const DRAFT = 'coco36.checkout-draft:u1';

let store: Map<string, string>;
/** Every request to Auth, as `METHOD /path?query`. */
let authCalls: string[];
let logout: () => Response;
let refresh: () => Response;
let unmount: (() => void) | null;

const answer = (status: number, body: unknown = {}) =>
  new Response(status === 204 ? null : typeof body === 'string' ? body : JSON.stringify(body), { status });
const dropped = (): never => { throw new TypeError('Failed to fetch'); };

function session(expiresInSeconds: number, name = 'one') {
  return {
    access_token: `made-up-access-${name}`,
    refresh_token: `made-up-refresh-${name}`,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + expiresInSeconds,
    user: { id: 'u1', email: 'asha@example.test', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '2026-12-01T00:00:00Z' },
  };
}

const memoryStorage = (map: Map<string, string>) => ({
  get length() { return map.size; },
  key: (i: number) => [...map.keys()][i] ?? null,
  getItem: (k: string) => map.get(k) ?? null,
  setItem: (k: string, v: string) => { map.set(k, String(v)); },
  removeItem: (k: string) => { map.delete(k); },
});

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://signouttest.supabase.invalid');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'made-up-anon-key');
  store = new Map([[CART, '[{"id":"cart-line"}]'], [DRAFT, '{"name":"Asha"}']]);
  authCalls = [];
  logout = () => answer(204);
  refresh = () => answer(200, session(3600, 'two'));
  const localStorage = memoryStorage(store);
  const sessionStorage = memoryStorage(new Map());
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('sessionStorage', sessionStorage);
  vi.stubGlobal('window', {
    localStorage, sessionStorage,
    location: { href: 'https://coco36.com/', pathname: '/', search: '', hash: '' },
    history: { state: null, replaceState: () => {} },
    addEventListener: () => {}, removeEventListener: () => {},
  });
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'https://coco36.com');
    if (!url.pathname.startsWith('/auth/v1/')) return answer(200, []);
    authCalls.push(`${init?.method ?? 'GET'} ${url.pathname.slice('/auth/v1'.length)}${url.search}`);
    return url.pathname.endsWith('/logout') ? logout() : refresh();
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  unmount?.();
  unmount = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Auth = ReturnType<typeof import('../../src/context/AuthContext')['useAuth']>;

/** Load the page: a new client on the same browser storage, and the provider mounted on it. */
async function loadPage() {
  unmount?.();
  vi.resetModules();
  Object.assign(hooks, { at: 0, state: [], effects: [] });
  const { supabase } = await import('../../src/lib/supabase');
  const { AuthProvider } = await import('../../src/context/AuthContext');
  const render = (): Auth => {
    hooks.on = true;
    hooks.at = 0;
    try {
      return (AuthProvider({ children: null }) as unknown as { props: { value: Auth } }).props.value;
    } finally { hooks.on = false; }
  };
  render();
  const cleanups = hooks.effects.splice(0).map((run) => run() as (() => void) | undefined);
  unmount = () => { cleanups.forEach((stop) => stop?.()); void supabase.auth.stopAutoRefresh(); };
  const events: string[] = [];
  supabase.auth.onAuthStateChange((event) => { events.push(event); });
  await vi.waitFor(() => expect(render().loading).toBe(false));
  return { supabase, auth: render, events };
}

const signIn = (expiresInSeconds = 3600) => {
  store.set(KEY, JSON.stringify(session(expiresInSeconds)));
  store.set(`${KEY}-code-verifier`, '"made-up-verifier"');
};
const authKeys = () => [...store.keys()].filter((k) => k.startsWith(KEY));

const FAILURES: [string, () => Response][] = [
  ['500', () => answer(500, { message: 'made-up failure' })],
  ['503', () => answer(503, 'upstream unavailable')],
  ['429', () => answer(429, { error_code: 'over_request_rate_limit', msg: 'made-up limit' })],
  ['429 with an HTML page', () => answer(429, '<html>slow down</html>')],
  ['dropped connection', dropped],
];

describe('Sign out while Auth is failing', () => {
  it.each(FAILURES)('%s: the session leaves this browser and a reload stays signed out', async (_name, failure) => {
    signIn();
    const page = await loadPage();
    expect(page.auth().user?.id).toBe('u1');

    logout = failure;
    await page.auth().signOut();

    expect(authCalls[0]).toBe('POST /logout?scope=global');
    expect(authKeys()).toEqual([]);
    expect(page.events).toContain('SIGNED_OUT');
    expect(page.auth().user).toBeNull();

    logout = () => answer(204);
    const reloaded = await loadPage();
    expect(reloaded.auth().user).toBeNull();
    expect((await reloaded.supabase.auth.getSession()).data.session).toBeNull();
  });

  it('keeps the cart and clears the checkout draft, as a normal sign-out does', async () => {
    signIn();
    const page = await loadPage();
    logout = () => answer(500);
    await page.auth().signOut();
    expect([...store.keys()]).toEqual([CART]);
  });

  it('an expired token that cannot be refreshed: the session still goes', async () => {
    signIn();
    const page = await loadPage();
    store.set(KEY, JSON.stringify(session(-60)));
    logout = () => answer(503);
    refresh = () => answer(503);
    vi.useFakeTimers();
    const done = page.auth().signOut();
    // supabase-js retries the refresh for about 25 seconds first.
    await vi.advanceTimersByTimeAsync(31_000);
    await done;
    expect(authKeys()).toEqual([]);
  });

  it('a refresh refused with 429 just before the token expired: the session still goes', async () => {
    signIn();
    const page = await loadPage();
    // The refresh fails while the token has seconds left, so supabase-js keeps
    // the session and remembers the refusal for a minute.
    store.set(KEY, JSON.stringify(session(5)));
    logout = () => answer(429);
    refresh = () => answer(429, { error_code: 'over_request_rate_limit', msg: 'made-up limit' });
    await page.supabase.auth.getSession();
    expect(authKeys()).toContain(KEY);
    vi.setSystemTime(Date.now() + 10_000);
    await page.auth().signOut();
    expect(authKeys()).toEqual([]);
  });
});

describe('Sign out while Auth is healthy', () => {
  it('revokes the session at Auth once, on every device, and clears this browser', async () => {
    signIn();
    const page = await loadPage();
    await page.auth().signOut();
    expect(authCalls).toEqual(['POST /logout?scope=global']);
    expect([...store.keys()]).toEqual([CART]);
    expect(page.events).toContain('SIGNED_OUT');
    expect(page.auth().user).toBeNull();
  });

  it('a token refresh that finishes during sign-out does not bring the session back', async () => {
    signIn();
    const page = await loadPage();
    let finishRefresh = () => {};
    const waiting = new Promise<void>((resolve) => { finishRefresh = resolve; });
    const plainFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/token')) await waiting;
      return plainFetch(input, init);
    });
    const refreshing = page.supabase.auth.refreshSession();
    const done = page.auth().signOut();
    await done;
    finishRefresh();
    await refreshing;
    expect(authKeys()).toEqual([]);
    expect(page.auth().user).toBeNull();
    // Still closed for a moment after sign-out, then open again.
    expect(page.auth().signingOut).toBe(true);
    await vi.waitFor(() => expect(page.auth().signingOut).toBe(false));
  });
});
