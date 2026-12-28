import type { FC } from 'react';

/**
 * A grey card in the place of a ProductCard while the products load. It has
 * the card's own paddings and rows (photo, origin, name, a rule, price with
 * its pack line, button) in the card's own type sizes, so a row of these is as
 * high as the row of cards that replaces it and nothing below moves (SA-11).
 * It says nothing to a screen reader: the page around it says "Loading…".
 */
export const ProductCardPlaceholder: FC<{ className?: string }> = ({ className = '' }) => {
  const line = 'skeleton inline-block rounded';
  return (
    <div aria-hidden="true" className={`card pointer-events-none flex flex-col h-full ${className}`}>
      <div className="aspect-[4/3] skeleton" />
      <div className="@container p-3.5 md:p-5 flex flex-col flex-1">
        <span className="eyebrow leading-tight mb-2"><span className={`${line} w-1/2`}>&nbsp;</span></span>
        <span className="font-display font-bold text-[18px] md:text-[22px] leading-[1.15]"><span className={`${line} w-4/5`}>&nbsp;</span></span>
        <div className="mt-auto pt-4 border-t border-brand-line flex flex-col gap-2.5 @[13rem]:flex-row @[13rem]:items-end @[13rem]:justify-between @[13rem]:gap-3">
          <div className="leading-none">
            <p className="font-sans"><span className={`${line} w-16 font-bold text-lg md:text-xl`}>&nbsp;</span></p>
            <span className="block text-xs mt-1"><span className={`${line} w-10`}>&nbsp;</span></span>
          </div>
          <div className="skeleton min-h-11 w-full @[13rem]:w-24 rounded-full" />
        </div>
      </div>
    </div>
  );
};
