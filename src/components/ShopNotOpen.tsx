import { SHOP_NOT_OPEN_BODY, SHOP_NOT_OPEN_TITLE } from '../content/shopNotOpen';

/**
 * Shown in place of a "no results" state when the catalogue has no live
 * product at all. `compact` is the search dropdown; the default is the card in
 * the shop grid. A guide page gives the card the size and ground of its own box.
 */
export function ShopNotOpen({ compact = false, className = 'py-20 bg-brand-surface' }: { compact?: boolean; className?: string }) {
  if (compact) {
    return (
      <p className="px-4 py-4 text-[13px] text-brand-muted" role="status">
        <span className="font-medium text-brand-forest">{SHOP_NOT_OPEN_TITLE}</span> {SHOP_NOT_OPEN_BODY}
      </p>
    );
  }
  return (
    <div className={`px-6 text-center border border-dashed border-brand-line rounded-xl ${className}`}>
      <p className="font-display italic text-2xl text-brand-leaf mb-2">{SHOP_NOT_OPEN_TITLE}</p>
      <p className="text-brand-muted text-sm">{SHOP_NOT_OPEN_BODY}</p>
    </div>
  );
}
