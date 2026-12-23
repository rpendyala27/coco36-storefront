import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import { PHASES } from '../../src/data/thirtySixSteps';
import { ThirtySixSteps } from '../../src/pages/ThirtySixSteps';
import { render, setTemplate } from '../../server/render';

// SF-36STEPS: the 36 Steps copy Rohan locked on 23 Dec 2026. Every character
// below is approved: do not "tidy" it. The page, the server snapshot, the
// homepage hero tiles and the lot passport all read src/data/thirtySixSteps.ts.

type Approved = { id: string; numeral: string; title: string; range: string; steps: Array<[number, string, string]> };

const APPROVED: Approved[] = [
  { id: 'origin', numeral: 'I', title: 'Origin & Sourcing', range: '01–06', steps: [
    [1, 'Origin selection', 'We choose regions where each crop thrives.'],
    [2, 'Named source', 'We buy from named growers, estates and makers—never anonymous brokers.'],
    // Rohan, 23 Dec 2026: "can you swap step3 & Step 4". Same words, new order.
    [3, 'Land & ethical standards', 'We partner with growers committed to healthy soil, deforestation-free land and zero child labour.'],
    [4, 'Variety', 'The grower selects varieties aligned to our flavour and quality guidelines.'],
    [5, 'Harvest timing', 'The grower harvests at peak ripeness, guided by our quality standards.'],
    [6, 'First-mile collection', 'The grower collects the harvest and moves it to processing.'],
  ] },
  { id: 'processing', numeral: 'II', title: 'Processing & Making', range: '07–12', steps: [
    [7, 'Cleaning & sorting', 'The maker removes debris, foreign matter and under-grade stock.'],
    [8, 'Primary processing', 'The maker runs primary processing: fermenting, hulling, crushing or pressing.'],
    [9, 'Drying & curing', 'The grower or maker dries and cures the crop to safe storage moisture.'],
    [10, 'Making', 'The maker transforms the crop—roasting, milling, extraction or refining (skipped for whole crops like vanilla pods).'],
    [11, 'Standardising', 'The maker standardises the batch to spec: sieving, conditioning or ageing.'],
    [12, 'Grading', 'The maker grades and sorts the batch by size and quality.'],
  ] },
  { id: 'quality', numeral: 'III', title: "Maker's Quality & Lot Record", range: '13–18', steps: [
    [13, "Maker's QC", 'The maker tests the batch against its technical specification (TDS).'],
    [14, "Maker's packing", 'The maker seals the ingredient in food-grade primary packs or bulk bags.'],
    [15, "Maker's lot number", 'The maker prints its batch/lot number on every pack.'],
    [16, 'Origin record', 'The maker logs production date, origin and facility against that lot number.'],
    [17, 'Lot documentation', 'The maker issues lot documents: invoice, packing list, TDS and COA where applicable.'],
    [18, 'QA release', "The maker's QA team clears and releases the lot for shipment."],
  ] },
  { id: 'craft', numeral: 'IV', title: 'Import & Receiving', range: '19–24', steps: [
    [19, 'Purchase order', 'We issue a PO specifying product, grade, pack format (retail or bulk) and quantity.'],
    [20, 'Freight & import', 'The lot ships direct from the maker; we import international lots and clear customs.'],
    [21, 'Order check', 'We verify the delivery against our PO: product, grade, pack format and quantity.'],
    [22, 'Incoming inspection', 'In quarantine we check seals, condition and shelf life, and inspect a sample from every lot.'],
    [23, 'Document match', "We match the maker's lot number on the packs to the lot documents and COA."],
    [24, 'Lot approval', 'Approved lots enter stock; anything else stays in quarantine or is returned.'],
  ] },
  { id: 'logistics', numeral: 'V', title: 'Storage, Packing & Dispatch', range: '25–30', steps: [
    [25, 'COCO36 lot code & record', "We assign a COCO36 lot code linked to the maker's lot number, checks and documents."],
    [26, 'Correct storage', 'We store stock in dry or cool conditions suited to each ingredient.'],
    [27, 'Pack sizes', 'We pack bulk lots into COCO36 packs, each stamped with its COCO36 lot code.'],
    [28, 'Earliest expiry first', 'We pick earliest-expiry lots first and log the COCO36 lot code on each order.'],
    [29, 'Transit packing', 'We pack orders for safe transit and double-check the lot code as we pack.'],
    [30, 'Dispatch', 'We hand the parcel to our courier with tracking.'],
  ] },
  { id: 'kitchen', numeral: 'VI', title: 'Kitchen & Feedback', range: '31–36', steps: [
    [31, 'Last-mile delivery', 'The courier delivers the order to your door.'],
    [32, 'Arrival check', 'Tell us within the reporting window if anything arrives damaged, wrong, missing or expired.'],
    [33, 'Storage & handling', 'We share clear storage and handling guidance to keep every ingredient at its best.'],
    [34, 'Your craft', 'You turn the ingredient into your bake.'],
    [35, 'Feedback', 'We review quality feedback batch by batch.'],
    [36, 'Back to origin', 'We share what we learn with our growers and makers to improve the next harvest.'],
  ] },
];

// Who does each step, read from its approved sentence: usually its subject
// ("We…", "The maker…", "You…"). Three are inferences: 20 (the lot "ships
// direct from the maker; we import"), 24 (we approve the lot) and 32 ("Tell
// us…" is addressed to you). The page shows the names in ACTORS order.
const DONE_BY: Record<number, string[]> = {
  1: ['coco36'], 2: ['coco36'], 3: ['coco36'], 4: ['grower'], 5: ['grower'], 6: ['grower'],
  7: ['maker'], 8: ['maker'], 9: ['maker', 'grower'], 10: ['maker'], 11: ['maker'], 12: ['maker'],
  13: ['maker'], 14: ['maker'], 15: ['maker'], 16: ['maker'], 17: ['maker'], 18: ['maker'],
  19: ['coco36'], 20: ['coco36', 'maker'], 21: ['coco36'], 22: ['coco36'], 23: ['coco36'], 24: ['coco36'],
  25: ['coco36'], 26: ['coco36'], 27: ['coco36'], 28: ['coco36'], 29: ['coco36'], 30: ['coco36'],
  31: ['courier'], 32: ['you'], 33: ['coco36'], 34: ['you'], 35: ['coco36'], 36: ['coco36'],
};

const pad = (n: number) => String(n).padStart(2, '0');
// React escapes & and ' in text; the server snapshot's esc() writes ' as &#39;.
const reactText = (s: string) => s.replace(/&/g, '&amp;').replace(/'/g, '&#x27;');
const snapshotText = (s: string) => s.replace(/&/g, '&amp;').replace(/'/g, '&#39;');
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'");

/** The markup a screen reader gets: every aria-hidden subtree removed. */
function withoutHidden(html: string): string {
  const VOID = /^(img|br|hr|input|meta|link|source|wbr)$/; // React closes svg shapes with an end tag
  let out = '';
  let last = 0;
  let hiddenDepth = 0; // > 0 while inside an aria-hidden element
  const stack: boolean[] = [];
  for (const m of html.matchAll(/<(\/?)([a-zA-Z0-9]+)([^>]*)>/g)) {
    if (!hiddenDepth) out += html.slice(last, m.index);
    const [tag, closing, name, attrs] = m;
    const selfClosing = attrs.endsWith('/') || VOID.test(name);
    if (closing) {
      if (stack.pop()) hiddenDepth -= 1;
      else if (!hiddenDepth) out += tag;
    } else {
      const hides = /aria-hidden="true"/.test(attrs);
      if (!selfClosing) { stack.push(hides); if (hides) hiddenDepth += 1; }
      if (!hiddenDepth && !hides) out += tag;
    }
    last = m.index + tag.length;
  }
  return out + html.slice(last);
}

// React reports a broken render (a list item with no key, a bad attribute) through console.error.
const reactErrors: string[] = [];
const consoleError = console.error;
console.error = (...args: unknown[]) => { reactErrors.push(args.map(String).join(' ')); };
const page = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ThirtySixSteps)));
console.error = consoleError;
let snapshot = '';

beforeAll(async () => {
  setTemplate(readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8'));
  snapshot = (await render('/36-steps', '', 'coco36.com')).body;
});

describe('SF-36STEPS: the approved copy (Rohan, 23 Dec 2026)', () => {
  it('PHASES is the approved copy, character for character', () => {
    expect(PHASES.map((p) => ({
      id: p.id, numeral: p.number, title: p.title,
      steps: p.steps.map((s): [number, string, string] => [s.number, s.title, s.description]),
    }))).toEqual(APPROVED.map(({ range: _range, ...p }) => p));
    expect(PHASES.flatMap((p) => p.steps).map((s) => s.number)).toEqual(Array.from({ length: 36 }, (_, i) => i + 1));
  });

  it('each phase carries its step range with an en dash, and no phase description', () => {
    for (const [i, p] of PHASES.entries()) {
      expect(p.subtitle).toBe(`Steps ${APPROVED[i].range}`);
      expect(p).not.toHaveProperty('description');
    }
  });

  it('each step records who does it, as its approved sentence says', () => {
    expect(Object.fromEntries(PHASES.flatMap((p) => p.steps).map((s) => [s.number, s.by]))).toEqual(DONE_BY);
  });

  it('the page shows every phase and all 36 steps', () => {
    const headings = [...page.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => plain(m[1]));
    for (const p of APPROVED) {
      expect(headings).toContain(`Phase ${p.numeral}: ${p.title}`);
      expect(page).toContain(`Steps ${p.range}`);
      for (const [n, title, description] of p.steps) {
        expect(page, `step ${n} number`).toContain(`>${pad(n)}<`);
        expect(page, `step ${n} title`).toContain(`>${reactText(title)}</h3>`);
        expect(page, `step ${n} description`).toContain(`>${reactText(description)}</p>`);
      }
    }
  });

  it('the server snapshot carries every phase and all 36 steps', () => {
    for (const p of APPROVED) {
      expect(snapshot).toContain(`<h2 id="${p.id}">Phase ${p.numeral}: ${snapshotText(p.title)}</h2><p>Steps ${p.range}</p>`);
      for (const [n, title, description] of p.steps) {
        expect(snapshot, `step ${n}`).toContain(`<li value="${n}">${snapshotText(title)}: ${snapshotText(description)}</li>`);
      }
    }
    expect(snapshot).not.toMatch(/<p[^>]*><\/p>/);
  });

  it('the old phase descriptions are gone from the page and the snapshot', () => {
    for (const html of [page, snapshot]) {
      expect(html).not.toContain('Every ingredient starts with where and how it is grown');
      expect(html).not.toContain('No lot moves forward on trust alone');
      expect(html).not.toContain('Finished form');
    }
  });
});

describe('SF-36STEPS: page structure', () => {
  it('keeps the six deep-link ids, each on its own phase, in order', () => {
    const at = APPROVED.map((p) => page.indexOf(`id="${p.id}"`));
    for (const [i, p] of APPROVED.entries()) {
      expect(at[i], p.id).toBeGreaterThan(-1);
      expect(page.match(new RegExp(`id="${p.id}"`, 'g')), p.id).toHaveLength(1);
      const section = page.slice(at[i], at[i + 1] ?? page.length);
      expect(section, p.id).toContain(reactText(p.title));
      for (const [, title] of p.steps) expect(section, `${p.id}: ${title}`).toContain(`>${reactText(title)}</h3>`);
    }
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('one h1, a heading per phase, and every step in an ordered list', () => {
    expect(page.match(/<h1/g)).toHaveLength(1);
    expect(page.match(/<h3/g)).toHaveLength(36);
    const lists = [...page.matchAll(/<ol[^>]*>([\s\S]*?)<\/ol>/g)].map((m) => m[1]).filter((ol) => ol.includes('<h3'));
    expect(lists).toHaveLength(6);
    for (const ol of lists) expect(ol.match(/<h3/g)).toHaveLength(6);
  });

  // Rohan, 23 Dec 2026, had the player taken out of the hero ("remove these
  // elements I'm not satisfied the wheel animation and the steps scrolling").
  // With nothing playing the steps, every one of them is on the page itself
  // again, in view without a tap.
  it('shows every step, always: a section per phase, nothing folded away or hidden', () => {
    expect(page).not.toMatch(/opacity-0|opacity:\s*0|\shidden=""|display:\s*none/);
    expect(page).not.toMatch(/<details|<summary/);
    // No class hides a step either, at any breakpoint. The one sr-only on the page is the ": " inside a phase heading.
    const hiding = (html: string) => [...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/))
      .filter((token) => /^(?:[a-z0-9-]+:)*(?:hidden|invisible|collapse|sr-only|opacity-0)$/.test(token));
    expect(hiding(page)).toEqual(['sr-only', 'sr-only', 'sr-only', 'sr-only', 'sr-only', 'sr-only']);
    for (const m of page.matchAll(/<li[^>]*data-step="(\d+)"[^>]*>[\s\S]*?<\/li>/g)) expect(hiding(m[0]), `step ${m[1]}`).toEqual([]);
    const sections = [...page.matchAll(/<section([^>]*)>([\s\S]*?)<\/section>/g)].filter((m) => /\sid="/.test(m[1]));
    expect(sections).toHaveLength(6);
    for (const [i, p] of APPROVED.entries()) {
      const [, attrs, body] = sections[i];
      expect(attrs, p.id).toContain(`id="${p.id}"`);
      const read = withoutHidden(body);
      expect(plain(read), p.id).toContain(`Phase ${p.numeral}: ${p.title}`);
      expect(read, p.id).toContain(`Steps ${p.range}`);
      for (const [n, title, description] of p.steps) {
        expect(read, `step ${n} title`).toContain(`>${reactText(title)}</h3>`);
        expect(read, `step ${n} description`).toContain(`>${reactText(description)}</p>`);
      }
    }
  });

  // Rohan, 23 Dec 2026: "Phases are kind of blended into the steps add a
  // differenciation especially in mobile view". A phase opens with a band of
  // its own, on the dark ground; its steps follow on the page's white.
  it('sets each phase apart from its steps: a dark header band of its own, then the list', () => {
    const sections = [...page.matchAll(/<section([^>]*)>([\s\S]*?)<\/section>/g)].filter((m) => /\sid="/.test(m[1]));
    expect(sections).toHaveLength(6);
    for (const [i, p] of APPROVED.entries()) {
      const body = sections[i][2];
      const head = body.match(/^<header([^>]*)>([\s\S]*?)<\/header>/);
      expect(head, `${p.id} opens with a header`).not.toBeNull();
      const [whole, attrs, inside] = head!;
      expect(attrs, p.id).toContain('bg-brand-forest');
      expect(inside, p.id).toContain('<h2');
      expect(plain(withoutHidden(inside)), p.id).toContain(`Phase ${p.numeral}: ${p.title}`);
      expect(inside, p.id).toContain(`Steps ${p.range}`);
      expect(inside, `${p.id} scene`).toContain('viewBox="0 0 240 150"');
      expect(inside, `${p.id}: no step in the header`).not.toMatch(/<li|<h3/);
      // The steps come after it, and none of them sits on the header's ground.
      const rest = body.slice(whole.length);
      expect(rest.match(/<li[^>]*data-step=/g), p.id).toHaveLength(6);
      expect(rest, p.id).not.toContain('bg-brand-forest');
    }
  });

  it('opens each phase with its scene, drawn and kept from assistive tech', () => {
    // A phase id with no scene would leave an empty card: the six ids and the scenes must stay in step.
    const scenes = [...page.matchAll(/<div[^>]*aria-hidden="true"[^>]*><svg viewBox="0 0 240 150"[^>]*>([\s\S]*?)<\/svg>/g)].map((m) => m[1]);
    expect(scenes).toHaveLength(6);
    for (const scene of scenes) expect(scene).toMatch(/<(path|circle|rect)\b/);
    expect(new Set(scenes).size).toBe(6);
  });

  it('every step has its own picture beside its words, with the lot in it', () => {
    const rows = [...page.matchAll(/<li[^>]*data-step="(\d+)"[^>]*>([\s\S]*?)<\/li>/g)];
    expect(rows).toHaveLength(36);
    const pictures = rows.map((m) => m[2].match(/<div[^>]*aria-hidden="true"[^>]*><svg viewBox="0 0 120 100"[^>]*>([\s\S]*?)<\/svg>/)?.[1] ?? '');
    for (const [i, picture] of pictures.entries()) {
      expect(picture, `step ${i + 1} is drawn`).toMatch(/<(path|circle|rect)\b/);
      // The leaf-green dot is the lot, on the line that runs under every picture.
      expect(picture, `step ${i + 1} shows the lot`).toContain('data-lot');
    }
    expect(new Set(pictures).size).toBe(36);
    // A step's picture is still: it carries none of the scenes' moving parts.
    for (const [i, picture] of pictures.entries()) expect(picture, `step ${i + 1} is still`).not.toMatch(/class="sc |--d:/);
    expect(page).not.toContain('data-scene="done"');
    expect(withoutHidden(page), 'the pictures are decorative: the words beside them say the step').not.toContain('<svg viewBox="0 0 120 100"');
  });

  // Found by raising the browser's text size to 150% and 200% on a 320px
  // screen: the picture grew with the text and pushed the step titles off the side.
  it("a step's picture keeps its size when the reader's text is larger, and a long word breaks instead of widening the page", () => {
    const rows = [...page.matchAll(/<li[^>]*data-step="(\d+)"[^>]*>[\s\S]*?<\/li>/g)];
    expect(rows).toHaveLength(36);
    for (const [row, n] of rows) {
      const li = row.slice(0, row.indexOf('>'));
      // The picture's column is in px (it does not scale with the text); the words take the rest and may shrink.
      expect(li.match(/(?:[a-z0-9]+:)?grid-cols-\[[^\]]*\]/g), `step ${n}`).toEqual(['grid-cols-[88px_minmax(0,1fr)]', 'md:grid-cols-[128px_minmax(0,1fr)]']);
      expect(row, `step ${n}`).toMatch(/<div class="[^"]*\bbreak-words\b[^"]*"><div/);
      expect(row, `step ${n}`).toMatch(/<h3 class="[^"]*\bmin-w-0\b[^"]*"/);
      expect(row, `step ${n}`).not.toContain('whitespace-nowrap');
    }
  });

  it('renders without a React error or warning', () => {
    expect(reactErrors).toEqual([]);
  });

  it('has no player: nothing plays the steps, and there is nothing to pause or drag', () => {
    expect(page).not.toMatch(/<button|<input|data-playing|aria-live/);
    expect(page).not.toContain('viewBox="-120 -120 240 240"');
    // The steps are read where they stand: no step is shown apart from its phase.
    expect(page.match(/<svg viewBox="0 0 120 100"/g)).toHaveLength(36);
  });

  it('every phase scene shows the lot', () => {
    const scenes = [...page.matchAll(/<svg viewBox="0 0 240 150"[^>]*>([\s\S]*?)<\/svg>/g)].map((m) => m[1]);
    expect(scenes).toHaveLength(6);
    for (const [i, scene] of scenes.entries()) expect(scene, `scene ${i + 1}`).toContain('data-lot');
  });

  it('no motion follows the scroll, nothing loops, a scene moves only when it is played, and nothing blurs', () => {
    const css = readFileSync(path.resolve(__dirname, '../../src/pages/ThirtySixSteps.css'), 'utf8');
    expect(css).not.toContain('animation-timeline');
    expect(css).not.toContain('view-timeline');
    // Every move runs once: no looping in the stylesheet, and no looping utility class on the page.
    expect(css).not.toContain('infinite');
    expect(page).not.toMatch(/animate-(spin|ping|pulse|bounce)|infinite/);
    expect(css).toMatch(/\[data-scene=(["']?)wait\1\] \.sc\s*\{\s*animation-play-state:\s*paused/);
    // Motion is for screens only, so a printed page or a PDF shows every drawing finished, not held at its first frame.
    const media = css.match(/@media[^{]*\{/g) ?? [];
    expect(media).toHaveLength(1);
    expect(media[0]).toMatch(/@media screen and \(prefers-reduced-motion:\s*no-preference\)/);
    const outside = css.slice(0, css.indexOf(media[0])).replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    expect(outside, 'no animation outside that block').not.toMatch(/animation/);
    expect(page).not.toContain('backdrop-blur');
  });

  it('names who does each step in words, not by position alone', () => {
    const names: Record<string, string> = { grower: 'Grower', maker: 'Maker', coco36: 'COCO36', courier: 'Courier', you: 'You' };
    const order = ['grower', 'maker', 'coco36', 'courier', 'you'];
    const rows = Object.fromEntries([...page.matchAll(/<li[^>]*data-step="(\d+)"[^>]*>([\s\S]*?)<\/li>/g)].map((m) => [m[1], m[2]]));
    expect(Object.keys(rows)).toHaveLength(36);
    for (const p of APPROVED) for (const [n, , description] of p.steps) {
      const label = [...DONE_BY[n]].sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((a) => names[a]).join(' / ');
      expect(rows[n], `step ${n}`).toContain(`>${reactText(description)}</p>`);
      expect(plain(rows[n]), `step ${n}`).toContain(`Done by ${label}`);
      // One piece per name: its icon, and the slash before a second name, wrap with it, never alone.
      const groups = rows[n].match(/<span[^>]*data-by="[a-z0-9]+"[^>]*>/g) ?? [];
      expect(groups, `step ${n}`).toHaveLength(DONE_BY[n].length);
      for (const group of groups) expect(group, `step ${n}`).toMatch(/class="[^"]*inline-flex[^"]*"/);
      if (DONE_BY[n].length > 1) expect(rows[n], `step ${n}`).toMatch(/<span[^>]*data-by="[a-z0-9]+"[^>]*> \/ <(svg|img)/);
    }
  });

  it('ends with ways onward that exist', () => {
    expect(page).toContain('href="/shop"');
    expect(page).toContain('href="/impact"');
    expect(page).toContain('Shop ingredients');
    expect(page).toContain('Our commitments');
  });

  it('carries no claim the content rules forbid', () => {
    const text = plain(page);
    expect(text).not.toMatch(/vizag|visakhapatnam|fssai|repack|relabel|natural cocoa|lab-tested|certified/i);
  });
});
