import { useCallback, useEffect, useMemo, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { buildTree, mapCategoryRow, CATEGORY_SELECT, type Category, type CategoryRow, type CategoryTree } from '../lib/categoryTree';

export type { Category, CategoryTree };

/**
 * Live category tree for the storefront. Categories are few and change rarely,
 * so we fetch them once (with a realtime refresh on admin edits) and compute the
 * tree client-side — no recursive SQL needed.
 *
 * `live: false` fetches once and opens no realtime channel. The footer uses
 * it: it is on every page, and most pages hold no realtime connection.
 *
 * `error`: the newest read failed. Categories already on screen stay. `retry`
 * reads again.
 */
export function useCategories({ live = true }: { live?: boolean } = {}): { tree: CategoryTree; loading: boolean; error?: boolean; retry?: () => void } {
  const [cats, setCats]       = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(false);
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setLoading(true);
    setError(false);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    // A good answer counts unless a newer one is already shown; a failure
    // counts only for the newest read. Reads can answer out of order.
    let newest = 0;
    let shown = 0;

    async function load() {
      const mine = ++newest;
      const { data, error } = await supabase
        .from('categories')
        .select(CATEGORY_SELECT)
        .is('deleted_at', null)
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true });
      if (!active || mine < shown || (error && mine !== newest)) return;
      if (!error && data) {
        shown = mine;
        setCats((data as CategoryRow[]).map(mapCategoryRow));
      }
      // No credentials (local dev) is not a failure: the demo catalogue shows.
      setError(Boolean(error) && isSupabaseConfigured);
      setLoading(false);
    }
    void load();
    if (!live) return () => { active = false; };

    // Unique topic per effect run. supabase.channel() RETURNS the existing
    // channel for a reused topic, and removeChannel() is async — so under
    // React 19 StrictMode's double-invoked effect (or two components mounting
    // this hook at once) the cleanup hasn't finished when the effect re-runs,
    // and channel('public:categories-tree') would hand back the *already
    // subscribed* channel. Chaining .on() onto a subscribed channel throws
    // ("cannot add postgres_changes callbacks ... after subscribe()"). A fresh
    // topic each run guarantees a brand-new channel, so .on() is always pre-subscribe.
    const channel = supabase
      .channel(`public:categories-tree:${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, () => void load())
      .subscribe();

    return () => { active = false; void supabase.removeChannel(channel); };
  }, [live, attempt]);

  const tree = useMemo(() => buildTree(cats), [cats]);
  return { tree, loading, error, retry };
}
