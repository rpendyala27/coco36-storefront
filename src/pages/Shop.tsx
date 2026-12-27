import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ChevronDown, ChevronRight, X, Filter,
  LayoutGrid, Flame, Sparkles, Star, type LucideIcon,
} from 'lucide-react';
import { ProductCard } from '../components/ProductCard';
import { SearchBox } from '../components/SearchBox';
import { LoadFailed } from '../components/LoadFailed';
import { ShopNotOpen } from '../components/ShopNotOpen';
import { RequestProduct } from '../components/RequestProduct';
import { TrustBand } from '../components/TrustBand';
import { ValueProps } from '../components/ValueProps';
import { Breadcrumbs } from '../components/Breadcrumbs';
import type { TagKind } from '../types';
import { useProducts } from '../hooks/useProducts';
import { useCategories } from '../hooks/useCategories';
import { useStoreConfig } from '../lib/storeConfig';
import { imageUrl, imageSrcSet } from '../lib/img';
import { CATEGORY_ALIASES, categoryAliasTarget, categoryPath } from '../lib/productPath';
import { categoryListingMeta, categoryPage } from '../content/categoryPages';
import { SHOP_LEDE, shopSeoBelowGrid } from '../content/shopIntro';
import { ShopPromises } from '../components/ShopPromises';
import { ComingSoonRow } from '../components/ComingSoonRow';
import { browseCategories, listingIntro, productsInCategory, stockedRootCategories } from '../lib/catalog';
import { designationBrowseTiles } from '../lib/designationTiles';
import { readTagSlugs, withTagSlugs } from '../lib/shopTags';
import { MAX_PRICE_STEP, MIN_MAX_PRICE, SORT_KEYS, SORT_LABELS, readShopFilters, withShopFilters, type ShopFilters } from '../lib/shopFilters';
import { matchesSearch, withCategoryText } from '../lib/catalogSearch';
import { useSeo } from '../lib/seo';
import { NOINDEX, categoryCrumbs, notFoundMeta, shopMeta } from '../seo/meta';
import { GUIDE_LINKS, guidePath } from '../content/guideIndex';

const TILE_ICON: Record<string, LucideIcon> = {
  bestseller: Flame,
  'new-arrival': Sparkles,
  'limited-edition': Star,
};
const tileIcon = (slug: string): LucideIcon => TILE_ICON[slug] ?? Sparkles;

// Tag filter groups, derived from tag.kind (no hardcoded slug lists). `designation`
// renders as badges (on the card), so it's excluded from filters.
const FILTER_KINDS: TagKind[] = ['certification', 'dietary', 'use_case'];
const KIND_TITLES: Record<string, string> = {
  certification: 'Certifications',
  dietary:       'Dietary',
  use_case:      'Use &amp; application',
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
 * clean, self-canonical, crawlable page. Tiles, pills and the subcategory
 * trail are real <a href> links.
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
  const [sortOpen, setSortOpen]       = useState(false);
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

  // Browse by designation (bestseller / new-arrival) — the tile analogue of a
  // category. It starts from the whole shop, without the search and the tags.
  const selectDesignation = (slug: string) => {
    const params = withTagSlugs(withShopFilters(addressNow(), { designation: slug }), []);
    params.delete('q');
    navigate(shopHref('/shop', params), { replace: !categorySlug && !search });
    scrollToCatalog();
  };

  // Redirect-to-catalog: flag the intent; the scroll runs in a layout effect
  // AFTER the filtered grid re-renders, so the target position is stable (no
  // mid-animation clamp) and clears the full sticky stack (header + browse bar).
  const pendingCatalogScroll = useRef(false);
  // Redirect to the catalog. The strip is already collapsed to pills the moment
  // a filter is set (stripStuck), so it stays stable through the scroll and
  // won't flicker back to tiles.
  const scrollToCatalog = () => { pendingCatalogScroll.current = true; };
  /** The same for a link. One opened in a new tab leaves this page where it is. */
  const linkToCatalog = (e: React.MouseEvent) => {
    if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) scrollToCatalog();
  };

  // Scroll to the catalog AFTER the pills + filtered grid commit — a single,
  // stable scroll (no correction needed now that the strip pre-collapses).
  // #catalog's scroll-margin-top clears the sticky stack (header + pill bar).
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

  const categoryTiles = useMemo(() => browseCategories(tree, PRODUCTS), [tree, PRODUCTS]);
  // Pill bar: stocked roots only (F21), plus the active one so it stays highlighted.
  const stockedCategories = useMemo(() => stockedRootCategories(tree, PRODUCTS), [tree, PRODUCTS]);
  const pillCategories = tree.roots.filter((c) => c.id === categoryId || stockedCategories.includes(c));
  // The tile strip is the category nav now (the old pill row is gone), so it
  // stays visible whether or not something is selected.
  const showTiles = (categoryTiles.length + designationTiles.length) > 0;

  // Collapse-on-scroll: the browse strip shows image tiles at rest and
  // condenses to a compact pill bar once it freezes under the header. A
  // sentinel ABOVE the strip drives it — its position doesn't move when the
  // strip's own height changes, so the collapse can't retrigger itself.
  const stripSentinelRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  // Collapse the tall image-tile rail to a slim pill bar once it freezes under
  // the header, so it stops holding ~40% of the viewport while the grid scrolls.
  // Driven by a scroll listener reading the sentinel's live position — a plain,
  // deterministic check (the previous IntersectionObserver silently never
  // re-collapsed). The sentinel sits ABOVE the rail, so collapsing the rail
  // can't move it and retrigger the check. 96px ≈ just below the 80px header.
  useEffect(() => {
    const el = stripSentinelRef.current;
    if (!el) return;
    const update = () => setStuck(el.getBoundingClientRect().top < 96);
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [showTiles]);

  // The strip is collapsed (pills) whenever the user has scrolled past it OR a
  // browse filter is active — so selecting a category keeps it condensed with
  // the active pill, and it never flickers back to tiles while browsing.
  const stripStuck = stuck || !!(categoryId || designation || search);

  // Keep the selected pill in view within the horizontal pill bar (block:nearest
  // so it only pans the bar, never the page).
  useEffect(() => {
    if (!stripStuck) return;
    document
      .querySelector('section[aria-label="Shop by category"] :is([aria-pressed="true"], [aria-current="page"])')
      ?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [stripStuck, categoryId, designation]);

  const breadcrumb   = categoryId ? tree.ancestorsOf(categoryId) : [];
  const drillChildren = categoryId ? tree.childrenOf(categoryId) : [];
  const tagLabel = (slug: string) => slugKindLabel(PRODUCTS, slug) ?? slug;
  const activeCount = (categoryId ? 1 : 0) + (designation ? 1 : 0) + origins.size + tagSlugs.size + (maxRupees !== null ? 1 : 0);
  // "Shop all" is active only when the catalog is truly unfiltered (incl. origin/
  // tag/price/search), and clicking it resets everything.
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
  // The filters go away with the grid: the phone sheet must not come back open.
  useEffect(() => { if (gridFailed) setFiltersOpen(false); }, [gridFailed]);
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
  const relatedGuides = activeCategory
    ? GUIDE_LINKS.filter((g) => g.shopCategorySlug === activeCategory.slug || g.match.categorySlugs.includes(activeCategory.slug))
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
          relative z-20: keeps the search dropdown above the strip below. ── */}
      <section className="relative z-20 bg-brand-surface border-b border-brand-line">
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
              <h1 className="font-display text-3xl md:text-5xl leading-[1.05] text-brand-forest">
                {activeCategory ? activeCategory.name : 'Shop all ingredients'}
              </h1>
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
                <h1 className="font-display text-3xl md:text-5xl leading-[1.05] text-brand-forest">
                  {activeCategory ? activeCategory.name : 'Shop all ingredients'}
                </h1>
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

      {/* ── Browse strip — the category nav. Frozen (sticky) under the header so
          it's reachable without scrolling up. "All" resets; active tile gets a
          ring; clicking the active tile deselects (show-all). The subcategory
          drill nav rides inside the same sticky unit. ── */}
      {/* Sentinel above the strip — drives the tiles→pills collapse without flicker. */}
      {showTiles && <div ref={stripSentinelRef} aria-hidden="true" className="h-px w-full" />}
      {showTiles && (
        <div className="sticky top-20 z-30 bg-brand-paper/95 backdrop-blur-md border-b border-brand-line">
          <section aria-label="Shop by category" className="max-w-7xl mx-auto px-4 md:px-12 lg:px-20 py-2.5">
            {/* Tiles ⇄ pill-bar collapse. INSTANT swap — no height-tween
                animation. A framer `layout` tween here juddered/shook on
                scroll (transform-based FLIP squishes the content); a crisp
                swap is the reliable choice on real devices. */}
            {stripStuck && (
              <div className="flex gap-2 overflow-x-auto no-scrollbar">
                <NavPill active={noFilters} to={allHref}><LayoutGrid size={12} strokeWidth={2.5} /> Shop all</NavPill>
                {designationTiles.map((d) => {
                  const Icon = tileIcon(d.slug);
                  return (
                    <NavPill key={d.slug} gold active={designation === d.slug} onClick={() => (designation === d.slug ? setFilters({ designation: null }) : selectDesignation(d.slug))}>
                      <Icon size={12} strokeWidth={2.5} /> {d.label}
                    </NavPill>
                  );
                })}
                {pillCategories.map((c) => {
                  const active = breadcrumb[0]?.id === c.id;
                  return (
                    <NavPill key={c.id} active={active} to={hrefFor(active ? null : c.id)} onClick={active ? undefined : linkToCatalog}>{c.name}</NavPill>
                  );
                })}
              </div>
            )}
            {!stripStuck && (
              <div className="flex gap-3 md:gap-4 items-center">
                {/* Shop all / Bestsellers / New arrivals — vertical pill stack (equal width, centred) */}
                <div className="flex flex-col items-stretch justify-center gap-2 shrink-0">
                  <NavPill active={noFilters} to={allHref}><LayoutGrid size={12} strokeWidth={2.5} /> Shop all</NavPill>
                  {designationTiles.map((d) => {
                    const Icon = tileIcon(d.slug);
                    return (
                      <NavPill key={d.slug} gold active={designation === d.slug} onClick={() => (designation === d.slug ? setFilters({ designation: null }) : selectDesignation(d.slug))}>
                        <Icon size={12} strokeWidth={2.5} /> {d.label}
                      </NavPill>
                    );
                  })}
                </div>
                {/* Category image tiles — horizontal scroll. py-1.5/pl-1.5: interior room so the active ring-offset isn't clipped by overflow-x scroll */}
                <div className="flex gap-3 overflow-x-auto no-scrollbar snap-x py-1.5 pl-1.5 min-w-0">
                  {categoryTiles.map((c) => {
                    const active = breadcrumb[0]?.id === c.id;
                    return (
                      <Link
                        key={c.id}
                        to={hrefFor(active ? null : c.id)}
                        onClick={active ? undefined : linkToCatalog}
                        aria-label={`Shop ${c.name}`}
                        aria-current={active ? 'page' : undefined}
                        className={`group relative shrink-0 w-40 md:w-44 aspect-[4/3] rounded-xl overflow-hidden text-left snap-start transition-shadow ${active ? 'ring-2 ring-brand-forest ring-offset-2 ring-offset-brand-paper' : 'border border-brand-line hover:ring-2 hover:ring-brand-forest/30 hover:ring-offset-2 hover:ring-offset-brand-paper'}`}
                      >
                        <img src={imageUrl(c.imageUrl!, 360)} srcSet={imageSrcSet(c.imageUrl!, [200, 360, 520])} sizes="(min-width: 768px) 176px, 160px" alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.04]" />
                        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-brand-forest-deep/80 to-transparent pt-7 pb-2 px-2.5">
                          <span className="font-display font-bold text-[12px] uppercase tracking-[0.06em] text-white leading-tight">{c.name}</span>
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Subcategory drill nav — inside the frozen unit, shown only while
                inside a category branch with depth or children. */}
            {categoryId && (breadcrumb.length > 1 || drillChildren.length > 0) && (
              <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar text-[12px]">
                {breadcrumb.map((c, i) => (
                  <React.Fragment key={c.id}>
                    {i > 0 && <ChevronRight size={12} className="text-brand-muted shrink-0" />}
                    <Link
                      to={hrefFor(c.id)}
                      aria-current={c.id === categoryId ? 'page' : undefined}
                      className={`shrink-0 ${c.id === categoryId ? 'text-brand-forest font-semibold' : 'text-brand-muted hover:text-brand-forest'}`}
                    >
                      {c.name}
                    </Link>
                  </React.Fragment>
                ))}
                {drillChildren.length > 0 && (
                  <>
                    <span className="text-brand-line px-1 shrink-0">|</span>
                    {drillChildren.map((ch) => (
                      <Link
                        key={ch.id}
                        to={hrefFor(ch.id)}
                        className="shrink-0 px-2.5 py-1 rounded-full border border-brand-line text-brand-forest hover:border-brand-forest transition-colors"
                      >
                        {ch.name}
                      </Link>
                    ))}
                  </>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ── Catalog ── */}
      <section id="catalog" className="scroll-mt-36 px-4 md:px-12 lg:px-20 pt-5 pb-10 md:py-10">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12">
          {/* Filters */}
          {!gridFailed && (
          <aside className={`lg:col-span-3 ${filtersOpen ? 'fixed inset-0 z-50 bg-brand-paper overflow-y-auto px-5 pt-5 pb-28 lg:static lg:z-auto lg:bg-transparent lg:overflow-visible lg:p-0' : 'hidden lg:block'}`}>
            <div className="lg:sticky lg:top-40 space-y-7">
              <div className="flex justify-between items-center pb-2 border-b border-brand-forest">
                <h3 className="font-display italic text-lg text-brand-forest">Filters</h3>
                <div className="flex items-center gap-4">
                  {activeCount > 0 && (
                    <button onClick={clearAll} className="text-[13px] font-medium text-brand-leaf border-b border-brand-leaf/40">Clear all</button>
                  )}
                  <button onClick={() => setFiltersOpen(false)} className="lg:hidden text-brand-forest p-1 -mr-1" aria-label="Close filters">
                    <X size={20} />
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
                <input type="range" aria-label="Max price" min={MIN_MAX_PRICE} max={priceCeil} step={MAX_PRICE_STEP} value={priceVal} onChange={(e) => setPriceDraft(Number(e.target.value))} className="w-full accent-[#4e7d24]" />
                <div className="flex justify-between font-mono text-xs text-brand-muted mt-1">
                  <span>₹{MIN_MAX_PRICE}</span>
                  <span className="text-brand-forest">₹{priceVal.toLocaleString('en-IN')}+</span>
                </div>
              </FacetGroup>

              <div className="p-5 border border-brand-leaf/20 bg-brand-surface rounded-lg">
                <p className="eyebrow text-brand-leaf mb-2">For trade</p>
                <p className="text-[13px] text-brand-muted leading-relaxed mb-3">Bulk pricing, custom blends and volume terms for verified kitchens &amp; brands.</p>
                <a href="/trade" className="eyebrow text-brand-forest hover:text-brand-leaf transition-colors">Apply for trade →</a>
              </div>
            </div>

            {/* Mobile-only sticky "show results" bar — closes the filter sheet + jumps to the grid */}
            {filtersOpen && !gridLoading && (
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
          <div className={gridFailed ? 'lg:col-span-12' : 'lg:col-span-9'}>
            {!gridFailed && (
            <div className="flex justify-between items-center gap-4 mb-4 md:mb-6 flex-wrap min-h-9">
              <div className="flex gap-2 flex-wrap items-center">
                <button onClick={() => setFiltersOpen(!filtersOpen)} className="lg:hidden flex items-center gap-2 px-3 py-1.5 border border-brand-line rounded-full text-[12px] font-medium">
                  <Filter size={12} /> Filters {activeCount > 0 && `(${activeCount})`}
                </button>
                {search && <Chip label={`"${search}"`} onRemove={clearSearch} />}
                {activeCategory && <Chip label={activeCategory.name} onRemove={() => navigate(hrefFor(null))} />}
                {activeDesignation && <Chip label={activeDesignation.label} onRemove={() => setFilters({ designation: null })} />}
                {[...origins].map((o) => <Chip key={o} label={o} onRemove={() => toggleOrigin(o)} />)}
                {[...tagSlugs].map((s) => <Chip key={s} label={tagLabel(s)} onRemove={() => toggleTag(s)} />)}
              </div>
              <div className="flex items-center gap-4 flex-shrink-0">
                {!gridLoading && <span className="eyebrow whitespace-nowrap">{filtered.length} of {PRODUCTS.length}</span>}
                <div className="relative">
                  <button onClick={() => setSortOpen(!sortOpen)} aria-expanded={sortOpen} className="flex items-center gap-2 px-4 py-2 border border-brand-line rounded-full text-[13px] font-medium hover:border-brand-forest transition-all">
                    Sort · {SORT_LABELS[sortKey]} <ChevronDown size={13} className={sortOpen ? 'rotate-180' : ''} />
                  </button>
                  {sortOpen && (
                    <div className="absolute right-0 top-full mt-2 w-52 bg-white border border-brand-line rounded-xl shadow-[0_8px_24px_rgba(0,0,0,0.13)] z-30 overflow-hidden">
                      {SORT_KEYS.map((k) => (
                        <button key={k} onClick={() => { setFilters({ sort: k }); setSortOpen(false); }} aria-pressed={sortKey === k} className={`w-full text-left px-4 py-2.5 text-[13px] hover:bg-brand-surface transition-colors ${sortKey === k ? 'text-brand-leaf font-semibold' : 'text-brand-forest'}`}>
                          {SORT_LABELS[k]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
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
              <ShopNotOpen />
            ) : emptyCategory ? (
              <div className="py-20 px-6 text-center border border-dashed border-brand-line rounded-xl bg-brand-surface">
                <p className="font-display italic text-2xl text-brand-leaf mb-2">Nothing from {activeCategory!.name} right now</p>
                <p className="text-brand-muted text-sm mb-6 max-w-md mx-auto">This category is between lots. Browse what is in stock, or read up on these ingredients in the meantime.</p>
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

      <ValueProps cfg={cfg} />
    </div>
  );
};

// ── helpers ──
const isNew = (p: { tags?: { slug: string }[] }) => (p.tags ?? []).some((t) => t.slug === 'new-arrival') ? 1 : 0;
function slugKindLabel(products: { tags?: { slug: string; label: string }[] }[], slug: string): string | undefined {
  for (const p of products) for (const t of p.tags ?? []) if (t.slug === slug) return t.label;
  return undefined;
}

/** Compact nav pill — the condensed (frozen-strip) form of a browse tile.
 *  With `to` it is a real link (categories, "Shop all"); without, a toggle
 *  button (designation filters). */
const NavPill: React.FC<{ active: boolean; gold?: boolean; onClick?: () => void; to?: string; children: React.ReactNode }> = ({ active, gold, onClick, to, children }) => {
  const className = `flex-shrink-0 inline-flex items-center justify-start gap-2 px-3.5 py-1.5 rounded-full text-[12px] md:text-[13px] font-semibold border whitespace-nowrap transition-colors ${
    active
      ? (gold ? 'bg-brand-gold text-brand-ink border-brand-gold' : 'bg-brand-forest text-white border-brand-forest')
      : 'bg-brand-surface text-brand-forest border-brand-line hover:border-brand-forest'
  }`;
  return to
    ? <Link to={to} onClick={onClick} aria-current={active ? 'page' : undefined} className={className}>{children}</Link>
    : <button onClick={onClick} aria-pressed={active} className={className}>{children}</button>;
};

const FacetGroup: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="pb-6 border-b border-brand-line">
    <h4 className="eyebrow mb-3.5" dangerouslySetInnerHTML={{ __html: title }} />
    <div className="space-y-1.5">{children}</div>
  </div>
);

const FacetRow: React.FC<{ label: string; count: number; checked: boolean; onToggle: () => void }> = ({ label, count, checked, onToggle }) => (
  <button onClick={onToggle} aria-pressed={checked} className="w-full flex items-center gap-2.5 py-1 max-lg:min-h-11 pointer-coarse:min-h-11 text-left group">
    <span className={`size-4 rounded flex items-center justify-center flex-shrink-0 transition-colors ${checked ? 'bg-brand-forest' : 'border-[1.5px] border-brand-line'}`}>
      {checked && (<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>)}
    </span>
    <span className={`text-sm flex-1 ${checked ? 'text-brand-forest font-medium' : 'text-brand-forest/80'} group-hover:text-brand-leaf transition-colors`}>{label}</span>
    <span className="font-mono text-xs text-brand-muted tabular-nums">{count}</span>
  </button>
);

const Chip: React.FC<{ label: string; onRemove: () => void }> = ({ label, onRemove }) => (
  <span className="inline-flex items-center gap-1 pl-3 pr-1 py-1 bg-brand-forest text-white rounded-full text-[12px]">
    {label}
    <button onClick={onRemove} aria-label={`Remove ${label}`} className="size-6 rounded-full bg-white/20 flex items-center justify-center hover:bg-white/35 transition-colors">
      <X size={11} aria-hidden="true" />
    </button>
  </span>
);
