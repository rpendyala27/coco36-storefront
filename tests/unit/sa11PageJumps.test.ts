import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TrustBand } from '../../src/components/TrustBand';

/**
 * SA-11: pages stop jumping while they load. What a browser lays out is
 * measured in the browser check; these cover what the markup must hold.
 */

const read = (rel: string) => readFileSync(path.resolve(__dirname, '../..', rel), 'utf8');
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const items = (html: string) => html.match(/<li\b/g)?.length ?? 0;
/** The list's own classes. */
const band = (html: string) => html.match(/<ul class="([^"]*)"/)?.[1] ?? '';

describe('trust band while the store settings are not in', () => {
  // No `lines`: the band reads the settings itself, and none have answered here.
  const waiting = renderToStaticMarkup(createElement(TrustBand, { marks: [] }));
  const full = renderToStaticMarkup(createElement(TrustBand, {
    marks: [],
    lines: ['Ships in 1 business day', 'Free shipping over ₹1,200', 'Report issues within 7 days', 'Secure checkout with Razorpay'],
  }));

  it('shows the one line that needs no setting, and no number', () => {
    expect(text(waiting)).toBe('Secure checkout with Razorpay');
    expect(waiting).not.toMatch(/\d(?![^<]*>)/);
  });

  it('holds the room without filler: no hidden items, nothing a screen reader would meet', () => {
    expect(items(waiting)).toBe(1);
    expect(waiting).not.toContain('aria-hidden');
    expect(waiting).not.toContain('invisible');
    expect(waiting).not.toContain('sr-only');
  });

  it('keeps the height of four lines from the start: the list has the same floor with one line as with four', () => {
    const floor = (html: string) => band(html).split(' ').filter((c) => /(^|:)min-h-/.test(c)).sort().join(' ');
    expect(floor(waiting)).not.toBe('');
    // A phone stacks the four lines; from 640px they sit two to a row.
    expect(floor(waiting)).toMatch(/(^| )min-h-\S+/);
    expect(floor(waiting)).toMatch(/(^| )sm:min-h-\S+/);
    expect(floor(waiting)).toBe(floor(full));
  });

  it('each line takes a known share of the row, so how many rows there are does not depend on the words', () => {
    const lineItems = full.match(/<li class="[^"]*"><span/g) ?? [];
    expect(lineItems).toHaveLength(4);
    for (const li of lineItems) {
      expect(li).toContain('basis-full');
      expect(li).toMatch(/sm:basis-\[/);
    }
  });
});

describe('what is a full screen high while it loads', () => {
  it('the account and checkout wait, and the lot page', () => {
    const pending = read('src/context/AuthContext.tsx').match(/export function AuthPending[\s\S]*?\n}/)?.[0] ?? '';
    expect(pending).toContain('min-h-svh');
    expect(read('src/pages/LotPassport.tsx')).toMatch(/if \(state\.loading\) return <div className="min-h-svh /);
    for (const file of ['src/App.tsx', 'src/context/AuthContext.tsx', 'src/pages/LotPassport.tsx']) {
      expect(read(file), file).not.toContain('min-h-[60vh]');
    }
  });
});

describe('first paint looks like the site', () => {
  const html = read('index.html');
  const css = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
  const rule = (selector: string) => css.match(new RegExp(`(?:^|[}\\s])${selector.replace(/[.#>[\]]/g, '\\$&')}\\{([^}]*)\\}`))?.[1] ?? '';

  it('the browser bar is the site\'s forest green', () => {
    expect(html).toContain('<meta name="theme-color" content="#27401b" />');
    expect(read('src/index.css')).toContain('--color-brand-forest:      #27401b;');
  });

  it('no cream: the boot cover, the server\'s text and the settings-missing page are white', () => {
    expect(html).not.toMatch(/#f3f1e8/i);
    expect(read('src/main.tsx')).not.toMatch(/#f3f1e8/i);
    expect(rule('#app-boot')).toContain('background:#fff');
    expect(rule('.ssr')).toContain('background:#fff');
  });

  it('the server\'s text is set in the site\'s own fonts, at the pages\' width, below the place of the header', () => {
    expect(rule('.ssr')).toContain('font-family:"ssr-text",system-ui,sans-serif;');
    expect(css).toMatch(/\.ssr h1,\.ssr h2,\.ssr h3\{[^}]*font-family:"ssr-display",system-ui,sans-serif;/);
    // The two faces are the two preloaded files, and never swap in under the reader.
    const faces = [...css.matchAll(/@font-face\{font-family:"(ssr-[a-z]+)";src:url\(([^)]+)\) format\("woff2"\);[^}]*font-display:optional\}/g)].map((m) => [m[1], m[2]]);
    const preloaded = [...html.matchAll(/<link rel="preload" href="([^"]+)" as="font"/g)].map((m) => m[1]);
    expect(faces).toEqual([['ssr-text', preloaded[1]], ['ssr-display', preloaded[0]]]);
    expect(css).not.toContain('font-display:swap');
    // max-w-7xl, and the header's 5rem kept above the text.
    expect(rule('.ssr')).toContain('max-width:80rem');
    expect(rule('.ssr>header')).toContain('min-height:5rem');
    // Both fonts are already preloaded; this PR adds no preload.
    expect(html.match(/rel="preload"/g)).toHaveLength(2);
  });

  it('with JavaScript off nothing covers the server\'s text', () => {
    expect(html).toContain('<noscript><style>#app-boot{display:none}</style></noscript>');
    expect(html).toContain('#root:has(.ssr) #app-boot{display:none}');
    // The kept copy's header and footer step aside only once the app has marked it.
    expect(css).toContain('.ssr[data-kept]>header,.ssr[data-kept]>footer{visibility:hidden}');
  });
});

describe('the server\'s text stays until the first page is ready', () => {
  /** A stand-in for the node the server put in #root: the suite has no DOM. */
  const node = () => ({ removed: 0, remove() { this.removed += 1; } });
  const root = (ssr: unknown) => ({ querySelector: (selector: string) => (selector === ':scope > .ssr' ? ssr : null) });

  it('keeps the node itself, hands it out until a page has been shown, then never again', async () => {
    const { keepServerText, keptServerText, dropServerText } = await import('../../src/lib/serverText');
    const ssr = node();
    keepServerText(root(ssr) as unknown as ParentNode);
    expect(keptServerText()).toBe(ssr);
    expect(keptServerText()).toBe(ssr);
    dropServerText();
    expect(keptServerText()).toBeNull();
    expect(ssr.removed).toBe(1);
    dropServerText();
    expect(ssr.removed).toBe(1);
  });

  it('a page with no server text (local dev, the bare template) keeps nothing', async () => {
    const { keepServerText, keptServerText } = await import('../../src/lib/serverText');
    keepServerText(root(null) as unknown as ParentNode);
    expect(keptServerText()).toBeNull();
  });

  it('the app shows it in place of the loading mark, only while the first page file loads', () => {
    const app = read('src/App.tsx');
    const fallback = app.match(/const RouteFallback = [\s\S]*?\n};/)?.[0] ?? '';
    expect(fallback).toContain('keptServerText()');
    expect(fallback).toContain('data-loading');
    // Dropped by an effect inside the route's Suspense: it runs once a page has committed.
    expect(app).toMatch(/function ChunkReloadSettled\(\) \{\s*useEffect\(\(\) => \{[^}]*dropServerText\(\);/);
    // Its header and footer are not met twice, and its main is no second main landmark.
    expect(app).toContain("':scope > header, :scope > footer')) copy.inert = true;");
    expect(app).toContain("node.querySelector(':scope > main')?.setAttribute('role', 'none');");
    // The node is moved, never written back as HTML.
    expect(app).not.toContain('dangerouslySetInnerHTML');
    expect(app).not.toContain('innerHTML');
    expect(read('src/lib/serverText.ts')).not.toContain('innerHTML');
  });

  it('the start order in main.tsx is unchanged, and the node is remembered before React takes #root', () => {
    const main = read('src/main.tsx');
    const order = ['takeSentryTestToken()', 'initSentry()', 'installChunkRecovery(', 'initAnalytics(readConsent())', 'keepServerText(', 'createRoot('].map((call) => main.indexOf(`${call}`));
    expect(order.every((at) => at > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});

describe('server text of the narrow pages', () => {
  it('is marked inside its main so the first paint has the column the page has', async () => {
    const { guideSnapshot, staticSnapshot, shopSnapshot, recipesHubSnapshot } = await import('../../server/snapshot');
    const { GUIDES } = await import('../../src/content/guides');
    const { buildTree } = await import('../../src/lib/categoryTree');
    const { DEFAULT_POLICY } = await import('../../src/seo/site');
    const ctx = { products: [], tree: buildTree([]), policy: DEFAULT_POLICY };
    for (const narrow of [guideSnapshot(ctx, GUIDES[0], []), staticSnapshot(ctx, '/faq', null), staticSnapshot(ctx, '/cart', null), recipesHubSnapshot(ctx)]) {
      expect(narrow).toContain('<div class="ssr">');
      expect(narrow).toContain('<main><div data-narrow>');
    }
    for (const wide of [shopSnapshot(ctx), staticSnapshot(ctx, '/trade', null), staticSnapshot(ctx, '/checkout', null)]) {
      expect(wide).toContain('<main>');
      expect(wide).not.toContain('data-narrow');
    }
  });
});

describe('signed out on /checkout and /account', () => {
  // The move to /auth waits for that page's file. Until then the page must hold a
  // full screen: with nothing in <main> the footer came up to the top and went back.
  it.each(['src/pages/Checkout.tsx', 'src/pages/Account.tsx'])('%s keeps the waiting screen until the sign-in page is there', (file) => {
    const page = read(file);
    expect(page).toMatch(/if \(authLoading\) return <AuthPending \/>;\n(?:\s*\/\/[^\n]*\n)*\s*if \(!user\) return <AuthPending \/>;/);
  });
});

describe('the product page while its product is read', () => {
  it('says "Loading…" to a screen reader, and its grey shapes say nothing', () => {
    const waiting = read('src/pages/ProductDetail.tsx').match(/if \(!resolution\) \{[\s\S]*?\n  \}/)?.[0] ?? '';
    expect(waiting).toContain('<p role="status" className="sr-only">Loading…</p>');
    // The two blocks of grey shapes are hidden; the wrapper, which holds the line, is not.
    expect(waiting.match(/<div aria-hidden="true"/g)).toHaveLength(2);
    expect(waiting).toContain('<div className="bg-brand-paper pt-20 min-h-screen">');
    // The line comes after the shapes. Before them, the page's first blocks would no longer take over
    // the shapes' nodes in place, and the browser counts that as a jump (0.071 measured at 375 wide).
    expect(waiting.indexOf('role="status"')).toBeGreaterThan(waiting.lastIndexOf('skeleton'));
    const [beforeShapes] = waiting.split('<div aria-hidden="true"');
    expect(beforeShapes).not.toMatch(/className=[^>]*(skeleton|\$\{line\})/);
  });
});
