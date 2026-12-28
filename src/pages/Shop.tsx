import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { X, Filter } from 'lucide-react';
import { ProductCard } from '../components/ProductCard';
import { SearchBox } from '../components/SearchBox';
import { LoadFailed } from '../components/LoadFailed';
import { ShopNotOpen } from '../components/ShopNotOpen';
import { RequestProduct } from '../components/RequestProduct';
import { TrustBand } from '../components/TrustBand';
import { Breadcrumbs } from '../components/Breadcrumbs';
import type { TagKind } from '../types';
import { useProducts } from '../hooks/useProducts';
import { useCategories } from '../hooks/useCategories';
import { useStoreConfig } from '../lib/storeConfig';
import { CATEGORY_ALIASES, categoryAliasTarget, categoryPath } from '../lib/productPath';
import { categoryListingMeta, categoryPage } from '../content/categoryPages';
import { SHOP_LEDE, shopSeoBelowGrid } from '../content/shopIntro';
import { ShopPromises } from '../components/ShopPromises';
import { ShopTab, ShopTabRow } from '../components/ShopTabs';
import { ComingSoonRow } from '../components/ComingSoonRow';
import { listingIntro, productsInCategory, stockedRootCategories } from '../lib/catalog';
import { designationBrowseTiles } from '../lib/designationTiles';
import { readTagSlugs, withTagSlugs } from '../lib/shopTags';
import { MAX_PRICE_STEP, MIN_MAX_PRICE, SORT_KEYS, SORT_LABELS, readShopFilters, withShopFilters, type ShopFilters, type SortKey } from '../lib/shopFilters';
import { matchesSearch, withCategoryText } from '../lib/catalogSearch';
import { productCount, shopTabs } from '../lib/shopTopRow';
import { formatMoney } from '../lib/currency';
import { useSeo } from '../lib/seo';
import { NOINDEX, categoryCrumbs, notFoundMeta, shopMeta } from '../seo/meta';
import { GUIDE_LINKS, guidePath } from '../content/guideIndex';

// Tag filter groups, derived from tag.kind (no hardcoded slug lists). `designation`
// renders as badges (on the card), so it's excluded from filters.
const FILTER_KINDS: TagKind[] = ['certification', 'dietary', 'use_case'];
const KIND_TITLES: Record<string, string> = {
  certification: 'Certifications',
  dietary:       'Dietary',
  use_case:      'Use & application',
};

/** The line above the category links when a search finds nothing. */
const TRY_A_CATEGORY = 'Try one of these categories:';

/** The slider writes the address once it has rested this long. */
const PRICE_REST_MS = 200;

const shopHref = (path: string, params: URLSearchParams) => {
  const query = params.toString();
  return query ? `${path}?${query}` : path;
};

const countryOf = (origin: string) => (origin.split('·')[0] ?? '').trim() || origin;

/**
 * /shop (every live product) and /shop/category/:categorySlug (one category,
 * rolled up over its subtree). The category is part of the PATH — the old
 * `?cat=` / `?category=` query URLs redirect here — so each category is a
 * clean, self-canonical, crawlable page. The tabs and the sub-category line
 * are real <a href> links.
 *
 * The search, filters and sort are in the query (SA-07), so a reload, a shared
 * link and Back all show the same list. A filter change replaces the address.
 */
export const Shop = () => {
  const { products: PRODUCTS, loading, error: productsError, retry: retryProducts } = useProducts();
  const { tree, loading: treeLoading, error: treeError, retry: retryTree } = useCategories();
  const cfg = useStoreConfig();
  const navigate = useNavigate();
  const { key: visitKey, pathname } = useLocation();
  const { categorySlug } = useParams<{ categorySlug?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  // A read failed and left nothing to show (SA-04). It says nothing about what
  // the shop has, so nothing below may call the shop empty or a page missing.
  const productsFailed = !!productsError && PRODUCTS.length === 0;
  const treeFailed     = !!treeError && tree.all.length === 0;
  const retryFailed = () => {
    if (productsError) retryProducts?.();
    if (treeError) retryTree?.();
  };

  // The route is the source of truth for the category.
  const activeCategory = categorySlug ? tree.bySlug.get(categorySlug) ?? null : null;
  const categoryId     = activeCategory?.id ?? null;
  // F21: a category alias (/shop/category/vanilla) with no real category of
  // that slug redirects, same rule as the server. Wait for the tree AND the
  // products, so neither a 404 nor a premature /shop shows first.
  const isAlias = !!categorySlug && Object.prototype.hasOwnProperty.call(CATEGORY_ALIASES, categorySlug.toLowerCase());
  const aliasPending = isAlias && !activeCategory && (treeLoading || loading || treeFailed || productsFailed);
  const categoryAlias = isAlias && !aliasPending && !activeCategory
    ? categoryAliasTarget(categorySlug!, (slug) => tree.bySlug.has(slug), PRODUCTS)
    : null;
  const unknownCategory = !!categorySlug && !treeLoading && !treeFailed && !activeCategory && !aliasPending && !categoryAlias;

  const search = (searchParams.get('q') ?? '').trim();
  const filters = useMemo(() => readShopFilters(searchParams), [searchParams]);
  const sortKey = filters.sort;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const tagSlugList = useMemo(() => readTagSlugs(searchParams), [searchParams]);
  const tagSlugs = useMemo(() => new Set<string>(tagSlugList), [tagSlugList]);

  // Legacy category query URLs (`?cat=<slug>`, `?category=<name>`) → the clean
  // path. The server already 301s these; this covers in-app navigation.
  const legacyCat  = searchParams.get('cat');
  const legacyName = searchParams.get('category');
  const legacyLink = !categorySlug && !!(legacyCat || legacyName);
  const legacyTarget = legacyLink && !treeLoading && !treeFailed
    ? (legacyCat && tree.bySlug.get(legacyCat)) || tree.all.find((c) => c.name === legacyName) || null
    : undefined;

  // Arriving from a header/overlay search → anchor-scroll to the grid once.
  // Looked at on every visit: a header search on this page does not remount it.
  useEffect(() => {
    try {
      if (!sessionStorage.getItem('coco36.scrollCatalog')) return;
      sessionStorage.removeItem('coco36.scrollCatalog');
      const t = setTimeout(() => document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
      return () => clearTimeout(t);
    } catch { /* private mode */ }
  }, [visitKey]);

  const minPaiseOf = (p: typeof PRODUCTS[number]) =>
    p.sizes.length ? Math.min(...p.sizes.map((s) => s.priceInPaise)) : 0;

  const priceCeil = useMemo(() => {
    const max = PRODUCTS.reduce((m, p) => Math.max(m, minPaiseOf(p)), 0) / 100;
    return Math.max(1000, Math.ceil(max / 500) * 500);
  }, [PRODUCTS]);
  // The slider moves the grid at once and the address when it rests.
  const [priceDraft, setPriceDraft] = useState<number | null>(null);
  const wantedMax = priceDraft ?? filters.maxRupees;
  const maxRupees = wantedMax !== null && wantedMax < priceCeil ? wantedMax : null;
  const priceVal = maxRupees ?? priceCeil;
  // The draft the last change wrote. One made since then is not in the address yet: keep it.
  const written = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    const was = written.current;
    written.current = undefined;
    setPriceDraft((draft) => (was === undefined || draft === was ? null : draft));
  }, [visitKey]);
  useEffect(() => {
    if (priceDraft === null) return;
    const t = setTimeout(() => { if (!leaving()) change((now) => now); }, PRICE_REST_MS);
    return () => clearTimeout(t);
  }, [priceDraft]);

  // Origins and designations the shop does not have are ignored.
  const origins = useMemo(() => {
    const known = new Set(PRODUCTS.map((p) => countryOf(p.origin)));
    return new Set(filters.origins.filter((o) => known.has(o)));
  }, [PRODUCTS, filters]);
  // Browse tiles from designation tags on live products (not a fixed slug list).
  const designationTiles = useMemo(() => designationBrowseTiles(PRODUCTS), [PRODUCTS]);
  const activeDesignation = designationTiles.find((d) => d.slug === filters.designation) ?? null;
  const designation = activeDesignation?.slug ?? null;

  // The selected category's inclusive subtree — the "roll up".
  const subtree = useMemo(() => (categoryId ? tree.descendantIds(categoryId) : null), [categoryId, tree]);

  // Products in the selected category branch (for the facet option lists).
  const inCategory = useMemo(
    () => (subtree ? PRODUCTS.filter((p) => p.categoryId && subtree.has(p.categoryId)) : PRODUCTS),
    [PRODUCTS, subtree],
  );

  // slug → kind, used to group selected tags for the AND-across-groups filter.
  const slugKind = useMemo(() => {
    const m = new Map<string, TagKind>();
    PRODUCTS.forEach((p) => (p.tags ?? []).forEach((t) => m.set(t.slug, t.kind)));
    return m;
  }, [PRODUCTS]);

  // ── Facet option lists ──
  const originFacets = useMemo(() => {
    const m = new Map<string, number>();
    inCategory.forEach((p) => { const c = countryOf(p.origin); if (c) m.set(c, (m.get(c) ?? 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [inCategory]);

  // Tag facets grouped by kind (certification / dietary / use_case).
  const tagGroups = useMemo(() => {
    const groups = new Map<TagKind, Map<string, { label: string; count: number }>>();
    FILTER_KINDS.forEach((k) => groups.set(k, new Map()));
    inCategory.forEach((p) => (p.tags ?? []).forEach((t) => {
      const g = groups.get(t.kind); if (!g) return; // skips designation/attribute
      const cur = g.get(t.slug); g.set(t.slug, { label: t.label, count: (cur?.count ?? 0) + 1 });
    }));
    return FILTER_KINDS
      .map((kind) => ({ kind, title: KIND_TITLES[kind], rows: [...groups.get(kind)!.entries()].sort((a, b) => b[1].count - a[1].count) }))
      .filter((g) => g.rows.length > 0);
  }, [inCategory]);

  // Head: same PageMeta the server sent for this URL. Search-result views
  // (`?q=`) keep the /shop canonical and are noindex, per Google's guidance on
  // internal search pages.
  const searching = !!search;
  const meta = useMemo(() => {
    if (unknownCategory) return notFoundMeta();
    if (categorySlug) {
      if (!activeCategory || loading || productsFailed) return null;
      return categoryListingMeta(activeCategory, tree, productsInCategory(activeCategory, tree, PRODUCTS));
    }
    const m = shopMeta();
    return searching ? { ...m, robots: NOINDEX } : m;
  }, [unknownCategory, categorySlug, activeCategory, loading, productsFailed, tree, PRODUCTS, searching]);
  useSeo(meta);

  // The search box and the grid search the same words, parent categories included.
  const searchable = useMemo(() => withCategoryText(PRODUCTS, tree), [PRODUCTS, tree]);

  // ── Filter + sort ──
  const filtered = useMemo(() => {
    // Selected tags grouped by kind → AND across kinds, OR within a kind.
    const selByKind = new Map<TagKind, Set<string>>();
    tagSlugs.forEach((slug) => {
      const k = slugKind.get(slug) ?? 'attribute';
      (selByKind.get(k) ?? selByKind.set(k, new Set()).get(k)!).add(slug);
    });

    let list = searchable.filter((p) => {
      if (!matchesSearch(p, search)) return false;
      if (subtree && !(p.categoryId && subtree.has(p.categoryId))) return false;
      if (designation && !(p.tags ?? []).some((t) => t.slug === designation)) return false;
      if (maxRupees != null && minPaiseOf(p) > maxRupees * 100) return false;
      if (origins.size > 0 && !origins.has(countryOf(p.origin))) return false;
      for (const [, slugs] of selByKind) {
        if (!(p.tags ?? []).some((t) => slugs.has(t.slug))) return false;
      }
      return true;
    });
    switch (sortKey) {
      case 'name':       list = [...list].sort((a, b) => a.name.localeCompare(b.name)); break;
      case 'price-asc':  list = [...list].sort((a, b) => minPaiseOf(a) - minPaiseOf(b)); break;
      case 'price-desc': list = [...list].sort((a, b) => minPaiseOf(b) - minPaiseOf(a)); break;
      case 'newest':     list = [...list].sort((a, b) => isNew(b) - isNew(a)); break;
    }
    return list;
  }, [searchable, subtree, designation, search, origins, tagSlugs, slugKind, maxRupees, sortKey]);

  /** Another page was opened and is still loading: this one is up until it is in. */
  const leaving = () => window.location.pathname !== pathname;
  /** The address bar, with what the slider shows while it is still moving. Not
   *  the address of the last render: that comes a moment later, and a second
   *  quick tap must keep the first. Not another page's address either. */
  const addressNow = () => withShopFilters(leaving() ? searchParams : new URLSearchParams(window.location.search), priceDraft === null ? {} : { maxRupees });
  const change = (edit: (now: URLSearchParams) => URLSearchParams) => {
    written.current = priceDraft;
    setSearchParams(edit(addressNow()), { replace: true });
  };
  const setFilters = (next: Partial<ShopFilters>) => change((now) => withShopFilters(now, next));
  const flip = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const toggleOrigin = (origin: string) => change((now) => withShopFilters(now, { origins: flip(readShopFilters(now).origins, origin) }));
  const toggleTag = (slug: string) => change((now) => withTagSlugs(now, flip(readTagSlugs(now), slug)));
  const clearSearch = () => change((now) => { now.delete('q'); return now; });

  /** URL for a category view (null = all). Keeps search, sort, tags, origins
   *  and price, but PRUNED to what that category actually offers, so the
   *  filters stay in step with the tiles (no orphaned filter yielding zero
   *  results). A designation is its own view, so it is dropped. */
  const hrefFor = (id: string | null) => {
    const cat = id ? tree.byId.get(id) : undefined;
    let tags = tagSlugList;
    let keptOrigins = [...origins];
    let max = maxRupees;
    if (id) {
      const sub = tree.descendantIds(id);
      const prods = PRODUCTS.filter((p) => p.categoryId && sub.has(p.categoryId));
      const availTags = new Set(prods.flatMap((p) => (p.tags ?? []).map((t) => t.slug)));
      tags = tags.filter((slug) => availTags.has(slug));
      const availOrigins = new Set(prods.map((p) => countryOf(p.origin)));
      keptOrigins = keptOrigins.filter((o) => availOrigins.has(o));
      const maxInCat = prods.reduce((m, p) => Math.max(m, minPaiseOf(p)), 0) / 100;
      if (max !== null && max >= maxInCat) max = null;
    }
    const params = withTagSlugs(new URLSearchParams(search ? { q: search } : {}), tags);
    return shopHref(cat ? categoryPath(cat) : '/shop', withShopFilters(params, { origins: keptOrigins, maxRupees: max, sort: sortKey }));
  };

  // Browse by designation (bestseller / new-arrival) — the tab analogue of a
  // category. It starts from the whole shop, without the search and the tags.
  const designationAddress = (from: URLSearchParams, slug: string) => {
    const params = withTagSlugs(withShopFilters(from, { designation: slug }), []);
    params.delete('q');
    return shopHref('/shop', params);
  };
  const selectDesignation = (slug: string) => {
    navigate(designationAddress(addressNow(), slug), { replace: !categorySlug && !search });
    scrollToCatalog();
  };

  // Redirect-to-catalog: flag the intent; the scroll runs in a layout effect
  // AFTER the filtered grid re-renders, so the target position is stable (no
  // mid-animation clamp) and clears the full sticky stack (header + tab row).
  const pendingCatalogScroll = useRef(false);
  const scrollToCatalog = () => { pendingCatalogScroll.current = true; };
  /** A link opened in a new tab or window leaves this page as it is. */
  const opensElsewhere = (e: React.MouseEvent) => e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
  /** The same scroll for a link. */
  const linkToCatalog = (e: React.MouseEvent) => { if (!opensElsewhere(e)) scrollToCatalog(); };
  /**
   * A designation tab is a link, so it can be copied and opened in a new tab.
   * A plain click goes through the address bar instead, as every filter does
   * (SA-07): a filter tapped a moment before is kept, and Back leaves the shop.
   */
  const designationClick = (slug: string, selected: boolean) => (e: React.MouseEvent) => {
    if (opensElsewhere(e)) return;
    e.preventDefault();
    if (selected) { setFilters({ designation: null }); scrollToCatalog(); }
    else selectDesignation(slug);
  };

  // Scroll to the catalog AFTER the tabs + filtered grid commit — a single,
  // stable scroll. #catalog's scroll-margin-top is the sticky stack: the
  // header's 80px and the tab row's 45px.
  useLayoutEffect(() => {
    if (!pendingCatalogScroll.current) return;
    pendingCatalogScroll.current = false;
    document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [visitKey]);

  /** Everything in the shop. Only the sort stays: it hides nothing. */
  const allHref = shopHref('/shop', withShopFilters(new URLSearchParams(), { sort: sortKey }));
  const clearAll = () => navigate(allHref, { replace: !categorySlug });

  // Header search → fresh global search: clear facets + category, set ?q, scroll to grid.
  const runSearch = (q: string) => {
    navigate(q ? `/shop?q=${encodeURIComponent(q)}` : '/shop');
    scrollToCatalog();
  };

  // Tabs: stocked top categories only (F21), plus the one the visitor is in.
  const stockedCategories = useMemo(() => stockedRootCategories(tree, PRODUCTS), [tree, PRODUCTS]);

  const breadcrumb   = categoryId ? tree.ancestorsOf(categoryId) : [];
  const drillChildren = categoryId ? tree.childrenOf(categoryId) : [];
  const tagLabel = (slug: string) => slugKindLabel(PRODUCTS, slug) ?? slug;
  // What the filter panel holds: origins, tags and the price.
  const panelCount = origins.size + tagSlugs.size + (maxRupees !== null ? 1 : 0);
  const activeCount = (categoryId ? 1 : 0) + (designation ? 1 : 0) + panelCount;
  // "All" is selected only when nothing at all is chosen (incl. origin, tag,
  // price and search), and it resets everything.
  const noFilters = activeCount === 0 && !search;

  const crumbs = activeCategory ? categoryCrumbs(activeCategory, tree) : [{ name: 'Home', path: '/' }, { name: 'Shop', path: '/shop' }];
  const emptyCategory = !!activeCategory && !loading && inCategory.length === 0;
  // Loaded, and nothing is live: the shop is not open yet (SF-01). Not a
  // filter miss, so there is nothing to clear and nothing to request.
  const shopEmpty = !loading && !productsFailed && PRODUCTS.length === 0;
  // F22: skeleton until the products AND (for a category URL, old or new) the category
  // tree are in, so all products never flash before the category filter applies.
  // A search that finds nothing needs it too: the word may be a parent category's.
  const searchMiss  = searching && filtered.length === 0;
  const needsTree   = !!categorySlug || legacyLink || searchMiss;
  const gridLoading = (loading && PRODUCTS.length === 0) || (needsTree && treeLoading);
  const gridFailed  = !gridLoading && (productsFailed || (needsTree && treeFailed));
  // With no products at all, or after a failed read, the page has no tabs,
  // filters, sort or count (SA-18): they would do nothing. Their space stays
  // while the grey cards show, so the cards do not move.
  const noControls = gridFailed || (shopEmpty && !gridLoading);
  // The filters go away with the grid: the phone sheet must not come back open.
  useEffect(() => { if (noControls) setFiltersOpen(false); }, [noControls]);
  const tabs = PRODUCTS.length === 0 || gridFailed ? [] : shopTabs({
    roots: tree.roots, stocked: stockedCategories, designations: designationTiles,
    // By the address: a category page has something chosen before its categories are in.
    rootId: breadcrumb[0]?.id ?? null, designation, nothingChosen: noFilters && !categorySlug && !legacyLink,
  });
  const tabAddress = (tab: (typeof tabs)[number]) => {
    if (tab.kind === 'all') return allHref;
    if (tab.kind === 'category') return hrefFor(tab.selected ? null : tab.id);
    // As the address says, without an origin the shop does not have.
    const here = withShopFilters(searchParams, { origins: [...origins] });
    return tab.selected ? shopHref(pathname, withShopFilters(here, { designation: null })) : designationAddress(here, tab.id);
  };
  // The price filter is in whole rupees, whatever currency the cards show.
  const priceLabel = `Up to ${formatMoney(priceVal * 100, { code: 'INR' })}`;
  // A category page has its name for a title. Until the categories are in, a
  // grey line of the same height holds its place.
  const categoryTitle = !activeCategory && treeLoading ? (
    <p aria-hidden="true" className="font-display text-3xl md:text-5xl leading-[1.05]">
      <span className="skeleton inline-block w-56 max-w-full rounded">&nbsp;</span>
    </p>
  ) : (
    <h1 className="font-display text-3xl md:text-5xl leading-[1.05] text-brand-forest">
      {activeCategory ? activeCategory.name : 'Shop all ingredients'}
    </h1>
  );
  const searchState = {
    products: searchable,
    loading: (loading && PRODUCTS.length === 0) || treeLoading,
    failed: productsFailed || treeFailed,
    onRetry: retryFailed,
  };
  const shortIntro = activeCategory && (loading || productsFailed) && !activeCategory.description
    ? `${activeCategory.name}. Ships across India.`
    : listingIntro(activeCategory, inCategory.length);
  const editorial = categorySlug ? categoryPage(categorySlug) : undefined;
  const introParas = categorySlug ? (editorial?.intro ?? [shortIntro]) : [];
  // By the address, not the category: the line is there before the categories
  // are in, so the search box below it does not move when they land.
  const relatedGuides = categorySlug
    ? GUIDE_LINKS.filter((g) => g.shopCategorySlug === categorySlug || g.match.categorySlugs.includes(categorySlug))
    : [];

  if (categoryAlias) return <Navigate to={categoryAlias} replace />;
  if (legacyTarget !== undefined) {
    return <Navigate to={legacyTarget ? categoryPath(legacyTarget) : '/shop'} replace />;
  }

  // Empty ?q= is the same page as /shop. The server 301s it; this covers the SPA.
  if (!categorySlug && searchParams.has('q') && !(searchParams.get('q') ?? '').trim()) {
    const next = new URLSearchParams(searchParams);
    next.delete('q');
    const rest = next.toString();
    return <Navigate to={rest ? `/shop?${rest}` : '/shop'} replace />;
  }

  if (unknownCategory) {
    return (
      <div className="min-h-[70vh] pt-28 px-6 flex flex-col items-center justify-center text-center">
        <p className="eyebrow text-brand-leaf mb-3">Error 404</p>
        <h1 className="text-4xl md:text-5xl mb-5">Category not found.</h1>
        <p className="text-brand-muted mb-8 max-w-md">That category moved or never existed.</p>
        <Link to="/shop" className="btn-primary !px-8 !py-4">Browse the shop</Link>
      </div>
    );
  }

  return (
    <div className="pt-20 bg-brand-paper min-h-screen">
      {/* ── Page header — breadcrumb, the page's one H1, intro, search.
          relative z-28: keeps the search dropdown above the tab row below (z-25),
          and both under the phone's "Added" bar (z-30) and the site header (z-40). ── */}
      <section className="relative z-28 bg-brand-surface border-b border-brand-line">
        <div className="max-w-7xl mx-auto px-4 md:px-12 lg:px-20 pt-6 md:pt-8 pb-6 md:pb-8">
          <Breadcrumbs crumbs={crumbs} />
          {!categorySlug ? (
            <div className="mt-4">
              <h1 className="font-display text-3xl md:text-5xl leading-[1.05] text-brand-forest">Shop all ingredients</h1>
              <p className="mt-3 max-w-3xl text-[16px] leading-relaxed text-brand-ink/80">{SHOP_LEDE}</p>
              <ShopPromises policy={cfg} />
              <div className="mt-6 max-w-xl">
                <SearchBox variant="hero" initialValue={search} {...searchState} shopEmpty={shopEmpty} onSubmitQuery={runSearch} />
              </div>
            </div>
          ) : introParas.length > 1 ? (
            <div className="mt-4">
              {categoryTitle}
              <div className="mt-4 max-w-3xl space-y-3">
                {introParas.map((p) => (
                  <p key={p} className="text-[16px] leading-relaxed text-brand-ink/80">{p}</p>
                ))}
              </div>
              {relatedGuides.length > 0 && (
                <p className="mt-3 text-sm text-brand-muted">
                  Buying guide:{' '}
                  {relatedGuides.map((g, i) => (
                    <React.Fragment key={g.slug}>
                      {i > 0 && ' · '}
                      <Link to={guidePath(g)} className="text-brand-leaf hover:underline">{g.name}</Link>
                    </React.Fragment>
                  ))}
                </p>
              )}
              <div className="mt-6 max-w-xl">
                <SearchBox variant="hero" initialValue={search} {...searchState} shopEmpty={shopEmpty} onSubmitQuery={runSearch} />
              </div>
            </div>
          ) : (
            <div className="mt-4 grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] md:items-end">
              <div className="min-w-0">
                {categoryTitle}
                <p className="mt-3 text-[15px] text-brand-muted max-w-2xl leading-relaxed">{introParas[0]}</p>
                {relatedGuides.length > 0 && (
                  <p className="mt-3 text-sm text-brand-muted">
                    Buying guide:{' '}
                    {relatedGuides.map((g, i) => (
                      <React.Fragment key={g.slug}>
                        {i > 0 && ' · '}
                        <Link to={guidePath(g)} className="text-brand-leaf hover:underline">{g.name}</Link>
                      </React.Fragment>
                    ))}
                  </p>
                )}
              </div>
              <SearchBox variant="hero" initialValue={search} {...searchState} shopEmpty={shopEmpty} onSubmitQuery={runSearch} />
            </div>
          )}
        </div>
      </section>

      {/* ── Tabs — the category nav: "All", the designations, the top categories.
          One row with its height from the first paint (SA-18). ── */}
      <ShopTabRow selected={tabs.find((tab) => tab.selected)?.label ?? ''}>
        {tabs.map((tab) => (
          <ShopTab
            key={`${tab.kind} ${tab.id}`}
            to={tabAddress(tab)}
            selected={tab.selected}
            removable={tab.removable}
            onClick={tab.kind === 'designation' ? designationClick(tab.id, tab.selected) : linkToCatalog}
          >
            {tab.label}
          </ShopTab>
        ))}
      </ShopTabRow>

      {/* ── Catalog ── */}
      <section id="catalog" className="scroll-mt-[125px] px-4 md:px-12 lg:px-20 pt-3 pb-10 md:pt-5">
        <div className="max-w-7xl mx-auto">
          {/* Sub-categories: a line of their own, only in a category that has some. */}
          {!noControls && drillChildren.length > 0 && (
            <nav aria-label="Sub-categories" className="mb-2">
              <ul className="flex gap-x-6 overflow-x-auto overscroll-x-contain no-scrollbar">
                {drillChildren.map((ch) => (
                  <li key={ch.id} className="shrink-0">
                    <Link to={hrefFor(ch.id)} className="inline-flex h-11 items-center text-sm font-medium text-brand-forest underline decoration-brand-forest/30 underline-offset-4 hover:decoration-brand-forest focus-visible:!outline-offset-[-2px]">
                      {ch.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
            {/* Filters. While the list loads, its column is kept and stays empty. */}
            {!noControls && gridLoading && <div aria-hidden="true" className="hidden lg:block lg:col-span-3" />}
            {!noControls && !gridLoading && (
              <aside className={`lg:col-span-3 ${filtersOpen ? 'fixed inset-0 z-50 bg-brand-paper overflow-y-auto px-5 pt-5 pb-28 lg:static lg:z-auto lg:bg-transparent lg:overflow-visible lg:p-0' : 'hidden lg:block'}`}>
                <div className="lg:sticky lg:top-36 space-y-7">
                  <div className="flex justify-between items-center border-b border-brand-forest">
                    <h2 className="font-display italic text-lg text-brand-forest py-2">Filters</h2>
                    <div className="flex items-center gap-2">
                      {activeCount > 0 && (
                        <button type="button" onClick={clearAll} className="inline-flex min-h-11 items-center text-[13px] font-medium text-brand-leaf underline decoration-brand-leaf/40 underline-offset-4">Clear all</button>
                      )}
                      <button type="button" onClick={() => setFiltersOpen(false)} className="lg:hidden inline-flex size-11 -mr-3 items-center justify-center text-brand-forest" aria-label="Close filters">
                        <X size={20} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {originFacets.length > 0 && (
                    <FacetGroup title="Origin">
                      {originFacets.map(([o, n]) => (
                        <FacetRow key={o} label={o} count={n} checked={origins.has(o)} onToggle={() => toggleOrigin(o)} />
                      ))}
                    </FacetGroup>
                  )}

                  {tagGroups.map(({ kind, title, rows }) => (
                    <FacetGroup key={kind} title={title}>
                      {rows.map(([slug, { label, count }]) => (
                        <FacetRow key={slug} label={label} count={count} checked={tagSlugs.has(slug)} onToggle={() => toggleTag(slug)} />
                      ))}
                    </FacetGroup>
                  ))}

                  <FacetGroup title="Max price">
                    <input type="range" aria-label="Maximum price" aria-valuetext={priceLabel} min={MIN_MAX_PRICE} max={priceCeil} step={MAX_PRICE_STEP} value={priceVal} onChange={(e) => setPriceDraft(Number(e.target.value))} className="w-full accent-brand-leaf max-lg:h-11 pointer-coarse:h-11" />
                    <div className="flex justify-between font-mono text-xs text-brand-muted mt-1">
                      <span>₹{MIN_MAX_PRICE}</span>
                      <span className="text-brand-forest">{priceLabel}</span>
                    </div>
                  </FacetGroup>

                  <div className="p-5 border border-brand-leaf/20 bg-brand-surface rounded-lg">
                    <p className="eyebrow text-brand-leaf mb-3">For professional kitchens &amp; brands</p>
                    <Link to="/trade" className="btn-ghost min-h-11 !py-2.5 text-sm">Request bulk pricing</Link>
                  </div>
                </div>

                {/* Mobile-only sticky "show results" bar — closes the filter sheet + jumps to the grid */}
                {filtersOpen && (
                  <div className="fixed bottom-0 inset-x-0 z-50 bg-white border-t border-brand-line p-3 lg:hidden">
                    <button
                      onClick={() => { setFiltersOpen(false); requestAnimationFrame(() => document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); }}
                      className="btn-primary w-full !py-3"
                    >
                      Show {filtered.length} result{filtered.length === 1 ? '' : 's'}
                    </button>
                  </div>
                )}
              </aside>
            )}

            {/* Listing */}
            {/* Keyed apart: the lone card is a new block across the page, not the
                listing's nine columns sliding left under the reader. */}
            <div key={noControls ? 'alone' : 'listing'} className={noControls ? 'lg:col-span-12' : 'lg:col-span-9'}>
              {!noControls && (
                <>
                  {/* Filters and Sort. Their row is there while the list loads, so the cards do not move. */}
                  <div className={`flex items-center justify-between gap-3 ${gridLoading ? 'invisible' : ''}`}>
                    <button type="button" onClick={() => setFiltersOpen(true)} className="lg:hidden inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-brand-ink/50 px-4 text-sm font-medium text-brand-forest touch-manipulation active:bg-brand-band">
                      <Filter size={14} aria-hidden="true" /> Filters{panelCount > 0 && ` (${panelCount})`}
                    </button>
                    <label className="ml-auto flex min-w-0 items-center gap-2.5 text-sm font-medium text-brand-forest">
                      Sort
                      <select value={sortKey} onChange={(e) => setFilters({ sort: e.target.value as SortKey })} className="h-11 min-w-0 rounded-lg border border-brand-ink/50 bg-white px-3 text-base font-normal text-brand-ink">
                        {SORT_KEYS.map((k) => <option key={k} value={k}>{SORT_LABELS[k]}</option>)}
                      </select>
                    </label>
                  </div>
                  {/* The count is in a status region that is on the page before its words, so a change is read out. */}
                  <div className="mt-3 mb-4 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
                    <p role="status" className="eyebrow whitespace-nowrap">{gridLoading ? '' : productCount(filtered.length, PRODUCTS.length, !noFilters)}</p>
                    {search && <Chip label={`"${search}"`} onRemove={clearSearch} />}
                    {[...origins].map((o) => <Chip key={o} label={o} onRemove={() => toggleOrigin(o)} />)}
                    {[...tagSlugs].map((s) => <Chip key={s} label={tagLabel(s)} onRemove={() => toggleTag(s)} />)}
                    {maxRupees !== null && <Chip label={priceLabel} onRemove={() => setFilters({ maxRupees: null })} />}
                  </div>
                  <h2 className="sr-only">Products</h2>
                </>
              )}

              {gridLoading ? (
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="card">
                      <div className="aspect-[4/3] skeleton" />
                      <div className="p-5 space-y-3"><div className="h-3 w-2/3 skeleton rounded" /><div className="h-5 w-1/2 skeleton rounded" /><div className="h-4 w-1/3 skeleton rounded mt-6" /></div>
                    </div>
                  ))}
                </div>
              ) : gridFailed ? (
                <LoadFailed onRetry={retryFailed} />
              ) : shopEmpty ? (
                // Half a screen high, so what follows it stays below the fold as it was under the grey cards.
                <ShopNotOpen className="flex min-h-[50svh] flex-col justify-center py-20 bg-brand-surface" />
              ) : emptyCategory ? (
                <div className="py-20 px-6 text-center border border-dashed border-brand-line rounded-xl bg-brand-surface">
                  <p className="font-display italic text-2xl text-brand-leaf mb-6">Nothing from {activeCategory!.name} right now</p>
                  <div className="flex flex-wrap gap-3 justify-center">
                    <Link to="/shop" className="btn-primary text-sm">Shop all ingredients</Link>
                    {relatedGuides.map((g) => <Link key={g.slug} to={guidePath(g)} className="btn-ghost text-sm">{g.name} guide</Link>)}
                  </div>
                </div>
              ) : filtered.length === 0 ? (
                search ? (
                  <RequestProduct query={search} onClear={clearAll}>
                    {stockedCategories.length > 0 && (
                      <div className="mb-6">
                        <p id="try-a-category" className="text-sm text-brand-muted mb-3">{TRY_A_CATEGORY}</p>
                        <ul aria-labelledby="try-a-category" className="flex flex-wrap justify-center gap-2">
                          {stockedCategories.map((c) => (
                            <li key={c.id}>
                              <Link to={categoryPath(c)} onClick={linkToCatalog} className="inline-flex min-h-11 items-center rounded-full border border-brand-line bg-white px-4 text-[13px] font-medium text-brand-forest hover:border-brand-forest transition-colors">{c.name}</Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </RequestProduct>
                ) : (
                  <div className="py-28 text-center border border-dashed border-brand-line rounded-xl bg-brand-surface">
                    <p className="font-display italic text-2xl text-brand-leaf mb-2">Nothing matches yet</p>
                    <p className="text-brand-muted text-sm mb-6">Try loosening a filter or two.</p>
                    <button onClick={clearAll} className="btn-primary text-sm">Clear all filters</button>
                  </div>
                )
              ) : (
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6">
                  {filtered.map((p, i) => <ProductCard key={p.id} product={p} index={i} />)}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── Trust band: under the products, so the first card shows sooner on a phone (SF-06). ── */}
      <TrustBand />

      {editorial && activeCategory && (
        <section aria-labelledby="category-faq" className="max-w-3xl mx-auto px-6 pb-4">
          <h2 id="category-faq" className="font-display text-3xl text-brand-forest mb-6">Frequently asked questions</h2>
          <div className="divide-y divide-brand-line border-y border-brand-line">
            {editorial.faqs.map((f) => (
              <div key={f.q} className="py-5">
                <h3 className="font-display font-bold text-lg text-brand-forest">{f.q}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-brand-ink/80">{f.a}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {!categorySlug && <ComingSoonRow products={PRODUCTS} />}
      {!categorySlug && (
        <section aria-label="About this catalogue" className="max-w-3xl mx-auto px-6 pb-8">
          {shopSeoBelowGrid().map((paragraph) => (
            <p key={paragraph} className="text-sm leading-relaxed text-brand-muted">{paragraph}</p>
          ))}
        </section>
      )}

    </div>
  );
};

// ── helpers ──
const isNew = (p: { tags?: { slug: string }[] }) => (p.tags ?? []).some((t) => t.slug === 'new-arrival') ? 1 : 0;
function slugKindLabel(products: { tags?: { slug: string; label: string }[] }[], slug: string): string | undefined {
  for (const p of products) for (const t of p.tags ?? []) if (t.slug === slug) return t.label;
  return undefined;
}

/** One group of filters: a fieldset whose legend is its heading. */
const FacetGroup: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <fieldset className="min-w-0 pb-6 border-b border-brand-line">
    <legend><h3 className="eyebrow">{title}</h3></legend>
    <div className="mt-3.5 space-y-1.5">{children}</div>
  </fieldset>
);

/** One filter: a checkbox, read out with its name, its number and checked or not. */
const FacetRow: React.FC<{ label: string; count: number; checked: boolean; onToggle: () => void }> = ({ label, count, checked, onToggle }) => (
  <label className="flex items-center gap-2.5 py-1 max-lg:min-h-11 pointer-coarse:min-h-11 cursor-pointer group">
    <span className="relative grid size-4 flex-shrink-0 place-items-center">
      <input type="checkbox" checked={checked} onChange={onToggle} className="peer size-4 appearance-none rounded border-[1.5px] border-brand-muted bg-white transition-colors checked:border-brand-forest checked:bg-brand-forest forced-colors:appearance-auto" />
      <svg aria-hidden="true" className="pointer-events-none absolute hidden peer-checked:block forced-colors:!hidden" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
    </span>
    <span className={`text-sm flex-1 ${checked ? 'text-brand-forest font-medium' : 'text-brand-forest/80'} group-hover:text-brand-leaf transition-colors`}>{label}</span>
    <span className="font-mono text-xs text-brand-muted tabular-nums">{count}</span>
  </label>
);

const Chip: React.FC<{ label: string; onRemove: () => void }> = ({ label, onRemove }) => (
  <span className="inline-flex items-center gap-1 pl-3 pr-1 py-1 bg-brand-forest text-white rounded-full text-[12px]">
    {label}
    <button onClick={onRemove} aria-label={`Remove ${label}`} className="size-6 rounded-full bg-white/20 flex items-center justify-center hover:bg-white/35 transition-colors">
      <X size={11} aria-hidden="true" />
    </button>
  </span>
);
