import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Minus, Plus, X } from 'lucide-react';
import { useCart } from '../context/CartContext';
import type { CartLineView } from '../lib/cartSummary';
import { lineName, quantityNews } from '../lib/cartDialog';
import { formatMoney } from '../lib/currency';
import { imageUrl } from '../lib/img';
import { productPath } from '../lib/productPath';

/** A 44px square for an icon button. `touch-manipulation`: two quick taps on + are two steps, not a zoom. */
const TARGET = 'inline-flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors touch-manipulation select-none';

/**
 * The lines of the cart, the same in the drawer and on /cart: photo, name,
 * pack and note, the quantity buttons, Remove and the line total. Every button
 * is 44px and names its item and pack; a changed quantity is announced.
 */
export function CartLines({ lines, onNavigate, clampName = false, quiet = false, className = '' }: {
  lines: readonly CartLineView[];
  /** A link to a product was followed (the drawer closes). */
  onNavigate?: () => void;
  clampName?: boolean;
  /** Announce nothing: the drawer is open over this list and says it. */
  quiet?: boolean;
  className?: string;
}) {
  const { updateQuantity, removeItem } = useCart();
  const list = useRef<HTMLUListElement>(null);

  // What changed since the last draw, said politely. Also a cut by stock.
  const [news, setNews] = useState('');
  const before = useRef(lines.map((l) => l.item));
  useEffect(() => {
    const said = quantityNews(before.current, lines);
    before.current = lines.map((l) => l.item);
    if (said && !quiet) setNews(said);
  }, [lines, quiet]);

  // A removed line takes its focused button with it. Focus moves to the line now
  // in its place, or to the last line: not to a button of it, because a second
  // or a held Enter would then remove that line too.
  const refocus = useRef<number | null>(null);
  useEffect(() => {
    if (refocus.current === null) return;
    const left = list.current?.children;
    (left?.[Math.min(refocus.current, left.length - 1)] as HTMLElement | undefined)?.focus();
    refocus.current = null;
  }, [lines.length]);

  return (
    <>
      <p aria-live="polite" className="sr-only">{news}</p>
      {lines.length > 0 && (
        <ul ref={list} className={`space-y-4 ${className}`}>
          {lines.map(({ item, note, soldOut, lineTotal, cap }, index) => {
            const name = lineName(item);
            const href = productPath({ id: item.productId, name: item.name });
            const atLimit = (cap ?? Infinity) <= item.quantity;
            return (
              <li key={`${item.productId}-${item.sizeId}`} tabIndex={-1} className="flex gap-3 sm:gap-4 p-3 bg-white rounded-2xl shadow-sm">
                <Link to={href} onClick={onNavigate} className="size-20 shrink-0 rounded-xl bg-brand-surface overflow-hidden">
                  <img src={imageUrl(item.image, 160)} width={80} height={80} alt={item.name} className="w-full h-full object-cover" />
                </Link>

                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-1">
                    <Link
                      to={href}
                      onClick={onNavigate}
                      className="inline-flex min-h-11 min-w-11 items-center font-semibold text-sm text-brand-ink hover:text-brand-leaf transition-colors leading-tight"
                    >
                      <span className={clampName ? 'line-clamp-2' : undefined}>{item.name}</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => { refocus.current = index; removeItem(item.productId, item.sizeId); }}
                      className={`${TARGET} -mr-2 text-brand-muted hover:text-brand-leaf-bright`}
                      aria-label={`Remove ${name}`}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  </div>
                  <p className="text-xs text-brand-muted mb-2">
                    {item.sizeLabel}
                    {note && (
                      <span className={`ml-2 font-bold ${soldOut ? 'text-red-600' : 'text-amber-700'}`}>{note}</span>
                    )}
                  </p>

                  {/* The total drops to its own row when the two do not fit (320px, "₹1,099.50"). */}
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <div className="flex items-center bg-brand-surface rounded-lg">
                      <button
                        type="button"
                        onClick={() => {
                          if (item.quantity <= 1) refocus.current = index;
                          updateQuantity(item.productId, item.sizeId, item.quantity - 1);
                        }}
                        className={`${TARGET} hover:text-brand-leaf`}
                        aria-label={`Decrease quantity of ${name}`}
                      >
                        <Minus size={14} strokeWidth={2.5} aria-hidden="true" />
                      </button>
                      <span className="min-w-6 text-center text-sm font-bold tabular-nums text-brand-ink">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => { if (!atLimit) updateQuantity(item.productId, item.sizeId, item.quantity + 1); }}
                        // Not `disabled`: the button that reached the limit would drop the focus.
                        aria-disabled={atLimit}
                        className={`${TARGET} hover:text-brand-leaf aria-disabled:opacity-30 aria-disabled:hover:text-current`}
                        aria-label={`Increase quantity of ${name}`}
                      >
                        <Plus size={14} strokeWidth={2.5} aria-hidden="true" />
                      </button>
                    </div>
                    <span className={`ml-auto font-bold tabular-nums ${soldOut ? 'text-brand-muted line-through' : 'text-brand-ink'}`}>
                      {formatMoney(lineTotal)}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
