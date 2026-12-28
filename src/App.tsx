import { BrowserRouter as Router, Routes, Route, Link, useLocation, useNavigationType, Navigate } from 'react-router-dom';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef } from 'react';
import { Navigation } from './components/Navigation';
import { CartDrawer } from './components/CartDrawer';
import { AddedBar } from './components/AddedBar';
import { CookieBanner, CookieSettingsButton } from './components/CookieBanner';
import { StorefrontAnalytics } from './components/StorefrontAnalytics';
import { QuickOrderDock } from './components/QuickOrderDock';
import { AuthLinkRedirect } from './components/AuthLinkRedirect';
import { AuthLinkErrorNotice } from './components/AuthLinkErrorNotice';
import { SignupConfirmedNotice } from './components/SignupConfirmedNotice';
import { AuthPending, useAuth } from './context/AuthContext';
import { safeRedirectPath } from './lib/apiAuth';
import { applyMeta, useSeo } from './lib/seo';
import { notFoundMeta, staticPageMeta } from './seo/meta';
import { useStoreConfig } from './lib/storeConfig';
import { setPageAddress, trackPageView } from './lib/analytics';
import { useScrollMemory } from './lib/scrollMemory';
import { onPageTitle } from './lib/pageTitle';
import { browserChunkStorage, clearChunkReloadGuard } from './lib/chunkLoad';
import { dropServerText, keptServerText } from './lib/serverText';
import { GUIDE_LINKS, guidePath } from './content/guideIndex';
import { BRAND, LEGAL_NAME, SOCIAL_LINKS } from './seo/site';
import { SupportContactLink } from './components/SupportContact';
import { LegalFooter } from './components/LegalFooter';
import { FooterShopLinks, footerLinkToTop } from './components/FooterShopLinks';
// The homepage is eagerly imported as the above-the-fold experience.
import { Home } from './pages/Home';

// All other routes are code-split — they ship as separate chunks loaded
// on first navigation, dramatically shrinking the initial JS payload.
const Shop             = lazy(() => import('./pages/Shop').then(m => ({ default: m.Shop })));
const ProductDetail    = lazy(() => import('./pages/ProductDetail').then(m => ({ default: m.ProductDetail })));
const Guide            = lazy(() => import('./pages/Guide').then(m => ({ default: m.Guide })));
const Guides           = lazy(() => import('./pages/Guide').then(m => ({ default: m.Guides })));
const ThirtySixSteps   = lazy(() => import('./pages/ThirtySixSteps').then(m => ({ default: m.ThirtySixSteps })));
const LotPassport      = lazy(() => import('./pages/LotPassport').then(m => ({ default: m.LotPassport })));
const Recipes          = lazy(() => import('./pages/Recipes').then(m => ({ default: m.Recipes })));
const Partnerships     = lazy(() => import('./pages/Partnerships').then(m => ({ default: m.Partnerships })));
const Trade            = lazy(() => import('./pages/Trade').then(m => ({ default: m.Trade })));
const Impact           = lazy(() => import('./pages/Impact').then(m => ({ default: m.Impact })));
const AuthPage           = lazy(() => import('./pages/Auth').then(m => ({ default: m.AuthPage })));
const Checkout           = lazy(() => import('./pages/Checkout').then(m => ({ default: m.Checkout })));
const QuickOrder         = lazy(() => import('./pages/QuickOrder').then(m => ({ default: m.QuickOrder })));
const Account            = lazy(() => import('./pages/Account').then(m => ({ default: m.Account })));
const ResetPassword      = lazy(() => import('./pages/ResetPassword').then(m => ({ default: m.ResetPasswordPage })));
const AccountOrderDetail = lazy(() => import('./pages/AccountOrderDetail').then(m => ({ default: m.AccountOrderDetail })));
const AccountInvoice     = lazy(() => import('./pages/AccountInvoice').then(m => ({ default: m.AccountInvoice })));
const AccountCreditNote  = lazy(() => import('./pages/AccountCreditNote').then(m => ({ default: m.AccountCreditNote })));
const Track              = lazy(() => import('./pages/Track').then(m => ({ default: m.Track })));
const Privacy            = lazy(() => import('./pages/Privacy').then(m => ({ default: m.Privacy })));
const Terms              = lazy(() => import('./pages/Terms').then(m => ({ default: m.Terms })));
const InfoPage           = lazy(() => import('./pages/Info').then(m => ({ default: m.InfoPage })));
const BakingNote         = lazy(() => import('./pages/BakingNote').then(m => ({ default: m.BakingNote })));
const CartPage           = lazy(() => import('./pages/Cart').then(m => ({ default: m.CartPage })));

function ScrollToTop() {
  const visit = useLocation();
  const { pathname, hash, search } = visit;
  // Back and Forward return to the same place; the rules below are for links.
  const wentBack = useScrollMemory(visit, useNavigationType());
  const cfg = useStoreConfig();

  // Head for static routes (content, legal, utility pages) from the shared
  // table in src/seo/meta.ts — the same values api/render.ts sent. Pages with
  // data (home, shop, category, product, guides, 404) call useSeo themselves.
  useEffect(() => {
    const meta = staticPageMeta(pathname, cfg);
    if (meta) applyMeta(meta, pathname);
  }, [pathname, cfg]);

  // Moving between shop listings (/shop ⇄ /shop/category/…) is a filter
  // change, not a new page: the Shop scrolls itself to the grid, so don't yank
  // the window back to the top here (this effect runs after its layout effect).
  const prevPath = useRef(pathname);
  useEffect(() => {
    const isListing = (p: string) => p === '/shop' || p.startsWith('/shop/category/');
    const withinShop = isListing(prevPath.current) && isListing(pathname);
    prevPath.current = pathname;
    if (wentBack.current || (withinShop && !hash)) return;

    // Honor a #hash anchor (e.g. /36-steps#quality).
    // Routes are lazy-loaded, so poll briefly for the target to exist,
    // then smooth-scroll to it; otherwise fall back to top.
    if (hash) {
      const id = hash.slice(1);
      let tries = 0;
      const tryScroll = () => {
        const el = document.getElementById(id);
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
        if (tries++ < 25) setTimeout(tryScroll, 60);
        else window.scrollTo(0, 0);
      };
      tryScroll();
    } else {
      window.scrollTo(0, 0);
    }
  }, [pathname, hash]);

  // GA pageview per client-side navigation, sent once the page has set its own
  // title (lib/pageTitle.ts). A page that sets none in time is counted under
  // the brand name, not the previous page's title. The address for other events
  // changes at once. (Cancelling also dedupes StrictMode's dev re-run.)
  // Its deps are deliberately different from the scroll effect: a query change
  // such as /shop?q=… is a new pageview for analytics, but must NOT re-trigger
  // the scroll-to-top that would yank the page out from under a filter change.
  useEffect(() => {
    const path = pathname + search;
    const cancel = onPageTitle(pathname, (titled) => {
      if (titled) setPageAddress(path);
      trackPageView(path, titled ? undefined : BRAND);
    });
    setPageAddress(path);
    return cancel;
  }, [pathname, search]);

  return null;
}

/**
 * Sits inside the route Suspense so the effect runs only after that route's
 * lazy chunk has committed. A chunk 404 never gets here, and the reload guard
 * stays set. The next successful route clears it. The first page being there
 * also ends the server text's stay: later moves show the loading mark.
 */
function ChunkReloadSettled() {
  useEffect(() => {
    clearChunkReloadGuard(browserChunkStorage());
    dropServerText();
  }, []);
  return null;
}

/**
 * The server's own text for this address, on screen until the first page's
 * file has loaded: the same node the visitor is already reading, moved here in
 * the commit that empties #root, so no frame is blank and nothing in it moves.
 * The site's header and footer are on the page by now, so the server's copies
 * keep their room but are not shown, read out or tabbed to a second time, and
 * its <main> is no second main landmark inside the site's own.
 * Taken off the page when this unmounts, which is also what an error screen does.
 */
function ServerText({ node }: { node: HTMLElement }) {
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    node.dataset.kept = '';
    for (const copy of node.querySelectorAll<HTMLElement>(':scope > header, :scope > footer')) copy.inert = true;
    node.querySelector(':scope > main')?.setAttribute('role', 'none');
    place.current?.append(node);
    return () => node.remove();
  }, [node]);
  return <div ref={place} className="min-h-svh" />;
}

// While a route chunk loads. On the first load that is the server's text; on
// every later move, a lightweight branded mark. A full screen high either way,
// so the footer stays below the fold: at 60vh it showed under the mark, then
// jumped away when the page arrived (SA-18).
const RouteFallback = () => {
  const serverText = keptServerText();
  if (serverText) return <ServerText node={serverText} />;
  return (
    <div data-loading className="min-h-svh flex items-center justify-center pt-20">
      <div className="flex flex-col items-center gap-4">
        <div className="size-10 rounded-full border-2 border-brand-leaf/30 border-t-brand-leaf animate-spin" />
        <p className="text-xs uppercase tracking-widest font-bold text-brand-muted">Loading…</p>
      </div>
    </div>
  );
};

// Branded 404 for unknown URLs (the server already answered with HTTP 404).
const NOT_FOUND_META = notFoundMeta();
const NotFound = () => {
  useSeo(NOT_FOUND_META);
  return (
    <div className="min-h-[70vh] pt-28 px-6 flex flex-col items-center justify-center text-center">
      <p className="eyebrow text-brand-leaf mb-3">Error 404</p>
      <h1 className="text-4xl md:text-5xl mb-5">Page not found.</h1>
      <p className="text-brand-muted mb-8 max-w-md">This page moved or never existed. Let's get you back to the good stuff.</p>
      <div className="flex flex-wrap gap-3 justify-center">
        <a href="/shop" className="btn-primary !px-8 !py-4">Browse the shop</a>
        <a href="/ingredients" className="btn-ghost !px-8 !py-4">Ingredient guides</a>
      </div>
    </div>
  );
};

/** /account/orders has no list of its own. Signed-out visitors go to sign-in
 *  and come back to /account. The return path is a same-site path only. */
function AccountOrdersRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <AuthPending />;
  const dest = safeRedirectPath('/account', '/');
  if (!user) return <Navigate to={`/auth?redirect=${encodeURIComponent(dest)}`} replace />;
  return <Navigate to={dest} replace />;
}

export default function App() {
  return (
    <Router>
      <ScrollToTop />
      <AuthLinkRedirect />
      <SignupConfirmedNotice />
      <AuthLinkErrorNotice />
      <div className="min-h-screen selection:bg-brand-leaf selection:text-brand-paper">
        <Navigation />
        <CartDrawer />
        <AddedBar />
        <CookieBanner />
        <StorefrontAnalytics />
        <QuickOrderDock />
        <main>
          <Suspense fallback={<RouteFallback />}>
            <ChunkReloadSettled />
            <Routes>
              <Route path="/" element={<Home />} />

              {/* Primary IA */}
              <Route path="/shop" element={<Shop />} />
              <Route path="/shop/category/:categorySlug" element={<Shop />} />
              <Route path="/shop/:id" element={<ProductDetail />} />
              <Route path="/ingredients" element={<Guides />} />
              <Route path="/ingredients/:slug" element={<Guide />} />
              {/* Ingredient Notes. /ingredients stays the family library. */}
              <Route path="/guides" element={<BakingNote />} />
              <Route path="/guides/:slug" element={<BakingNote />} />
              <Route path="/quick-order" element={<QuickOrder />} />
              <Route path="/36-steps" element={<ThirtySixSteps />} />
              {/* Lot passport: answers "not found" until SHOW_LOT_PASSPORT is on (database-side). */}
              <Route path="/lot/:lotCode" element={<LotPassport />} />
              <Route path="/recipes" element={<Recipes />} />
              <Route path="/recipes/:slug" element={<Recipes />} />
              <Route path="/partnerships" element={<Partnerships />} />
              <Route path="/trade" element={<Trade />} />
              <Route path="/impact" element={<Impact />} />

              {/* Commerce flow. /cart is the same browser cart as the drawer, noindex. */}
              <Route path="/cart" element={<CartPage />} />
              <Route path="/checkout" element={<Checkout />} />

              {/* Auth */}
              <Route path="/auth" element={<AuthPage />} />
              {/* /cms is gone. The admin is its own site, admin.coco36.com. */}
              <Route path="/cms" element={<Navigate to="/" replace />} />

              {/* Customer account + order history */}
              <Route path="/account/reset-password"        element={<ResetPassword />} />
              <Route path="/account"                       element={<Account />} />
              <Route path="/account/orders"                element={<AccountOrdersRedirect />} />
              <Route path="/account/orders/:id"            element={<AccountOrderDetail />} />
              <Route path="/account/orders/:id/invoice"    element={<AccountInvoice />} />
              <Route path="/account/orders/:id/credit-notes/:cnId" element={<AccountCreditNote />} />

              {/* Shipment tracking */}
              <Route path="/track/:awb" element={<Track />} />

              {/* Company + policies. Head metadata is STATIC_PAGES in src/seo/meta.ts. */}
              <Route path="/about" element={<InfoPage path="/about" />} />
              <Route path="/contact" element={<InfoPage path="/contact" />} />
              <Route path="/faq" element={<InfoPage path="/faq" />} />
              <Route path="/shipping" element={<InfoPage path="/shipping" />} />
              <Route path="/returns" element={<InfoPage path="/returns" />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/terms" element={<Terms />} />

              {/* Legacy redirects */}
              <Route path="/traceability" element={<Navigate to="/36-steps" replace />} />
              <Route path="/catalog" element={<Navigate to="/shop" replace />} />
              <Route path="/catalog/:id" element={<ProductDetail />} />
              <Route path="/index.html" element={<Navigate to="/" replace />} />

              {/* 404 — unknown URLs */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </main>

        {/* FOOTER */}
        <footer id="site-footer" className="bg-brand-forest text-white px-6 md:px-12 lg:px-20 pt-16 pb-10 mt-8 print:hidden">
          <div className="max-w-7xl mx-auto">
            <div className="grid grid-cols-2 md:grid-cols-6 gap-10 mb-12" onClick={(e) => footerLinkToTop(e)}>
              {/* Brand col */}
              <div className="col-span-2">
                <div className="flex items-center gap-3 mb-5">
                  <img src="/coco36-floral-48.png" srcSet="/coco36-floral-48.png 1x, /coco36-floral-96.png 2x" width={44} height={44} alt="" className="size-11" />
                  <div className="leading-none">
                    <div className="font-display text-2xl font-semibold">
                      COCO<span className="text-brand-gold italic">36</span>
                    </div>
                    <div className="text-[10px] uppercase tracking-[0.24em] opacity-60 mt-1 font-medium">From crop to craft</div>
                  </div>
                </div>
                <p className="text-sm text-white/70 leading-relaxed max-w-xs mb-6">
                  Baking ingredients from select origins, bought direct from named makers and estates.
                </p>
                {/* Real profile links only (src/seo/site.ts SOCIAL_LINKS — the same
                    list feeds Organization.sameAs). rel="me" ties them to the site. */}
                {SOCIAL_LINKS.length > 0 && (
                  <ul className="flex gap-4 text-sm text-white/70">
                    {SOCIAL_LINKS.map((s) => (
                      <li key={s.url}>
                        <a href={s.url} target="_blank" rel="me noopener noreferrer" className="hover:text-brand-leaf-bright transition-colors">{s.label}</a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Nav columns */}
              <div>
                <h4 className="text-xs uppercase tracking-widest font-bold text-brand-leaf-bright mb-5">Shop</h4>
                <FooterShopLinks />
              </div>
              <div>
                <h4 className="text-xs uppercase tracking-widest font-bold text-brand-leaf-bright mb-5">Guides</h4>
                <ul className="space-y-3 text-sm text-white/70">
                  <li><Link to="/guides" className="hover:text-brand-leaf-bright transition-colors">Baking notes</Link></li>
                  <li><Link to="/recipes" className="hover:text-brand-leaf-bright transition-colors">Recipes</Link></li>
                  {GUIDE_LINKS.map((g) => (
                    <li key={g.slug}><Link to={guidePath(g)} className="hover:text-brand-leaf-bright transition-colors">{g.name}</Link></li>
                  ))}
                </ul>
              </div>
              <div>
                <h4 className="text-xs uppercase tracking-widest font-bold text-brand-leaf-bright mb-5">Brand</h4>
                <ul className="space-y-3 text-sm text-white/70">
                  <li><Link to="/about" className="hover:text-brand-leaf-bright transition-colors">About</Link></li>
                  <li><Link to="/36-steps" className="hover:text-brand-leaf-bright transition-colors">36 Steps</Link></li>
                  <li><Link to="/impact" className="hover:text-brand-leaf-bright transition-colors">Impact</Link></li>
                  <li><Link to="/ingredients" className="hover:text-brand-leaf-bright transition-colors">Ingredient Guides</Link></li>
                  <li><Link to="/contact" className="hover:text-brand-leaf-bright transition-colors">Contact</Link></li>
                  <li><Link to="/faq" className="hover:text-brand-leaf-bright transition-colors">FAQ</Link></li>
                  <li><Link to="/shipping" className="hover:text-brand-leaf-bright transition-colors">Shipping</Link></li>
                  <li><Link to="/returns" className="hover:text-brand-leaf-bright transition-colors">Returns</Link></li>
                </ul>
              </div>
              <div>
                <h4 className="text-xs uppercase tracking-widest font-bold text-brand-leaf-bright mb-5">Business</h4>
                <ul className="space-y-3 text-sm text-white/70">
                  <li><Link to="/partnerships" className="hover:text-brand-leaf-bright transition-colors">Partnerships</Link></li>
                  <li><Link to="/trade" className="hover:text-brand-leaf-bright transition-colors">Trade &amp; Wholesale</Link></li>
                  <li><Link to="/guides/how-to-buy-wholesale-baking-ingredients-india" className="hover:text-brand-leaf-bright transition-colors">Wholesale guide</Link></li>
                  <li><Link to="/auth" className="hover:text-brand-leaf-bright transition-colors">Sign in</Link></li>
                </ul>
              </div>
            </div>

            {/* white/70 on forest is about 6.5:1; the old white/50 was about 4.2:1. */}
            <div className="pt-8 border-t border-white/10 text-xs text-white/70">
              <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
                <div>© {new Date().getFullYear()} {LEGAL_NAME}</div>
                <div className="flex flex-wrap gap-x-6 gap-y-2 justify-center sm:justify-end font-medium">
                  <a href="/about" className="hover:text-brand-leaf-bright transition-colors">About</a>
                  <a href="/contact" className="hover:text-brand-leaf-bright transition-colors">Contact</a>
                  <a href="/faq" className="hover:text-brand-leaf-bright transition-colors">FAQ</a>
                  <a href="/shipping" className="hover:text-brand-leaf-bright transition-colors">Shipping</a>
                  <a href="/returns" className="hover:text-brand-leaf-bright transition-colors">Returns</a>
                  <a href="/privacy" className="hover:text-brand-leaf-bright transition-colors">Privacy</a>
                  <CookieSettingsButton className="hover:text-brand-leaf-bright transition-colors" />
                  <a href="/terms" className="hover:text-brand-leaf-bright transition-colors">Terms</a>
                  <SupportContactLink className="hover:text-brand-leaf-bright transition-colors" />
                </div>
              </div>
              <LegalFooter />
            </div>
          </div>
        </footer>
      </div>
    </Router>
  );
}
