import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markPageTitled, onPageTitle, PAGE_TITLE_WAIT_MS } from '../../src/lib/pageTitle';

/** Whether the page view waits for the new page's own title. */
describe('page title wait', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('waits for the new page, then reports once', () => {
    markPageTitled('/shop');
    const seen: boolean[] = [];
    onPageTitle('/shop/made-up', (titled) => seen.push(titled));
    vi.advanceTimersByTime(PAGE_TITLE_WAIT_MS - 1);
    expect(seen).toEqual([]);

    markPageTitled('/shop/made-up');
    vi.runAllTimers();
    markPageTitled('/shop/made-up');
    vi.runAllTimers();
    expect(seen).toEqual([true]);
  });

  it('reports a page whose title is already set, for a query change or a reload', () => {
    markPageTitled('/shop');
    const seen: string[] = [];
    onPageTitle('/shop', () => seen.push('?q=a'));
    vi.runAllTimers();
    onPageTitle('/shop', () => seen.push('?q=b'));
    vi.runAllTimers();
    expect(seen).toEqual(['?q=a', '?q=b']);
  });

  it('ignores a title set by another page', () => {
    markPageTitled('/shop');
    const seen: boolean[] = [];
    onPageTitle('/shop/made-up', (titled) => seen.push(titled));
    markPageTitled('/shop');
    vi.advanceTimersByTime(PAGE_TITLE_WAIT_MS - 1);
    expect(seen).toEqual([]);
  });

  it('reports a page that never sets a title after a short wait', () => {
    markPageTitled('/shop');
    const seen: boolean[] = [];
    onPageTitle('/untitled', (titled) => seen.push(titled));
    vi.runAllTimers();
    markPageTitled('/untitled');
    vi.runAllTimers();
    expect(seen).toEqual([false]);
  });

  it('reports nothing once it is cancelled', () => {
    markPageTitled('/shop');
    const seen: boolean[] = [];
    const cancel = onPageTitle('/shop/made-up', (titled) => seen.push(titled));
    markPageTitled('/shop/made-up');
    cancel();
    markPageTitled('/shop/made-up');
    vi.runAllTimers();
    expect(seen).toEqual([]);
  });
});
