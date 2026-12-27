import { useEffect, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';

/** A copy older than this is read again when a page opens or the tab is shown. */
export const STALE_MS = 60_000;

export interface SharedState<T> {
  data: T | undefined;
  /** Nothing to show yet, and a read is on its way. */
  loading: boolean;
  /** The newest read failed and there is nothing to show. */
  error: boolean;
}

/**
 * One copy of something every page reads: the first caller reads, the rest
 * follow. A read that fails never takes away a copy that is already there.
 */
export function sharedRead<T>(read: () => Promise<T>) {
  let state: SharedState<T> = { data: undefined, loading: true, error: false };
  const watchers = new Set<() => void>();
  // Reads are numbered as they start and can answer out of order: a good answer
  // counts unless a newer one is shown, a failure only for the newest read.
  let newest = 0;
  let shown = 0;
  let copyAt = 0;
  let current: { since: number; answer: Promise<T> } | null = null;

  const set = (next: SharedState<T>) => { state = next; watchers.forEach((changed) => changed()); };

  function start(): Promise<T> {
    const mine = ++newest;
    if (state.error) set({ data: undefined, loading: true, error: false });
    const answer = read();
    current = { since: Date.now(), answer };
    answer.then(
      (data) => {
        if (mine === newest) current = null;
        if (mine < shown) return;
        shown = mine;
        copyAt = Date.now();
        set({ data, loading: false, error: false });
      },
      () => {
        if (mine !== newest) return;
        current = null;
        if (state.data === undefined) set({ data: undefined, loading: false, error: true });
      },
    );
    return answer;
  }

  /** The read on its way, unless it has been hanging too long to wait for. */
  const underWay = () => (current && Date.now() - current.since <= STALE_MS ? current.answer : null);
  const retry = () => { if (!underWay()) void start(); };

  return {
    get: () => state,
    watch: (changed: () => void) => { watchers.add(changed); return () => { watchers.delete(changed); }; },
    /** Read, unless the copy is recent enough. */
    refresh: () => { if (state.data === undefined || Date.now() - copyAt > STALE_MS) retry(); },
    /** Read again now. */
    retry,
    /** The copy, or the read that brings it. Rejects when that read fails. */
    load: (): Promise<T> => (state.data !== undefined ? Promise.resolve(state.data) : underWay() ?? start()),
    /** Test hook: a fresh page load. */
    reset: () => {
      shown = ++newest; // a read still on its way is dropped
      current = null;
      state = { data: undefined, loading: true, error: false };
    },
  };
}

/** React hook: follow the copy. Reads when a page opens and when the tab is shown again. */
export function useSharedRead<T>(store: ReturnType<typeof sharedRead<T>>): SharedState<T> {
  const state = useSyncExternalStore(store.watch, store.get, store.get);
  const { pathname } = useLocation();
  useEffect(() => { store.refresh(); }, [store, pathname]);
  useEffect(() => {
    const onVisibility = () => { if (document.visibilityState === 'visible') store.refresh(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [store]);
  return state;
}
