/**
 * The server's text for this address (server/snapshot.ts) is the first paint.
 * React empties #root when it starts, and a page that is its own file is not
 * there yet, so a loading mark used to stand between the server's text and the
 * page. The node is remembered here instead, and the app puts that same node
 * back in the place of the loading mark until the first page is ready (SA-11).
 * It is the node itself: no copy, and its HTML is never read again.
 */
let kept: HTMLElement | null = null;

/** Before React takes #root: remember the server's node, if this page came with one. */
export function keepServerText(root: ParentNode | null): void {
  kept = root?.querySelector<HTMLElement>(':scope > .ssr') ?? null;
}

/** The node to show while the first page loads. Null once a page has been shown. */
export function keptServerText(): HTMLElement | null {
  return kept;
}

/** A page is on screen: the node goes, and later moves show the loading mark as before. */
export function dropServerText(): void {
  kept?.remove();
  kept = null;
}
