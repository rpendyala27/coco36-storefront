import type { ReactNode } from 'react';

/**
 * The Back and Print bar of an invoice or credit note. From the `sm` width up
 * it is one row, as before: Back at the left, the heading and Print at the
 * right. On a phone the three do not fit in a row: Back and Print share the
 * first, and the heading, never broken inside its number, takes the second.
 */
export const DOCUMENT_BAR_CLASS = 'print:hidden bg-brand-paper border-b border-brand-ink/10 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-x-3 sticky top-20 z-10';

/** Holds the heading and Print. On a phone its children are laid out by the bar itself. */
export const DOCUMENT_BAR_ACTIONS_CLASS = 'contents sm:flex sm:items-center sm:gap-3 [&>button]:ml-auto';

/** The page's h1. It looks like the small label it replaced, not like the site's display headings. */
export const DOCUMENT_HEADING_CLASS = 'order-last basis-full text-right whitespace-nowrap sm:order-none sm:basis-auto font-sans text-xs font-normal tracking-normal text-brand-muted';

/**
 * Holds a tax document that is wider than a phone. The document scrolls
 * sideways inside this box, so the page itself does not. On screen it is never
 * narrower than 48rem: squeezed further, its table columns touch. The box takes
 * keyboard focus so arrow keys can scroll it, and is named by the page's
 * heading. It is as wide as the window, so its focus ring is drawn inside. On
 * paper nothing is clipped and there is no ring.
 */
export function DocumentScrollBox({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  return (
    <div role="region" aria-labelledby={labelledBy} tabIndex={0} className="overflow-x-auto *:min-w-3xl -outline-offset-2! print:overflow-visible print:*:min-w-0 print:outline-none!">
      {children}
    </div>
  );
}
