import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, ShoppingBag } from 'lucide-react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { CheckDelivery } from '../components/CheckDelivery';
import { useCart } from '../context/CartContext';
import { ORDERING_CLOSED_MESSAGE, useStoreConfig } from '../lib/storeConfig';
import { summarizeCart } from '../lib/cartSummary';
import { CheckoutButton } from '../components/CheckoutButton';
import { CartLines } from '../components/CartLines';
import { CartSummaryBlock, PriceChangeNotice, RemovedLinesNotice } from '../components/CartSummary';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isLegacy = (sizeId: string) => !UUID_RE.test(sizeId);

/**
 * /cart — the same browser cart the drawer edits (localStorage via CartContext).
 * noindex: it is a utility URL so /cart is not a 404, not a landing page.
 * Head is STATIC_PAGES['/cart'] applied by ScrollToTop.
 */
export function CartPage() {
  const { items, isOpen, closeCart, removeItem, stock, maxQty, refreshStock, removedLines, dismissRemovedLines } = useCart();
  const cfg = useStoreConfig();

  useEffect(() => {
    closeCart();
    refreshStock();
  }, [closeCart, refreshStock]);

  // Same summary as the drawer and checkout (F17).
  const summary = summarizeCart(items, stock, cfg, { maxQty });
  const { itemCount } = summary;
  const legacyCount = items.filter((it) => isLegacy(it.sizeId)).length;
  const removeAllLegacy = () => {
    items.filter((it) => isLegacy(it.sizeId)).forEach((it) => removeItem(it.productId, it.sizeId));
  };

  return (
    <div className="bg-brand-paper pt-20 min-h-screen">
      <div className="max-w-3xl mx-auto px-6 pt-8 pb-16">
        <Breadcrumbs crumbs={[{ name: 'Home', path: '/' }, { name: 'Cart', path: '/cart' }]} />
        <h1 className="font-display text-4xl md:text-5xl leading-[1.05] text-brand-forest mt-8">Your cart</h1>
        <p className="mt-3 text-sm text-brand-muted">
          {itemCount} {itemCount === 1 ? 'item' : 'items'}
        </p>

        <RemovedLinesNotice removed={removedLines} onDismiss={dismissRemovedLines} tall className="mt-8" />
        <PriceChangeNotice items={items} className="mt-8" />

        {legacyCount > 0 && (
          <div className="mt-8 flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
            <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1 text-sm">
              <p className="font-bold text-amber-800 mb-1">
                {legacyCount} item{legacyCount === 1 ? '' : 's'} from an older catalogue
              </p>
              <p className="text-amber-700 leading-snug">These can&apos;t be checked out. Re-add them from the shop.</p>
              <button type="button" onClick={removeAllLegacy} className="inline-flex min-h-11 items-center text-amber-900 font-bold underline hover:no-underline">
                Remove all
              </button>
            </div>
          </div>
        )}

        {/* Always here, so the last line's removal is still announced. */}
        <CartLines lines={summary.lines} quiet={isOpen} className="mt-8" />

        {summary.isEmpty ? (
          <div className="mt-12 rounded-xl border border-dashed border-brand-line bg-brand-surface px-6 py-16 text-center">
            <div className="mx-auto size-20 rounded-2xl bg-brand-paper flex items-center justify-center mb-6">
              <ShoppingBag size={32} strokeWidth={1.5} className="text-brand-muted" aria-hidden="true" />
            </div>
            <p className="text-brand-ink font-semibold text-lg mb-2">Your cart is empty</p>
            <p className="text-sm text-brand-muted mb-8">Browse the shop to add ingredients.</p>
            <Link to="/shop" className="btn-primary">Browse the shop <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
        ) : (
          <div className="mt-8 rounded-2xl border border-brand-line bg-white px-5 py-5 space-y-4">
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
              <CheckoutButton className="btn-primary w-full !py-4">
                Checkout <ArrowRight size={14} />
              </CheckoutButton>
            )}
            <Link to="/shop" className="flex min-h-11 w-full items-center justify-center text-xs font-semibold text-brand-muted hover:text-brand-leaf transition-colors">
              Continue shopping
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
