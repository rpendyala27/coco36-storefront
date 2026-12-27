import type { CartItem } from '../types';

const isWhole = (n: unknown, min: number): n is number => Number.isSafeInteger(n) && (n as number) >= min;
const isText = (s: unknown): s is string => typeof s === 'string' && s !== '';
const text = (s: unknown) => (typeof s === 'string' ? s : '');

/**
 * The cart as this browser saved it. A line without a product, a pack, a whole
 * quantity or a whole price is dropped. Null when nothing in the text can be
 * used; an empty list is a cart the shopper emptied.
 */
export function readSavedCart(raw: string | null): CartItem[] | null {
  let saved: unknown;
  try { saved = JSON.parse(raw ?? 'null'); } catch { return null; }
  if (!Array.isArray(saved)) return null;
  const items = saved.flatMap((i: Partial<Record<keyof CartItem, unknown>> | null): CartItem[] => {
    if (!i || !isText(i.productId) || !isText(i.sizeId) || !isWhole(i.quantity, 1) || !isWhole(i.unitPriceInPaise, 0)) return [];
    return [{
      productId: i.productId,
      sizeId: i.sizeId,
      quantity: i.quantity,
      ...(isWhole(i.quantityWas, i.quantity + 1) ? { quantityWas: i.quantityWas } : {}),
      name: text(i.name),
      sizeLabel: text(i.sizeLabel),
      unitPriceInPaise: i.unitPriceInPaise,
      ...(isWhole(i.priceWasInPaise, 0) ? { priceWasInPaise: i.priceWasInPaise } : {}),
      image: text(i.image),
      ...(isText(i.sku) ? { sku: i.sku } : {}),
    }];
  });
  return saved.length > 0 && items.length === 0 ? null : items;
}
