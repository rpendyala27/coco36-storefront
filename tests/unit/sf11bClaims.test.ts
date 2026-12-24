import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { PHASES } from '../../src/data/thirtySixSteps';
import { trustLines } from '../../src/lib/trustLines';
import { Impact } from '../../src/pages/Impact';
import { ThirtySixSteps } from '../../src/pages/ThirtySixSteps';
import { Coco36Seal } from '../../src/components/Coco36Seal';

// SF-11b: the claims copy Rohan approved in the SF-11a sheet (18 Dec 2026).

const src = (file: string) => readFileSync(path.resolve(__dirname, '../../src', file), 'utf8');
const html = (node: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, node));
const steps = PHASES.flatMap((p) => p.steps);
const step = (n: number) => steps.find((s) => s.number === n)!;

describe('SF-11b claims copy', () => {
  it('removed phrases are gone from the files that carried them', () => {
    const gone: Array<[string, string[]]> = [
      ['data/thirtySixSteps.ts', ['lab-checked', 'Certificate of Analysis', 'contaminants', 'locked to its published specification', 'can be looked up', 'regenerative', 'product spec', 'Provenance is compiled', 'origin-to-craft history', 'Applicable certifications', 'fair value']],
      ['pages/Impact.tsx', ['agroforestry', 'floor pricing', 'QR-linked', 'reinvested', 'Certificate of Analysis', 'audit and publish', 'annual impact report', 'full traceability', '36-step trace', 'Four commitments']],
      ['lib/trustLines.ts', ['Sealed original', 'Traceable to origin', 'day returns']],
      ['seo/meta.ts', ['returns window', 'Traceability Method', 'Farmer Income & Traceability', 'full traceability']],
      ['pages/Auth.tsx', ['reorder']],
      ['components/Navigation.tsx', ['marketplace']],
      ['pages/ProductDetail.tsx', ['36-step trace']],
      ['content/bakingNotes.ts', ['2027']],
      ['content/recipes.ts', ['2027']],
      ['components/ValueProps.tsx', ['Certified & traceable', 'set by our sourcing team']],
      ['content/infoPages.ts', ['traceable, premium', 'verify, not just trust', 'and we show you']],
      ['pages/Trade.tsx', ['Certificate of Analysis', 'traceable, 36-step']],
      ['content/wholesaleGuide.ts', ['Certificate of Analysis']],
      ['pages/Privacy.tsx', ['origin-traceable']],
      ['pages/Partnerships.tsx', ['full provenance documentation included']],
      ['components/Coco36Seal.tsx', ['FULLY TRACEABLE', '36-step traceable']],
    ];
    for (const [file, phrases] of gone) {
      const text = src(file);
      for (const phrase of phrases) expect(text, `${file}: ${phrase}`).not.toContain(phrase);
    }
  });

  // "Sourced direct from origin" became "Direct from the maker" (Rohan, 24 Dec 2026).
  it('kept lines are untouched: direct from the maker, Razorpay, Dutch-process cocoa', () => {
    expect(src('content/shopIntro.ts')).toContain('Direct from the maker');
    expect(src('components/ValueProps.tsx')).toContain('Sourced from named makers and estates, never through anonymous brokers.');
    expect(step(2).description).toBe('We buy from named growers, estates and makers—never anonymous brokers.');
    expect(trustLines()).toEqual(['Secure checkout with Razorpay']);
    const cocoa = 'COCO36 will stock Dutch-process cocoa only, not natural (non-alkalised) cocoa.';
    expect(src('content/bakingNotes.ts')).toContain(cocoa);
    expect(src('content/wholesaleGuide.ts')).toContain(cocoa);
  });

  it('the trust band says report issues, in the words of the shop heading', () => {
    expect(trustLines({ returnWindowDays: 7 })).toEqual(['Report issues within 7 days', 'Secure checkout with Razorpay']);
  });

  it('the 36 steps carry the approved text and still count 36', () => {
    expect(steps.map((s) => s.number)).toEqual(Array.from({ length: 36 }, (_, i) => i + 1));
    // SF-36STEPS (Rohan, 23 Dec 2026): the approved copy replaced the SF-11b wording.
    // Rohan, 23 Dec 2026: steps 3 and 4 swapped places. The sentence is the same; it is step 3 now.
    expect(step(3)).toMatchObject({ title: 'Land & ethical standards', description: 'We partner with growers committed to healthy soil, deforestation-free land and zero child labour.' });
    expect(step(15)).toMatchObject({ title: "Maker's lot number", description: 'The maker prints its batch/lot number on every pack.' });
    expect(step(16)).toMatchObject({ title: 'Origin record', description: 'The maker logs production date, origin and facility against that lot number.' });
    expect(step(17)).toMatchObject({ title: 'Lot documentation', description: 'The maker issues lot documents: invoice, packing list, TDS and COA where applicable.' });
    expect(step(24)).toMatchObject({ title: 'Lot approval', description: 'Approved lots enter stock; anything else stays in quarantine or is returned.' });
    expect(step(25).description).toBe("We assign a COCO36 lot code linked to the maker's lot number, checks and documents.");
    expect(step(26).description).toBe('We store stock in dry or cool conditions suited to each ingredient.');
    expect(step(32).description).toBe('Tell us within the reporting window if anything arrives damaged, wrong, missing or expired.');
    expect(step(36).description).toBe('We share what we learn with our growers and makers to improve the next harvest.');
    // The old phase descriptions were not approved: a phase has none now.
    for (const phase of PHASES) expect(phase, phase.id).not.toHaveProperty('description');
  });

  it('/36-steps renders every step without an empty paragraph', () => {
    const page = html(createElement(ThirtySixSteps));
    expect(page).toContain('Lot approval');
    expect(page).not.toMatch(/<p[^>]*><\/p>/);
  });

  it('/impact shows three commitments and two principles', () => {
    const page = html(createElement(Impact));
    expect(page).toContain('Three commitments.');
    expect(page.match(/<article/g)).toHaveLength(3);
    for (const title of ['Regenerative farming', 'Direct partnerships', 'Traceability']) expect(page).toContain(title);
    expect(page).not.toContain('Community investment');
    expect(page).toContain('We record every lot we receive.');
    expect(page).toContain('Measured, not estimated');
    expect(page).not.toContain('>03<');
    expect(page).toContain('Read about our 36 steps');
  });
  it('final wording (Rohan, 18 Dec): seal, supplier papers, phase IV, impact note', () => {
    const seal = renderToStaticMarkup(createElement(Coco36Seal));
    expect(seal).toContain('aria-label="COCO36 — 36 steps, from crop to craft"');
    expect(seal).toContain('>36 STEPS<');
    expect(seal).toContain('>FROM CROP TO CRAFT<');
    expect(seal.match(/CROP TO CRAFT/g)).toHaveLength(1);

    const trade = src('pages/Trade.tsx');
    expect(trade).toContain("title: 'Supplier papers'");
    expect(trade).toContain("['Bulk pricing', 'Supplier papers', 'Wholesale account', 'Trial pack', 'Other']");
    expect(trade).toContain('Bulk pricing, supplier papers and consistent lots');
    const server = readFileSync(path.resolve(__dirname, '../../server/snapshot.ts'), 'utf8');
    expect(server).toContain('Bulk pricing, supplier papers and consistent lots');
    expect(src('seo/meta.ts')).toContain('Bulk pricing, supplier papers and consistent lots');
    expect(src('pages/ProductDetail.tsx')).toContain('Request supplier papers');
    for (const [name, text] of [['Trade.tsx', trade], ['snapshot.ts', server], ['meta.ts', src('seo/meta.ts')], ['ProductDetail.tsx', src('pages/ProductDetail.tsx')]]) {
      expect(text, name).not.toMatch(/full documentation|spec sheet|\bCoA\b/i);
    }

    // SF-36STEPS: phase IV keeps its id (deep links) under its approved title.
    expect(PHASES.find((p) => p.id === 'craft')!.title).toBe('Import & Receiving');
    expect(src('data/thirtySixSteps.ts')).not.toContain('published specification');

    const impact = html(createElement(Impact));
    expect(impact).toContain('We share numbers only once they are measured.');
    expect(impact).not.toContain('as the harvests come in');
    expect(impact).not.toContain('report the measured results');
  });
});
