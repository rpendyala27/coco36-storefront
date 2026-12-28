import { Children, useLayoutEffect, useRef, type FC, type MouseEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';

/**
 * The shop's row of tabs (SA-18): one line, 44px high, the same on a phone and
 * a wide screen, before and after scrolling. It has its height from the first
 * paint and keeps it with no tabs in it, so nothing below moves when the
 * products land or when there are none.
 *
 * It sticks under the header. On a screen under 500px high (a phone held
 * sideways) it scrolls away with the page.
 */
export function ShopTabRow({ selected, children }: { selected: string; children?: ReactNode }) {
  const row = useRef<HTMLUListElement>(null);
  const tabs = Children.count(children);

  // Bring the selected tab into view by moving the row sideways, never the page.
  useLayoutEffect(() => {
    const list = row.current;
    const tab = list?.querySelector<HTMLElement>('[data-selected]')?.parentElement;
    if (!list || !tab) return;
    const left = tab.offsetLeft;
    const right = left + tab.offsetWidth;
    if (left < list.scrollLeft) list.scrollLeft = left;
    else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth;
  }, [selected, tabs]);

  if (tabs === 0) return <div aria-hidden="true" className="border-b border-brand-line"><div className="h-11" /></div>;
  return (
    <div className="sticky top-20 z-30 border-b border-brand-line bg-brand-paper [@media(max-height:499px)]:static">
      <nav aria-label="Shop by category" className="max-w-7xl mx-auto px-3 md:px-11 lg:px-19">
        <ul ref={row} className="relative flex h-11 overflow-x-auto overscroll-x-contain no-scrollbar">{children}</ul>
      </nav>
    </div>
  );
}

/**
 * One tab: a link. The selected one leads away from what it names, so it shows
 * an × and is called "Remove Vanilla"; it is not the current page. "All" is.
 */
export const ShopTab: FC<{
  to: string;
  selected: boolean;
  removable: boolean;
  onClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
  children: string;
}> = ({ to, selected, removable, onClick, children }) => {
  const remove = selected && removable;
  return (
    <li className="shrink-0">
      <Link
        to={to}
        onClick={onClick}
        aria-label={remove ? `Remove ${children}` : undefined}
        aria-current={selected && !removable ? 'page' : undefined}
        data-selected={selected ? '' : undefined}
        className="group flex h-11 items-center px-1 touch-manipulation focus-visible:!outline-offset-[-2px]"
      >
        <span className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold whitespace-nowrap transition-colors ${
          selected
            ? 'border-brand-forest bg-brand-forest text-white'
            : 'border-brand-line bg-brand-surface text-brand-forest group-hover:border-brand-forest group-active:bg-brand-band'
        }`}>
          {children}
          {remove && <X size={14} strokeWidth={2.5} aria-hidden="true" />}
        </span>
      </Link>
    </li>
  );
};
