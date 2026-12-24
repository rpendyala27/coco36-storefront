import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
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

// /recipes is a published index. It stays out of this bar so the existing
// destinations keep their places; the footer and the recipe pages link it.
// /36-steps is out of this bar too: the home hero, the footer, Impact, the
// product pages and the lot passport link it.
const NAV_LINKS = [
  { to: '/shop',         label: 'Shop' },
  { to: '/guides',       label: 'Notes' },
  { to: '/ingredients',  label: 'Guides' },
  { to: '/partnerships', label: 'Partnerships' },
  { to: '/impact',       label: 'Impact' },
];

// Rotating audience line — lived in the Shop hero, promoted to the topbar.
const AUDIENCES = ['chocolatiers', 'pâtissiers', 'bakers', 'cafés', 'home cooks'];

export const Navigation: React.FC = () => {
  const { user } = useAuth();
  const { itemCount, openCart } = useCart();
  const { products, loaded: indexLoaded } = useSearchIndex();
  const cfg = useStoreConfig();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [audienceIdx, setAudienceIdx] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setAudienceIdx((i) => (i + 1) % AUDIENCES.length), 2600);
    return () => clearInterval(t);
  }, []);

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `text-sm font-medium transition-colors duration-200 pb-1 ${
      isActive ? 'text-brand-leaf border-b-2 border-brand-leaf' : 'text-brand-forest/80 hover:text-brand-leaf'
    }`;

  return (
    <>
      <header className="fixed top-0 left-0 w-full z-40">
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
          <div className="max-w-7xl w-full mx-auto px-3 sm:px-4 md:px-8 lg:px-12 grid grid-cols-[minmax(0,auto)_1fr_auto] items-center gap-1 sm:gap-2 md:gap-6">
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

            {/* Center nav */}
            <div className="hidden lg:flex items-center justify-center gap-8">
              {NAV_LINKS.map((link) => (
                <NavLink key={link.to} to={link.to} className={linkClass}>{link.label}</NavLink>
              ))}
            </div>

            {/* Right utility */}
            <div className="flex items-center gap-0 sm:gap-2 md:gap-4 justify-end shrink-0">
              <button onClick={() => setSearchOpen(true)} className="inline-flex size-11 items-center justify-center text-brand-forest hover:text-brand-leaf transition-colors" aria-label="Search">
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
              <button onClick={openCart} className="relative inline-flex size-11 items-center justify-center text-brand-forest hover:text-brand-leaf transition-colors" aria-label={`Open cart (${itemCount} items)`}>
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

              <button type="button" onClick={() => setMobileOpen(!mobileOpen)} className="lg:hidden inline-flex size-11 items-center justify-center text-brand-forest" aria-label={mobileOpen ? 'Close menu' : 'Menu'} aria-expanded={mobileOpen}>
                {mobileOpen ? <X size={20} /> : <Menu size={20} />}
              </button>
            </div>
          </div>
        </nav>
      </header>

      {/* Mobile drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 bg-brand-forest/40 z-30 lg:hidden"
            />
            <motion.div
              initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }}
              transition={{ type: 'tween', duration: 0.3 }}
              className="fixed top-20 left-0 w-80 max-w-[85vw] h-[calc(100vh-80px)] bg-white z-40 lg:hidden p-8 overflow-y-auto shadow-2xl"
            >
              <button
                onClick={() => { setMobileOpen(false); setSearchOpen(true); }}
                className="w-full flex items-center gap-3 bg-brand-surface text-brand-muted rounded-full px-4 py-3 mb-8 border border-brand-line"
              >
                <Search size={16} className="text-brand-leaf" />
                <span className="text-sm">Search…</span>
              </button>
              <ul className="space-y-1">
                {NAV_LINKS.map((link) => (
                  <li key={link.to}>
                    <NavLink
                      to={link.to}
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) =>
                        `block py-3 px-4 rounded-lg text-base font-medium transition-colors ${isActive ? 'bg-brand-surface text-brand-leaf' : 'text-brand-forest hover:bg-brand-surface'}`
                      }
                    >
                      {link.label}
                    </NavLink>
                  </li>
                ))}
                <li className="pt-6 mt-6 border-t border-brand-line">
                  <TradeBulkLink className="w-full" />
                </li>
                {!user && (
                  <li className="pt-3">
                    <NavLink to="/auth" onClick={() => setMobileOpen(false)} className="btn-primary w-full">Account</NavLink>
                  </li>
                )}
              </ul>
            </motion.div>
          </>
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
