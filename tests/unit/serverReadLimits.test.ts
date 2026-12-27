import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, setTemplate } from '../../server/render';
import { resetCatalogCache } from '../../server/catalog';
import { readHandlingDaysLive } from '../../server/dispatchZone';
import { insertSignup } from '../../server/notify';
import {
  claimSignup, listStock, listTallies, listUnsent, lookupAuthEmail, markSignupSent, releaseSignup,
} from '../../server/notifyStore';

/**
 * SA-04 (F44): a database that never answers cannot hold a page or a
 * back-in-stock request until the function is stopped at 10 seconds.
 * The clock is fake; a read only ends when its own time limit fires.
 */

const ENV = {
  SUPABASE_URL: 'https://db.example.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service-role-test',
};
const LIMIT = 4_000;

/** Never answers. Fails when the caller's signal fires, as fetch does. */
const hang = vi.fn((_url: unknown, init?: RequestInit) => new Promise<Response>((_, reject) => {
  init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
}));
const hanging = hang as unknown as typeof fetch;
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

/** 'pending' until the promise settles, then its value or 'failed'. */
function watch(promise: Promise<unknown>) {
  const seen: { now: unknown } = { now: 'pending' };
  promise.then((v) => { seen.now = v; }, () => { seen.now = 'failed'; });
  return seen;
}

beforeAll(() => { setTemplate(readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8')); });

beforeEach(() => {
  resetCatalogCache();
  hang.mockClear();
  vi.useFakeTimers();
  // Node's own AbortSignal.timeout ignores the fake clock.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const c = new AbortController();
    setTimeout(() => c.abort(new DOMException('made-up timeout', 'TimeoutError')), ms);
    return c.signal;
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubEnv('VITE_SUPABASE_URL', ENV.SUPABASE_URL);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', ENV.SUPABASE_SERVICE_ROLE_KEY);
});

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('dispatch days', () => {
  it('a read that never answers does not hold the page: today\'s fallback, after 4 seconds', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) =>
      String(url).includes('/delivery_zones') ? hanging(url, init) : Promise.resolve(json([])));
    const page = watch(render('/shop', '', 'coco36.com'));
    await vi.advanceTimersByTimeAsync(LIMIT - 1);
    expect(page.now).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(page.now).toMatchObject({ status: 200 });
    expect((page.now as { body: string }).body).toContain('Ships in 1 business day');
  });

  it('is asked for together with the catalogue, so two slow reads are not added up', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => new Promise((resolve) => {
      const zone = String(url).includes('/delivery_zones');
      setTimeout(() => resolve(json(zone ? [{ handling_days: 3, priority: 1 }] : [])), 3_000);
    }));
    const page = watch(render('/shop', '', 'coco36.com'));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(page.now).toMatchObject({ status: 200 });
    expect((page.now as { body: string }).body).toContain('Ships in 3 business days');
  });
});

describe('4 second limit', () => {
  const ROW = { product_key: 'p', product_name: 'Cocoa', email: 'asha@example.test', phone: null, audience: null, pack_size: null };
  it.each<[string, () => Promise<unknown>, unknown]>([
    ['dispatch days', () => readHandlingDaysLive(ENV, hanging), null],
    ['sign-in check', () => lookupAuthEmail(ENV, 'made-up', hanging), null],
    ['sign-up insert', () => insertSignup(ENV, ROW, hanging), 'unavailable'],
    ['unsent sign-ups', () => listUnsent(ENV, hanging), 'failed'],
    ['stock', () => listStock(ENV, hanging), 'failed'],
    ['tallies', () => listTallies(ENV, hanging), 'failed'],
  ])('%s', async (_name, call, after) => {
    const result = watch(call());
    await vi.advanceTimersByTimeAsync(LIMIT - 1);
    expect(result.now).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(result.now).toEqual(after);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['claim', () => claimSignup(ENV, 'id', hanging)],
    ['release', () => releaseSignup(ENV, 'id', hanging)],
    ['mark sent', () => markSignupSent(ENV, 'id', 'mail', hanging)],
  ])('the %s update has none: one that is cut off could send twice', async (_name, call) => {
    const result = watch(call());
    await vi.advanceTimersByTimeAsync(60_000);
    expect(result.now).toBe('pending');
    expect(hang.mock.calls[0][1]?.signal).toBeUndefined();
  });
});
