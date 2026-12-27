import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { SITE_ORIGIN } from '../seo/site';
import { cleanAddress } from './cleanAddress';

/**
 * Back and Forward return to the same place (SA-07). The browser cannot do it:
 * it scrolls before the page has its content. So the place of every history
 * entry is kept here, for as long as the tab is open.
 */

interface Visit { key: string; pathname: string; hash: string }

const STORAGE_KEY = 'coco36.scroll';
const KEEP = 50;
/** How long a slow page may take before the visitor stays at the top. */
const WAIT_MS = 10_000;
/** The page has been still for this long: done. */
const SETTLED_MS = 500;
/** What pages show while their content is on its way. */
const LOADING = '.skeleton, [data-loading]';
const VISITOR_MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'];

const places = new Map<string, number>();
/** The entry on screen. */
let here: string | null = null;
/** Not there yet: where the page is now is not where the visitor left it. */
let waiting = false;

function remember(id: string, top: number): void {
  places.delete(id); // newest last
  places.set(id, top);
  if (places.size > KEEP) places.delete(places.keys().next().value!);
}

/** The first entry of a page load has no key of its own. Never an order or tracking number. */
export function entryId({ key, pathname, hash }: Visit): string {
  return key === 'default' ? `default ${cleanAddress(SITE_ORIGIN + pathname).path}${hash ? '#' : ''}` : key;
}

/**
 * Where this visit should open, or undefined for the usual place. `loadType`
 * is how the browser loaded the page, on its first visit only: a page opened
 * from outside starts at the top.
 */
export function topFor(visit: Visit, type: string, loadType: string | null, saved: ReadonlyMap<string, number>): number | undefined {
  if (type !== 'POP' || (loadType !== null && loadType !== 'reload' && loadType !== 'back_forward')) return undefined;
  // A plain #link on the page looks like Back without a key: it jumps to its target.
  if (visit.hash && visit.key === 'default' && loadType === null) return undefined;
  return saved.get(entryId(visit));
}

/** Go to `top` once the page has its content, and stay while it settles. The visitor's own move ends it. */
export function restoreScroll(top: number): () => void {
  const began = Date.now();
  let changed = began;
  let height = 0;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    VISITOR_MOVES.forEach((type) => window.removeEventListener(type, stop));
    waiting = false;
  };
  const step = () => {
    const now = Date.now();
    const full = document.documentElement.scrollHeight;
    if (full !== height) { height = full; changed = now; }
    if (waiting && full - window.innerHeight >= top && !document.querySelector(LOADING)) waiting = false;
    if (!waiting && Math.abs(window.scrollY - top) > 1) {
      window.scrollTo({ top, behavior: 'instant' });
      changed = now;
    }
    if (now - began > WAIT_MS || (!waiting && now - changed > SETTLED_MS)) stop();
    else frame = requestAnimationFrame(step);
  };
  waiting = true;
  VISITOR_MOVES.forEach((type) => window.addEventListener(type, stop, { passive: true }));
  step();
  if (waiting) window.scrollTo({ top: 0, behavior: 'instant' });
  return stop;
}

function readPlaces(): void {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]');
    if (Array.isArray(saved)) for (const [id, top] of saved) if (typeof id === 'string' && typeof top === 'number') places.set(id, top);
  } catch { /* private mode, or not ours: nothing to go back to */ }
}

/** Keeps and restores places. The ref is true when this visit went back to one. */
export function useScrollMemory(visit: Visit, type: string): RefObject<boolean> {
  const wentBack = useRef(false);

  useLayoutEffect(() => {
    let loadType: string | null = null;
    if (here === null) {
      readPlaces();
      loadType = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type ?? 'navigate';
    }
    here = entryId(visit);
    const top = topFor(visit, type, loadType, places);
    wentBack.current = top !== undefined;
    if (top !== undefined) return restoreScroll(top);
    // A filter change gives the entry a new key at the same place.
    remember(here, window.scrollY);
  }, [visit.key]);

  useEffect(() => {
    window.history.scrollRestoration = 'manual';
    const onScroll = () => { if (here !== null && !waiting) remember(here, window.scrollY); };
    const onLeave = () => {
      try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...places])); } catch { /* private mode */ }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    // On Back and Forward the old page is still up: take its place now, a scroll event can lag behind.
    window.addEventListener('popstate', onScroll);
    window.addEventListener('pagehide', onLeave);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('popstate', onScroll);
      window.removeEventListener('pagehide', onLeave);
      window.history.scrollRestoration = 'auto';
    };
  }, []);

  return wentBack;
}
