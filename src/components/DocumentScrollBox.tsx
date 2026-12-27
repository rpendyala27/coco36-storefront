import type { ReactNode } from 'react';

/**
 * The heading in the Back and Print bar of an invoice or credit note. It looks
 * like the small label it replaced, not like the site's display headings.
 */
export const DOCUMENT_HEADING_CLASS = 'font-sans text-xs font-normal tracking-normal text-brand-muted';

/**
 * Holds a tax document that is wider than a phone. The document scrolls
 * sideways inside this box, so the page itself does not. The box takes keyboard
 * focus so arrow keys can scroll it, and is named by the page's heading. On
 * paper nothing is clipped.
 */
export function DocumentScrollBox({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  return (
    <div role="region" aria-labelledby={labelledBy} tabIndex={0} className="overflow-x-auto print:overflow-visible">
      {children}
    </div>
  );
}
