import type { Category, CategoryTree } from '../lib/categoryTree.js';
import type { Product } from '../types';
import { faqJsonLd } from '../seo/jsonld.js';
import { categoryMeta, type PageMeta } from '../seo/meta.js';

/**
 * One short line above the products and three short questions below them, for
 * four categories. Same rules as the ingredient guides: general, verifiable
 * kitchen knowledge, no health claims, no third-party brand names. The FAQs are
 * the same strings the FAQPage JSON-LD uses.
 */

export interface CategoryFaq { q: string; a: string }

export interface CategoryPageCopy {
  slug: string;
  intro: string;
  faqs: CategoryFaq[];
}

const PAGES: CategoryPageCopy[] = [
  {
    slug: 'extracts-flavors',
    intro: 'Vanilla and other flavourings for creams, batters and doughs.',
    faqs: [
      { q: 'Can I use extract instead of a vanilla bean?', a: 'Yes, but not one for one. Start with less than you expect, then taste.' },
      { q: 'What is vanilla extract?', a: 'Cured vanilla beans steeped in alcohol and water.' },
      { q: 'How do I store vanilla extract?', a: 'Closed and upright, in a cool cupboard. No fridge needed.' },
    ],
  },
  {
    slug: 'flours-grains',
    intro: 'Flours and grains for bread, pastry, cakes and pancakes.',
    faqs: [
      { q: 'Which flour for bread, and which for cakes?', a: 'Higher-protein wheat flour for bread, lower-protein for cakes and short pastry.' },
      { q: 'Which flours have no gluten?', a: 'Buckwheat is naturally free of gluten, but it can pick up traces of wheat. For coeliac disease, choose flour certified gluten-free. Wheat, spelt and rye contain gluten.' },
      { q: 'How do I store flour?', a: 'Sealed, cool and dry. Wholegrain goes stale sooner, so buy what you will use.' },
    ],
  },
  {
    slug: 'mixes-kits',
    intro: 'Measured mixes and kits, for baking with less weighing.',
    faqs: [
      { q: 'What is the difference between a mix and a kit?', a: 'A mix is a dry blend you finish at home. A kit can also include a starter, a special flour or a tool.' },
      { q: 'What do I need to add to a mix?', a: 'The product page says what is in it. Check the label on the pack for what to add and for allergens.' },
      { q: 'How do I store a mix?', a: 'Sealed and cool. Use it by the date on the pack.' },
    ],
  },
  {
    slug: 'spices-pantry',
    intro: 'Finishing salt, spices and pantry staples for baking.',
    faqs: [
      { q: 'When do I add flaky salt?', a: 'After baking, so it stays crunchy. In a batter it dissolves.' },
      { q: 'Whole or ground spices?', a: 'Whole spices keep their aroma longer. Grind what you need.' },
      { q: 'Are cinnamon and cassia the same?', a: 'No. They come from related trees and taste different.' },
    ],
  },
];

const BY_SLUG = new Map(PAGES.map((p) => [p.slug, p]));

export function categoryPage(slug: string): CategoryPageCopy | undefined {
  return BY_SLUG.get(slug);
}

export const CATEGORY_PAGE_SLUGS = PAGES.map((p) => p.slug);

/** Category head plus FAQPage JSON-LD when this slug has editorial FAQs. */
export function categoryListingMeta(c: Category, tree: CategoryTree, products: readonly Product[]): PageMeta {
  const base = categoryMeta(c, tree, products);
  const page = categoryPage(c.slug);
  if (!page) return base;
  return {
    ...base,
    jsonLd: [...base.jsonLd, { id: 'faq', data: faqJsonLd(page.faqs) }],
  };
}
