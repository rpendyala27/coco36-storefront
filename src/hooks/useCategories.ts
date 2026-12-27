import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { sharedRead, useSharedRead } from '../lib/sharedRead';
import { buildTree, mapCategoryRow, CATEGORY_SELECT, type Category, type CategoryRow, type CategoryTree } from '../lib/categoryTree';

export type { Category, CategoryTree };

const NO_CATEGORIES = buildTree([]);

/** The category tree, one copy for every page, the footer and the search list. */
export const categoryStore = sharedRead<CategoryTree>(async () => {
  // No credentials (local dev) is not a failure: the demo catalogue shows.
  if (!isSupabaseConfigured) return NO_CATEGORIES;
  const { data, error } = await supabase
    .from('categories')
    .select(CATEGORY_SELECT)
    .is('deleted_at', null)
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw error;
  return buildTree((data as CategoryRow[]).map(mapCategoryRow));
});

/**
 * Category tree for the storefront. Categories are few and change rarely, so
 * they are read whole and the tree is computed client-side — no recursive SQL
 * needed. See lib/sharedRead.ts for when they are read again.
 *
 * `error`: they could not be read and there are none to show. `retry` reads again.
 */
export function useCategories(): { tree: CategoryTree; loading: boolean; error?: boolean; retry?: () => void } {
  const { data, loading, error } = useSharedRead(categoryStore);
  return { tree: data ?? NO_CATEGORIES, loading, error, retry: categoryStore.retry };
}
