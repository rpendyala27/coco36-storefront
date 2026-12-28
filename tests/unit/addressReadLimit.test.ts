import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The address list read ends within the read limit. A read that never answers
 * is a failed read: checkout and /account already show "couldn't load" with
 * Retry for that, and a save goes on without knowing the book.
 *
 * The fake client answers like supabase-js: an aborted request resolves with
 * an error, it does not throw.
 */

type Answer = { data: unknown; error: { message: string } | null };
const db = vi.hoisted(() => ({
  /** What the next list read does: an answer, or 'never'. */
  list: 'never' as Answer | 'never',
  signals: [] as AbortSignal[],
  inserted: [] as Record<string, unknown>[],
  updates: 0,
}));

vi.mock('../../src/lib/customerSync', () => ({ ensureCustomer: async () => {} }));
vi.mock('../../src/lib/supabase', () => ({
  supabase: {
    from: () => {
      let signal: AbortSignal | undefined;
      let write: 'insert' | 'update' | undefined;
      const read = (): Promise<Answer> => {
        if (write === 'update') { db.updates += 1; return Promise.resolve({ data: [], error: null }); }
        const plan = db.list;
        if (plan !== 'never') return Promise.resolve(plan);
        return new Promise((resolve) => {
          signal?.addEventListener('abort', () => resolve({ data: null, error: { message: 'AbortError: The operation was aborted.' } }));
        });
      };
      const q: Record<string, unknown> = {
        insert: (row: Record<string, unknown>) => { write = 'insert'; db.inserted.push(row); return q; },
        update: () => { write = 'update'; return q; },
        abortSignal: (s: AbortSignal) => { signal = s; db.signals.push(s); return q; },
        single: async () => ({ data: { ...db.inserted.at(-1), id: 'addr-new' }, error: null }),
        then: (ok: (v: Answer) => unknown, bad?: (e: unknown) => unknown) => read().then(ok, bad),
      };
      for (const m of ['select', 'eq', 'neq', 'is', 'order']) q[m] = () => q;
      return q;
    },
  },
}));

const { addAddress, listAddresses } = await import('../../src/lib/addresses');
const { READ_LIMIT_MS } = await import('../../src/lib/timeLimit');

const HOME = { id: 'addr-1', is_default: true };
const input = { name: 'Asha', line1: '1 Beach Road', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' };
const FAILED_READ = 'addresses could not be read';

/** How a promise stands now, without waiting for it. */
async function outcome(p: Promise<unknown>): Promise<string> {
  const seen = await Promise.race([p.then(() => 'answered', (e: Error) => e.message), Promise.resolve('waiting')]);
  return seen;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Object.assign(db, { list: 'never', signals: [], inserted: [], updates: 0 });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('the address list read has a time limit', () => {
  it('is the 5 second read limit', () => {
    expect(READ_LIMIT_MS).toBe(5_000);
  });

  it('a read that never answers fails like any failed read, at the limit and not before', async () => {
    const read = listAddresses('user-1');
    read.catch(() => {});

    await vi.advanceTimersByTimeAsync(4_999);
    expect(await outcome(read)).toBe('waiting');

    await vi.advanceTimersByTimeAsync(1);
    await expect(read).rejects.toThrow(FAILED_READ);
  });

  it('drops the request at the limit and leaves no timer', async () => {
    const read = listAddresses('user-1');
    read.catch(() => {});
    expect(db.signals).toHaveLength(1);
    expect(db.signals[0].aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(db.signals[0].aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('an aborted request is the same failed read', async () => {
    db.list = { data: null, error: { message: 'AbortError: The operation was aborted.' } };
    await expect(listAddresses('user-1')).rejects.toThrow(FAILED_READ);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a read that answers in time gives the rows, keeps its request and leaves no timer', async () => {
    db.list = { data: [HOME], error: null };
    expect(await listAddresses('user-1')).toEqual([HOME]);
    expect(db.signals[0].aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the next read (Retry) asks again and works after one that ran out of time', async () => {
    const first = listAddresses('user-1');
    first.catch(() => {});
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(first).rejects.toThrow(FAILED_READ);

    db.list = { data: [HOME], error: null };
    expect(await listAddresses('user-1')).toEqual([HOME]);
    expect(db.signals).toHaveLength(2);
    expect(db.signals[1].aborted).toBe(false);
  });
});

describe('saving an address when the list read never answers', () => {
  it('saves after the limit, and does not make the address the default on its own', async () => {
    const save = addAddress('user-1', input);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(db.inserted).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect((await save)?.id).toBe('addr-new');
    expect(db.inserted).toHaveLength(1);
    expect(db.inserted[0]).toMatchObject({ customer_id: 'user-1', is_default: false });
    expect(db.updates).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("the form's own tick still sets the default, and the old default is cleared", async () => {
    const save = addAddress('user-1', { ...input, is_default: true });
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await save)?.id).toBe('addr-new');
    expect(db.inserted[0]).toMatchObject({ is_default: true });
    expect(db.updates).toBe(1);
  });
});
