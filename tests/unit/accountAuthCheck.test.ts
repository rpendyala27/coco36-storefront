import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleAccountInvoicePayment } from '../../server/accountInvoicePayment';
import { handleAccountRefunds } from '../../server/accountRefunds';

/**
 * SA-03 · the two account routes tell "not signed in" (401) apart from "could
 * not check" (503), and answer before the platform stops them at 10 seconds.
 */

const USER = '11111111-1111-4111-8111-111111111111';
const OWN = '22222222-2222-4222-8222-222222222222';
const ENV = {
  SUPABASE_URL: 'https://db.example.test',
  SUPABASE_ANON_KEY: 'anon-public',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-test',
};

type Answer = (init?: RequestInit) => Promise<Response>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const signedIn: Answer = async () => json({ id: USER });
/** A connection that never answers: only the caller's own time limit ends it. */
const never: Answer = (init) => new Promise((_, reject) => {
  init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
});

const routes = [
  ['refunds', (authorization: string | undefined, fetchImpl: typeof fetch, env = ENV) =>
    handleAccountRefunds({ authorization, orderIds: OWN, env, fetchImpl })],
  ['invoice-payment', (authorization: string | undefined, fetchImpl: typeof fetch, env = ENV) =>
    handleAccountInvoicePayment({ authorization, orderId: OWN, env, fetchImpl })],
] as const;

/** Auth, the orders read and the second read, each with its own answer. */
function backend(auth: Answer, orders: Answer = async () => json([{ id: OWN }]), rows: Answer = async () => json([])) {
  const calls: string[] = [];
  const fetchImpl = ((input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    calls.push(pathname);
    if (pathname === '/auth/v1/user') return auth(init);
    return pathname === '/rest/v1/orders' ? orders(init) : rows(init);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

describe.each(routes)('/api/account/%s: who is asking', (_name, ask) => {
  it.each([
    ['no token', undefined, signedIn],
    ['a malformed token', 'Bearer two words', signedIn],
    ['another scheme', 'Basic abc', signedIn],
    ['a token far too long', `Bearer ${'a'.repeat(4097)}`, signedIn],
    ['a 401 from Auth', 'Bearer t', async () => json({}, 401)],
    ['a 403 from Auth', 'Bearer t', async () => json({}, 403)],
  ] as [string, string | undefined, Answer][])('%s is "not signed in"', async (_case, authorization, auth) => {
    const { calls, fetchImpl } = backend(auth);
    expect(await ask(authorization, fetchImpl)).toEqual({ status: 401, body: { error: 'Please sign in.' } });
    expect(calls.some((path) => path.startsWith('/rest/'))).toBe(false);
  });

  it.each([
    ['a 500 from Auth', async () => json({}, 500)],
    ['a 429 from Auth', async () => json({}, 429)],
    ['a dropped connection', async () => { throw new TypeError('fetch failed'); }],
    ['an answer that is not a user', async () => json({ id: 'nobody' })],
    ['an answer that is not JSON', async () => new Response('<html>', { status: 200 })],
  ] as [string, Answer][])('%s is "could not check"', async (_case, auth) => {
    const { calls, fetchImpl } = backend(auth);
    expect(await ask('Bearer t', fetchImpl)).toEqual({ status: 503, body: { error: 'Try again.' } });
    expect(calls).toEqual(['/auth/v1/user']);
  });

  it('missing settings are "could not check"', async () => {
    const { calls, fetchImpl } = backend(signedIn);
    expect(await ask('Bearer t', fetchImpl, { ...ENV, SUPABASE_ANON_KEY: '' })).toEqual({ status: 503, body: { error: 'Try again.' } });
    expect(calls).toEqual([]);
  });
});

describe.each(routes)('/api/account/%s: a read that never answers', (_name, ask) => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Node runs AbortSignal.timeout on its own clock; put it on the fake one.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const stop = new AbortController();
      setTimeout(() => stop.abort(new DOMException('timed out', 'TimeoutError')), ms);
      return stop.signal;
    });
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  const slow = (ms: number, answer: Answer): Answer => (init) => new Promise((resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
    setTimeout(() => resolve(answer(init)), ms);
  });
  const orders: Answer = async () => json([{ id: OWN }]);

  it.each([
    ['the sign-in check', 3_000, backend(never)],
    ['the orders read', 2_000, backend(signedIn, never)],
    ['the second read', 2_000, backend(signedIn, orders, never)],
    ['each step as slow as it may be', 7_000, backend(slow(2_999, signedIn), slow(1_999, orders), never)],
  ] as [string, number, ReturnType<typeof backend>][])('%s: 503 within %i ms', async (_case, limit, { fetchImpl }) => {
    let status = 0;
    void ask('Bearer t', fetchImpl).then((res) => { status = res.status; });
    await vi.advanceTimersByTimeAsync(limit - 10);
    expect(status).toBe(0);
    await vi.advanceTimersByTimeAsync(10);
    expect(status).toBe(503);
  });
});
