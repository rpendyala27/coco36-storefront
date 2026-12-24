import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// 36 Steps is out of the top menu (Rohan, 24 Dec 2026) but stays one click
// from every page through the footer, and on the home hero.
const read = (p: string) => readFileSync(resolve(__dirname, '../..', p), 'utf8');

describe('36 Steps: out of the top menu, still linked', () => {
  it('the top menu has no 36 Steps item', () => {
    const navLinks = read('src/components/Navigation.tsx').match(/const NAV_LINKS = \[[\s\S]*?\];/)?.[0] ?? '';
    expect(navLinks).toContain("'/shop'");
    expect(navLinks).not.toContain('/36-steps');
  });

  it('the server snapshot menu has no 36 Steps item, and its footer still has one', () => {
    const snap = read('server/snapshot.ts');
    const nav = snap.match(/const nav = \[[\s\S]*?\];/)?.[0] ?? '';
    const foot = snap.match(/const foot = \[[\s\S]*?\];/)?.[0] ?? '';
    expect(nav).toContain("a('/shop', 'Shop')");
    expect(nav).not.toContain('/36-steps');
    expect(foot).toContain("a('/36-steps', '36 Steps')");
  });

  it('the footer and the home hero still link the page', () => {
    expect(read('src/App.tsx')).toMatch(/<Link to="\/36-steps"[^>]*>36 Steps<\/Link>/);
    expect(read('src/components/HeroFilm.tsx')).toContain('<Link to="/36-steps"');
  });

  it('the page stays routed and in the sitemap', () => {
    expect(read('src/App.tsx')).toContain('<Route path="/36-steps"');
    expect(read('server/sitemap.ts')).toContain("path: '/36-steps'");
  });
});
