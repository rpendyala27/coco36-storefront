import { SHOP_NOT_OPEN_BODY, SHOP_NOT_OPEN_TITLE } from '../content/shopNotOpen';

/**
 * Shown in place of a "no results" state when the catalogue has no live
 * product at all. `compact` is the search dropdown; the default is the card in
 * the shop grid.
 */
export function ShopNotOpen({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <p className="px-4 py-4 text-[13px] text-brand-muted" role="status">
        <span className="font-medium text-brand-forest">{SHOP_NOT_OPEN_TITLE}</span> {SHOP_NOT_OPEN_BODY}
      </p>
    );
  }
  return (
    <div className="py-20 px-6 text-center border border-dashed border-brand-line rounded-xl bg-brand-surface">
      <p className="font-display italic text-2xl text-brand-leaf mb-2">{SHOP_NOT_OPEN_TITLE}</p>
      <p className="text-brand-muted text-sm">{SHOP_NOT_OPEN_BODY}</p>
    </div>
  );
}
