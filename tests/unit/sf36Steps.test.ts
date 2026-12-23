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
    [3, 'Variety', 'The grower selects varieties aligned to our flavour and quality guidelines.'],
    [4, 'Land & ethical standards', 'We partner with growers committed to healthy soil, deforestation-free land and zero child labour.'],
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

// Who each approved sentence names as doing the step (its grammatical
// subject). The first name is the lane the thread runs through.
const DONE_BY: Record<number, string[]> = {
  1: ['coco36'], 2: ['coco36'], 3: ['grower'], 4: ['coco36'], 5: ['grower'], 6: ['grower'],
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

const page = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ThirtySixSteps)));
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

  // Rohan, 23 Dec 2026: the motion tells the story and the words are the "know
  // more". Every step stays on the page in words, in a block per phase that is
  // closed at first and opens with a tap or the keyboard, without script.
  it('keeps every step in words under Know more: one closed block per phase', () => {
    expect(page).not.toMatch(/opacity-0|opacity:\s*0|\shidden=""|display:\s*none/);
    const blocks = [...page.matchAll(/<details([^>]*)>([\s\S]*?)<\/details>/g)];
    expect(blocks).toHaveLength(6);
    for (const [i, p] of APPROVED.entries()) {
      const [, attrs, body] = blocks[i];
      expect(attrs, p.id).toContain(`id="${p.id}"`);
      expect(attrs, `${p.id} starts closed`).not.toMatch(/\sopen(=|\s|$)/);
      const summary = body.match(/<summary[^>]*>([\s\S]*?)<\/summary>/)?.[1] ?? '';
      expect(plain(withoutHidden(summary)), p.id).toContain(`Phase ${p.numeral}: ${p.title}`);
      expect(summary, p.id).toContain(`Steps ${p.range}`);
      const read = withoutHidden(body);
      for (const [n, title, description] of p.steps) {
        expect(read, `step ${n} title`).toContain(`>${reactText(title)}</h3>`);
        expect(read, `step ${n} description`).toContain(`>${reactText(description)}</p>`);
      }
    }
  });

  it('opens each phase with its scene, drawn and kept from assistive tech', () => {
    // A phase id with no scene would leave an empty card: the six ids and the scenes must stay in step.
    const scenes = [...page.matchAll(/<div[^>]*aria-hidden="true"[^>]*><svg viewBox="0 0 240 150"[^>]*>([\s\S]*?)<\/svg>/g)].map((m) => m[1]);
    expect(scenes).toHaveLength(6);
    for (const scene of scenes) expect(scene).toMatch(/<(path|circle|rect)\b/);
    expect(new Set(scenes).size).toBe(6);
  });

  // Rohan, 23 Dec 2026: "I want continuous flow and can It be circular like a
  // closed loop feel?" The strip is a ring: step 36 comes round into step 01.
  it('the hero plays the 36 steps on a wheel: a picture for each, six to a turn, step 36 next to step 01', () => {
    const hero = page.slice(0, page.indexOf('id="know-more"'));
    const tiles = [...hero.matchAll(/<div[^>]*style="--a:(\d)"[^>]*><div[^>]*data-scene="(play|wait|done)"[^>]*><svg viewBox="0 0 120 100"[^>]*>([\s\S]*?)<\/svg>/g)];
    // Rohan, 23 Dec 2026: "a circular motion like wheel (semi circle)". A wheel closes by itself: one picture a step, none drawn twice.
    expect(tiles).toHaveLength(36);
    const pictures = tiles.map((m) => m[3]);
    for (const [i, picture] of pictures.entries()) {
      expect(picture, `step ${i + 1} is drawn`).toMatch(/<(path|circle|rect)\b/);
      // The leaf-green dot is the lot, on the ring that runs under every picture.
      expect(picture, `step ${i + 1} shows the lot`).toContain('data-lot');
    }
    expect(new Set(pictures).size).toBe(36);
    // Six places round the rim, so a phase is one turn. Each step is one place on from the last, and step 36 is one place before step 01.
    expect(tiles.map((m) => Number(m[1]))).toEqual(Array.from({ length: 36 }, (_, i) => i % 6));
    // Step 01 is at the top, playing; what is ahead waits, and what is behind (the end of the last lap) is finished.
    const states = tiles.map((m) => m[2]);
    expect(states.slice(0, 3)).toEqual(['play', 'wait', 'wait']);
    expect(states.slice(34)).toEqual(['done', 'done']);
    // The wheel itself is drawn under them.
    expect(hero).toMatch(/<svg viewBox="-120 -120 240 240"[^>]*>\s*<circle r="120"/);
    expect(withoutHidden(hero), 'the pictures are decorative').not.toContain('<svg viewBox');
  });

  it('the slide under the picture says the step in words, with a pause button and one slider through all 36 steps', () => {
    const raw = page.slice(0, page.indexOf('id="know-more"'));
    const hero = withoutHidden(raw);
    const [n, title, description] = APPROVED[0].steps[0];
    const words = plain(hero);
    expect(words).toContain(`Phase ${APPROVED[0].numeral} · ${APPROVED[0].title}`);
    expect(hero).toContain(`>${pad(n)}<`);
    expect(words).toContain(title);
    expect(words).toContain(description);
    expect(words).toContain('Done by COCO36');
    // It moves by itself, so it can be paused. It waits for the page to start it: a reader who asked for less motion gets it paused.
    expect(hero.match(/<button/g)).toHaveLength(1);
    expect(hero).toMatch(/<button[^>]*aria-label="Play"/);
    // Rohan, 23 Dec 2026: a smooth slider instead of back, play and forward. A real one, so keys and screen readers work it.
    const slider = hero.match(/<input[^>]*>/g) ?? [];
    expect(slider).toHaveLength(1);
    expect(slider[0]).toContain('type="range"');
    expect(slider[0]).toContain('aria-label="Step"');
    expect(slider[0]).toContain(`aria-valuetext="${n} of 36: ${title}"`);
    // The six phases are marked along it.
    for (const p of APPROVED) expect(raw, p.numeral).toContain(`>${p.numeral}</span>`);
    expect(hero).toMatch(/<a[^>]*href="#origin"[^>]*>Know more/);
  });

  it('every phase scene shows the lot', () => {
    const scenes = [...page.matchAll(/<svg viewBox="0 0 240 150"[^>]*>([\s\S]*?)<\/svg>/g)].map((m) => m[1]);
    expect(scenes).toHaveLength(6);
    for (const [i, scene] of scenes.entries()) expect(scene, `scene ${i + 1}`).toContain('data-lot');
  });

  it('no motion follows the scroll, a picture moves only when it is played, and nothing blurs', () => {
    const css = readFileSync(path.resolve(__dirname, '../../src/pages/ThirtySixSteps.css'), 'utf8');
    expect(css).not.toContain('animation-timeline');
    expect(css).not.toContain('view-timeline');
    expect(css).toMatch(/\[data-scene=(["']?)wait\1\] \.sc\s*\{\s*animation-play-state:\s*paused/);
    expect(css).toMatch(/\[data-scene=(["']?)done\1\] \.sc\s*\{\s*animation:\s*none/);
    // The wheel turns at one speed, without end, until it is paused; pause holds the slider's knob with it.
    expect(css).toMatch(/\.steps-wheel\s*\{[^}]*animation:\s*steps-wheel[^;]*linear[^;]*infinite/);
    expect(css).toMatch(/\[data-playing=(["']?)false\1\] \.steps-wheel[^{]*\{\s*animation-play-state:\s*paused/);
    expect(css).toMatch(/\[data-playing=(["']?)false\1\] \.steps-lap-knob[^{]*\{\s*animation-play-state:\s*paused/);
    // A lap is a whole number of turns, one place (60 degrees) a step: step 36 hands over to step 01 with no jump.
    const lap = css.match(/@keyframes steps-wheel\s*\{\s*from\s*\{\s*transform:\s*rotate\((-?\d+)deg\);\s*\}\s*to\s*\{\s*transform:\s*rotate\((-?\d+)deg\);\s*\}/);
    expect(lap, 'the wheel turns').not.toBeNull();
    const turned = Number(lap![1]) - Number(lap![2]);
    expect(turned / 36).toBe(60);
    expect(turned % 360).toBe(0);
    expect(css).toMatch(/\.steps-tile\s*\{[^}]*rotate\(calc\(var\(--a\) \* 60deg\)\)/);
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
