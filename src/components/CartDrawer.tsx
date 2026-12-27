import React, { useEffect, useId, useRef } from 'react';
import { CheckDelivery } from './CheckDelivery';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';
import { X, ShoppingBag, ArrowRight, AlertTriangle } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import { useStoreConfig, ORDERING_CLOSED_MESSAGE } from '../lib/storeConfig';
import { summarizeCart } from '../lib/cartSummary';
import { DIALOG_CONTROLS, dialogKey, focusAfterClose } from '../lib/cartDialog';
import { lockBodyScroll } from '../lib/scrollLock';
import { CheckoutButton } from './CheckoutButton';
import { CartLines } from './CartLines';
import { CartSummaryBlock, PriceChangeNotice, RemovedLinesNotice } from './CartSummary';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isLegacy = (sizeId: string) => !UUID_RE.test(sizeId);

/**
 * The cart as a modal dialog (SA-06): named by its heading, focus on Close,
 * the page behind still, Tab kept inside, Esc to close, and focus back to what
 * opened it. From 700px of height the items scroll between a pinned heading
 * and footer; on a shorter screen (a small phone, a phone on its side) the
 * three scroll together, so Checkout can always be reached.
 */
export const CartDrawer: React.FC = () => {
  const { items, isOpen, closeCart, removeItem, stock, maxQty, removedLines, dismissRemovedLines } = useCart();
  const cfg = useStoreConfig();
  // Same summary as /cart and checkout (F17).
  const summary = summarizeCart(items, stock, cfg, { maxQty });
  const { itemCount } = summary;
  const legacyCount = items.filter(it => isLegacy(it.sizeId)).length;
  const removeAllLegacy = () => {
    items.filter(it => isLegacy(it.sizeId)).forEach(it => removeItem(it.productId, it.sizeId));
  };

  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();

  // A new page closes the drawer, whichever link led there.
  useEffect(() => { closeCart(); }, [pathname, closeCart]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const opener = document.activeElement as HTMLElement | null;
    const release = lockBodyScroll();
    closeButton.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const controls = Array.from<HTMLElement>(panel.current?.querySelectorAll(DIALOG_CONTROLS) ?? []);
      const act = dialogKey({
        key: e.key,
        shift: e.shiftKey,
        // The stock pop-up is a native modal <dialog> on top: its keys are its own.
        popupOpen: document.querySelector('dialog[open]') !== null,
        count: controls.length,
        active: controls.indexOf(document.activeElement as HTMLElement),
      });
      if (act === null) return;
      if (act === 'close') { closeCart(); return; }
      e.preventDefault();
      controls[act].focus();
    };
    document.addEventListener('keydown', onKey);
    // Back closes it too, also where the path stays the same (a filter change).
    window.addEventListener('popstate', closeCart);
    // The cleanup also runs on unmount, so the scroll lock never outlives the drawer.
    return () => {
      release();
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', closeCart);
      focusAfterClose(opener, document.querySelector<HTMLElement>('[data-cart-button]'), document.body)?.focus({ preventScroll: true });
    };
  }, [isOpen, closeCart]);

  // The last line went, and its focused button with it: focus stays in the drawer.
  useEffect(() => {
    if (isOpen && panel.current && !panel.current.contains(document.activeElement)) closeButton.current?.focus({ preventScroll: true });
  }, [isOpen, items.length]);

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {isOpen && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              onClick={closeCart}
              aria-hidden="true"
              className="fixed inset-0 bg-brand-ink/60 backdrop-blur-sm z-50 print:hidden"
            />

            {/* Drawer. `inset-y-0` is the height where `dvh` is not known. */}
            <motion.aside
              ref={panel}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'tween', duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="fixed inset-y-0 right-0 h-dvh w-full sm:w-[440px] bg-brand-paper z-50 shadow-2xl flex flex-col overflow-y-auto overscroll-contain [@media(min-height:700px)]:overflow-hidden print:hidden"
            >
              {/* Header */}
              <header className="shrink-0 flex items-center justify-between px-4 sm:px-6 py-4 border-b border-brand-surface bg-white">
                <div className="flex items-center gap-3">
                  <div className="size-10 rounded-xl bg-brand-leaf/10 text-brand-leaf flex items-center justify-center">
                    <ShoppingBag size={18} strokeWidth={2} aria-hidden="true" />
                  </div>
                  <div>
                    <h2 id={titleId} className="font-display text-xl text-brand-forest">Your cart</h2>
                    <p className="text-xs text-brand-muted">
                      {itemCount} {itemCount === 1 ? 'item' : 'items'}
                    </p>
                  </div>
                </div>
                <button ref={closeButton} type="button" onClick={closeCart} className="-mr-2 inline-flex size-11 items-center justify-center hover:bg-brand-surface rounded-lg transition-colors" aria-label="Close cart">
                  <X size={20} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </header>

              {/* Items */}
              <div className="flex-1 flex flex-col px-4 sm:px-6 py-5 [@media(min-height:700px)]:min-h-0 [@media(min-height:700px)]:overflow-y-auto [@media(min-height:700px)]:overscroll-contain">
                <RemovedLinesNotice removed={removedLines} onDismiss={dismissRemovedLines} className="mb-5" />
                <PriceChangeNotice items={items} className="mb-5" />
                {legacyCount > 0 && (
                  <div className="mb-5 flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                    <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="flex-1 text-xs">
                      <p className="font-bold text-amber-800 mb-1">
                        {legacyCount} item{legacyCount === 1 ? '' : 's'} from an older catalogue
                      </p>
                      <p className="text-amber-700 leading-snug">
                        These can't be checked out. Re-add them from the shop.
                      </p>
                      <button
                        type="button"
                        onClick={removeAllLegacy}
                        className="inline-flex min-h-11 items-center text-amber-900 font-bold underline hover:no-underline"
                      >
                        Remove all
                      </button>
                    </div>
                  </div>
                )}
                <CartLines lines={summary.lines} onNavigate={closeCart} clampName />
                {summary.isEmpty && (
                  <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                    <div className="size-20 rounded-2xl bg-brand-surface flex items-center justify-center mb-6">
                      <ShoppingBag size={32} strokeWidth={1.5} className="text-brand-muted" aria-hidden="true" />
                    </div>
                    <p className="text-brand-ink font-semibold text-lg mb-2">Your cart is empty</p>
                    <p className="text-sm text-brand-muted mb-8">Browse the shop to add ingredients.</p>
                    <Link to="/shop" onClick={closeCart} className="btn-primary">
                      Browse Shop <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </div>
                )}
              </div>

              {/* Footer / Checkout. The bottom padding clears the phone's home bar. */}
              {!summary.isEmpty && (
                <footer className="shrink-0 border-t border-brand-line px-4 sm:px-6 pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] space-y-4 bg-white">
                  <CheckDelivery compact variantIds={items.map((it) => it.sizeId)} />
                  <CartSummaryBlock summary={summary} />
                  {cfg.orderingOpen === false && (
                    <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                      {ORDERING_CLOSED_MESSAGE}
                    </p>
                  )}
                  {cfg.orderingOpen === false ? (
                    <button type="button" disabled className="btn-primary w-full !py-4 opacity-50 cursor-not-allowed">
                      Checkout <ArrowRight size={14} />
                    </button>
                  ) : (
                    <CheckoutButton onGo={closeCart} className="btn-primary w-full !py-4">
                      Checkout <ArrowRight size={14} />
                    </CheckoutButton>
                  )}
                  <button
                    type="button"
                    onClick={closeCart}
                    className="w-full min-h-11 text-center text-xs font-semibold text-brand-muted hover:text-brand-leaf transition-colors"
                  >
                    Continue shopping
                  </button>
                </footer>
              )}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
};
