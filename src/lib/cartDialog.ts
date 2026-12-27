import type { CartItem } from '../types';
import { nextTabStop } from './menuDialog';

/**
 * The rules of the cart drawer as a modal dialog, and of the small bar a phone
 * shows after an add (SA-06). Plain functions: CartDrawer and AddedBar wire
 * them to the browser.
 */

/** What Tab walks inside the drawer. Inputs too: the PIN box sits in its footer. */
export const DIALOG_CONTROLS =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])';

/** From this width an add opens the drawer; below it the bar shows. Tailwind's `md`. */
const DRAWER_ON_ADD = '(min-width: 768px)';

/**
 * A key pressed while the drawer is open. 'close': close the drawer. A number:
 * focus that control instead. Null: the key is not the drawer's. While the
 * stock pop-up is open on top, every key is the pop-up's: one Esc closes the
 * pop-up only. Tab with focus on no control but not on the page behind either
 * (the item list, where Firefox stops, or a button that has gone) is left to
 * the browser, which goes on from that place.
 */
export function dialogKey({ key, shift, popupOpen, count, active, outside }: {
  key: string; shift: boolean; popupOpen: boolean;
  /** Controls in the drawer, and which one has focus (-1: none of them). */
  count: number; active: number;
  /** Focus is on something in the page behind. */
  outside: boolean;
}): 'close' | number | null {
  if (popupOpen) return null;
  if (key === 'Escape') return 'close';
  if (key !== 'Tab') return null;
  if (active < 0 && !outside) return null;
  return nextTabStop(count, active, shift);
}

/**
 * Where focus goes when the drawer closes: back to what opened it, or to the
 * header's bag button when that is gone (a size picker that closed) or was
 * never a control (Safari does not focus a clicked button).
 */
export function focusAfterClose<T extends { isConnected: boolean }>(opener: T | null, bagButton: T | null, body: T | null): T | null {
  return opener && opener !== body && opener.isConnected ? opener : bagButton;
}

/** Does an add open the drawer? Yes where the width cannot be read, as before. */
export function addOpensDrawer(
  win: { matchMedia?: (query: string) => { matches: boolean } } | undefined = typeof window === 'undefined' ? undefined : window,
): boolean {
  return win?.matchMedia?.(DRAWER_ON_ADD).matches ?? true;
}

const NO_BAR = ['/cart', '/checkout'];

/**
 * Is the "Added" bar up? Not with the drawer open, and not on /cart or
 * /checkout. `paths` is the router's path and the address bar's: Buy now adds
 * and leaves, and the router shows the old page until checkout has loaded.
 */
export function addedBarShows({ lastAdded, drawerOpen, paths }: { lastAdded: object | null; drawerOpen: boolean; paths: readonly string[] }): boolean {
  return lastAdded !== null && !drawerOpen && !paths.some((p) => NO_BAR.includes(p));
}

/** "Maldon Sea Salt, 250 g": how a line is named to a screen reader and in the bar. */
export function lineName(item: Pick<CartItem, 'name' | 'sizeLabel'>): string {
  return `${item.name}, ${item.sizeLabel}`;
}

/**
 * What to announce after the cart changed, or null. A new quantity comes with
 * the line's note ("Changed from 10 to 6"), so a cut by stock is heard too.
 */
export function quantityNews(
  before: readonly CartItem[],
  after: readonly { item: CartItem; note: string | null }[],
): string | null {
  const said: string[] = [];
  for (const { item, note } of after) {
    const was = before.find((b) => b.productId === item.productId && b.sizeId === item.sizeId);
    if (was && was.quantity !== item.quantity) said.push(`${lineName(item)}: quantity ${item.quantity}${note ? `. ${note}` : ''}`);
  }
  for (const b of before) {
    if (!after.some(({ item }) => item.productId === b.productId && item.sizeId === b.sizeId)) said.push(`Removed ${lineName(b)}`);
  }
  return said.length ? said.join('. ') : null;
}
