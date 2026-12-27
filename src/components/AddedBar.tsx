import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Check } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { addedBarShows, lineName } from '../lib/cartDialog';

/** How long the bar stays. It also stays for as long as it has focus. */
const ADDED_BAR_MS = 6000;

/**
 * Above whatever already sits at the bottom of a phone: the cookie bar, and
 * the product page's sticky buy bar on top of it. Both publish their height.
 */
const BOTTOM = 'calc(var(--cookie-banner-offset, 0px) + var(--sticky-buy-offset, 0px) + env(safe-area-inset-bottom, 0px))';

/**
 * Below 768px an add does not open the drawer over the shop (SA-06). This bar
 * says what went in, by name and pack, and offers the bag. No quantity: the
 * first stock read can still cut a new line.
 */
export function AddedBar() {
  const { lastAdded, dismissLastAdded, isOpen, openCart } = useCart();
  const { pathname } = useLocation();
  const box = useRef<HTMLDivElement>(null);
  // Buy now adds and leaves: the address bar is at checkout before the router is.
  const paths = [pathname, typeof window === 'undefined' ? pathname : window.location.pathname];
  const shown = addedBarShows({ lastAdded, drawerOpen: isOpen, paths });
  const at = lastAdded?.at;

  // Where the bar does not show, the add is forgotten: it must not turn up on a later page.
  useEffect(() => {
    if (lastAdded && !shown) dismissLastAdded();
  }, [lastAdded, shown, dismissLastAdded]);

  // Gone after about 6 seconds, counted again from each add, and from the moment focus leaves it.
  useEffect(() => {
    if (!shown) return undefined;
    const el = box.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!el?.contains(document.activeElement)) dismissLastAdded(); }, ADDED_BAR_MS);
    };
    arm();
    el?.addEventListener('focusout', arm);
    return () => {
      clearTimeout(timer);
      el?.removeEventListener('focusout', arm);
    };
  }, [shown, at, dismissLastAdded]);

  const text = shown && lastAdded ? `Added · ${lineName(lastAdded)}` : null;

  return (
    <div ref={box} style={{ bottom: BOTTOM }} className="pointer-events-none fixed inset-x-0 z-30 px-3 pb-3 md:hidden print:hidden">
      {/* Always in the page, so a screen reader hears each add. The card below is the same words for the eye. */}
      <p role="status" className="sr-only">{text && <span key={at}>{text}</span>}</p>
      {/* reducedMotion="user": no slide for a visitor who asked for less motion, only the fade. */}
      <MotionConfig reducedMotion="user">
        <AnimatePresence>
          {text && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
              className="pointer-events-auto mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-brand-line bg-white py-1.5 pl-4 pr-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.16)]"
            >
              <Check size={16} strokeWidth={2.5} className="shrink-0 text-brand-leaf" aria-hidden="true" />
              <p aria-hidden="true" className="min-w-0 flex-1 text-sm leading-snug text-brand-ink line-clamp-2">{text}</p>
              <button
                type="button"
                onClick={openCart}
                className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full px-4 text-sm font-bold text-brand-leaf hover:bg-brand-band transition-colors touch-manipulation select-none"
              >
                View bag
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </MotionConfig>
    </div>
  );
}
