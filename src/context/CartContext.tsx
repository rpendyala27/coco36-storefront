import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { CartItem, Product, ProductSize } from '../types';
import { trackAddToCart } from '../lib/analytics';
import { currentMaxQty, lineCap, qtyAfterAdd, sellableSubtotal, stockIds, type Stock } from '../lib/stock';
import { fetchOwnStock } from '../lib/liveStock';
import { applyLivePrices, capToStock } from '../lib/cartCheck';
import { readSavedCart } from '../lib/savedCart';
import { useStoreConfig } from '../lib/storeConfig';

import { API_URL } from '../lib/supabase';
import { readLiveVariants } from '../lib/livePrices';
import { cartVariantIds, splitArchived } from '../lib/cartReconcile';
import { addOpensDrawer } from '../lib/cartDialog';

/** What the last add put in the cart. */
export interface LastAdded {
  name: string;
  sizeLabel: string;
  quantity: number;
  /** When, in ms: the same pack added twice is two adds. */
  at: number;
}

interface CartContextType {
  items: CartItem[];
  itemCount: number;
  /** Subtotal of sellable units only (paise): sold-out units never count toward free shipping or totals. */
  subtotal: number;
  isOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  /**
   * Returns how many were added: fewer than asked when stock or the per-item limit stops it.
   * Opens the drawer unless `open` is false. On a phone the drawer stays shut and AddedBar shows `lastAdded`.
   */
  addItem: (product: Product, size: ProductSize, quantity?: number, opts?: { open?: boolean }) => number;
  /** Null until something is added, and after it is dismissed. */
  lastAdded: LastAdded | null;
  dismissLastAdded: () => void;
  updateQuantity: (productId: string, sizeId: string, quantity: number) => void;
  removeItem: (productId: string, sizeId: string) => void;
  clear: () => void;
  /** Several lines at once: a pop-up the shopper agreed to, or a paid order leaving the cart. */
  changeItems: (change: (items: CartItem[]) => CartItem[]) => void;
  /** Ask for stock now without changing the cart. Null when it can't be read (or takes too long). */
  checkStock: () => Promise<Stock | null>;
  /** Most of one item per order: the shop's setting, or what the server said at checkout. Undefined while unknown. */
  maxQty: number | undefined;
  /** The limit the server gave when it refused a line. */
  setMaxQty: (n: number) => void;
  /** Latest stock for the cart's packs, or null while unknown (then nothing is capped). */
  stock: Stock | null;
  /** Re-read stock now (cart opened, checkout loaded). */
  refreshStock: () => void;
  /** Lines dropped because their product was archived or deleted (F18), for a one-time notice. */
  removedLines: CartItem[];
  dismissRemovedLines: () => void;
}

const CartContext = createContext<CartContextType | null>(null);

const STORAGE_KEY = 'coco36-cart';

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CartItem[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      return readSavedCart(localStorage.getItem(STORAGE_KEY)) ?? [];
    } catch {
      return [];
    }
  });
  const [isOpen, setIsOpen] = useState(false);
  const [stock, setStock] = useState<Stock | null>(null);
  const stockRef = useRef<Stock | null>(null);
  stockRef.current = stock;
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch { /* quota or private mode */ }
  }, [items]);

  // Another tab changed the cart (paid for it, say): follow it, or this tab
  // could pay for the same things again. Text that is no cart is replaced by
  // this cart, or the next page load would start empty.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      const next = e.newValue === null ? [] : readSavedCart(e.newValue);
      if (next) { setItems(next); return; }
      try {
        // Only while it is still what is saved: a tab may have written a good cart since.
        if (localStorage.getItem(STORAGE_KEY) === e.newValue) localStorage.setItem(STORAGE_KEY, JSON.stringify(itemsRef.current));
      } catch { /* quota or private mode */ }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const [serverMaxQty, setMaxQty] = useState<number>();
  const maxQty = currentMaxQty(serverMaxQty, useStoreConfig().maxQtyPerItem);
  const maxQtyRef = useRef(maxQty);
  maxQtyRef.current = maxQty;

  // ── Stock: fetch when the set of packs changes, or on demand ──────────────
  const idsKey = stockIds(items).join(',');
  const [tick, setTick] = useState(0);
  const refreshStock = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let live = true;
    fetchOwnStock(API_URL, idsKey ? idsKey.split(',') : []).then((s) => {
      if (!live || !s) return;
      setStock(s);
      setItems((prev) => capToStock(prev, s));
    });
    return () => { live = false; };
  }, [idsKey, tick]);

  const checkStock = useCallback(() => Promise.race([
    fetchOwnStock(API_URL, stockIds(itemsRef.current)),
    new Promise<null>((resolve) => { setTimeout(() => resolve(null), 5_000); }),
  ]), []);

  // ── Archived packs: drop them from a saved cart with a notice (F18), and
  //    bring the prices up to date ──────────────────────────────────────────
  const [removedLines, setRemovedLines] = useState<CartItem[]>([]);
  const variantKey = cartVariantIds(items).join(',');
  useEffect(() => {
    if (!variantKey) return undefined;
    let live = true;
    void readLiveVariants(variantKey.split(',')).then((liveIds) => {
      if (!live || !liveIds) return;
      setItems((prev) => {
        const { keep, removed } = splitArchived(prev, liveIds);
        if (!removed.length) return applyLivePrices(prev, liveIds);
        // Keyed by pack id: a strict-mode double run of this updater adds nothing twice.
        setRemovedLines((r) => [...r, ...removed.filter((x) => !r.some((y) => y.sizeId === x.sizeId))]);
        return applyLivePrices(keep, liveIds);
      });
    });
    return () => { live = false; };
  }, [variantKey, tick]);
  const dismissRemovedLines = useCallback(() => setRemovedLines([]), []);

  const openCart = useCallback(() => { setIsOpen(true); setTick((t) => t + 1); }, []);
  const closeCart = useCallback(() => setIsOpen(false), []);

  const [lastAdded, setLastAdded] = useState<LastAdded | null>(null);
  const dismissLastAdded = useCallback(() => setLastAdded(null), []);

  const addItem = useCallback((product: Product, size: ProductSize, quantity = 1, { open = true }: { open?: boolean } = {}) => {
    const cap = lineCap(stockRef.current, size.id, maxQtyRef.current);
    const prev = itemsRef.current;
    const existing = prev.find((i) => i.productId === product.id && i.sizeId === size.id);
    const inCart = existing?.quantity ?? 0;
    const q = qtyAfterAdd(inCart, quantity, cap, maxQtyRef.current);
    const addedQty = q - inCart;
    let next: CartItem[];
    if (existing) {
      next = prev.map((i) => {
        if (i !== existing) return i;
        const { quantityWas, ...line } = i;
        // Nothing added: the line is still the one stock cut.
        const was = addedQty > 0 || quantityWas === undefined ? {} : { quantityWas };
        return { ...line, ...was, quantity: q, sku: i.sku ?? size.sku };
      });
    } else {
      next = [
        ...prev,
        {
          productId: product.id,
          sizeId: size.id,
          quantity: q,
          name: product.name,
          sizeLabel: size.label,
          unitPriceInPaise: size.priceInPaise,
          image: product.image,
          ...(size.sku ? { sku: size.sku } : {}),
        },
      ];
    }
    itemsRef.current = next;
    setItems(next);
    if (addedQty > 0) {
      trackAddToCart({
        sku: size.sku ?? '',
        name: product.name,
        variant: size.label,
        unitPricePaise: size.priceInPaise,
        quantity: addedQty,
      });
      setLastAdded({ name: product.name, sizeLabel: size.label, quantity: addedQty, at: Date.now() });
    }
    if (open && addOpensDrawer()) setIsOpen(true);
    return addedQty;
  }, []);

  const updateQuantity = useCallback((productId: string, sizeId: string, quantity: number) => {
    const cap = lineCap(stockRef.current, sizeId, maxQtyRef.current);
    setItems((prev) => {
      if (quantity <= 0) {
        return prev.filter((i) => !(i.productId === productId && i.sizeId === sizeId));
      }
      return prev.map((i) => {
        if (!(i.productId === productId && i.sizeId === sizeId)) return i;
        // Never raise past the cap; lowering is always allowed (even on a sold-out line).
        const q = quantity > i.quantity && cap !== undefined ? Math.min(quantity, Math.max(cap, i.quantity)) : quantity;
        if (q === i.quantity) return i;
        const { quantityWas: _was, ...line } = i;
        return { ...line, quantity: q };
      });
    });
  }, []);

  const removeItem = useCallback((productId: string, sizeId: string) => {
    setItems((prev) => prev.filter((i) => !(i.productId === productId && i.sizeId === sizeId)));
  }, []);

  const clear = useCallback(() => setItems([]), []);
  const changeItems = useCallback((change: (items: CartItem[]) => CartItem[]) => setItems(change), []);

  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  /** Subtotal in INR paise — canonical money type across the app. Sellable units only. */
  const subtotal  = sellableSubtotal(items, stock);

  return (
    <CartContext.Provider
      value={{ items, itemCount, subtotal, isOpen, openCart, closeCart, addItem, lastAdded, dismissLastAdded, updateQuantity, removeItem, clear, changeItems, checkStock, maxQty, setMaxQty, stock, refreshStock, removedLines, dismissRemovedLines }}
    >
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
};
