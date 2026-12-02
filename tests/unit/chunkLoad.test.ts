import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHUNK_RELOAD_STORAGE_KEY,
  CHUNK_RELOAD_WINDOW_MS,
  clearChunkReloadGuard,
  installChunkRecovery,
  isChunkLoadError,
  recoverChunkInBrowser,
  recoverFromChunkError,
  type ChunkReloadStorage,
} from '../../src/lib/chunkLoad';

function memoryStorage(initial?: Record<string, string>): ChunkReloadStorage {
  const data = new Map(Object.entries(initial ?? {}));
  return {
    getItem: (key) => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
}

const chunkError = () => new TypeError('Failed to fetch dynamically imported module: /assets/Auth.js');

describe('chunk load error matcher', () => {
  it('recognises stale hashed chunks and ignores other failures', () => {
    expect(isChunkLoadError(chunkError())).toBe(true);
    expect(isChunkLoadError(new Error('Failed to load chunk: /assets/Account.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/Checkout.css'))).toBe(true);
    expect(isChunkLoadError(new Error('error loading dynamically imported module'))).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError({ name: 'ChunkLoadError', message: 'Loading chunk 4 failed.' })).toBe(true);
    expect(isChunkLoadError(new TypeError('Failed to fetch'))).toBe(false);
    expect(isChunkLoadError(new Error('Something went wrong'))).toBe(false);
    expect(isChunkLoadError('shopper@example.com')).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});

describe('chunk reload guard', () => {
  const order: string[] = [];
  const storage = () => {
    const base = memoryStorage();
    return {
      storage: {
        getItem: (key: string) => base.getItem(key),
        setItem: (key: string, value: string) => {
          order.push('arm');
          base.setItem(key, value);
        },
        removeItem: (key: string) => base.removeItem(key),
      },
      read: base,
    };
  };

  it('reloads once, reports first, and refuses a second reload within 10s', () => {
    order.length = 0;
    const { storage: store, read } = storage();
    const reloads: number[] = [];
    const reports: unknown[] = [];
    const error = chunkError();
    const run = (now: number, alreadyReported = false) => recoverFromChunkError(error, {
      storage: store,
      now,
      alreadyReported,
      report: (value) => {
        order.push('report');
        reports.push(value);
      },
      reload: () => {
        order.push('reload');
        reloads.push(now);
      },
    });

    expect(run(1_000)).toBe('reloaded');
    expect(order).toEqual(['report', 'arm', 'reload']);
    expect(reports).toEqual([error]);
    expect(read.getItem(CHUNK_RELOAD_STORAGE_KEY)).toBe('1000');

    // The boundary and a second listener in the same window must not reload or report again.
    expect(run(1_000 + CHUNK_RELOAD_WINDOW_MS - 1, true)).toBe('blocked');
    expect(run(1_000 + 50)).toBe('blocked');
    expect(reloads).toEqual([1_000]);
    expect(reports).toEqual([error]);
  });

  it('reloads again after the window, and after a successful load clears the guard', () => {
    const store = memoryStorage();
    let reloads = 0;
    const error = new Error('Failed to load chunk: /assets/Checkout.js');
    const run = (now: number) => recoverFromChunkError(error, {
      storage: store,
      now,
      report: () => {},
      reload: () => { reloads += 1; },
    });

    expect(run(5_000)).toBe('reloaded');
    expect(run(5_000 + CHUNK_RELOAD_WINDOW_MS)).toBe('reloaded');
    expect(reloads).toBe(2);

    clearChunkReloadGuard(store);
    expect(store.getItem(CHUNK_RELOAD_STORAGE_KEY)).toBeNull();
    // Still inside the previous window. Only the clear makes this reload.
    expect(run(5_000 + CHUNK_RELOAD_WINDOW_MS + 1)).toBe('reloaded');
    expect(reloads).toBe(3);
  });

  it('does not reload other errors, a corrupt guard, or when the guard cannot be stored', () => {
    const reload = vi.fn();
    const report = vi.fn();
    expect(recoverFromChunkError(new Error('payment failed'), {
      storage: memoryStorage(),
      now: 0,
      reload,
      report,
    })).toBe('ignored');
    expect(reload).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();

    const corrupt = memoryStorage({ [CHUNK_RELOAD_STORAGE_KEY]: 'not-a-time' });
    expect(recoverFromChunkError(new Error('Loading chunk 2 failed.'), {
      storage: corrupt,
      now: 10,
      reload,
      report,
    })).toBe('reloaded');

    const blocked = memoryStorage();
    blocked.setItem = () => { throw new Error('private mode'); };
    expect(recoverFromChunkError(chunkError(), {
      storage: blocked,
      now: 10,
      reload: () => { throw new Error('should not reload'); },
      report,
    })).toBe('blocked');
  });

  it('still arms and reloads once when reporting throws', () => {
    const store = memoryStorage();
    let reloads = 0;
    const run = (now: number) => recoverFromChunkError(chunkError(), {
      storage: store,
      now,
      report: () => { throw new Error('sentry down'); },
      reload: () => { reloads += 1; },
    });
    expect(run(1)).toBe('reloaded');
    expect(run(2)).toBe('blocked');
    expect(reloads).toBe(1);
  });
});

describe('chunk recovery listeners', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reloads once from vite:preloadError and not again from the boundary', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
    const store = memoryStorage();
    const reloads: string[] = [];
    const reports: unknown[] = [];
    const listeners = new Map<string, Array<(event: { payload?: unknown; reason?: unknown }) => void>>();
    vi.stubGlobal('window', {
      sessionStorage: store,
      location: { reload: () => { reloads.push('reload'); } },
      addEventListener: (type: string, fn: (event: { payload?: unknown; reason?: unknown }) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
    });

    installChunkRecovery((error) => { reports.push(error); });
    const error = chunkError();
    for (const fn of listeners.get('vite:preloadError') ?? []) fn({ payload: error });
    expect(reloads).toEqual(['reload']);
    expect(reports).toEqual([error]);
    expect(store.getItem(CHUNK_RELOAD_STORAGE_KEY)).toBe(String(1_700_000_000_000));

    expect(recoverChunkInBrowser(error, true)).toBe('blocked');
    for (const fn of listeners.get('unhandledrejection') ?? []) fn({ reason: error });
    expect(reloads).toEqual(['reload']);
    expect(reports).toEqual([error]);

    clearChunkReloadGuard(store);
    expect(recoverChunkInBrowser(error, true)).toBe('reloaded');
    expect(reports).toEqual([error]);
    expect(reloads).toEqual(['reload', 'reload']);
  });
});
