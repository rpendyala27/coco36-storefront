import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Menu, Search, ShoppingBag, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useStoreConfig } from '../lib/storeConfig';
import { freeShippingOnLabel } from '../content/policyLabels';
import { useSearchIndex } from '../hooks/useProducts';
import { SearchBox } from './SearchBox';
import { ProfileDropdown } from './ProfileDropdown';
import { TradeBulkLink } from './TradeBulkLink';
import { MobileMenu } from './MobileMenu';
import { NAV_LINKS } from '../content/navLinks';
import { lockBodyScroll } from '../lib/scrollLock';
import { nextTabStop, pressClosesMenu, rotationAllowed } from '../lib/menuDialog';

// Rotating audience line — lived in the Shop hero, promoted to the topbar.
const AUDIENCES = ['chocolatiers', 'pâtissiers', 'bakers', 'cafés', 'home cooks'];

export const Navigation: React.FC = () => {
  const { user } = useAuth();
  const { itemCount, openCart } = useCart();
  const { products, loaded: indexLoaded, loading: indexLoading, error: indexError, retry: readIndex } = useSearchIndex();
  const cfg = useStoreConfig();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [audienceIdx, setAudienceIdx] = useState(0);

  const header = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuPanel = useRef<HTMLDivElement>(null);
  // False when the menu closes because something else was pressed: focus stays there.
  const returnFocus = useRef(true);
  const { pathname } = useLocation();

  // The word rotates only while someone can see it move and has not asked for less motion.
  useEffect(() => {
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer: ReturnType<typeof setInterval> | undefined;
    const sync = () => {
      clearInterval(timer);
      timer = rotationAllowed({ hidden: document.hidden, reducedMotion: motionQuery.matches })
        ? setInterval(() => setAudienceIdx((i) => (i + 1) % AUDIENCES.length), 2600)
        : undefined;
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    motionQuery.addEventListener('change', sync);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', sync);
      motionQuery.removeEventListener('change', sync);
    };
  }, []);

  // A new page closes the menu, whichever link led there.
  useEffect(() => { setMobileOpen(false); }, [pathname]);

  // While the menu is open it is a modal dialog: the page behind does not
  // scroll, Tab stays inside, Esc closes, and focus goes back to the menu
  // button. The cleanup also runs on unmount, so the scroll lock never outlives it.
  useEffect(() => {
    if (!mobileOpen) return;
    returnFocus.current = true;
    const release = lockBodyScroll();
    const controls = () => Array.from<HTMLElement>(menuPanel.current?.querySelectorAll('a[href], button:not([disabled])') ?? []);
    controls()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMobileOpen(false); return; }
      if (e.key !== 'Tab') return;
      const list = controls();
      const next = nextTabStop(list.length, list.indexOf(document.activeElement as HTMLElement), e.shiftKey);
      if (next === null) return;
      e.preventDefault();
      list[next].focus();
    };
    // The menu does not exist from lg up; a rotated tablet must not stay locked.
    const wide = window.matchMedia('(min-width: 1024px)');
    const onWide = () => { if (wide.matches) setMobileOpen(false); };
    // The header stays clickable above the menu. A press there closes the menu
    // first, so the account dropdown never opens under it or fights the Tab trap.
    const onPress = (e: PointerEvent) => {
      const target = e.target as Node;
      const inHeader = Boolean(header.current?.contains(target));
      const onMenuButton = Boolean(menuButton.current?.contains(target));
      if (pressClosesMenu({ inHeader, onMenuButton })) { returnFocus.current = false; setMobileOpen(false); }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    wide.addEventListener('change', onWide);
    return () => {
      release();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
      wide.removeEventListener('change', onWide);
      if (returnFocus.current) menuButton.current?.focus();
    };
  }, [mobileOpen]);

  // Search and the cart open above the menu; focus must not jump back to the menu button.
  const leaveMenu = () => { returnFocus.current = false; setMobileOpen(false); };
  // A list that could not be read is read again (SA-04).
  const openSearch = () => { leaveMenu(); readIndex?.(); setSearchOpen(true); };

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `text-sm font-medium whitespace-nowrap transition-colors duration-200 pb-1 ${
      isActive ? 'text-brand-leaf border-b-2 border-brand-leaf' : 'text-brand-forest/80 hover:text-brand-leaf'
    }`;

  return (
    <>
      <header ref={header} className="fixed top-0 left-0 w-full z-40 print:hidden">
        {/* Topbar */}
        <div className="h-[30px] bg-brand-forest text-white flex items-center">
          <div className="max-w-7xl w-full mx-auto px-4 md:px-8 lg:px-12 flex items-center justify-between gap-6 font-display font-semibold text-[11px] md:text-xs uppercase tracking-[0.09em] leading-none">
            {/* Left (hero) — positioning leads at the extreme left, on every breakpoint */}
            <span className="truncate text-white/90">
              Specialty baking ingredients
              <span className="hidden lg:inline text-white/50"> · built for </span>
              <span className="hidden lg:inline-block min-w-[7em] text-brand-lime font-bold">{AUDIENCES[audienceIdx]}</span>
            </span>
            {/* Right — value props (md+) */}
            <span className="hidden md:flex items-center gap-2.5 whitespace-nowrap text-white/60 shrink-0">
              <span className="text-white/90">{freeShippingOnLabel(cfg)}</span>
              <span className="hidden lg:inline text-white/25">·</span>
              <span className="hidden lg:inline">Bulk &amp; trade</span>
              <span className="text-white/25">·</span>
              <span>₹ INR</span>
            </span>
          </div>
        </div>

        {/* Header */}
        <nav className="h-[50px] bg-brand-paper border-b border-brand-line flex items-center">
          <div className="max-w-7xl w-full mx-auto px-3 sm:px-4 md:px-8 lg:px-12 grid grid-cols-[minmax(0,auto)_1fr_auto] items-center gap-1 sm:gap-2 md:gap-6 lg:gap-3 xl:gap-6">
            {/* Logo */}
            <NavLink to="/" className="flex items-center gap-2 sm:gap-2.5 min-w-0" aria-label="COCO36 — From crop to craft">
              <img src="/coco36-floral-48.png" srcSet="/coco36-floral-48.png 1x, /coco36-floral-96.png 2x" width={41} height={40} alt="" className="h-9 sm:h-10 w-auto shrink-0" />
              <span className="flex flex-col items-start leading-none">
                <span className="font-display text-[20px] sm:text-[22px] font-semibold tracking-tight text-brand-forest whitespace-nowrap">
                  COCO<span className="text-brand-gold italic">36</span>
                </span>
                <span className="text-[8px] uppercase tracking-[0.26em] text-brand-leaf font-medium mt-1 hidden sm:block">From crop to craft</span>
              </span>
            </NavLink>

            {/* Center nav. Tighter gaps from lg to xl: the full labels and the logo share 1024px (SF-03). */}
            <div className="hidden lg:flex items-center justify-center gap-4 xl:gap-8">
              {NAV_LINKS.map((link) => (
                <NavLink key={link.to} to={link.to} className={linkClass}>{link.label}</NavLink>
              ))}
            </div>

            {/* Right utility */}
            <div className="flex items-center gap-0 sm:gap-2 md:gap-4 lg:gap-2 xl:gap-4 justify-end shrink-0">
              <button onClick={openSearch} className="inline-flex size-11 items-center justify-center text-brand-forest hover:text-brand-leaf transition-colors" aria-label="Search">
                <Search size={18} strokeWidth={1.75} />
              </button>
              {/* Shop is the primary browse link — surface it in the header at
                  the tablet/small-laptop widths where the full center nav has
                  collapsed into the hamburger (md→lg). Hidden at lg+, where the
                  center nav already carries Shop, to avoid a duplicate. */}
              <NavLink to="/shop" className="hidden md:inline-flex lg:hidden items-center py-2.5 text-sm font-medium text-brand-forest hover:text-brand-leaf transition-colors">Shop</NavLink>
              {/* Below sm the Trade link lives in the menu drawer, so the bar fits at 390px (F23). */}
              <TradeBulkLink className="max-sm:!hidden" />
              {user ? (
                <ProfileDropdown />
              ) : (
                <NavLink to="/auth" className="hidden md:inline-flex items-center py-2.5 text-sm font-medium text-brand-forest hover:text-brand-leaf transition-colors">Account</NavLink>
              )}

              {/* Cart */}
              <button onClick={() => { leaveMenu(); openCart(); }} className="relative inline-flex size-11 items-center justify-center text-brand-forest hover:text-brand-leaf transition-colors" aria-label={`Open cart (${itemCount} items)`} aria-haspopup="dialog" data-cart-button>
                <ShoppingBag size={18} strokeWidth={1.75} />
                <AnimatePresence>
                  {itemCount > 0 && (
                    <motion.span
                      key={itemCount}
                      initial={{ scale: 0, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0, opacity: 0 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 25 }}
                      className="absolute top-0.5 right-0.5 min-w-[18px] h-[18px] rounded-full bg-brand-gold text-brand-ink text-[10px] font-bold flex items-center justify-center px-1"
                    >
                      {itemCount > 99 ? '99+' : itemCount}
                    </motion.span>
                  )}
                </AnimatePresence>
              </button>

              <button ref={menuButton} type="button" onClick={() => setMobileOpen(!mobileOpen)} className="lg:hidden inline-flex size-11 items-center justify-center text-brand-forest" aria-label={mobileOpen ? 'Close menu' : 'Menu'} aria-haspopup="dialog" aria-expanded={mobileOpen}>
                {mobileOpen ? <X size={20} /> : <Menu size={20} />}
              </button>
            </div>
          </div>
        </nav>
      </header>

      {/* Phone and tablet menu */}
      <AnimatePresence>
        {mobileOpen && (
          <MobileMenu
            panelRef={menuPanel}
            signedIn={Boolean(user)}
            onClose={() => setMobileOpen(false)}
            onSearch={openSearch}
          />
        )}
      </AnimatePresence>

      {/* Search overlay. It scrolls: on a short screen the no-match form under
          the box runs past the bottom, and nothing behind a fixed layer can. */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-brand-forest/85 backdrop-blur-md z-50 flex items-start justify-center pt-32 px-6 overflow-y-auto"
            onClick={() => setSearchOpen(false)}
          >
            <motion.div
              initial={{ y: -20 }} animate={{ y: 0 }} exit={{ y: -20 }}
              className="w-full max-w-lg flex flex-col items-center"
              onClick={(e) => e.stopPropagation()}
            >
              <SearchBox
                products={products}
                shopEmpty={indexLoaded && products.length === 0}
                loading={!!indexLoading}
                failed={!!indexError}
                onRetry={readIndex}
                variant="overlay"
                autoFocus
                onNavigated={() => setSearchOpen(false)}
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="mt-4 inline-flex items-center gap-1.5 text-white/70 hover:text-white text-xs uppercase tracking-widest font-bold"
                aria-label="Close search"
              >
                <X size={13} /> Close
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
