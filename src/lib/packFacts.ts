import type { ProductSize } from '../types';

/** The net quantity and the shelf life of a pack as text (SA-36b). For SA-37; no page uses it yet. */

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function netQuantityLabel({ value, unit }: NonNullable<ProductSize['netQuantity']>): string {
  if (unit === 'pc') return count(value, 'piece', 'pieces');
  if (value < 1000) return `${value} ${unit}`;
  return unit === 'g' ? `${value / 1000} kg` : count(value / 1000, 'litre', 'litres');
}

/** Days stay days: months would change what the admin typed. */
export function shelfLifeLabel(days: number): string {
  return count(days, 'day', 'days');
}
