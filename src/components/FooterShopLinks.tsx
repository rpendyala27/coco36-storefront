import { useEffect, useMemo, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { useCategories } from '../hooks/useCategories';
import { useSearchIndex } from '../hooks/useProducts';
import { stockedRootCategories } from '../lib/catalog';
import { categoryPath } from '../lib/productPath';

const LINK = 'hover:text-brand-leaf-bright transition-colors';

/**
 * Footer links are <Link>s, so from the bottom of the page a click on the page
 * you are already on, or between shop listings (which ScrollToTop leaves to
 * the Shop), would change nothing the visitor can see. Go to the top, as the
 * old full-page links did. New-tab links and modified clicks are left alone.
 */
export function footerLinkToTop(e: MouseEvent, scrollTo: (x: number, y: number) => void = (x, y) => window.scrollTo(x, y)) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const link = (e.target as Element).closest('a');
  if (link && !link.target) scrollTo(0, 0);
}

/**
 * Footer "Shop" column: All Ingredients, then the root categories that have a
 * live product (the same rule as the shop's pill bar). A category with nothing
 * in it is a 404, so it gets no link. Reads the header's lean search index and
 * a one-shot category fetch, so the footer adds no realtime connection.
 */
export function FooterShopLinks() {
  const { products } = useSearchIndex();
  const { tree, error, retry } = useCategories({ live: false });
  // The search list is read again after an outage; the categories come with it (SA-04).
  useEffect(() => { if (error && products.length > 0) retry?.(); }, [products]);
  const categories = useMemo(() => stockedRootCategories(tree, products), [tree, products]);

  return (
    <ul className="space-y-3 text-sm text-white/70">
      <li><Link to="/shop" className={LINK}>All Ingredients</Link></li>
      {categories.map((c) => (
        <li key={c.id}><Link to={categoryPath(c)} className={LINK}>{c.name}</Link></li>
      ))}
    </ul>
  );
}
