import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** SF-S6: checkout reads the store settings again, and a bad answer never changes good values. */

const hooks = vi.hoisted(() => ({ on: false, state: undefined as unknown, has: false, effects: [] as (() => unknown)[] }));
vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  return {
    ...real,
    useState: (init: unknown) => {
      if (!hooks.on) return real.useState(init);
      if (!hooks.has) { hooks.state = init; hooks.has = true; }
      return [hooks.state, (next: unknown) => { hooks.state = next; }];
    },
    useEffect: (fn: () => void, deps?: unknown[]) => { if (hooks.on) hooks.effects.push(fn); else real.useEffect(fn, deps); },
  };
});
vi.mock('../../src/lib/supabase', () => ({ API_URL: 'https://admin.example.test', supabase: {} }));
vi.mock('../../src/lib/supabase.js', () => ({ API_URL: 'https://admin.example.test', supabase: {} }));

const { DEFAULT_CONFIG, getStoreConfig, loadStoreConfig, refreshStoreConfig, resetStoreConfigCache, useStoreConfig } =
  await import('../../src/lib/storeConfig');

const ADMIN = { freeShippingPaise: 150000, flatShippingPaise: 14900, codSurchargePaise: 6000, returnWindowDays: 5, orderingOpen: true, maxQtyPerItem: 20 };
const ZONE = { handlingDays: 2, codEnabled: true };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
type Answer = () => Response | Promise<Response>;
let calls: { url: string; init?: RequestInit }[];
/** What the two addresses answer from now on. */
const serve = (admin: Answer, zone: Answer = () => json(ZONE)) => {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return url.startsWith('https://admin.') ? admin() : zone();
  });
};
const later = () => { let answer!: (r: Response) => void; const promise = new Promise<Response>((r) => { answer = r; }); return { promise, answer }; };

beforeEach(() => { resetStoreConfigCache(); calls = []; Object.assign(hooks, { on: false, has: false, state: undefined, effects: [] }); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('reading again', () => {
  it('ordinary pages keep one load; a refresh reads both addresses again, past the browser cache', async () => {
    serve(() => json(ADMIN));
    await loadStoreConfig();
    await loadStoreConfig();
    expect(calls).toHaveLength(2);
    serve(() => json({ ...ADMIN, flatShippingPaise: 19900, orderingOpen: false }));
    expect(await refreshStoreConfig()).toMatchObject({ flatShippingPaise: 19900, orderingOpen: false });
    expect(calls).toHaveLength(4);
    expect(calls.slice(2).map((c) => c.init?.cache)).toEqual(['reload', 'reload']);
    // and a plain load afterwards sees the new values without another read
    await loadStoreConfig();
    expect(getStoreConfig().flatShippingPaise).toBe(19900);
    expect(calls).toHaveLength(4);
  });

  it('two refreshes at once share one read; the next visit reads again', async () => {
    serve(() => json(ADMIN));
    await Promise.all([refreshStoreConfig(), refreshStoreConfig()]);
    expect(calls).toHaveLength(2);
    await refreshStoreConfig();
    expect(calls).toHaveLength(4);
  });

  it('a first load that comes during a refresh shares it', async () => {
    serve(() => json(ADMIN));
    await Promise.all([refreshStoreConfig(), loadStoreConfig()]);
    expect(calls).toHaveLength(2);
  });

  it('closed to open, and open to closed', async () => {
    serve(() => json({ ...ADMIN, orderingOpen: false }));
    expect((await loadStoreConfig()).orderingOpen).toBe(false);
    serve(() => json(ADMIN));
    expect((await refreshStoreConfig()).orderingOpen).toBe(true);
    serve(() => json({ ...ADMIN, orderingOpen: false }));
    expect((await refreshStoreConfig()).orderingOpen).toBe(false);
  });
});

describe('a bad answer', () => {
  const { flatShippingPaise: _fee, ...noFee } = ADMIN;
  const { orderingOpen: _open, ...noOpen } = ADMIN;
  const BAD: [string, Answer][] = [
    ['offline', () => { throw new Error('offline'); }],
    ['a 500', () => json({ error: 'config unavailable' }, 500)],
    ['not JSON', () => new Response('<html>', { status: 200 })],
    ['null', () => json(null)],
    ['an empty object', () => json({})],
    ['a fee as text', () => json({ ...ADMIN, flatShippingPaise: '0' })],
    ['a negative fee', () => json({ ...ADMIN, codSurchargePaise: -1 })],
    ['a fraction of a paisa', () => json({ ...ADMIN, freeShippingPaise: 1200.5 })],
    ['a missing fee', () => json(noFee)],
    ['no ordering switch', () => json(noOpen)],
  ];
  it.each(BAD)('%s on a refresh keeps the last good admin values, closed shop included', async (_name, bad) => {
    const good = { ...ADMIN, orderingOpen: false };
    serve(() => json(good));
    await loadStoreConfig();
    serve(bad);
    const next = await refreshStoreConfig();
    expect(next).toMatchObject(good);
    expect(next.sourced).toEqual({ handlingDays: true, freeShippingPaise: true, returnWindowDays: true });
  });

  it.each(BAD.slice(0, 5))('%s on the first load gives the defaults', async (_name, bad) => {
    serve(bad, () => { throw new Error('offline'); });
    expect(await loadStoreConfig()).toMatchObject(DEFAULT_CONFIG);
  });

  it('COD goes off when its own read fails, and comes back with the next good one', async () => {
    serve(() => json(ADMIN));
    expect((await loadStoreConfig()).codEnabled).toBe(true);
    serve(() => json({ ...ADMIN, codEnabled: true }), () => json({}, 503));
    expect(await refreshStoreConfig()).toMatchObject({ codEnabled: false, flatShippingPaise: 14900, handlingDays: 2 });
    serve(() => json({}, 500), () => json({ ...ZONE, codEnabled: 'true' }));
    expect((await refreshStoreConfig()).codEnabled).toBe(false);
    serve(() => json({}, 500));
    expect(await refreshStoreConfig()).toMatchObject({ codEnabled: true, flatShippingPaise: 14900 });
  });

  it.each([null, 0, 1.5, '2'])('dispatch days of %s on a refresh keep the last good number; COD still follows that read', async (handlingDays) => {
    serve(() => json(ADMIN));
    await loadStoreConfig();
    // What /api/public/config answers when its zone read fails: 200 with null.
    serve(() => json(ADMIN), () => json({ handlingDays, codEnabled: false }));
    expect(await refreshStoreConfig()).toMatchObject({ handlingDays: 2, codEnabled: false, sourced: { handlingDays: true } });
    serve(() => json(ADMIN), () => json({ handlingDays: 3, codEnabled: true }));
    expect(await refreshStoreConfig()).toMatchObject({ handlingDays: 3, codEnabled: true });
  });
});

describe('answers out of order', () => {
  it('an older answer that arrives late changes nothing', async () => {
    const slow = later();
    serve(() => slow.promise);
    const first = loadStoreConfig();
    serve(() => json({ ...ADMIN, flatShippingPaise: 0, orderingOpen: false }), () => json({ handlingDays: 3, codEnabled: false }));
    await refreshStoreConfig();
    slow.answer(json(ADMIN));
    await first;
    expect(getStoreConfig()).toMatchObject({ flatShippingPaise: 0, orderingOpen: false, codEnabled: false, handlingDays: 3 });
  });

  it('but it is used when the newer read failed: real values beat the defaults', async () => {
    const slow = later();
    serve(() => slow.promise);
    const first = loadStoreConfig();
    serve(() => json({}, 500), () => json({}, 500));
    await refreshStoreConfig();
    slow.answer(json(ADMIN));
    await first;
    expect(getStoreConfig()).toMatchObject({ flatShippingPaise: 14900, codEnabled: false });
  });
});

it('something already on screen gets the new values, until it leaves', async () => {
  serve(() => json(ADMIN));
  const show = () => { hooks.on = true; hooks.effects = []; try { return useStoreConfig(); } finally { hooks.on = false; } };
  show();
  const leave = hooks.effects[0]() as () => void;
  await loadStoreConfig();
  expect(show().maxQtyPerItem).toBe(20);
  serve(() => json({ ...ADMIN, maxQtyPerItem: 5, flatShippingPaise: 19900 }));
  await refreshStoreConfig();
  expect(show()).toMatchObject({ maxQtyPerItem: 5, flatShippingPaise: 19900 });
  leave();
  serve(() => json(ADMIN));
  await refreshStoreConfig();
  expect(show().maxQtyPerItem).toBe(5);
});
