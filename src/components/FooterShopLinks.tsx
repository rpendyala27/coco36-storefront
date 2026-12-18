import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useCategories } from '../hooks/useCategories';
import { useSearchIndex } from '../hooks/useProducts';
import { stockedRootCategories } from '../lib/catalog';
import { categoryPath } from '../lib/productPath';

const LINK = 'hover:text-brand-leaf-bright transition-colors';

/**
 * Footer "Shop" column: All Ingredients, then the root categories that have a
 * live product (the same rule as the shop's pill bar). A category with nothing
 * in it is a 404, so it gets no link. Reads the header's lean search index and
 * a one-shot category fetch, so the footer adds no realtime connection.
 */
export function FooterShopLinks() {
  const { products } = useSearchIndex();
  const { tree } = useCategories({ live: false });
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
