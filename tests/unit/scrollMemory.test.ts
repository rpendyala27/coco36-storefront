import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { entryId, restoreScroll, topFor } from '../../src/lib/scrollMemory';

/** SA-07: Back and Forward return to the same place; a link still opens at the top. */

const ORDER = '6f1b6c1e-0c55-4c7e-9a43-8f3f6f1c0a01';
const at = (pathname: string, key = 'k1', hash = '') => ({ pathname, key, hash });

describe('which visits go back to a place', () => {
  const saved = new Map([['k1', 900], ['default /shop', 400], ['default /shop#', 500]]);

  it('Back, Forward and a reload do; a link and a filter change do not', () => {
    expect(topFor(at('/shop'), 'POP', null, saved)).toBe(900);
    expect(topFor(at('/shop'), 'PUSH', null, saved)).toBeUndefined();
    expect(topFor(at('/shop'), 'REPLACE', null, saved)).toBeUndefined();
    expect(topFor(at('/shop'), 'POP', 'reload', saved)).toBe(900);
    expect(topFor(at('/shop', 'default'), 'POP', 'back_forward', saved)).toBe(400);
  });

  it('a page opened from outside starts at the top, also where this tab has been before', () => {
    expect(topFor(at('/shop', 'default'), 'POP', 'navigate', saved)).toBeUndefined();
    expect(topFor(at('/shop', 'never-seen'), 'POP', null, saved)).toBeUndefined();
  });

  it('a jump to a # on the same page is not a way back', () => {
    expect(topFor(at('/shop', 'default', '#catalog'), 'POP', null, saved)).toBeUndefined();
  });

  it('keeps no order or tracking number', () => {
    expect(entryId(at(`/account/orders/${ORDER}`, 'default'))).toBe('default /account/orders/:id');
    expect(entryId(at('/track/SR123456789', 'default'))).toBe('default /track/:awb');
    expect(entryId(at(`/account/orders/${ORDER}`, 'k7'))).toBe('k7');
  });
});

describe('going back to a place', () => {
  let page: { y: number; height: number; loading: boolean };
  let frames: (() => void)[];
  let heard: Map<string, () => void>;
  let now: number;
  const run = (ms = 16) => { now += ms; for (const f of frames.splice(0)) f(); };

  beforeEach(() => {
    page = { y: 0, height: 3000, loading: false };
    frames = []; heard = new Map(); now = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    vi.stubGlobal('document', {
      documentElement: { get scrollHeight() { return page.height; } },
      querySelector: () => (page.loading ? {} : null),
    });
    vi.stubGlobal('window', {
      innerHeight: 800,
      get scrollY() { return page.y; },
      scrollTo: ({ top }: { top: number }) => { page.y = Math.min(top, page.height - 800); },
      addEventListener: (type: string, f: () => void) => { heard.set(type, f); },
      removeEventListener: (type: string) => { heard.delete(type); },
    });
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => { frames.push(f); return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => { frames = []; });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('is there at once when the page has its content', () => {
    restoreScroll(1200);
    expect(page.y).toBe(1200);
  });

  it('reaches the very end of a page on a scaled screen, where the place has a fraction', () => {
    restoreScroll(2200.4);
    expect(page.y).toBe(2200);
    for (let i = 0; i < 60; i++) run();
    expect(frames).toHaveLength(0);
  });

  it('waits at the top until the content is in, then goes', () => {
    Object.assign(page, { loading: true, y: 700 });
    restoreScroll(1200);
    expect(page.y).toBe(0);
    run(400);
    expect(page.y).toBe(0);
    page.loading = false;
    page.height = 1500;
    run();
    expect(page.y).toBe(0);
    page.height = 3000;
    run();
    expect(page.y).toBe(1200);
  });

  it('stays there while the page settles, then lets go', () => {
    restoreScroll(1200);
    page.height = 2900;
    page.y = 1100;
    run();
    expect(page.y).toBe(1200);
    for (let i = 0; i < 60; i++) run();
    expect(frames).toHaveLength(0);
    expect(heard.size).toBe(0);
  });

  it('gives way to the visitor', () => {
    page.loading = true;
    restoreScroll(1200);
    heard.get('wheel')!();
    page.loading = false;
    run();
    expect(page.y).toBe(0);
    expect(frames).toHaveLength(0);
  });

  it('stops waiting for a page that never gets long enough', () => {
    page.height = 900;
    restoreScroll(1200);
    for (let i = 0; i < 30; i++) run(500);
    expect(page.y).toBe(0);
    expect(frames).toHaveLength(0);
  });
});
