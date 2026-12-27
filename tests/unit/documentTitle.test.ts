import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SA-10 · the tab title of an invoice or credit note, which the browser also
 * uses as the saved PDF's name.
 *
 * The suite has no DOM: `document` is a stand-in, and an effect runs when its
 * dependencies change, as React runs it.
 */

const fx = vi.hoisted(() => ({ deps: null as unknown[] | null, cfg: {} as object }));

vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  return {
    ...real,
    useEffect: (fn: () => void, deps: unknown[]) => {
      const same = fx.deps !== null && deps.length === fx.deps.length && deps.every((d, i) => Object.is(d, fx.deps![i]));
      fx.deps = deps;
      if (!same) fn();
    },
  };
});
vi.mock('../../src/lib/storeConfig', () => ({ useStoreConfig: () => fx.cfg }));

const { DocumentTabTitle, documentTitle } = await import('../../src/lib/documentTitle');

const FIXED = 'Your Order | COCO36';

beforeEach(() => {
  fx.deps = null;
  fx.cfg = {};
  vi.stubGlobal('document', { title: FIXED });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('documentTitle', () => {
  it('names the document and its number', () => {
    expect(documentTitle('Invoice', 'TEST-W2627-00003')).toBe('Invoice TEST-W2627-00003 | COCO36');
    expect(documentTitle('Credit note', 'TEST-CNW2627-00001')).toBe('Credit note TEST-CNW2627-00001 | COCO36');
  });
});

describe('DocumentTabTitle', () => {
  it('sets the tab title and draws nothing', () => {
    expect(DocumentTabTitle({ title: 'Invoice TEST-W2627-00003 | COCO36' })).toBeNull();
    expect(document.title).toBe('Invoice TEST-W2627-00003 | COCO36');
  });

  it('sets it again after App.tsx writes the fixed title for late store settings', () => {
    const title = 'Invoice TEST-W2627-00003 | COCO36';
    DocumentTabTitle({ title });

    // The settings answer: App.tsx applies the fixed account title, then this page renders with them.
    document.title = FIXED;
    fx.cfg = {};
    DocumentTabTitle({ title });

    expect(document.title).toBe(title);
  });
});
