import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * SA-26 · /trade, /partnerships and /impact say only what is true today and
 * look like the rest of the shop (storefront audit, 24 Dec 2026: F37, F62,
 * F129, F135).
 *
 * Sizes on screen and contrast are measured in a browser and written in the PR.
 */

vi.mock('../../src/lib/supabase', () => ({ API_URL: 'https://admin.example.test', isSupabaseConfigured: true, supabase: {} }));

const { Trade } = await import('../../src/pages/Trade');
const { Partnerships } = await import('../../src/pages/Partnerships');
const { Impact } = await import('../../src/pages/Impact');
const { FormSelect } = await import('../../src/components/FormControls');

const file = (rel: string) => readFileSync(path.resolve(__dirname, '../..', rel), 'utf8');
const page = (component: unknown) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(component as () => null)))
    .replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&gt;/g, '>');

const PAGES: [string, string, string][] = [
  ['/trade', 'src/pages/Trade.tsx', page(Trade)],
  ['/partnerships', 'src/pages/Partnerships.tsx', page(Partnerships)],
  ['/impact', 'src/pages/Impact.tsx', page(Impact)],
];

type Tag = { tag: string; class: string[]; attrs: string };
/** Every opening tag, with its classes. */
const tagsOf = (markup: string): Tag[] => [...markup.matchAll(/<([a-z0-9]+)\b([^>]*)>/g)].map((m) => ({
  tag: m[1], attrs: m[2], class: (m[2].match(/class="([^"]*)"/)?.[1] ?? '').split(/\s+/).filter(Boolean),
}));
const section = (markup: string, id: string) => markup.match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`))![0];

describe('nothing is promised that does not exist (F37)', () => {
  const NOT_THERE = /portal|login|R&D facility|trade account|One account/i;

  it.each([...PAGES.map(([, src]) => src), 'server/snapshot.ts', 'src/seo/meta.ts'])('%s names no portal, login, trade account or "R&D facility"', (rel) => {
    expect(file(rel)).not.toMatch(NOT_THERE);
  });

  it.each(PAGES)('%s, as a visitor reads it, names none of them either', (_route, _src, markup) => {
    expect(markup).not.toMatch(NOT_THERE);
  });

  it('/partnerships has no "Already in the network?" block and no link to sign in', () => {
    const markup = PAGES[1][2];
    expect(markup).not.toContain('Already in the network');
    expect(markup).not.toContain('href="/auth"');
  });

  it('/trade says what the wholesale guide says about planning supply, and no more', () => {
    const markup = PAGES[0][2];
    expect(markup).toContain('Share a forecast or set standing orders against your production calendar, so we can plan consistent lots with you.');
    expect(markup).not.toContain('never run short');
    expect(markup).not.toContain('Reserve stock');
    // The guide's own sentence, so the page and the guide cannot disagree.
    expect(file('src/content/wholesaleGuide.ts')).toContain('standing orders against your production calendar. Share a forecast if you have one, so we can plan consistent lots with you.');
  });

  it('search engines are told to send a trade enquiry, not to apply for an account', () => {
    expect(file('src/seo/meta.ts')).toContain("bakeries and brands across India. Send a trade enquiry.'");
  });

  // What the server sends before the page loads is the page's own opening line.
  it.each(PAGES)('%s: the server text is still the opening line of the page', (route, _src, markup) => {
    const lede = file('server/snapshot.ts').match(new RegExp(`'${route}':\\s+\\{ h1: '[^']*', lede: '([^']*)' \\}`))![1];
    expect(lede.length).toBeGreaterThan(40);
    expect(markup).toContain(`${lede.replace(/’/g, "'")}</p>`);
  });

  it.each(PAGES)('%s shows no picture from another site', (_route, src, markup) => {
    expect(markup).not.toMatch(/<img\b/);
    expect(markup).not.toMatch(/src="https?:/);
    expect(file(src)).not.toMatch(/unsplash|https?:\/\//);
  });

  // Rohan, 26 Dec 2026: COCO36 offers private label, sensory panels and R&D
  // pilots, regulatory dossiers, timed lab samples and a 3 to 6 month launch.
  it('/partnerships keeps the five services Rohan confirmed, in the words it had', () => {
    const markup = PAGES[1][2];
    for (const words of [
      'Private Label',
      'Origin-driven ingredients packaged under your brand, with provenance documents on request.',
      'Hands-on application support: sensory panels, R&D pilots, and regulatory dossiers for your target market.',
      'Lab-scale samples, typically 3-4 iterations over 4-6 weeks.',
      'Four pillars of co-creation, backed by hands-on R&D and application support.',
      'A repeatable, transparent path, typically 3-6 months from first conversation to commercial launch.',
    ]) expect(markup, words).toContain(words);
    expect(markup.match(/<article/g)).toHaveLength(4);
    expect(file('src/seo/meta.ts')).toContain('Custom cocoa blends, co-developed mixes, private label and technical support.');
  });
});

describe('one look, the shop\'s own (F62, F129)', () => {
  it.each(PAGES)('%s: no italic text, no 10px or 11px label, nothing on black', (_route, _src, markup) => {
    const all = tagsOf(markup).flatMap((t) => t.class);
    expect(all.filter((c) => c === 'italic' || c.endsWith(':italic'))).toEqual([]);
    expect(all.filter((c) => /^text-\[(9|10|11)px\]$/.test(c))).toEqual([]);
    expect(all.filter((c) => /^bg-brand-ink/.test(c))).toEqual([]);
  });

  it.each(PAGES)('%s: titles are forest (white on a forest band), at the sizes of the shop pages', (_route, _src, markup) => {
    const tags = tagsOf(markup);
    const [h1, ...more] = tags.filter((t) => t.tag === 'h1');
    expect(more).toEqual([]);
    expect(h1.class).toEqual(expect.arrayContaining(['font-display', 'text-4xl', 'md:text-6xl', 'text-brand-forest']));
    const h2s = tags.filter((t) => t.tag === 'h2');
    expect(h2s.length).toBeGreaterThan(1);
    for (const h2 of h2s) {
      expect(h2.class).toEqual(expect.arrayContaining(['font-display', 'text-3xl', 'md:text-4xl']));
      expect(h2.class.filter((c) => c === 'text-brand-forest' || c === 'text-brand-paper')).toHaveLength(1);
    }
    for (const h3 of tags.filter((t) => t.tag === 'h3')) expect(h3.class).toContain('text-brand-forest');
  });

  it.each(PAGES)('%s: one container, so one left edge', (_route, _src, markup) => {
    const containers = tagsOf(markup).filter((t) => t.class.includes('mx-auto')).map((t) => t.class.join(' '));
    expect(containers.length).toBeGreaterThan(3);
    expect(new Set(containers)).toEqual(new Set(['max-w-7xl mx-auto']));
    expect(tagsOf(markup).flatMap((t) => t.class)).not.toContain('text-center');
  });

  it.each(PAGES)('%s: cards are white and rounded with a hairline, and do not react to the mouse', (_route, _src, markup) => {
    const cards = tagsOf(markup).filter((t) => t.class.includes('rounded-2xl'));
    expect(cards.length).toBeGreaterThanOrEqual(5);
    for (const card of cards) {
      expect(card.class).toEqual(expect.arrayContaining(['bg-white', 'border', 'border-brand-line']));
      // `.card` lifts under the mouse (index.css); these are not links.
      expect(card.class).not.toContain('card');
      expect(card.class.filter((c) => /hover:|^group$/.test(c))).toEqual([]);
    }
    expect(tagsOf(markup).flatMap((t) => t.class).filter((c) => c.startsWith('group-hover:'))).toEqual([]);
  });

  it.each(PAGES)('%s: small labels use the 12px eyebrow, in lime on a forest band', (_route, _src, markup) => {
    const eyebrows = tagsOf(markup).filter((t) => t.class.includes('eyebrow'));
    expect(eyebrows.length).toBeGreaterThanOrEqual(4);
    for (const band of markup.match(/<section[^>]*bg-brand-forest[\s\S]*?<\/section>/g) ?? []) {
      for (const label of tagsOf(band).filter((t) => t.class.includes('eyebrow'))) {
        // Leaf is about 2.3:1 on forest.
        expect(label.class).toContain('text-brand-lime');
        expect(label.class).not.toContain('text-brand-leaf');
      }
    }
  });

  it('the enquiry sections and the Impact note are forest', () => {
    expect(tagsOf(section(PAGES[0][2], 'enquire'))[0].class).toEqual(expect.arrayContaining(['bg-brand-forest', 'text-brand-paper']));
    expect(tagsOf(section(PAGES[1][2], 'discuss'))[0].class).toEqual(expect.arrayContaining(['bg-brand-forest', 'text-brand-paper']));
    const note = PAGES[2][2].match(/<section[^>]*bg-brand-forest[\s\S]*?<\/section>/)![0];
    expect(note).toContain('We share numbers only once they are');
  });

  it('the list a browser opens for a select on a forest band is forest too', () => {
    const markup = renderToStaticMarkup(createElement(FormSelect, { label: 'Application', value: '', onChange: () => {}, options: ['One'], onDark: true }));
    for (const option of tagsOf(markup).filter((t) => t.tag === 'option')) expect(option.class).toEqual(['bg-brand-forest', 'text-brand-paper']);
  });

  it('the keyboard ring comment gives the contrast on forest, not on black', () => {
    const css = file('src/index.css');
    expect(css).not.toMatch(/black enquiry/);
    expect(css).toMatch(/forest enquiry sections[^*]*lime about 7\.6:1/);
  });

  it('/trade: the link to the wholesale guide is underlined before the mouse reaches it', () => {
    const link = PAGES[0][2].match(/<a\b([^>]*)>Read the full wholesale guide<\/a>/)![1];
    expect(link.match(/class="([^"]*)"/)![1].split(/\s+/)).toContain('underline');
  });

  it('/impact: the second principle no longer repeats the note above it', () => {
    const markup = PAGES[2][2];
    expect(markup).toMatch(/Measured, not estimated<\/h3><p[^>]*>No estimates made to look good\.<\/p>/);
    expect(markup.match(/We share numbers only once they are/g)).toHaveLength(1);
  });
});

describe('/partnerships: the five steps (F135)', () => {
  const steps = () => [...(PAGES[1][2].match(/<ol\b[\s\S]*?<\/ol>/)?.[0] ?? '').matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/g)].map((m) => ({
    li: m[1].match(/class="([^"]*)"/)![1].split(/\s+/),
    label: m[2].match(/>(Step \d\d)</)![1],
    paragraph: tagsOf(m[2]).filter((t) => t.tag === 'p')[1].class,
  }));

  it('are a numbered list, in order', () => {
    expect(steps().map((s) => s.label)).toEqual(['Step 01', 'Step 02', 'Step 03', 'Step 04', 'Step 05']);
    expect(PAGES[1][2]).not.toMatch(/<ul\b/);
    // The CSS reset takes the markers off, and Safari then stops calling it a list.
    expect(PAGES[1][2]).toMatch(/<ol role="list"/);
  });

  it('a right-hand step moves its paragraph right with its heading', () => {
    expect(steps()).toHaveLength(5);
    for (const [i, step] of steps().entries()) {
      const right = i % 2 === 1;
      expect(step.li.includes('md:text-right'), step.label).toBe(right);
      expect(step.paragraph.includes('md:ml-auto'), step.label).toBe(right);
    }
  });
});
