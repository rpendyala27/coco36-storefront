/**
 * Tells the page-view call when the page on screen has set its own title.
 *
 * Shop, product and guide pages set theirs in useSeo, some only after their
 * data arrives. Until then document.title still belongs to the previous page.
 */

/** A page that sets no title in this time is counted without one. */
export const PAGE_TITLE_WAIT_MS = 2000;

/** The server already sent the right title for the first address. */
let titledPath: string | null = typeof window === 'undefined' ? null : window.location?.pathname ?? null;
let waiting: ((pathname: string) => void) | null = null;

/** Call after document.title is set for `pathname`. */
export function markPageTitled(pathname: string): void {
  titledPath = pathname;
  waiting?.(pathname);
}

/** True while a page view is waiting to be reported. */
export function isPageTitlePending(): boolean {
  return waiting !== null;
}

/**
 * Calls `report` once: `true` when `pathname` has its title, `false` when the
 * wait ran out. One page waits at a time. Returns a cancel function.
 */
export function onPageTitle(pathname: string, report: (titled: boolean) => void): () => void {
  const finish = (titled: boolean) => {
    if (waiting === listen) waiting = null;
    report(titled);
  };
  let timer = setTimeout(() => finish(false), PAGE_TITLE_WAIT_MS);
  // One task later, so a title set twice in the same commit is read once, at its last value.
  function listen(titled: string): void {
    if (titled !== pathname) return;
    clearTimeout(timer);
    timer = setTimeout(() => finish(true), 0);
  }
  waiting = listen;
  if (titledPath !== null) listen(titledPath);
  return () => {
    clearTimeout(timer);
    if (waiting === listen) waiting = null;
  };
}
