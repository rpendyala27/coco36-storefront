import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BAKING_NOTES, COUVERTURE_BUYING_GUIDE_PUBLISH_DATE, formatPublishDate, type BakingNote } from '../../src/content/bakingNotes';
import { bakingNoteMeta } from '../../src/seo/bakingNoteMeta';
import { bakingNoteSnapshot } from '../../server/snapshot';
import { WHOLESALE_GUIDE_PATH, WHOLESALE_MINIMUMS, WHOLESALE_PAYMENT, wholesaleDispatchSentence } from '../../src/content/wholesaleGuide';
import { bulkGuideHref } from '../../src/content/bulkGuideLink';
import { PRODUCT_PAGE_SLUGS, productPage } from '../../src/content/productPages';
import { CATEGORY_PAGE_SLUGS, categoryPage } from '../../src/content/categoryPages';
import { filterIndexNowUrls } from '../../server/indexnow';
import { DESCRIPTION_MAX, TITLE_MAX, stripMarkdown } from '../../src/seo/text';
import { render, setTemplate } from '../../server/render';
import { resetCatalogCache } from '../../server/catalog';
import { sitemapEntries } from '../../server/sitemap';
import { buildTree } from '../../src/lib/categoryTree';
import { DEFAULT_POLICY } from '../../src/seo/site';
import { ownContent } from './ownContent';

/**
 * Ingredient Notes (/guides). The family library at /ingredients is a
 * different route and must stay 200.
 */

const RETARGETED = [
  '/shop/indian-dark-couverture',
  '/shop/category/couverture',
  '/shop/dutch-process-cocoa-powder',
  '/shop/pistachio-paste',
];

/**
 * Linked from the Christmas guide on purpose.
 * Dark muscovado has a product page, but this suite's catalogue is empty, so
 * /shop/<slug> is not 200 here. Do not rewrite that link to /shop.
 * The three recipe URLs are published on this branch and are checked with the
 * other internal links.
 */
const LINKED_AHEAD = new Set([
  '/shop/dark-muscovado-cane-sugar',
]);

const decode = (s: string) => s
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&amp;/g, '&');

const titleOf = (html: string) => decode((html.match(/<title>([^<]*)<\/title>/) || [])[1] ?? '');
const canonicalOf = (html: string) => html.match(/<link rel="canonical" href="([^"]+)"/)?.[1] ?? null;
const visible = (html: string) => decode(
  ownContent(html).replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '),
);
const jsonLd = (html: string) => [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
  .map((m) => JSON.parse(m[1]) as { '@type'?: string });

beforeAll(() => {
  setTemplate(readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8'));
});

beforeEach(() => {
  resetCatalogCache();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('ingredient notes', () => {
  it('each route is 200 with one h1, the draft title, and a self canonical', async () => {
    for (const note of BAKING_NOTES) {
      const r = await render(note.path, '', 'coco36.com');
      expect(r.status, note.path).toBe(200);
      expect(titleOf(r.body), note.path).toBe(note.title);
      expect(canonicalOf(r.body), note.path).toBe(`https://coco36.com${note.path}`);
      expect(r.body.match(/<h1[\s>]/g)?.length, note.path).toBe(1);
      expect(r.body, note.path).toContain(`<h1>${note.h1}</h1>`);
      const desc = r.body.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '';
      expect(decode(desc), note.path).toBe(note.description);
    }
  });

  it('JSON-LD parses, and FAQ answers match the visible text', async () => {
    for (const note of BAKING_NOTES) {
      const r = await render(note.path, '', 'coco36.com');
      const blocks = jsonLd(r.body);
      expect(blocks.length, note.path).toBeGreaterThan(0);
      const types = blocks.map((b) => b['@type']);
      expect(types, note.path).toContain('Article');
      expect(types, note.path).toContain('BreadcrumbList');
      const article = blocks.find((b) => b['@type'] === 'Article') as { headline?: string; description?: string };
      expect(article.headline, note.path).toBe(note.h1);
      expect(article.description, note.path).toBe(note.schemaDescription);
      if (note.faqs.length) {
        expect(types, note.path).toContain('FAQPage');
        const faq = blocks.find((b) => b['@type'] === 'FAQPage') as {
          mainEntity: { name: string; acceptedAnswer: { text: string } }[];
        };
        const text = visible(r.body);
        expect(faq.mainEntity.map((q) => q.name)).toEqual(note.faqs.map((f) => f.q));
        expect(faq.mainEntity.map((q) => q.acceptedAnswer.text)).toEqual(note.faqs.map((f) => stripMarkdown(f.a)));
        for (const f of note.faqs) {
          expect(text, f.q).toContain(f.q);
          expect(text, f.q).toContain(stripMarkdown(f.a));
        }
      } else {
        expect(types, note.path).not.toContain('FAQPage');
      }
    }
  });

  it('the pistachio recipe JSON-LD parses and does not restate removed trial lines', async () => {
    const r = await render('/guides/pistachio-paste-dubai-chocolate-at-home', '', 'coco36.com');
    const recipe = jsonLd(r.body).find((b) => b['@type'] === 'Recipe') as {
      recipeIngredient?: string[];
      description?: string;
      recipeInstructions?: { text?: string }[];
    };
    expect(recipe).toBeTruthy();
    const blob = JSON.stringify(recipe);
    expect(blob).not.toContain('[CONFIRM');
    expect(blob).not.toContain('trial-confirmed');
    expect(blob).not.toContain('Confirm weights');
    expect(blob).not.toContain('Confirm timings');
    expect(recipe.recipeIngredient?.join(' ')).not.toMatch(/cooking fat/i);
    expect(recipe.description).toContain('unsweetened pistachio-paste');
    expect(recipe.description).not.toMatch(/100%/);
    expect(recipe).not.toHaveProperty('image');
    expect(JSON.stringify(recipe)).not.toMatch(/og\.png|coco36-floral|hero-posters/);
    expect(r.body).not.toContain('<img');
  });

  it('emits baking-note Recipe image only for accepted coco36.com photo URLs', () => {
    const note = BAKING_NOTES.find((item) => item.path === '/guides/pistachio-paste-dubai-chocolate-at-home') as BakingNote;
    const photos = [
      'https://coco36.com/images/kataifi-bar-1x1.jpg',
      'https://coco36.com/images/kataifi-bar-4x3.jpg',
      'https://coco36.com/images/kataifi-bar-16x9.jpg',
    ];
    const withImages = (image?: string[]): BakingNote => ({
      ...note,
      recipe: { ...note.recipe!, image },
    });
    const ld = (image?: string[]) => bakingNoteMeta(withImages(image)).jsonLd
      .find((block) => block.id === 'recipe')!.data as Record<string, unknown>;

    expect(ld(undefined)).not.toHaveProperty('image');
    expect(ld([])).not.toHaveProperty('image');
    expect(ld([
      '/og.png',
      'https://images.unsplash.com/photo-1',
      'http://coco36.com/images/kataifi.jpg',
      'https://www.coco36.com/images/kataifi.jpg',
      'https://coco36.com',
      'not a url',
    ])).not.toHaveProperty('image');
    expect(ld(['/og.png', ...photos, 'https://images.unsplash.com/photo-1']).image).toEqual(photos);
    expect(ld(photos).image).toEqual(photos);

    const ctx = { products: [], tree: buildTree([]), policy: DEFAULT_POLICY };
    expect(bakingNoteSnapshot(ctx, note)).not.toContain('<img');
    const html = bakingNoteSnapshot(ctx, withImages(photos));
    expect(html).toContain(`<img src="${photos[0]}" alt="${note.recipe!.name}" width="1200" height="900" sizes="(min-width: 768px) 720px, 100vw" decoding="async" />`);
    expect(html).not.toContain(photos[1]);
    expect(html).not.toContain('og.png');
    expect(html).not.toContain('hero-posters');
  });

  it('rewrites only the sugars guide title and description', async () => {
    const title = 'Dark Muscovado Sugar and Jaggery, Explained | COCO36';
    const description = 'How dark muscovado sugar, muscovado and jaggery (Indian raw sugar) are made, how they taste, and how to bake with them. A guide to unrefined cane sugars.';
    expect(title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    const r = await render('/ingredients/sugars-jaggery', '', 'coco36.com');
    expect(r.status).toBe(200);
    expect(titleOf(r.body)).toBe(title);
    expect(titleOf(r.body).includes('| COCO36 | COCO36')).toBe(false);
    const desc = decode(r.body.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '');
    expect(desc).toBe(description);
    expect(r.body).toContain('<h1>Jaggery, muscovado and unrefined sugars</h1>');
    expect(visible(r.body)).toContain('White sugar is all sweetness and no character.');
  });

  it('published HTML has no [CONFIRM], Shiprocket, Visakhapatnam, or Vizag', async () => {
    for (const note of BAKING_NOTES) {
      const r = await render(note.path, '', 'coco36.com');
      expect(r.body, note.path).not.toContain('[CONFIRM');
      expect(r.body, note.path).not.toMatch(/Shiprocket/i);
      expect(ownContent(r.body), note.path).not.toMatch(/Visakhapatnam/);
      expect(r.body, note.path).not.toMatch(/Vizag/);
    }
  });

  it('published HTML has no FSSAI licence, repack, hero SKU, or India-stock claims', async () => {
    for (const note of BAKING_NOTES) {
      const r = await render(note.path, '', 'coco36.com');
      expect(r.body, note.path).not.toContain('FSSAI repack');
      expect(r.body, note.path).not.toMatch(/FSSAI licen[cs]e/i);
      expect(r.body, note.path).not.toContain('hero SKU');
      expect(r.body, note.path).not.toContain('India-stock');
      expect(r.body, note.path).not.toMatch(/\bours is better\b/i);
    }
  });

  it('guide titles and descriptions stay inside the site limits', () => {
    for (const note of BAKING_NOTES) {
      expect(note.title.length, note.title).toBeLessThanOrEqual(TITLE_MAX);
      expect(note.description.length, note.path).toBeLessThanOrEqual(DESCRIPTION_MAX);
    }
  });

  it('the sitemap lists every note and still lists the ingredient library', () => {
    const paths = sitemapEntries({ products: [], tree: buildTree([]), policy: DEFAULT_POLICY }).map((e) => e.path);
    for (const note of BAKING_NOTES) expect(paths, note.path).toContain(note.path);
    expect(paths).toContain('/ingredients');
    expect(paths).toContain('/ingredients/vanilla');
    expect(paths).toContain('/ingredients/cocoa-chocolate');
    for (const missing of RETARGETED) expect(paths, missing).not.toContain(missing);
  });

  it('keeps /ingredients, links the library from /guides, and sends unpublished product paths to /shop', async () => {
    const library = await render('/ingredients', '', 'coco36.com');
    expect(library.status).toBe(200);
    expect(library.body).toContain('<h1>Know your ingredients</h1>');
    expect(canonicalOf(library.body)).toBe('https://coco36.com/ingredients');

    const hub = await render('/guides', '', 'coco36.com');
    for (const slug of ['vanilla', 'cocoa-chocolate', 'sugars-jaggery', 'flours', 'spices-salt']) {
      expect(hub.body, slug).toContain(`href="/ingredients/${slug}"`);
      expect((await render(`/ingredients/${slug}`, '', 'coco36.com')).status, slug).toBe(200);
    }

    const hrefs = new Set<string>();
    for (const note of BAKING_NOTES) {
      const r = await render(note.path, '', 'coco36.com');
      expect(r.body, note.path).toContain('href="/guides"');
      const ssr = r.body.split('<div class="ssr">')[1] ?? '';
      for (const href of ssr.matchAll(/href="(\/[^"]*)"/g)) hrefs.add(href[1]);
    }
    for (const missing of RETARGETED) expect(hrefs, missing).not.toContain(missing);
    expect(hrefs).toContain('/shop');
    for (const href of hrefs) {
      if (LINKED_AHEAD.has(href)) continue;
      const status = (await render(href.split('#')[0], '', 'coco36.com')).status;
      expect(status, href).toBe(200);
    }
    for (const href of LINKED_AHEAD) expect(hrefs, href).toContain(href);
  });

  it('keeps the pistachio URL and publishes the repositioned title, meta and article', async () => {
    const path = '/guides/pistachio-paste-dubai-chocolate-at-home';
    const r = await render(path, '', 'coco36.com');
    expect(r.status).toBe(200);
    expect(canonicalOf(r.body)).toBe(`https://coco36.com${path}`);
    expect(titleOf(r.body)).toBe('Pistachio Paste for Baking, Gelato & Mithai | COCO36');
    const desc = decode(r.body.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '');
    expect(desc).toBe('Pistachio paste vs cream for Indian bakers: unsweetened paste for gelato, frangipane, entremets and mithai — and how to read the label.');
    expect(decode(r.body.match(/property="og:title" content="([^"]*)"/)?.[1] ?? '')).toBe('Pistachio Paste for Baking, Gelato & Mithai | COCO36');
    expect(decode(r.body.match(/property="og:description" content="([^"]*)"/)?.[1] ?? '')).toBe(desc);
    const article = jsonLd(r.body).find((b) => b['@type'] === 'Article') as {
      headline?: string; description?: string; mainEntityOfPage?: string;
    };
    expect(article.headline).toBe('Pistachio paste for baking, gelato, viennoiserie and mithai');
    expect(article.description).toBe('Pistachio paste vs cream for Indian bakers: unsweetened paste for gelato, frangipane, entremets and mithai, and how to read the label.');
    expect(article.mainEntityOfPage).toBe(`https://coco36.com${path}`);
    for (const url of [
      'https://www.tastetomorrow.com/inspiration/after-72-percent-growth-the-past-year-where-does-pistachio-go-now',
      'https://www.agri-pulse.com/articles/24950-dubai-chocolate-craze-helps-pistachios-defy-tree-nut-downturn',
      'https://www.callebaut.com/en/products/callebaut/nuts-pure-pistachio-paste/NPO-PI1-2B-18A',
      'https://shop.pisti.it/en/products/pistachio-spreadable-cream-in-premium-pack',
      'https://www.callebaut.com/en/recipes/dubai-bar/4898',
      'https://www.callebaut.com/en/recipes/yesims-dubai-chocolate-bar/4942',
    ]) expect(r.body, url).toContain(url);
  });

  it('puts the answer-first sentence first and keeps the previous opening sentence second', async () => {
    const cases = [
      {
        path: '/guides',
        first: 'These guides help Indian bakers choose couverture versus compound chocolate, natural (non-alkalised) versus Dutch-process cocoa',
        second: 'Short, practical notes from COCO36 for bakers and pastry cooks across India',
      },
      {
        path: '/guides/couverture-vs-compound',
        first: 'Couverture is cocoa-butter-rich chocolate; compound uses a different principal fat',
        second: 'Walk into any bakery supplier in India',
      },
      {
        path: '/guides/natural-vs-dutch-cocoa',
        first: 'Natural (non-alkalised) cocoa is more acidic; Dutch-process (alkalised) cocoa has reduced acidity',
        second: 'Cocoa powder looks simple: a brown pouch next to the maida.',
        later: 'Dark colour doesn’t tell you everything.',
      },
      {
        path: '/guides/pistachio-paste-dubai-chocolate-at-home',
        first: 'Pistachio paste should be unsweetened ground pistachios',
        second: 'This guide is for home bakers, pastry cooks, gelato makers and mithai kitchens',
        later: 'Pistachio paste is coming soon to the COCO36 shop, and it will not be sold as cream.',
      },
    ];
    for (const c of cases) {
      const text = visible((await render(c.path, '', 'coco36.com')).body);
      const iFirst = text.indexOf(c.first);
      const iSecond = text.indexOf(c.second);
      expect(iFirst, c.path).toBeGreaterThan(-1);
      expect(iSecond, c.path).toBeGreaterThan(iFirst);
      if (c.later) expect(text.indexOf(c.later), c.path).toBeGreaterThan(iSecond);
    }
    const hub = visible((await render('/guides', '', 'coco36.com')).body);
    expect(hub).toContain('Pistachio paste for baking, gelato, viennoiserie and mithai');
    expect(hub).toContain('Unsweetened paste versus sweetened cream — for gelato, frangipane, entremets and mithai, with a Dubai-style bar as one method.');
    expect(hub).toContain('The writing stays crop-to-craft.');
  });

  it('publishes the couverture buying guide, its sitemap entry, and the placeholder date', async () => {
    const path = '/guides/best-couverture-chocolate-india';
    const note = BAKING_NOTES.find((n) => n.path === path);
    expect(note?.published).toBe(COUVERTURE_BUYING_GUIDE_PUBLISH_DATE);
    const r = await render(path, '', 'coco36.com');
    expect(r.status).toBe(200);
    expect(titleOf(r.body)).toBe('Best Couverture Chocolate in India | COCO36');
    expect(canonicalOf(r.body)).toBe(`https://coco36.com${path}`);
    expect(r.body.match(/<h1[\s>]/g)?.length).toBe(1);
    expect(decode(r.body.match(/property="og:title" content="([^"]*)"/)?.[1] ?? '')).toBe(note!.title);
    expect(decode(r.body.match(/property="og:description" content="([^"]*)"/)?.[1] ?? '')).toBe(note!.description);
    expect(r.body).toContain('property="og:type" content="article"');
    const blocks = jsonLd(r.body);
    const types = blocks.map((b) => b['@type']);
    expect(types).toContain('Article');
    expect(types).toContain('FAQPage');
    expect(types).toContain('BreadcrumbList');
    expect(types).not.toContain('Review');
    expect(types).not.toContain('AggregateRating');
    const article = blocks.find((b) => b['@type'] === 'Article') as {
      headline?: string; description?: string; datePublished?: string; mainEntityOfPage?: string;
    };
    expect(article.headline).toBe(note!.h1);
    expect(article.description).toBe(note!.description);
    expect(article.datePublished).toBe(COUVERTURE_BUYING_GUIDE_PUBLISH_DATE);
    expect(article.mainEntityOfPage).toBe(`https://coco36.com${path}`);
    const text = visible(r.body);
    expect(text).toContain(`Published ${formatPublishDate(COUVERTURE_BUYING_GUIDE_PUBLISH_DATE)}`);
    expect(r.body).toContain(`datetime="${COUVERTURE_BUYING_GUIDE_PUBLISH_DATE}"`);
    expect(r.body).toContain('href="/guides/couverture-vs-compound"');
    expect(text).toContain('coming soon to the COCO36 shop');
    expect(text).toContain('FSSAI couverture standard');
    expect(text).toContain('not claiming that our forthcoming chocolate is better');
    expect(text).not.toMatch(/₹/);
    expect(text).not.toMatch(/Visakhapatnam|Vizag/);
    const urls = new Set<string>();
    const walk = (value: unknown) => {
      if (typeof value === 'string') {
        for (const m of value.matchAll(/https?:\/\/[^)\s]+/g)) urls.add(m[0]);
      } else if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === 'object') Object.values(value).forEach(walk);
    };
    walk(note);
    expect(urls.size).toBeGreaterThanOrEqual(22);
    expect(urls.has('https://www.fssai.gov.in/upload/uploadfiles/files/Gazette_Notification_Chocolate_Standards_01_06_2017.pdf')).toBe(true);
    expect(urls.has('https://www.amul.com/index.php?q=products%2Famul-dark-compound-dco-18-info.php')).toBe(true);
    for (const url of urls) expect(r.body, url).toContain(url);

    const paths = sitemapEntries({ products: [], tree: buildTree([]), policy: DEFAULT_POLICY }).map((e) => e.path);
    expect(paths).toContain(path);
    expect(paths.filter((p) => p === path)).toHaveLength(1);
    expect(paths).not.toContain('/cart');
    expect(paths).toContain('/recipes');
    expect(paths).not.toContain('/shop/bean-to-bar-kit');
  });

  it('publishes the Christmas baking guide with the draft title, FAQ, and links', async () => {
    const path = '/guides/christmas-chocolate-baking';
    const note = BAKING_NOTES.find((n) => n.path === path);
    expect(note).toBeTruthy();
    expect(note!.published).toBeUndefined();
    const r = await render(path, '', 'coco36.com');
    expect(r.status).toBe(200);
    expect(titleOf(r.body)).toBe('Christmas Chocolate Baking in India | COCO36');
    expect(canonicalOf(r.body)).toBe(`https://coco36.com${path}`);
    expect(r.body.match(/<h1[\s>]/g)?.length).toBe(1);
    expect(r.body).toContain(`<h1>${note!.h1}</h1>`);
    const desc = decode(r.body.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '');
    expect(desc).toBe(note!.description);
    expect(decode(r.body.match(/property="og:title" content="([^"]*)"/)?.[1] ?? '')).toBe(note!.title);
    expect(decode(r.body.match(/property="og:description" content="([^"]*)"/)?.[1] ?? '')).toBe(note!.description);
    expect(r.body).toContain('property="og:type" content="article"');
    const blocks = jsonLd(r.body);
    const types = blocks.map((b) => b['@type']);
    expect(types).toContain('Article');
    expect(types).toContain('FAQPage');
    expect(types).toContain('BreadcrumbList');
    const article = blocks.find((b) => b['@type'] === 'Article') as {
      headline?: string; description?: string; datePublished?: string; mainEntityOfPage?: string;
    };
    expect(article.headline).toBe(note!.h1);
    expect(article.description).toBe(note!.description);
    expect(article.datePublished).toBeUndefined();
    expect(article.mainEntityOfPage).toBe(`https://coco36.com${path}`);
    const faq = blocks.find((b) => b['@type'] === 'FAQPage') as {
      mainEntity: { name: string; acceptedAnswer: { text: string } }[];
    };
    expect(faq.mainEntity.map((q) => q.name)).toEqual(note!.faqs.map((f) => f.q));
    expect(faq.mainEntity.map((q) => q.acceptedAnswer.text)).toEqual(note!.faqs.map((f) => stripMarkdown(f.a)));
    const text = visible(r.body);
    const faqAt = text.indexOf('Frequently asked questions');
    const sourcesAt = text.indexOf('Sources Checked on 10 November 2026.');
    expect(faqAt).toBeGreaterThan(-1);
    expect(sourcesAt).toBeGreaterThan(faqAt);
    expect(text.indexOf('For Christmas baking in India, use')).toBeGreaterThan(-1);
    expect(text.indexOf('For Christmas baking in India, use')).toBeLessThan(faqAt);
    for (const href of [
      '/guides/couverture-vs-compound',
      '/guides/natural-vs-dutch-cocoa',
      '/guides/best-couverture-chocolate-india',
      '/ingredients/cocoa-chocolate',
      '/ingredients/sugars-jaggery',
      '/ingredients/vanilla',
      '/ingredients/spices-salt',
      '/ingredients',
      '/shop/dark-muscovado-cane-sugar',
      '/recipes/fudgy-dutch-cocoa-brownies',
      '/recipes/dark-couverture-ganache',
      '/recipes/pistachio-frangipane',
    ]) expect(r.body, href).toContain(`href="${href}"`);
    expect(text).toContain('coming soon to the COCO36 shop');
    expect(text).toContain('COCO36 will stock Dutch-process cocoa only, not natural (non-alkalised) cocoa.');
    expect(text).not.toMatch(/₹/);
    expect(text).not.toMatch(/Visakhapatnam|Vizag/);
    expect(text).not.toMatch(/FSSAI licen[cs]e/i);
    expect(text).not.toContain('FSSAI repack');
    for (const url of [
      'https://www.thehindu.com/food/features/tis-the-time-for-bells-baubles-and-plum-cakes/article69012677.ece',
      'https://www.winni.in/celebrate-relations/whiff-and-demand-of-plum-cakes-sees-an-increase-yoy/',
      'https://www.tarladalal.com/eggless-plum-cake-indian-style-christmas-plum-cake-41307r',
      'https://www.funfoodfrolic.com/christmascake/',
      'https://theartisticcook.com/chocolate-plum-cake-using-rum/',
      'https://food.ndtv.com/food-drinks/how-to-make-a-plum-cake-brownie-with-espresso-ganache-for-christmas-9823951',
      'https://carveyourcraving.com/homemade-chocolate-truffles/',
      'https://theflaneur.in/blogs/christmas-chocolate/',
      'https://www.chocolics.com/christmas-chocolate-gift-boxes-new-year-hampers/',
      'https://justrufs.com/page/christmas-goodies',
      'https://recipes.timesofindia.com/web-stories/christmas-special-hot-chocolate-recipe/photostory/88385131.cms',
      'https://www.tarladalal.com/hot-chocolate-4746r',
      'https://food.ndtv.com/webstories/food/christmas-special-masala-hot-chocolate-4500',
    ]) expect(r.body, url).toContain(url);

    const hub = await render('/guides', '', 'coco36.com');
    expect(hub.body).toContain('href="/guides/christmas-chocolate-baking"');
    expect(visible(hub.body)).toContain('Chocolate and cocoa for Christmas baking in India: plum cake, brownies, ganache and gifts');

    const paths = sitemapEntries({ products: [], tree: buildTree([]), policy: DEFAULT_POLICY }).map((e) => e.path);
    expect(paths).toContain(path);
    expect(paths.filter((p) => p === path)).toHaveLength(1);
  });

  it('publishes the wholesale guide, lists it, and keeps payment wording visible', async () => {
    const guidePath = WHOLESALE_GUIDE_PATH;
    const r = await render(guidePath, '', 'coco36.com');
    expect(r.status).toBe(200);
    expect(titleOf(r.body)).toBe('How to Buy Wholesale Baking Ingredients in India | COCO36');
    expect(canonicalOf(r.body)).toBe(`https://coco36.com${guidePath}`);
    expect(r.body.match(/<h1[\s>]/g)?.length).toBe(1);
    const types = jsonLd(r.body).map((b) => b['@type']);
    expect(types).toContain('FAQPage');
    expect(types).toContain('Article');
    expect(types).not.toContain('Review');
    expect(types).not.toContain('AggregateRating');
    expect(types).not.toContain('Offer');
    expect(types).not.toContain('Product');
    const text = visible(r.body);
    expect(text).toContain(WHOLESALE_PAYMENT);
    expect(text).toContain(WHOLESALE_MINIMUMS);
    expect(text).not.toMatch(/\b(?:5|10|1) kg\b|\b500 g\b/);
    expect(text).not.toMatch(/awaiting Rohan|FOR ROHAN|draft wording/i);
    expect(text).toContain(wholesaleDispatchSentence());
    expect(text).toContain('We dispatch orders within 1 business day; bulk and trade orders take 2–3 weeks.');
    expect(text).not.toContain('2–4 business days');
    expect(text).not.toMatch(/₹/);
    expect(text).not.toMatch(/Visakhapatnam|Vizag/);
    expect(text).not.toMatch(/FSSAI/i);
    expect(text).toContain('Dutch-process cocoa only, not natural');
    expect(text).toContain('coming soon to the COCO36 shop');
    const hub = await render('/guides', '', 'coco36.com');
    expect(hub.body).toContain(`href="${guidePath}"`);
    const trade = await render('/trade', '', 'coco36.com');
    expect(trade.body).toContain('Four steps to start.');
    expect(trade.body).toContain('Enquire');
    expect(trade.body).toContain('Trial pack');
    expect(trade.body).toContain('First order');
    expect(visible(trade.body)).toContain(WHOLESALE_PAYMENT);
    expect(visible(trade.body)).toContain(WHOLESALE_MINIMUMS);
    expect(visible(trade.body)).not.toMatch(/\b(?:5|10|1) kg\b|\b500 g\b/);
    expect(trade.body).toContain('Scale up');
    expect(trade.body).toContain(`href="${guidePath}"`);
    expect(trade.body).toContain('Read the full wholesale guide');
    const paths = sitemapEntries({ products: [], tree: buildTree([]), policy: DEFAULT_POLICY }).map((e) => e.path);
    expect(paths).toContain(guidePath);
    expect(filterIndexNowUrls([`https://coco36.com${guidePath}`])).toEqual([`https://coco36.com${guidePath}`]);
    const robots = readFileSync(path.resolve(__dirname, '../../public/robots.txt'), 'utf8');
    expect(robots).toContain('Allow: /');
    expect(robots).not.toMatch(/Disallow:\s*\/guides/);
    expect(bulkGuideHref({ name: 'India Trinitario Couverture 70%', category: 'Cocoa & Chocolate' })).toBe(guidePath);
    expect(bulkGuideHref({ name: 'White Couverture 32%', category: 'Cocoa & Chocolate' })).toBeNull();
    expect(bulkGuideHref({ name: 'Dark muscovado cane sugar', category: 'Sugars & Sweeteners' })).toBeNull();
    for (const slug of PRODUCT_PAGE_SLUGS) expect(bulkGuideHref({ name: slug.replace(/-/g, ' ') })).toBeNull();
  });

  it('public pages carry no drafting notes, no passed opening date and no talk about themselves', async () => {
    // Read from what a visitor and Google get (HTML, descriptions, FAQ and
    // Recipe data), not from source files, where comments may use these words.
    const BANNED: [string, RegExp][] = [
      ['reel', /\breels?\b/i],
      ['cluster', /cluster/i],
      ['invent stock', /invent(?:ing)? stock/i],
      ['search intent', /search intent/i],
      ['pre-script', /pre-script/i],
      ['pre-written', /pre-written/i],
      ['early December', /early December/i],
      ['first week of December', /first week of December/i],
      ['launch stock', /launch stock/i],
      ['live page', /live page/i],
      ['live catalogue', /live catalogue/i],
      ['this draft', /this draft/i],
      ['health claim', /health claim/i],
      ['health effect', /health effect/i],
      ['diet claim', /diet claim/i],
      ['Coco36', /Coco36/],
    ];
    const found: string[] = [];
    const check = (text: string, where: string) => {
      for (const [word, re] of BANNED) if (re.test(text)) found.push(`${where}: ${word}`);
    };

    const paths = [...BAKING_NOTES.map((n) => n.path), '/trade', '/recipes', '/about', '/contact', '/faq'];
    for (const p of paths) {
      const r = await render(p, '', 'coco36.com');
      expect(r.status, p).toBe(200);
      check(decode(r.body), p);
    }

    for (const slug of CATEGORY_PAGE_SLUGS) check(JSON.stringify(categoryPage(slug)), `category ${slug}`);

    // Product copy changes with stock, so read it in each state.
    const size = (label: string, inStock: boolean) => ({ id: label, label, priceInPaise: 74300, inStock, sku: label });
    const stockStates = [
      [],
      [size('250 g', true)],
      [size('250 g', false)],
      [size('250 g', true), size('750 g', false)],
      [size('250 g', false), size('750 g', false)],
    ];
    for (const slug of PRODUCT_PAGE_SLUGS) {
      for (const sizes of stockStates) {
        const copy = productPage({ id: slug, name: slug.replace(/-/g, ' '), sizes });
        expect(copy, slug).toBeDefined();
        check(JSON.stringify(copy), `product ${slug}`);
      }
    }
    expect([...new Set(found)]).toEqual([]);
  });
});
