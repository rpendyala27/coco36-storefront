import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { BAKING_NOTES } from '../../src/content/bakingNotes';
import { bakingNoteCrumbs } from '../../src/seo/bakingNoteMeta';
import { MobileMenu } from '../../src/components/MobileMenu';
import { NAV_LINKS } from '../../src/content/navLinks';
import { nextTabStop, pressClosesMenu, rotationAllowed } from '../../src/lib/menuDialog';
import { lockBodyScroll } from '../../src/lib/scrollLock';
import { lockBodyScroll as lockFromNotifyMe } from '../../src/components/NotifyMe';
import { bakingNoteSnapshot } from '../../server/snapshot';
import { buildTree } from '../../src/lib/categoryTree';
import { DEFAULT_POLICY } from '../../src/seo/site';

/**
 * SF-03: menu labels name the page they open (Rohan, 20 Dec 2026), and the
 * phone menu behaves like a dialog.
 */

const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');

describe('SF-03 menu labels', () => {
  it('the top menu names the two reading sections in full, and still has no 36 Steps', () => {
    expect(NAV_LINKS).toEqual([
      { to: '/shop', label: 'Shop' },
      { to: '/guides', label: 'Baking notes' },
      { to: '/ingredients', label: 'Ingredient guides' },
      { to: '/partnerships', label: 'Partnerships' },
      { to: '/impact', label: 'Impact' },
    ]);
  });

  it('/guides is called Baking notes in its heading and its breadcrumb, on the hub and under it', () => {
    const hub = BAKING_NOTES.find((n) => n.path === '/guides')!;
    expect(hub.h1).toBe('Baking notes');
    expect(hub.crumb).toBe('Baking notes');
    expect(bakingNoteCrumbs(hub).at(-1)).toEqual({ name: 'Baking notes', path: '/guides' });
    const child = BAKING_NOTES.find((n) => n.path !== '/guides')!;
    expect(bakingNoteCrumbs(child)[1]).toEqual({ name: 'Baking notes', path: '/guides' });
  });

  it('the server snapshot of /guides shows the same heading and breadcrumb as the page', () => {
    const hub = BAKING_NOTES.find((n) => n.path === '/guides')!;
    const html = bakingNoteSnapshot({ products: [], tree: buildTree([]), policy: DEFAULT_POLICY }, hub);
    expect(html).toContain('<h1>Baking notes</h1>');
    expect(html.match(/<nav aria-label="Breadcrumb">[\s\S]*?<\/nav>/)?.[0]).toContain('Baking notes');
    expect(html).not.toContain('<h1>Ingredient guides</h1>');
  });

  it('the /guides search title and description are left alone', () => {
    const hub = BAKING_NOTES.find((n) => n.path === '/guides')!;
    expect(hub.title).toBe('Baking Ingredient Guides for India | COCO36');
    expect(hub.description).toBe('COCO36 ingredient guides for Indian bakers — couverture vs compound, natural vs Dutch cocoa, and pistachio paste for baking, gelato and mithai.');
  });

  it('the server snapshot menu and footer use the same names as the page', () => {
    const hub = BAKING_NOTES.find((n) => n.path === '/guides')!;
    const html = bakingNoteSnapshot({ products: [], tree: buildTree([]), policy: DEFAULT_POLICY }, hub);
    const main = html.match(/<nav aria-label="Main">[\s\S]*?<\/nav>/)?.[0] ?? '';
    const foot = html.match(/<nav aria-label="Footer">[\s\S]*?<\/nav>/)?.[0] ?? '';
    for (const { to, label } of NAV_LINKS) expect(main).toContain(`<a href="${to}">${label}</a>`);
    expect(foot).toContain('<a href="/guides">Baking notes</a>');
    expect(html).not.toContain('>Notes</a>');
    expect(html).not.toContain('>Ingredient notes</a>');
  });

  it('the footer calls /guides Baking notes and the /auth link Sign in', () => {
    const app = read('src/App.tsx');
    expect(app).toMatch(/<Link to="\/guides"[^>]*>Baking notes<\/Link>/);
    expect(app).toMatch(/<Link to="\/auth"[^>]*>Sign in<\/Link>/);
    expect(app).not.toContain('Partner Portal');
    expect(app).not.toMatch(/<Link to="\/guides"[^>]*>Ingredient notes<\/Link>/);
  });

  it('the wholesale guide links /guides as Baking notes', () => {
    const src = read('src/content/wholesaleGuide.ts');
    expect(src).toContain("{ href: '/guides', label: 'Baking notes' }");
    expect(src).toContain('[Baking notes](/guides)');
    expect(src).not.toContain('[Guides](/guides)');
  });

  it('desktop labels stay on one line', () => {
    expect(read('src/components/Navigation.tsx')).toMatch(/const linkClass[\s\S]{0,160}whitespace-nowrap/);
  });
});

describe('SF-03 phone menu', () => {
  const render = (signedIn: boolean) => renderToStaticMarkup(createElement(
    MemoryRouter,
    null,
    createElement(MobileMenu, { signedIn, onClose: () => {}, onSearch: () => {} }),
  ));
  const html = render(false);
  const tag = (re: RegExp) => html.match(re)?.[0] ?? '';

  it('is a modal dialog with a name', () => {
    const dialog = tag(/<div[^>]*role="dialog"[^>]*>/);
    expect(dialog).toContain('aria-modal="true"');
    const id = dialog.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(id).toBeTruthy();
    expect(html).toMatch(new RegExp(`id="${id}"[^>]*>Menu<`));
  });

  it('has its own close button, first in the tab order', () => {
    const firstControl = html.slice(html.indexOf('role="dialog"')).match(/<(button|a)\b[^>]*>/)?.[0] ?? '';
    expect(firstControl).toContain('aria-label="Close menu"');
  });

  it('Shop is the filled button; Account is a plain row', () => {
    expect(tag(/<a[^>]*href="\/shop"[^>]*>/)).toContain('btn-primary');
    const account = tag(/<a[^>]*href="\/auth"[^>]*>/);
    expect(account).not.toBe('');
    expect(account).not.toContain('btn-primary');
    expect(html.match(/href="\/shop"/g)).toHaveLength(1);
  });

  it('lists the other menu pages by their full names', () => {
    for (const { to, label } of NAV_LINKS.filter((l) => l.to !== '/shop')) {
      expect(html).toMatch(new RegExp(`<a[^>]*href="${to}"[^>]*>${label}</a>`));
    }
  });

  it('every row is at least 44px tall, Trade & bulk included', () => {
    expect(tag(/<a[^>]*href="\/trade"[^>]*>/)).toContain('min-h-11');
    for (const { to } of NAV_LINKS) expect(tag(new RegExp(`<a[^>]*href="${to}"[^>]*>`)), to).toMatch(/min-h-11|btn-primary/);
    expect(tag(/<a[^>]*href="\/auth"[^>]*>/)).toContain('min-h-11');
  });

  it('a signed-in shopper gets no Account row (the header carries the profile menu)', () => {
    expect(render(true)).not.toContain('href="/auth"');
  });

  it('sits above the cookie card, which keeps its layer and its sticky-bar offset', () => {
    expect(tag(/<div[^>]*role="dialog"[^>]*>/)).toContain('z-[45]');
    const cookie = read('src/components/CookieBanner.tsx');
    expect(cookie).toMatch(/className="fixed z-40 /);
    expect(cookie).toContain('md:bottom-[calc(1.5rem+var(--sticky-buy-offset,0px))]');
  });
});

describe('SF-03 phone menu keyboard and scroll', () => {
  it('Tab wraps from the last control to the first, Shift+Tab from the first to the last', () => {
    expect(nextTabStop(4, 3, false)).toBe(0);
    expect(nextTabStop(4, 0, true)).toBe(3);
  });

  it('Tab in the middle is left to the browser', () => {
    expect(nextTabStop(4, 1, false)).toBeNull();
    expect(nextTabStop(4, 2, true)).toBeNull();
  });

  it('focus that has left the menu is pulled back in', () => {
    expect(nextTabStop(4, -1, false)).toBe(0);
    expect(nextTabStop(4, -1, true)).toBe(3);
  });

  it('an empty menu traps nothing', () => {
    expect(nextTabStop(0, -1, false)).toBeNull();
  });

  it('page scroll is locked while the menu is open and restored after', () => {
    const body = { style: { overflow: 'auto' } };
    const release = lockBodyScroll(body);
    expect(body.style.overflow).toBe('hidden');
    release();
    expect(body.style.overflow).toBe('auto');
    expect(lockFromNotifyMe).toBe(lockBodyScroll);
  });

  it('the menu wires up scroll lock, Esc, Tab wrap, focus return and close on route change', () => {
    const nav = read('src/components/Navigation.tsx');
    expect(nav).toContain('lockBodyScroll()');
    expect(nav).toContain("'Escape'");
    expect(nav).toContain('nextTabStop(');
    expect(nav).toMatch(/menuButton\.current\?\.focus\(\)/);
    expect(nav).toMatch(/\[pathname\]/);
  });
});

describe('SF-03 phone menu and the header above it', () => {
  // The header stays clickable above the open menu. Anything pressed there
  // (logo, Shop, Trade & bulk, the signed-in account button, search, cart)
  // closes the menu first, so nothing opens under it or fights its Tab trap.
  it('a press in the header, other than on the menu button, closes the menu', () => {
    expect(pressClosesMenu({ inHeader: true, onMenuButton: false })).toBe(true);
    expect(pressClosesMenu({ inHeader: true, onMenuButton: true })).toBe(false);
    expect(pressClosesMenu({ inHeader: false, onMenuButton: false })).toBe(false);
    const nav = read('src/components/Navigation.tsx');
    expect(nav).toContain('pressClosesMenu(');
    expect(nav).toContain("'pointerdown'");
    expect(nav).toMatch(/<header ref=\{header\}/);
  });
});

describe('SF-03 audience line', () => {
  it('rotates only on a visible tab without reduced motion', () => {
    expect(rotationAllowed({ hidden: false, reducedMotion: false })).toBe(true);
    expect(rotationAllowed({ hidden: true, reducedMotion: false })).toBe(false);
    expect(rotationAllowed({ hidden: false, reducedMotion: true })).toBe(false);
  });

  it('the bar listens for the tab being hidden and for the motion setting', () => {
    const nav = read('src/components/Navigation.tsx');
    expect(nav).toContain('rotationAllowed(');
    expect(nav).toContain("'visibilitychange'");
    expect(nav).toContain('(prefers-reduced-motion: reduce)');
  });
});
