import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatPublishDate } from '../../src/content/bakingNotes';
import {
  RECIPES, RECIPES_HUB, RECIPES_PUBLISH_DATE, RECIPES_PUBLISH_LABEL, RECIPE_INDEX_LINKS,
  schemaIngredients, type RecipeDoc,
} from '../../src/content/recipes';
import { DESCRIPTION_MAX, TITLE_MAX, stripMarkdown } from '../../src/seo/text';
import { render, setTemplate } from '../../server/render';
import { resetCatalogCache } from '../../server/catalog';
import { filterIndexNowUrls } from '../../server/indexnow';
import { sitemapEntries } from '../../server/sitemap';
import { buildTree } from '../../src/lib/categoryTree';
import { recipeMeta } from '../../src/seo/recipeMeta';
import { recipeSnapshot } from '../../server/snapshot';
import { DEFAULT_POLICY, SITE_ORIGIN } from '../../src/seo/site';
import { ownContent } from './ownContent';

/**
 * Recipes batch 1. The Christmas guide is a separate page and is only linked
 * where this batch's copy asks for it.
 */

const decode = (s: string) => s
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&amp;/g, '&');

const titleOf = (html: string) => decode((html.match(/<title>([^<]*)<\/title>/) || [])[1] ?? '');
const canonicalOf = (html: string) => html.match(/<link rel="canonical" href="([^"]+)"/)?.[1] ?? null;
const robotsOf = (html: string) => html.match(/<meta name="robots" content="([^"]+)"/)?.[1] ?? null;
const visible = (html: string) => decode(
  ownContent(html).replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '),
);
const jsonLd = (html: string) => [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
  .map((m) => JSON.parse(m[1]) as Record<string, unknown>);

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

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('recipes batch 1', () => {
  it('publishes the index without noindex, with the draft intro and the three links', async () => {
    expect(RECIPES_HUB.title.length).toBe(43);
    expect(RECIPES_HUB.description.length).toBe(147);
    expect(RECIPES_HUB.title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(RECIPES_HUB.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(RECIPES_PUBLISH_LABEL).toBe(formatPublishDate(RECIPES_PUBLISH_DATE));

    const r = await render('/recipes', '', 'coco36.com');
    expect(r.status).toBe(200);
    expect(robotsOf(r.body)).toBeNull();
    expect(r.headers['X-Robots-Tag']).toBeUndefined();
    expect(titleOf(r.body)).toBe(RECIPES_HUB.title);
    expect(canonicalOf(r.body)).toBe(`${SITE_ORIGIN}/recipes`);
    expect(r.body.match(/<h1[\s>]/g)?.length).toBe(1);
    const text = visible(r.body);
    expect(text).toContain(RECIPES_HUB.h1);
    expect(text).toContain('These recipes are written in metric weights for home bakers in India');
    expect(text).toContain('These are standard methods.');
    expect(text).not.toContain('tested every batch');
    expect(text).toContain('coming soon to the COCO36 shop');
    for (const link of RECIPE_INDEX_LINKS) {
      expect(r.body).toContain(`href="${link.href}"`);
      expect(text).toContain(link.label);
    }
    expect(r.body).not.toContain('href="/guides/christmas-chocolate-baking"');
    expect(r.body).not.toContain('dark-muscovado');
    const types = jsonLd(r.body).map((block) => block['@type']);
    expect(types).toContain('BreadcrumbList');
    expect(types).not.toContain('Recipe');
    expect(text).not.toMatch(/Visakhapatnam|Vizag/);
    expect(text).not.toMatch(/₹|FSSAI|repack/i);
  });

  it('publishes each recipe with matching Recipe JSON-LD and no image', async () => {
    const christmas = new Set(['/recipes/fudgy-dutch-cocoa-brownies', '/recipes/dark-couverture-ganache']);
    for (const recipe of RECIPES) {
      expect(recipe.title.length, recipe.title).toBeLessThanOrEqual(TITLE_MAX);
      expect(recipe.description.length, recipe.path).toBeLessThanOrEqual(DESCRIPTION_MAX);
      const r = await render(recipe.path, '', 'coco36.com');
      expect(r.status, recipe.path).toBe(200);
      expect(robotsOf(r.body), recipe.path).toBeNull();
      expect(r.headers['X-Robots-Tag'], recipe.path).toBeUndefined();
      expect(titleOf(r.body)).toBe(recipe.title);
      expect(canonicalOf(r.body)).toBe(`${SITE_ORIGIN}${recipe.path}`);
      expect(r.body.match(/<h1[\s>]/g)?.length).toBe(1);
      const text = visible(r.body);
      expect(text).toContain(recipe.h1);
      expect(text).toContain(recipe.opening);
      expect(text).toContain(`Published ${RECIPES_PUBLISH_LABEL}`);
      for (const fact of recipe.facts) expect(text, fact.label).toContain(`${fact.label}: ${fact.value}`);
      for (const group of recipe.groups) {
        expect(text).toContain(group.heading);
        for (const item of group.items) expect(text, item).toContain(item);
      }
      for (const step of recipe.steps) expect(text, step).toContain(stripMarkdown(step));
      for (const tip of recipe.tips) expect(text).toContain(stripMarkdown(tip));
      for (const link of recipe.related) {
        expect(r.body, link.href).toContain(`href="${link.href}"`);
        expect(text).toContain(link.label);
        if (link.suffix) expect(text).toContain(link.suffix.trim());
      }
      if (christmas.has(recipe.path)) expect(r.body).toContain('href="/guides/christmas-chocolate-baking"');
      else expect(r.body).not.toContain('href="/guides/christmas-chocolate-baking"');

      const blocks = jsonLd(r.body);
      const types = blocks.map((block) => block['@type']);
      expect(types).toContain('Recipe');
      expect(types).toContain('BreadcrumbList');
      expect(types).not.toContain('Review');
      expect(types).not.toContain('AggregateRating');
      expect(types).not.toContain('NutritionInformation');
      const data = blocks.find((block) => block['@type'] === 'Recipe')!;
      expect(data.name).toBe(recipe.h1);
      expect(data.description).toBe(recipe.description);
      expect(data).not.toHaveProperty('image');
      expect(JSON.stringify(data)).not.toMatch(/og\.png|coco36-floral|hero-posters/);
      expect(r.body).not.toContain('<img');
      expect(data).not.toHaveProperty('nutrition');
      expect(data).not.toHaveProperty('aggregateRating');
      expect(data).not.toHaveProperty('review');
      expect(data).not.toHaveProperty('recipeCuisine');
      expect(data.author).toEqual({ '@type': 'Organization', name: 'COCO36', url: `${SITE_ORIGIN}/` });
      expect(data.datePublished).toBe(RECIPES_PUBLISH_DATE);
      expect(data.prepTime).toBe(recipe.prepTime);
      expect(data.cookTime).toBe(recipe.cookTime);
      expect(data.totalTime).toBe(recipe.totalTime);
      expect(data.recipeCategory).toBe('Dessert');
      expect(data.recipeYield).toEqual(recipe.recipeYield.length === 1 ? recipe.recipeYield[0] : recipe.recipeYield);
      expect(data.recipeIngredient).toEqual(schemaIngredients(recipe).map((item) => stripMarkdown(item)));
      expect(data.recipeInstructions).toEqual(recipe.steps.map((step) => ({ '@type': 'HowToStep', text: stripMarkdown(step) })));
      expect(data.url).toBe(`${SITE_ORIGIN}${recipe.path}`);
      expect(data.mainEntityOfPage).toBe(`${SITE_ORIGIN}${recipe.path}`);
      const crumbs = blocks.find((block) => block['@type'] === 'BreadcrumbList') as {
        itemListElement: { name: string; item: string }[];
      };
      expect(crumbs.itemListElement.map((item) => item.item)).toEqual([
        `${SITE_ORIGIN}/`,
        `${SITE_ORIGIN}/recipes`,
        `${SITE_ORIGIN}${recipe.path}`,
      ]);
      expect(text).not.toMatch(/Visakhapatnam|Vizag/);
      expect(text).not.toMatch(/₹/);
      expect(text).not.toMatch(/FSSAI/);
      expect(text).not.toMatch(/repack/i);
      expect(text).not.toMatch(/\b100%\b/);
      expect(text).not.toMatch(/\bpure\b/i);
    }
  });

  it('emits Recipe image only for accepted coco36.com photo URLs', () => {
    const recipe = RECIPES[0];
    const photos = [
      'https://coco36.com/images/fudgy-dutch-cocoa-brownies-1x1.jpg',
      'https://coco36.com/images/fudgy-dutch-cocoa-brownies-4x3.jpg',
      'https://coco36.com/images/fudgy-dutch-cocoa-brownies-16x9.jpg',
    ];
    const ld = (image?: string[]) => recipeMeta({ ...recipe, image }).jsonLd
      .find((block) => block.id === 'recipe')!.data as Record<string, unknown>;

    expect(ld(undefined)).not.toHaveProperty('image');
    expect(ld([])).not.toHaveProperty('image');
    expect(ld([
      '/og.png',
      '/coco36-floral.png',
      'http://coco36.com/images/brownie.jpg',
      'https://www.coco36.com/images/brownie.jpg',
      'https://images.unsplash.com/photo-1',
      'https://coco36.com',
      'not a url',
    ])).not.toHaveProperty('image');
    expect(ld([
      '/og.png',
      photos[0],
      'https://images.unsplash.com/photo-1',
      photos[1],
      photos[2],
    ]).image).toEqual(photos);
    expect(ld(photos).image).toEqual(photos);

    const ctx = { products: [], tree: buildTree([]), policy: DEFAULT_POLICY };
    expect(recipeSnapshot(ctx, recipe)).not.toContain('<img');
    const html = recipeSnapshot(ctx, { ...recipe, image: photos });
    expect(html).toContain(`<img src="${photos[0]}" alt="${recipe.h1}" width="1200" height="900" sizes="(min-width: 768px) 720px, 100vw" decoding="async" />`);
    expect(html).not.toContain(photos[1]);
    const skipped = recipeSnapshot(ctx, { ...recipe, image: ['/og.png', photos[1]] });
    expect(skipped).toContain(`src="${photos[1]}"`);
    expect(skipped).not.toContain('src="/og.png"');
    expect(html).not.toContain('og.png');
    expect(html).not.toContain('coco36-floral');
    expect(html).not.toContain('hero-posters');
  });

  it('keeps the rewritten brownie and ganache titles inside the limit, without a second suffix', async () => {
    const expected: Record<string, { title: string; description: string }> = {
      '/recipes/fudgy-dutch-cocoa-brownies': {
        title: 'Fudgy Dutch Brownie Recipe (Dutch-Process Cocoa) | COCO36',
        description: 'A fudgy Dutch brownie recipe with unsweetened Dutch-process cocoa, written in metric weights for a 20 cm tin, plus tips for a warm Indian kitchen.',
      },
      '/recipes/dark-couverture-ganache': {
        title: 'Couverture Ganache Recipe for Truffles & Tarts | COCO36',
        description: 'Make a dark couverture ganache in two ratios: firm 2:1 for truffles or a tart filling, and equal weights for a softer glaze, with tips for a warm kitchen.',
      },
    };
    for (const [recipePath, copy] of Object.entries(expected)) {
      const recipe = RECIPES.find((item) => item.path === recipePath) as RecipeDoc;
      expect(copy.title.length, copy.title).toBeLessThanOrEqual(TITLE_MAX);
      expect(copy.description.length, recipePath).toBeLessThanOrEqual(DESCRIPTION_MAX);
      expect(recipe.title).toBe(copy.title);
      expect(recipe.description).toBe(copy.description);
      expect(recipe.h1).not.toBe(copy.title);
      const r = await render(recipePath, '', 'coco36.com');
      expect(titleOf(r.body)).toBe(copy.title);
      expect(titleOf(r.body).includes('| COCO36 | COCO36')).toBe(false);
      const desc = decode(r.body.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '');
      expect(desc).toBe(copy.description);
      const data = jsonLd(r.body).find((block) => block['@type'] === 'Recipe')!;
      expect(data.description).toBe(copy.description);
      expect(visible(r.body)).toContain(recipe.h1);
    }
  });

  it('keeps the 1:1 ganache and the pastry shell out of Recipe JSON-LD', async () => {
    const ganache = await render('/recipes/dark-couverture-ganache', '', 'coco36.com');
    const ganacheLd = jsonLd(ganache.body).find((block) => block['@type'] === 'Recipe')!;
    const ganacheIngredients = ganacheLd.recipeIngredient as string[];
    expect(visible(ganache.body)).toContain('200 g fresh cream');
    expect(ganacheIngredients).toContain('100 g fresh cream');
    expect(ganacheIngredients).not.toContain('200 g fresh cream');
    expect(ganacheIngredients).toContain('15 g unsalted butter, at room temperature (optional, for a slightly softer set)');
    expect(ganacheIngredients).not.toContain('15 g unsalted butter, optional');

    const pistachio = await render('/recipes/pistachio-frangipane', '', 'coco36.com');
    const pistachioLd = jsonLd(pistachio.body).find((block) => block['@type'] === 'Recipe')!;
    const pistachioIngredients = pistachioLd.recipeIngredient as string[];
    expect(visible(pistachio.body)).toContain('22 cm tart shell');
    expect(pistachioIngredients.join(' ')).not.toMatch(/tart shell|croissant/i);
    expect(pistachioLd.cookTime).toBe('PT30M');
    expect(visible(pistachio.body)).toContain('15 minutes for filled croissants');
  });

  it('lists the index and the three recipes in the sitemap, and IndexNow will submit them', () => {
    const paths = sitemapEntries({ products: [], tree: buildTree([]), policy: DEFAULT_POLICY }).map((entry) => entry.path);
    for (const path of ['/recipes', ...RECIPES.map((recipe) => recipe.path)]) {
      expect(paths.filter((entry) => entry === path), path).toEqual([path]);
    }
    expect(paths).not.toContain('/cart');
    expect(paths).not.toContain('/shop/bean-to-bar-kit');
    expect(filterIndexNowUrls([
      'https://coco36.com/recipes',
      ...RECIPES.map((recipe) => `https://coco36.com${recipe.path}`),
      'https://coco36.com/cart',
      'https://coco36.com/shop/bean-to-bar-kit',
    ])).toEqual([
      'https://coco36.com/recipes',
      ...RECIPES.map((recipe) => `https://coco36.com${recipe.path}`),
    ]);
  });

  it('unknown recipe slugs are a real 404', async () => {
    const r = await render('/recipes/not-a-recipe', '', 'coco36.com');
    expect(r.status).toBe(404);
    expect(robotsOf(r.body)).toBe('noindex');
  });
});
