import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { HeroFilm } from '../../src/components/HeroFilm';

/**
 * SF-02: the first screen says what COCO36 sells and has one clear button to
 * start shopping. The hero is the film (HeroFilm); the six photo tiles and the
 * hero search box it replaced are gone, so those SF-02 lines no longer apply.
 */

const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');
const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(HeroFilm)));
const H1 = 'Baking ingredients, from the source.';

describe('SF-02 home hero', () => {
  it('has the page\'s one H1, a line of subcopy and a primary Shop ingredients button', () => {
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toContain(H1);
    expect(html).toMatch(/<h1[^>]*>[\s\S]*?<\/h1><p[^>]*>[^<]{20,}<\/p>/);
    expect(html).toMatch(/<a class="btn-primary" href="\/shop"[^>]*>Shop ingredients<\/a>/);
  });

  it('shows the headline and button without waiting on a JS animation', () => {
    const src = read('src/components/HeroFilm.tsx');
    expect(src).not.toMatch(/from 'motion\/react'/);
    // Only the stage caption animates (its keyframes live in the <style> block).
    expect(html.replace(/<style>[\s\S]*?<\/style>/, '')).not.toMatch(/opacity:\s*0|opacity-0/);
  });

  it('does not fetch the film in the server markup, and keeps a pause button', () => {
    expect(html).toMatch(/<video[^>]*poster="\/hero\/source-to-bakery\.jpg"/);
    expect(html).not.toMatch(/<video[^>]*\ssrc=/);
    expect(html).toContain('aria-label="Pause the film"');
  });

  it('is the hero the home page renders, and the server snapshot carries the same H1', () => {
    expect(read('src/pages/Home.tsx')).toContain('<HeroFilm />');
    expect(read('server/snapshot.ts')).toContain(`<h1>${H1}</h1>`);
  });
});

describe('SF-02 search box', () => {
  const src = read('src/components/SearchBox.tsx');

  it('uses 16px input text on phones, so iOS does not zoom', () => {
    expect(src).toMatch(/<input[\s\S]*?className="[^"]*\btext-base\b/);
  });

  it('has a placeholder that fits 375px', () => {
    expect(src).toContain('placeholder="Search ingredients"');
  });
});
