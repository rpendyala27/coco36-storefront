import React from 'react';
import { CheckDelivery } from './CheckDelivery';
import { motion, AnimatePresence } from 'motion/react';
import { X, ShoppingBag, Minus, Plus, ArrowRight, AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import { formatMoney } from '../lib/currency';
import { productPath } from '../lib/productPath';
import { useStoreConfig, ORDERING_CLOSED_MESSAGE } from '../lib/storeConfig';
import { summarizeCart } from '../lib/cartSummary';
import { CheckoutButton } from './CheckoutButton';
import { CartSummaryBlock, PriceChangeNotice, RemovedLinesNotice } from './CartSummary';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isLegacy = (sizeId: string) => !UUID_RE.test(sizeId);

export const CartDrawer: React.FC = () => {
  const { items, isOpen, closeCart, updateQuantity, removeItem, stock, maxQty, removedLines, dismissRemovedLines } = useCart();
  const cfg = useStoreConfig();
  // Same summary as /cart and checkout (F17).
  const summary = summarizeCart(items, stock, cfg, { maxQty });
  const { itemCount } = summary;
  const legacyCount = items.filter(it => isLegacy(it.sizeId)).length;
  const removeAllLegacy = () => {
    items.filter(it => isLegacy(it.sizeId)).forEach(it => removeItem(it.productId, it.sizeId));
  };

  return (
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
            className="fixed inset-0 bg-brand-ink/60 backdrop-blur-sm z-50"
          />

          {/* Drawer */}
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'tween', duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="fixed top-0 right-0 w-full sm:w-[440px] h-full bg-brand-paper z-50 shadow-2xl flex flex-col"
          >
            {/* Header */}
            <header className="flex items-center justify-between px-6 py-5 border-b border-brand-surface bg-white">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-xl bg-brand-leaf/10 text-brand-leaf flex items-center justify-center">
                  <ShoppingBag size={18} strokeWidth={2} />
                </div>
                <div>
                  <h2 className="font-display text-xl text-brand-forest">Your cart</h2>
                  <p className="text-xs text-brand-muted">
                    {itemCount} {itemCount === 1 ? 'item' : 'items'}
                  </p>
                </div>
              </div>
              <button onClick={closeCart} className="p-2 hover:bg-brand-surface rounded-lg transition-colors" aria-label="Close cart">
                <X size={20} strokeWidth={1.75} />
              </button>
            </header>

            {/* Items */}
            <div className="flex-1 overflow-y-auto px-6 py-5">
              <RemovedLinesNotice removed={removedLines} onDismiss={dismissRemovedLines} className="mb-5" />
              <PriceChangeNotice items={items} className="mb-5" />
              {legacyCount > 0 && (
                <div className="mb-5 flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                  <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <div className="flex-1 text-xs">
                    <p className="font-bold text-amber-800 mb-1">
                      {legacyCount} item{legacyCount === 1 ? '' : 's'} from an older catalogue
                    </p>
                    <p className="text-amber-700 leading-snug mb-2">
                      These can't be checked out. Re-add them from the shop.
                    </p>
                    <button
                      onClick={removeAllLegacy}
                      className="text-amber-900 font-bold underline hover:no-underline"
                    >
                      Remove all
                    </button>
                  </div>
                </div>
              )}
              {items.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center">
                  <div className="size-20 rounded-2xl bg-brand-surface flex items-center justify-center mb-6">
                    <ShoppingBag size={32} strokeWidth={1.5} className="text-brand-muted" />
                  </div>
                  <p className="text-brand-ink font-semibold text-lg mb-2">Your cart is empty</p>
                  <p className="text-sm text-brand-muted mb-8">Browse the shop to add ingredients.</p>
                  <Link to="/shop" onClick={closeCart} className="btn-primary">
                    Browse Shop <ArrowRight size={14} />
                  </Link>
                </div>
              ) : (
                <ul className="space-y-4">
                  {summary.lines.map(({ item, note, soldOut, lineTotal, cap }) => (
                    <li
                      key={`${item.productId}-${item.sizeId}`}
                      className="flex gap-4 p-3 bg-white rounded-2xl shadow-sm"
                    >
                      <Link
                        to={productPath({ id: item.productId, name: item.name })}
                        onClick={closeCart}
                        className="size-20 shrink-0 rounded-xl bg-brand-surface overflow-hidden"
                      >
                        <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                      </Link>

                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between gap-2 mb-1">
                          <Link
                            to={productPath({ id: item.productId, name: item.name })}
                            onClick={closeCart}
                            className="font-semibold text-sm text-brand-ink hover:text-brand-leaf transition-colors leading-tight line-clamp-2"
                          >
                            {item.name}
                          </Link>
                          <button
                            onClick={() => removeItem(item.productId, item.sizeId)}
                            className="text-brand-muted hover:text-brand-leaf-bright transition-colors shrink-0"
                            aria-label="Remove item"
                          >
                            <X size={14} />
                          </button>
                        </div>
                        <p className="text-xs text-brand-muted mb-3">
                          {item.sizeLabel}
                          {note && (
                            <span className={`ml-2 font-bold ${soldOut ? 'text-red-600' : 'text-amber-700'}`}>{note}</span>
                          )}
                        </p>

                        <div className="flex flex-wrap items-center justify-between">
                          <div className="flex items-center bg-brand-surface rounded-lg">
                            <button
                              onClick={() => updateQuantity(item.productId, item.sizeId, item.quantity - 1)}
                              className="p-2 hover:text-brand-leaf transition-colors"
                              aria-label="Decrease quantity"
                            >
                              <Minus size={12} strokeWidth={2.5} />
                            </button>
                            <span className="px-3 text-sm font-bold tabular-nums text-brand-ink">{item.quantity}</span>
                            <button
                              onClick={() => updateQuantity(item.productId, item.sizeId, item.quantity + 1)}
                              disabled={(cap ?? Infinity) <= item.quantity}
                              className="p-2 hover:text-brand-leaf transition-colors disabled:opacity-30 disabled:hover:text-current"
                              aria-label="Increase quantity"
                            >
                              <Plus size={12} strokeWidth={2.5} />
                            </button>
                          </div>
                          <span className={`ml-auto font-bold ${soldOut ? 'text-brand-muted line-through' : 'text-brand-ink'}`}>
                            {formatMoney(lineTotal)}
                          </span>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Footer / Checkout */}
            {!summary.isEmpty && (() => {
              return (
                <footer className="border-t border-brand-line px-6 py-5 space-y-4 bg-white">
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
                    onClick={closeCart}
                    className="w-full text-center text-xs font-semibold text-brand-muted hover:text-brand-leaf transition-colors py-1"
                  >
                    Continue shopping
                  </button>
                </footer>
              );
            })()}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
};
