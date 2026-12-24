import { GRIEVANCE_OFFICER_HREF, GRIEVANCE_OFFICER_LINE, sellerDetailLines } from '../content/statutory';

const LINES = sellerDetailLines();

/**
 * Statutory seller details in the footer's bottom bar: the same lines the
 * server footer prints (server/snapshot.ts). The link is a plain <a>, like the
 * other bottom-bar links: on /contact a router link to the same path and hash
 * would not scroll to the section.
 */
export function LegalFooter() {
  return (
    <address className="mt-6 space-y-1 not-italic leading-relaxed text-center sm:text-left">
      {LINES.map((line) => <p key={line}>{line}</p>)}
      <p>
        <a
          href={GRIEVANCE_OFFICER_HREF}
          className="inline-flex min-h-6 items-center underline underline-offset-2 hover:text-brand-leaf-bright transition-colors"
        >
          {GRIEVANCE_OFFICER_LINE}
        </a>
      </p>
    </address>
  );
}
