import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STALE_MS, sharedRead } from '../../src/lib/sharedRead';

/** SA-07: products and categories are read once per visit and shared. */

type Pending = { ok: (v: string[]) => void; no: () => void };
let asked: Pending[];
const read = () => new Promise<string[]>((ok, no) => { asked.push({ ok, no: () => no(new Error('made-up')) }); });
const tick = () => new Promise((r) => setImmediate(r));
let now: number;

beforeEach(() => { asked = []; now = 1_000_000; vi.spyOn(Date, 'now').mockImplementation(() => now); });
afterEach(() => { vi.restoreAllMocks(); });

describe('one shared copy', () => {
  it('the first caller reads, the rest follow, and everyone is told', async () => {
    const store = sharedRead(read);
    const seen = vi.fn();
    const stop = store.watch(seen);
    expect(store.get()).toEqual({ data: undefined, loading: true, error: false });
    store.refresh();
    store.refresh();
    const loaded = store.load();
    expect(asked).toHaveLength(1);
    asked[0].ok(['a']);
    expect(await loaded).toEqual(['a']);
    expect(store.get()).toEqual({ data: ['a'], loading: false, error: false });
    expect(seen).toHaveBeenCalledTimes(1);
    expect(await store.load()).toEqual(['a']);
    stop();
    expect(asked).toHaveLength(1);
  });

  it('reads again only when the copy is older than 60 seconds, and shows the old one meanwhile', async () => {
    expect(STALE_MS).toBe(60_000);
    const store = sharedRead(read);
    store.refresh();
    asked[0].ok(['a']);
    await tick();
    now += 60_000;
    store.refresh();
    expect(asked).toHaveLength(1);
    now += 1;
    store.refresh();
    store.refresh();
    expect(asked).toHaveLength(2);
    expect(store.get()).toEqual({ data: ['a'], loading: false, error: false });
    asked[1].ok(['b']);
    await tick();
    expect(store.get().data).toEqual(['b']);
  });

  it('a failed second read keeps the copy, and the next page tries again', async () => {
    const store = sharedRead(read);
    store.refresh();
    asked[0].ok(['a']);
    await tick();
    now += 61_000;
    store.refresh();
    asked[1].no();
    await tick();
    expect(store.get()).toEqual({ data: ['a'], loading: false, error: false });
    store.refresh();
    expect(asked).toHaveLength(3);
  });

  it('a failed first read says so; Retry shows loading and shares one read', async () => {
    const store = sharedRead(read);
    const loaded = store.load().catch(() => 'failed');
    asked[0].no();
    expect(await loaded).toBe('failed');
    await tick();
    expect(store.get()).toEqual({ data: undefined, loading: false, error: true });
    store.retry();
    store.retry();
    expect(asked).toHaveLength(2);
    expect(store.get()).toEqual({ data: undefined, loading: true, error: false });
    asked[1].ok(['a']);
    await tick();
    expect(store.get()).toEqual({ data: ['a'], loading: false, error: false });
  });

  it('a read that hangs for a minute does not block the next one, and a late answer never covers a newer one', async () => {
    const store = sharedRead(read);
    store.refresh();
    now += 61_000;
    store.refresh();
    expect(asked).toHaveLength(2);
    asked[1].ok(['new']);
    await tick();
    asked[0].ok(['old']);
    await tick();
    expect(store.get().data).toEqual(['new']);
  });
});
