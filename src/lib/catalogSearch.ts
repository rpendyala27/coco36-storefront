import type { CategoryTree } from './categoryTree';

/** What a search looks at. `categoryText` is the category with its parents, when known. */
export interface Searchable {
  name: string;
  brand: string;
  origin: string;
  category: string;
  categoryText?: string;
}

/**
 * One rule for the search box and the results page: every word appears
 * somewhere, in any order. An empty search finds everything.
 */
export function matchesSearch(p: Searchable, query: string): boolean {
  const text = `${p.name} ${p.brand} ${p.origin} ${p.categoryText || p.category}`.toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

/**
 * The same products with the words of their category and all its parents, so a
 * parent-category word ("cocoa") finds a product filed under a child ("Chocolate").
 */
export function withCategoryText<P extends { categoryId?: string }>(products: readonly P[], tree: CategoryTree): (P & { categoryText: string })[] {
  return products.map((p) => ({
    ...p,
    categoryText: p.categoryId ? tree.ancestorsOf(p.categoryId).map((c) => c.name).join(' ') : '',
  }));
}
