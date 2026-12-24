import { useId, type Ref } from 'react';
import { NavLink } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { NAV_LINKS } from '../content/navLinks';
import { TradeBulkLink } from './TradeBulkLink';

const ROW = 'flex items-center min-h-11 px-4 rounded-lg text-base font-medium transition-colors';

/**
 * The phone and tablet menu: a modal dialog under the header. Navigation owns
 * the open state, the scroll lock and the keyboard (Esc, Tab wrap, focus
 * return); this is the panel and its backdrop. It sits one layer above the
 * cookie card (z-40) and below the cart and search (z-50).
 */
export function MobileMenu({ signedIn, onClose, onSearch, panelRef }: {
  signedIn: boolean;
  onClose: () => void;
  onSearch: () => void;
  panelRef?: Ref<HTMLDivElement>;
}) {
  const titleId = useId();
  const still = useReducedMotion();
  return (
    <>
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        transition={{ duration: still ? 0 : 0.2 }}
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-x-0 top-20 bottom-0 bg-brand-forest/40 z-[45] lg:hidden"
      />
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }}
        transition={{ type: 'tween', duration: still ? 0 : 0.3 }}
        className="fixed top-20 left-0 w-80 max-w-[85vw] h-[calc(100dvh-80px)] bg-white z-[45] lg:hidden px-6 pt-3 pb-8 overflow-y-auto overscroll-contain shadow-2xl"
      >
        <div className="flex items-center justify-between mb-4">
          <p id={titleId} className="eyebrow text-brand-leaf">Menu</p>
          <button type="button" onClick={onClose} aria-label="Close menu" className="inline-flex size-11 -mr-3 items-center justify-center text-brand-forest">
            <X size={20} />
          </button>
        </div>
        <button
          type="button"
          onClick={onSearch}
          className="w-full flex items-center gap-3 min-h-11 bg-brand-surface text-brand-muted rounded-full px-4 py-3 mb-6 border border-brand-line"
        >
          <Search size={16} className="text-brand-leaf" />
          <span className="text-sm">Search…</span>
        </button>
        <ul className="space-y-1">
          {NAV_LINKS.map((link) => (
            <li key={link.to} className={link.to === '/shop' ? 'pb-3' : undefined}>
              <NavLink
                to={link.to}
                onClick={onClose}
                className={link.to === '/shop'
                  ? 'btn-primary w-full'
                  : ({ isActive }) => `${ROW} ${isActive ? 'bg-brand-surface text-brand-leaf' : 'text-brand-forest hover:bg-brand-surface'}`}
              >
                {link.label}
              </NavLink>
            </li>
          ))}
          <li className="pt-6 mt-6 border-t border-brand-line">
            <TradeBulkLink className="w-full min-h-11 !text-sm" onClick={onClose} />
          </li>
          {!signedIn && (
            <li className="pt-2">
              <NavLink to="/auth" onClick={onClose} className={`${ROW} text-brand-forest hover:bg-brand-surface`}>Account</NavLink>
            </li>
          )}
        </ul>
      </motion.div>
    </>
  );
}
