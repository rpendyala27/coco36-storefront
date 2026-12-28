import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { CheckDelivery } from '../components/CheckDelivery';
import type * as React from 'react';
import { Minus, Plus, ShoppingBag, ChevronDown, Check, Leaf, Truck, HandCoins, FileText, Network, BookOpen, ArrowRight } from 'lucide-react';
import { Link, Navigate, useParams, useNavigate } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import type { ProductSize } from '../types';
import { ProductCard } from '../components/ProductCard';
import { LoadFailed } from '../components/LoadFailed';
import { CertStamp } from '../components/CertStamp';
import { isFssaiClaim } from '../lib/fssai';
import { formatMoney } from '../lib/currency';
import { useProduct, useProducts } from '../hooks/useProducts';
import { useCategories } from '../hooks/useCategories';
import { useStoreConfig } from '../lib/storeConfig';
import { allPacksOut, canBuy, isComingSoon, liveSizes, sizeAvailability } from '../lib/availability';
import { limitNote, lineCap, shortAddNote, stepQuantity } from '../lib/stock';
import { useLiveStock } from '../lib/liveStock';
import { freeShippingOnLabel, reportIssuesLabel, shipsInLabel } from '../content/policyLabels';
import { dispatchWindow } from '../seo/site';
import { BULK_GUIDE_LABEL, bulkGuideHref } from '../content/bulkGuideLink';
import { useSeo } from '../lib/seo';
import { goneMeta, notFoundMeta, productCrumbs, productMeta } from '../seo/meta';
import { GUIDE_LINKS, guidePath, productsForGuide } from '../content/guideIndex';
import { productPage } from '../content/productPages';
import { ProductRichText as Rich } from '../components/ProductRichText';
import { ProductGallery } from '../components/ProductGallery';
import { STICKY_BUY_OFFSET } from '../components/CookieBanner';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { DesignationBadges } from '../components/DesignationBadges';
import { GoodForChips } from '../components/GoodForChips';
import { NotifyMe } from '../components/NotifyMe';
import { isSoldOut, productBadges } from '../lib/badges';
import { trackViewItem } from '../lib/analytics';

const countryOf = (origin: string) => (origin.split('·')[0] ?? '').trim() || origin;

export const ProductDetail = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { addItem, items, stock, maxQty } = useCart();
  const { product, resolution, error, retry } = useProduct(id);
  const { products, error: listError, retry: retryList } = useProducts();
  const { tree, error: treeError, retry: retryTree } = useCategories();
  const cfg = useStoreConfig();
  // Live sellable units for this product's packs (R13). Null until known.
  const liveStock = useLiveStock(product ? product.sizes.map((s) => s.id) : []);

  const [selectedSizeId, setSelectedSizeId] = useState('');
  const [quantity, setQuantity] = useState(1);
  /** The last press of Add to bag, when it added fewer than asked: which button, which pack, and why. */
  const [short, setShort] = useState<{ at: 'page' | 'sticky'; sizeId: string; note: string } | null>(null);
  const [showSticky, setShowSticky] = useState(false);
  const [open, setOpen] = useState({ description: true, details: false, certs: false, dietary: false });
  const primaryAddRef = useRef<HTMLDivElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (product && !product.sizes.some((s) => s.id === selectedSizeId)) {
      setSelectedSizeId(product.sizes[0]?.id ?? '');
    }
  }, [product, selectedSizeId]);

  // Reveal the sticky buy-bar only once the primary Add-to-bag button has
  // scrolled up out of view (behind the fixed 80px header) — never while it's
  // still on screen, so the two identical CTAs never stack.
  useEffect(() => {
    const el = primaryAddRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => setShowSticky(!e.isIntersecting && e.boundingClientRect.top < 80),
      { rootMargin: '-80px 0px 0px 0px', threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [product]);

  // The desktop cookie card sits in the corner the sticky button uses. Publish
  // the bar's height while it shows, so the card moves up above it.
  useLayoutEffect(() => {
    const el = stickyRef.current;
    if (!el) return undefined;
    const root = document.documentElement;
    const apply = () => root.style.setProperty(STICKY_BUY_OFFSET, `${el.offsetHeight}px`);
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty(STICKY_BUY_OFFSET);
    };
  }, [showSticky, product?.id]);

  // Title, description, canonical, OG and Product + BreadcrumbList JSON-LD —
  // the same PageMeta the server rendered for this URL (src/seo/meta.ts).
  const meta = useMemo(() => {
    if (product) return productMeta(product, tree, cfg);
    if (resolution?.kind === 'gone') return goneMeta();
    if (resolution?.kind === 'not-found') return notFoundMeta();
    return null;
  }, [product, resolution, tree, cfg]);
  useSeo(meta);

  // One view_item per pack the visitor is looking at. The timeout is cleared
  // on a strict-mode remount so the landing view is not sent twice. Quantity
  // stays 1: changing the stepper is not a new view.
  const viewedSize = product
    ? (product.sizes.find((s) => s.id === selectedSizeId) ?? product.sizes[0])
    : undefined;
  useEffect(() => {
    if (!product || !viewedSize?.sku) return undefined;
    const line = {
      sku: viewedSize.sku,
      name: product.name,
      variant: viewedSize.label,
      unitPricePaise: viewedSize.priceInPaise,
      quantity: 1,
    };
    const t = setTimeout(() => trackViewItem(line), 0);
    return () => clearTimeout(t);
  }, [product?.id, product?.name, viewedSize?.sku, viewedSize?.label, viewedSize?.priceInPaise]);

  // The ingredient guide this product belongs to, for the "read the guide" link.
  const guide = useMemo(
    () => (product ? GUIDE_LINKS.find((g) => productsForGuide(g, [product], tree).length > 0) : undefined),
    [product, tree],
  );

  const related = useMemo(
    () => (product ? products.filter((p) => p.category === product.category && p.id !== product.id).slice(0, 4) : []),
    [product, products],
  );

  // Legacy URL (/shop/<slug>-<uuid>, bare UUID, old static slug): the server
  // already 301s these; this covers in-app links from a stale cart or bookmark.
  if (resolution?.kind === 'redirect') return <Navigate to={resolution.to} replace />;

  // Not a 404: the read failed, so the head stays as the server sent it (SA-04).
  if (error) {
    const retryFailed = () => {
      retry?.();
      if (listError) retryList?.();
      if (treeError) retryTree?.();
    };
    return (
      <div className="min-h-screen pt-28 px-6 max-w-7xl mx-auto">
        <LoadFailed onRetry={retryFailed} />
      </div>
    );
  }

  // The page's own paddings, gaps and type sizes, with a line where the
  // breadcrumb will be (two on a phone, where the trail wraps), so the photo
  // and the title do not move when the product arrives (SA-11).
  // A screen reader hears "Loading…", as on a guide; the grey shapes say nothing.
  if (!resolution) {
    const line = 'skeleton inline-block rounded';
    return (
      <div className="bg-brand-paper pt-20 min-h-screen">
        <div aria-hidden="true" className="max-w-7xl mx-auto px-4 md:px-8 lg:px-12 pt-6">
          <p className="eyebrow flex flex-col gap-y-1">
            <span className={`${line} w-full sm:w-80`}>&nbsp;</span>
            <span className={`${line} w-1/2 sm:hidden`}>&nbsp;</span>
          </p>
        </div>
        <div aria-hidden="true" className="max-w-7xl mx-auto px-4 md:px-8 lg:px-12 py-5 md:py-8 grid grid-cols-1 lg:grid-cols-2 gap-6 md:gap-10 lg:gap-16 items-start">
          <div className="aspect-square skeleton rounded-2xl border border-brand-line" />
          <div>
            <p className="eyebrow mb-3"><span className={`${line} w-1/3`}>&nbsp;</span></p>
            <p className="font-display text-[2rem] sm:text-4xl md:text-5xl leading-[1.02]"><span className={`${line} w-2/3`}>&nbsp;</span></p>
            <div className="flex items-baseline mt-4 pb-4 md:mt-6 md:pb-6 border-b border-brand-line">
              <span className={`${line} w-32 font-display font-bold text-4xl`}>&nbsp;</span>
            </div>
            <div className="mt-5 md:mt-7 h-[3.25rem] w-full max-w-md skeleton rounded-full" />
          </div>
        </div>
        {/* After the shapes: the page's own first two blocks then take over the same two nodes, in place. */}
        <p role="status" className="sr-only">Loading…</p>
      </div>
    );
  }

  // The server answered this URL with 410 (gone) or 404 (not found).
  if (!product) {
    const gone = resolution.kind === 'gone';
    return (
      <div className="min-h-screen pt-28 px-6 text-center">
        <p className="eyebrow text-brand-leaf mb-3">{gone ? 'Discontinued' : 'Error 404'}</p>
        <h1 className="text-4xl mb-4">{gone ? 'This product is no longer available.' : 'Product not found.'}</h1>
        <p className="text-brand-muted mb-8 max-w-md mx-auto">
          {gone ? 'We have stopped selling it. Have a look at what is in the shop now.' : 'We could not find that product. It may have moved.'}
        </p>
        <div className="flex flex-wrap gap-3 justify-center">
          <Link to="/shop" className="btn-primary inline-flex">Browse the shop</Link>
          <Link to="/ingredients" className="btn-ghost inline-flex">Ingredient guides</Link>
        </div>
      </div>
    );
  }

  // The page copy and badges read each pack's in-stock flag: give them the live answer.
  const liveProduct = { ...product, sizes: liveSizes(product.sizes, liveStock) };
  const page = productPage(liveProduct);
  const selectedSize    = product.sizes.find((s) => s.id === selectedSizeId) ?? product.sizes[0];
  const qtyCap = lineCap(liveStock, selectedSize?.id ?? '', maxQty);
  const shownQty = stepQuantity(quantity, 0, qtyCap);
  const atQtyCap = qtyCap !== undefined && qtyCap >= 1 && shownQty >= qtyCap;
  const qtyNote = limitNote(liveStock, selectedSize?.id ?? '', shownQty, maxQty);
  const totalPricePaise = (selectedSize?.priceInPaise ?? 0) * shownQty;
  // Driven by tag.kind (like Shop/ProductCard) — no hardcoded slug sets.
  const certTags        = (product.tags ?? []).filter((t) => t.kind === 'certification' && !isFssaiClaim(t.slug, t.label));
  const dietaryTags     = (product.tags ?? []).filter((t) => t.kind === 'dietary' && !isFssaiClaim(t.slug, t.label));
  const markTags        = [...certTags, ...dietaryTags];
  const designationChips = productBadges(liveProduct);
  // "Coming soon" is said once, on the photo; the other chips stay under the title too.
  const titleChips       = designationChips.filter((chip) => chip.slug !== 'coming-soon');
  // One availability answer drives the gallery wash, size buttons, Add to bag,
  // Buy now, the sticky bar and Notify me (F16, R13).
  const soldOut         = allPacksOut(product, liveStock); // image wash, as before
  const comingSoon      = isComingSoon(product);
  const buyable         = canBuy(product, selectedSize, liveStock);

  /** Adds to the bag and, when that was fewer than asked, says so by the button that was pressed. */
  const addToBag = (size: ProductSize, at: 'page' | 'sticky') => {
    const added = addItem(product, size, shownQty);
    const inCart = (items.find((i) => i.productId === product.id && i.sizeId === size.id)?.quantity ?? 0) + added;
    const note = shortAddNote({ asked: shownQty, added, stock, sizeId: size.id, inCart, maxQty });
    setShort(note ? { at, sizeId: size.id, note } : null);
  };
  const shortNote = (at: 'page' | 'sticky') => (short?.at === at && short.sizeId === selectedSize?.id ? short.note : null);
  const pageNote = shortNote('page') ?? qtyNote;
  const stickyNote = shortNote('sticky');

  const handleAddToCart = () => { if (buyable && selectedSize) addToBag(selectedSize, 'page'); };
  const handleStickyAdd = () => { if (buyable && selectedSize) addToBag(selectedSize, 'sticky'); };
  // At the limit nothing is added, but the packs are already in the cart: checkout either way.
  const buyNow = (size: ProductSize) => {
    // This page stays up while checkout loads: a double tap must not add a second pack.
    if (window.location.pathname === '/checkout') return;
    addItem(product, size, shownQty, { open: false });
    navigate('/checkout');
  };
  const handleBuyNow    = () => { if (buyable && selectedSize) buyNow(selectedSize); };
  const step = (delta: number) => { setQuantity(stepQuantity(shownQty, delta, qtyCap)); setShort(null); };
  const toggle = (k: keyof typeof open) => setOpen((s) => ({ ...s, [k]: !s[k] }));

  // Brand line, "Good for" and the marks, then the intro. A wide screen shows
  // them above the size buttons, as before. A phone shows them after the PIN
  // check, so the price and the button sit in the first screen and a half.
  // Each width renders one copy; the other is display:none, so it is out of
  // the tab order and the accessibility tree.
  const info = (
    <>
      <p className="mt-3 text-sm text-brand-muted">By <span className="text-brand-forest font-medium">{product.brand}</span></p>
      <GoodForChips tags={product.tags} />

      {/* Cert + dietary marks — stamp icons, same iconography as cards + trust band */}
      {markTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 mt-5 text-brand-forest">
          {markTags.map((t) => (
            <span key={t.slug} className="inline-flex items-center gap-2">
              <CertStamp slug={t.slug} label={t.label} size={28} title={false} />
              <span className="font-display font-bold text-[10px] uppercase tracking-[0.08em] text-brand-forest/80">{t.label}</span>
            </span>
          ))}
        </div>
      )}
    </>
  );
  // Answer-first intro when this URL has editorial copy; otherwise the catalogue sentence.
  const intro = page ? (
    <div className="mt-6 max-w-[65ch] space-y-3">
      {page.intro.map((para, i) => (
        <p key={i} className="text-[15px] leading-relaxed text-brand-muted"><Rich text={para} /></p>
      ))}
    </div>
  ) : product.description ? (
    <p className="text-[15px] leading-relaxed text-brand-muted mt-6 max-w-[60ch]">{product.description}</p>
  ) : null;

  return (
    <div className="bg-brand-paper pt-20 min-h-screen">
      {/* Breadcrumb — same crumbs as the BreadcrumbList JSON-LD */}
      <div className="max-w-7xl mx-auto px-4 md:px-8 lg:px-12 pt-6">
        <Breadcrumbs crumbs={productCrumbs(product, tree)} />
      </div>

      {/* Main */}
      <div className="max-w-7xl mx-auto px-4 md:px-8 lg:px-12 py-5 md:py-8 grid grid-cols-1 lg:grid-cols-2 gap-6 md:gap-10 lg:gap-16 items-start">
        <ProductGallery product={product} chips={designationChips} soldOut={soldOut} />

        {/* Buy panel */}
        <div>
          <p className="eyebrow text-brand-leaf mb-3">{product.category} · {countryOf(product.origin)}</p>
          <h1 className="font-display text-[2rem] sm:text-4xl md:text-5xl leading-[1.02] text-brand-forest">{page?.h1 ?? product.name}</h1>
          <DesignationBadges chips={titleChips} variant="inline" />
          <div className="max-md:hidden">{info}</div>

          {/* Price */}
          <div className="flex items-baseline gap-2 mt-4 pb-4 md:mt-6 md:pb-6 border-b border-brand-line">
            <span className="font-display font-bold text-4xl text-brand-forest">{formatMoney(selectedSize?.priceInPaise ?? 0)}</span>
            {selectedSize && <span className="text-sm text-brand-muted">/ {selectedSize.label}</span>}
          </div>

          <div className="max-md:hidden">{intro}</div>

          {/* Size selector */}
          {product.sizes.length > 1 && (
            <div className="mt-5 md:mt-7">
              <div className="eyebrow mb-2 md:mb-3">Size</div>
              <div className="flex flex-wrap gap-2.5">
                {product.sizes.map((s) => {
                  const sel = selectedSizeId === s.id;
                  // Coming soon packs stay selectable (price per size); sold-out ones don't.
                  const out = sizeAvailability(product, s, liveStock) === 'sold_out';
                  return (
                    <button
                      key={s.id}
                      onClick={() => setSelectedSizeId(s.id)}
                      disabled={out}
                      className={`flex flex-col items-start px-4 py-2.5 rounded-xl border transition-all ${
                        sel ? 'border-brand-leaf bg-brand-surface ring-2 ring-brand-leaf/15' : 'border-brand-line hover:border-brand-forest'
                      } ${out ? 'opacity-40 cursor-not-allowed line-through' : ''}`}
                    >
                      <span className="text-sm font-semibold text-brand-forest">{s.label}</span>
                      <span className="text-[11px] text-brand-muted">{formatMoney(s.priceInPaise)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Qty + add */}
          <div ref={primaryAddRef} className="flex gap-3 mt-5 md:mt-7 flex-wrap">
            {selectedSize && !buyable ? (
              <NotifyMe productKey={product.id} productName={product.name} comingSoon={comingSoon} className="!px-6 !py-3.5" />
            ) : (
              <>
                <div className="flex items-center border border-brand-line rounded-full px-1.5">
                  <button type="button" onClick={() => step(-1)} className="size-10 flex items-center justify-center text-brand-forest hover:text-brand-leaf" aria-label="Decrease quantity"><Minus size={15} strokeWidth={2.5} /></button>
                  <span className="min-w-8 text-center font-semibold tabular-nums">{shownQty}</span>
                  <button type="button" onClick={() => step(1)} disabled={atQtyCap} className="size-10 flex items-center justify-center text-brand-forest hover:text-brand-leaf disabled:opacity-30" aria-label="Increase quantity"><Plus size={15} strokeWidth={2.5} /></button>
                </div>
                <button onClick={handleAddToCart} className="btn-primary flex-1 min-w-[200px] max-sm:gap-1 max-sm:!px-2 whitespace-nowrap !py-3.5">
                  <ShoppingBag size={15} /> Add to bag · {formatMoney(totalPricePaise)}
                </button>
                <button onClick={handleBuyNow} className="btn-ghost !py-3.5 px-7">Buy now</button>
              </>
            )}
          </div>
          <div role="status">{buyable && pageNote && <p className="mt-2 text-xs font-bold text-amber-700">{pageNote}</p>}</div>

          <div className="mt-5">
            <CheckDelivery variantIds={selectedSize ? [selectedSize.id] : []} />
          </div>

          {/* Ship note: only for a pack that can be bought today */}
          {buyable && (
            <p className="flex items-center gap-2 text-[13px] text-brand-muted mt-5">
              <Truck size={15} strokeWidth={1.75} className="text-brand-leaf shrink-0" />
              <span><span className="text-brand-forest font-medium">{shipsInLabel(dispatchWindow(cfg))}</span> · {freeShippingOnLabel(cfg)} · {reportIssuesLabel(cfg)}</span>
            </p>
          )}

          <div className="md:hidden">{info}{intro}</div>

          {page && page.sections.length > 0 && (
            <div className="mt-8 space-y-6">
              {page.sections.map((section) => (
                <section key={section.heading}>
                  <h2 className="font-display text-2xl text-brand-forest">{section.heading}</h2>
                  {section.paragraphs.map((para, i) => (
                    <p key={i} className="mt-2 text-[15px] leading-relaxed text-brand-muted"><Rich text={para} /></p>
                  ))}
                </section>
              ))}
            </div>
          )}

          {page && page.related.length > 0 && (
            <nav aria-label="Related pages" className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm">
              {page.related.map((link) => (
                <Link key={link.href} to={link.href} className="text-brand-leaf hover:underline">{link.label}</Link>
              ))}
            </nav>
          )}

          {/* Accordions */}
          <div className="mt-9">
            {!page && !product.description && (
              <Acc title="Description" open={open.description} onToggle={() => toggle('description')}>
                <p>No description available for this lot yet.</p>
              </Acc>
            )}
            <Acc title="Details" open={open.details} onToggle={() => toggle('details')}>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-12">
                {[
                  ['Brand', product.brand],
                  ['Origin', product.origin],
                  ['Category', product.category],
                  ['SKU', selectedSize?.sku],
                  ['Sizes', product.sizes.map((s) => s.label).join(', ')],
                ].filter(([, v]) => v).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 py-3 border-b border-brand-line/60">
                    <dt className="text-sm text-brand-muted">{k}</dt>
                    <dd className="text-sm font-medium text-brand-forest text-right">{v}</dd>
                  </div>
                ))}
              </dl>
            </Acc>
            <Acc title="Certifications" open={open.certs} onToggle={() => toggle('certs')}>
              {certTags.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {certTags.map((t) => (
                    <span key={t.slug} className="inline-flex items-center gap-1.5 font-display font-bold text-[11px] uppercase tracking-[0.06em] text-brand-leaf bg-brand-surface border border-brand-line px-2.5 py-1.5 rounded">
                      <Check size={11} strokeWidth={3} /> {t.label}
                    </span>
                  ))}
                </div>
              ) : (
                <p>Certifications for this product are set by our sourcing team and shown here when available.</p>
              )}
              <p className="text-[12px] text-brand-muted mt-3">Certification documents shared on request.</p>
            </Acc>
            {dietaryTags.length > 0 && (
              <Acc title="Dietary" open={open.dietary} onToggle={() => toggle('dietary')}>
                <div className="flex flex-wrap gap-2">
                  {dietaryTags.map((t) => (
                    <span key={t.slug} className="inline-flex items-center gap-1.5 font-display font-bold text-[11px] uppercase tracking-[0.06em] text-brand-forest bg-brand-surface border border-brand-line px-2.5 py-1.5 rounded">
                      <Leaf size={11} strokeWidth={2} /> {t.label}
                    </span>
                  ))}
                </div>
              </Acc>
            )}
          </div>

          {/* For trade — persistent secondary conversion paths (B2B salesperson approach) */}
          <div className="mt-8 rounded-xl border border-brand-line bg-brand-surface p-5">
            <p className="eyebrow text-brand-leaf mb-3">For professional kitchens &amp; brands</p>
            <div className="flex flex-wrap gap-3">
              {bulkGuideHref(product) && (
                <Link to={bulkGuideHref(product)!} className="text-sm text-brand-leaf hover:underline">{BULK_GUIDE_LABEL}</Link>
              )}
              <Link to="/trade" className="btn-ghost !py-2.5 text-sm"><HandCoins size={15} /> Request bulk pricing</Link>
              <Link to="/trade" className="inline-flex items-center gap-2 text-sm font-medium text-brand-forest border border-brand-line rounded-full px-5 py-2.5 hover:border-brand-forest transition-colors"><FileText size={15} /> Request supplier papers</Link>
            </div>
          </div>

          {/* Content clustering — link adjacent resources, build buyer confidence */}
          <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <Link to="/36-steps" className="inline-flex items-center gap-1.5 text-brand-leaf hover:gap-2.5 transition-all"><Network size={15} /> Read about our 36 steps <ArrowRight size={14} /></Link>
            {guide && (
              <Link to={guidePath(guide)} className="inline-flex items-center gap-1.5 text-brand-leaf hover:gap-2.5 transition-all"><BookOpen size={15} /> Read the {guide.name.toLowerCase()} guide <ArrowRight size={14} /></Link>
            )}
          </div>
        </div>
      </div>

      {page && page.faqs.length > 0 && (
        <section aria-labelledby="product-faq" className="max-w-3xl mx-auto px-4 md:px-8 lg:px-12 pt-12">
          <h2 id="product-faq" className="font-display text-3xl text-brand-forest mb-6">Frequently asked questions</h2>
          <div className="divide-y divide-brand-line border-y border-brand-line">
            {page.faqs.map((f) => (
              <div key={f.q} className="py-5">
                <h3 className="font-display font-bold text-lg text-brand-forest">{f.q}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-brand-ink/80"><Rich text={f.a} /></p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Pairs well with */}
      {related.length > 0 && (
        <section className="bg-brand-surface border-t border-brand-line mt-16">
          <div className="max-w-7xl mx-auto px-4 md:px-8 lg:px-12 py-16">
            <h2 className="font-display text-3xl text-brand-forest">Pairs well with</h2>
            <p className="text-sm text-brand-muted mt-1 mb-8">More from {product.category}.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {related.map((p, i) => <ProductCard key={p.id} product={p} index={i} />)}
            </div>
          </div>
        </section>
      )}

      {/* Sticky add-to-bag — meets the buyer at peak intent on scroll */}
      {showSticky && selectedSize && (
        <div ref={stickyRef} data-sticky-buy style={{ bottom: 'var(--cookie-banner-offset, 0px)' }} className="fixed left-0 w-full z-30 bg-white/95 backdrop-blur border-t border-brand-line shadow-[0_-4px_20px_rgba(0,0,0,0.08)]">
          <div className="max-w-7xl mx-auto px-4 md:px-8 lg:px-12 py-3 flex items-center gap-3 sm:gap-4">
            <div className="min-w-0 max-sm:max-w-[48%] sm:flex-1">
              <p className="font-display font-bold text-sm sm:text-lg text-brand-forest truncate">{product.name}</p>
              {/* A long pack label is cut short, never the price. */}
              <p className="flex text-xs text-brand-muted">
                <span className="truncate">{selectedSize.label}</span>
                <span className="sm:hidden shrink-0 whitespace-pre"> · <span className="font-bold text-brand-forest tabular-nums">{formatMoney(totalPricePaise)}</span></span>
              </p>
            </div>
            <span className="max-sm:hidden font-sans font-bold text-xl text-brand-forest tabular-nums">{formatMoney(totalPricePaise)}</span>
            {buyable ? (
              <button onClick={handleStickyAdd} className="btn-primary !py-3 px-8 flex-1 sm:flex-none"><ShoppingBag size={15} /> Add to bag</button>
            ) : (
              <NotifyMe productKey={product.id} productName={product.name} comingSoon={comingSoon} className="!py-3 !px-6 flex-1 sm:flex-none" />
            )}
          </div>
          {/* Full width under the button's row: the row has no room for it on a phone. */}
          <div role="status" className="max-w-7xl mx-auto px-4 md:px-8 lg:px-12">{buyable && stickyNote && <p className="pb-3 text-right text-xs font-bold text-amber-700">{stickyNote}</p>}</div>
        </div>
      )}
    </div>
  );
};

// Accordion row
const Acc: React.FC<{ title: string; open: boolean; onToggle: () => void; children: React.ReactNode }> = ({ title, open, onToggle, children }) => (
  <div className="border-t border-brand-line last:border-b">
    <button onClick={onToggle} className="w-full flex items-center justify-between py-5 text-left">
      <span className="font-display font-bold text-xl text-brand-forest">{title}</span>
      <ChevronDown size={20} className={`text-brand-leaf transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
    {open && <div className="pb-6 text-[15px] leading-relaxed text-brand-muted max-w-[68ch]">{children}</div>}
  </div>
);
