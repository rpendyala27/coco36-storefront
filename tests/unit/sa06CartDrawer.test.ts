import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import type { CartItem } from '../../src/types';
import {
  DIALOG_CONTROLS, addOpensDrawer, addedBarShows, dialogKey, focusAfterClose, lineName, quantityNews,
} from '../../src/lib/cartDialog';

/**
 * SA-06 · the cart drawer works by keyboard, and on a phone an add shows a
 * small bar instead of the drawer. The suite has no DOM: the rules are plain
 * functions, and the browser check proves the wiring.
 */

const line = (over: Partial<CartItem> = {}): CartItem =>
  ({ productId: 'p1', sizeId: 's1', quantity: 2, name: 'Maldon Sea Salt', sizeLabel: '250 g', unitPriceInPaise: 45000, image: '', ...over });
const view = (item: CartItem, note: string | null = null) => ({ item, note });

describe('keys in the open drawer', () => {
  const at = (over: Partial<Parameters<typeof dialogKey>[0]>) =>
    dialogKey({ key: 'Tab', shift: false, popupOpen: false, count: 5, active: 2, outside: false, ...over });

  it('Esc closes it', () => {
    expect(at({ key: 'Escape' })).toBe('close');
  });

  it('Tab wraps at both ends and is left alone in between', () => {
    expect(at({ active: 4 })).toBe(0);
    expect(at({ active: 0, shift: true })).toBe(4);
    expect(at({ active: 2 })).toBeNull();
  });

  it('Tab from the page behind comes back inside', () => {
    expect(at({ active: -1, outside: true })).toBe(0);
    expect(at({ active: -1, outside: true, shift: true })).toBe(4);
  });

  it('Tab goes on from where it was when focus is on no control: a list Firefox stops at, a button that went', () => {
    expect(at({ active: -1 })).toBeNull();
    expect(at({ active: -1, shift: true })).toBeNull();
  });

  it('with the stock pop-up open, Esc and Tab are the pop-up\'s', () => {
    expect(at({ key: 'Escape', popupOpen: true })).toBeNull();
    expect(at({ active: 4, popupOpen: true })).toBeNull();
    expect(at({ active: -1, outside: true, popupOpen: true })).toBeNull();
  });

  it('other keys are left alone', () => {
    expect(at({ key: 'Enter' })).toBeNull();
    expect(at({ key: 'ArrowDown' })).toBeNull();
  });

  it('the controls Tab walks include inputs (the PIN box), and skip disabled ones', () => {
    expect(DIALOG_CONTROLS).toContain('a[href]');
    expect(DIALOG_CONTROLS).toContain('button:not([disabled])');
    expect(DIALOG_CONTROLS).toContain('input:not([disabled])');
  });
});

describe('focus when the drawer closes', () => {
  const bag = { isConnected: true, id: 'bag' };

  it('goes back to what opened it', () => {
    const opener = { isConnected: true, id: 'add' };
    expect(focusAfterClose(opener, bag, null)).toBe(opener);
  });

  it('goes to the header bag button when the opener is gone, or was the page itself', () => {
    const body = { isConnected: true, id: 'body' };
    expect(focusAfterClose({ isConnected: false, id: 'picker' }, bag, body)).toBe(bag);
    expect(focusAfterClose(body, bag, body)).toBe(bag);
    expect(focusAfterClose(null, bag, body)).toBe(bag);
  });

  it('goes nowhere when there is no bag button either', () => {
    expect(focusAfterClose(null, null, null)).toBeNull();
  });
});

describe('an add on a phone', () => {
  const screen = (wide: boolean) => ({ matchMedia: (q: string) => ({ matches: q === '(min-width: 768px)' && wide }) });

  it('opens the drawer from 768px up, and not below', () => {
    expect(addOpensDrawer(screen(true))).toBe(true);
    expect(addOpensDrawer(screen(false))).toBe(false);
  });

  it('opens the drawer, as before, where the width cannot be read', () => {
    expect(addOpensDrawer(undefined)).toBe(true);
    expect(addOpensDrawer({})).toBe(true);
  });

  const added = { name: 'Maldon Sea Salt', sizeLabel: '250 g', quantity: 1, at: 1 };

  it('shows the bar after an add', () => {
    expect(addedBarShows({ lastAdded: added, drawerOpen: false, paths: ['/shop'] })).toBe(true);
    expect(addedBarShows({ lastAdded: null, drawerOpen: false, paths: ['/shop'] })).toBe(false);
  });

  it('shows no bar on /cart or /checkout, also while that page is still loading (Buy now)', () => {
    expect(addedBarShows({ lastAdded: added, drawerOpen: false, paths: ['/cart'] })).toBe(false);
    expect(addedBarShows({ lastAdded: added, drawerOpen: false, paths: ['/checkout'] })).toBe(false);
    // The router still shows the product page; the address bar is already at checkout.
    expect(addedBarShows({ lastAdded: added, drawerOpen: false, paths: ['/shop/cocoa', '/checkout'] })).toBe(false);
    expect(addedBarShows({ lastAdded: added, drawerOpen: false, paths: ['/checkout-help'] })).toBe(true);
  });

  it('shows no bar with the drawer open (Quick order adds, then opens it)', () => {
    expect(addedBarShows({ lastAdded: added, drawerOpen: true, paths: ['/quick-order'] })).toBe(false);
  });
});

describe('names and announcements', () => {
  it('a line is named by item and pack', () => {
    expect(lineName(line())).toBe('Maldon Sea Salt, 250 g');
  });

  it('a changed quantity is announced with the line\'s name', () => {
    expect(quantityNews([line()], [view(line({ quantity: 3 }))])).toBe('Maldon Sea Salt, 250 g: quantity 3');
  });

  it('nothing changed, nothing said; a line that appears is not a change', () => {
    expect(quantityNews([line()], [view(line())])).toBeNull();
    expect(quantityNews([], [view(line())])).toBeNull();
  });

  it('a quantity that stock cut is announced with its note', () => {
    const cut = line({ quantity: 6, quantityWas: 10 });
    expect(quantityNews([line({ quantity: 10 })], [view(cut, 'Changed from 10 to 6')]))
      .toBe('Maldon Sea Salt, 250 g: quantity 6. Changed from 10 to 6');
  });

  it('a removed line is announced', () => {
    expect(quantityNews([line(), line({ sizeId: 's2', sizeLabel: '1 kg' })], [view(line())])).toBe('Removed Maldon Sea Salt, 1 kg');
  });

  it('several changes at once are all said', () => {
    const before = [line(), line({ sizeId: 's2', sizeLabel: '1 kg' })];
    expect(quantityNews(before, [view(line({ quantity: 1 }))]))
      .toBe('Maldon Sea Salt, 250 g: quantity 1. Removed Maldon Sea Salt, 1 kg');
  });
});

/* ── The markup: drawer, /cart and the bar, drawn on the server ── */


const cart = vi.hoisted(() => ({
  items: [] as unknown[], isOpen: true, stock: null as { available: Record<string, number>; maxShown: number } | null,
  lastAdded: null as { name: string; sizeLabel: string; quantity: number; at: number } | null,
}));
vi.mock('../../src/context/CartContext', () => ({
  useCart: () => ({
    items: cart.items, stock: cart.stock, removedLines: [], isOpen: cart.isOpen, lastAdded: cart.lastAdded,
    closeCart: () => {}, openCart: () => {}, updateQuantity: () => {}, removeItem: () => {},
    refreshStock: () => {}, dismissRemovedLines: () => {}, dismissLastAdded: () => {},
  }),
}));
vi.mock('../../src/lib/supabase', () => ({ API_URL: 'https://admin.example.test', supabase: {} }));

const { CartDrawer } = await import('../../src/components/CartDrawer');
const { CartPage } = await import('../../src/pages/Cart');
const { AddedBar } = await import('../../src/components/AddedBar');
const { RemovedLinesNotice } = await import('../../src/components/CartSummary');
const { CheckDelivery, DeliveryAnswer } = await import('../../src/components/CheckDelivery');

const PHOTO = 'https://res.cloudinary.com/demo/image/upload/v1/salt.jpg';
const at = (path: string, what: Parameters<typeof createElement>[0]) =>
  renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(what)));
const drawer = () => at('/shop', CartDrawer);
const page = () => at('/cart', CartPage);
const bar = (path = '/shop') => at(path, AddedBar);

beforeEach(() => {
  cart.items = [line({ image: PHOTO })];
  cart.isOpen = true;
  cart.stock = null;
  cart.lastAdded = null;
});

describe('the drawer is a dialog', () => {
  it('is a modal dialog named by its "Your cart" heading', () => {
    const html = drawer();
    const id = html.match(/role="dialog"[^>]*aria-labelledby="([^"]+)"/)?.[1];
    expect(html).toMatch(/role="dialog"[^>]*aria-modal="true"/);
    expect(id).toBeTruthy();
    expect(html).toContain(`<h2 id="${id}"`);
    expect(html).toMatch(new RegExp(`<h2 id="${id}"[^>]*>Your cart</h2>`));
  });

  it('stays off paper', () => {
    expect(drawer().match(/role="dialog"[^>]*class="([^"]*)"/)?.[1]).toContain('print:hidden');
  });
});

describe.each([['the drawer', drawer], ['/cart', page]])('lines in %s', (_, html) => {
  it('Remove, − and + name the item and its pack', () => {
    expect(html()).toContain('aria-label="Remove Maldon Sea Salt, 250 g"');
    expect(html()).toContain('aria-label="Decrease quantity of Maldon Sea Salt, 250 g"');
    expect(html()).toContain('aria-label="Increase quantity of Maldon Sea Salt, 250 g"');
  });

  it('asks for the 160px photo', () => {
    expect(html()).toContain('src="https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_160/v1/salt.jpg"');
    expect(html()).not.toContain(`src="${PHOTO}"`);
  });

  it('has a polite place for a changed quantity, also once the cart is empty', () => {
    expect(html()).toMatch(/aria-live="polite"/);
    cart.items = [];
    expect(html()).toMatch(/aria-live="polite"/);
    expect(html()).toContain('Your cart is empty');
  });

  it('keeps a stock note next to the pack', () => {
    cart.items = [line({ quantity: 6, quantityWas: 10 })];
    expect(html()).toContain('>Changed from 10 to 6<');
  });

  it('+ at the limit says so and keeps focus: a disabled button would drop it', () => {
    cart.stock = { available: { s1: 2 }, maxShown: 50 };
    const plus = html().match(/<button[^>]*aria-label="Increase quantity of[^>]*>/)?.[0];
    expect(plus).toContain('aria-disabled="true"');
    expect(plus).not.toContain(' disabled=""');
    cart.stock = { available: { s1: 3 }, maxShown: 50 };
    expect(html().match(/<button[^>]*aria-label="Increase quantity of[^>]*>/)?.[0]).toContain('aria-disabled="false"');
  });

  it('a line can take focus when the one above it goes, so a second Enter removes nothing', () => {
    expect(html()).toMatch(/<li tabindex="-1"/);
  });
});

describe('the bigger targets stop at checkout, which this change leaves alone', () => {
  const no = { deliverable: false, reason: 'no_zone', message: null } as Parameters<typeof DeliveryAnswer>[0]['result'];
  const notice = (tall?: boolean) => renderToStaticMarkup(createElement(RemovedLinesNotice, { removed: [line()], onDismiss: () => {}, tall }));
  const answer = (tall?: boolean) => renderToStaticMarkup(createElement(DeliveryAnswer, { pin: '560001', result: no, tall }));

  it('Dismiss and the waitlist form are 44px where asked for, and as they were otherwise', () => {
    expect(notice(true)).toContain('size-11');
    expect(notice()).not.toContain('size-11');
    expect(answer(true).match(/min-h-11/g)).toHaveLength(2);
    expect(answer(true)).toContain('flex-wrap');
    expect(answer()).toContain('Notify me');
    expect(answer()).not.toContain('min-h-11');
    expect(answer()).not.toContain('flex-wrap');
  });

  it('Check keeps focus while it is busy', () => {
    expect(renderToStaticMarkup(createElement(CheckDelivery, {}))).toMatch(/<button type="submit" aria-disabled="false"/);
  });
});

describe('the "Added" bar', () => {
  it('says what was added, by name and pack, with a View bag button', () => {
    cart.isOpen = false;
    cart.lastAdded = { name: 'Maldon Sea Salt', sizeLabel: '250 g', quantity: 3, at: 1 };
    const html = bar();
    expect(html).toMatch(/<p role="status"[^>]*><span>Added · Maldon Sea Salt, 250 g<\/span><\/p>/);
    expect(html).toMatch(/<button[^>]*>View bag<\/button>/);
  });

  it('keeps its status place, empty, when there is nothing to say', () => {
    cart.isOpen = false;
    const html = bar();
    expect(html).toMatch(/role="status"/);
    expect(html).not.toContain('Added');
    expect(html).not.toContain('View bag');
  });

  it('says nothing on /cart and /checkout, or with the drawer open', () => {
    cart.lastAdded = { name: 'Maldon Sea Salt', sizeLabel: '250 g', quantity: 1, at: 1 };
    cart.isOpen = false;
    expect(bar('/cart')).not.toContain('View bag');
    expect(bar('/checkout')).not.toContain('View bag');
    cart.isOpen = true;
    expect(bar()).not.toContain('View bag');
  });

  it('is a phone thing, and stays off paper', () => {
    cart.isOpen = false;
    const cls = bar().match(/class="([^"]*)"/)?.[1] ?? '';
    expect(cls).toContain('md:hidden');
    expect(cls).toContain('print:hidden');
  });
});

describe('the wiring (the suite has no DOM; the browser check runs it for real)', () => {
  const read = (file: string) => readFileSync(path.resolve(__dirname, '../..', file), 'utf8');

  it('the drawer locks the page, handles its keys, closes on Back and a new page, and gives focus back', () => {
    const src = read('src/components/CartDrawer.tsx');
    expect(src).toContain('lockBodyScroll()');
    expect(src).toContain('dialogKey({');
    expect(src).toContain("document.querySelector('dialog[open]')");
    expect(src).toContain("window.addEventListener('popstate', closeCart)");
    expect(src).toMatch(/closeCart\(\); \}, \[pathname, closeCart\]/);
    expect(src).toMatch(/focusAfterClose\(opener, document\.querySelector<HTMLElement>\('\[data-cart-button\]'\)/);
    expect(src).toMatch(/closeButton\.current\?\.focus\(/);
    expect(read('src/components/Navigation.tsx')).toMatch(/aria-label=\{`Open cart[^>]*data-cart-button/);
  });

  it('/cart behind the open drawer stays silent, so a change is said once', () => {
    expect(read('src/pages/Cart.tsx')).toContain('quiet={isOpen}');
  });

  it('the bar is mounted beside the drawer, and an add asks the screen width before opening the drawer', () => {
    expect(read('src/App.tsx')).toMatch(/<CartDrawer \/>\s*<AddedBar \/>/);
    expect(read('src/context/CartContext.tsx')).toContain('if (open && addOpensDrawer()) setIsOpen(true);');
  });
});
