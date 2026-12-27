import { useEffect } from 'react';
import { BRAND } from '../seo/site';
import { useStoreConfig } from './storeConfig';

/** The tab title of a tax document. The browser also uses it as the saved PDF's name. */
export function documentTitle(kind: 'Invoice' | 'Credit note', number: string): string {
  return `${kind} ${number} | ${BRAND}`;
}

/**
 * Sets the tab title while it is mounted, so mount it only where the document
 * shows. App.tsx writes the fixed account title again when the store settings
 * arrive; this follows the same settings and runs after it.
 *
 * The number never reaches analytics: on account pages lib/analytics.ts sends
 * the fixed title, and on the way out this puts back the title it replaced.
 * Without that the number would stay in the tab on a next page that sets its
 * own title late or never, where analytics does read the tab.
 */
export function DocumentTabTitle({ title }: { title: string }): null {
  const cfg = useStoreConfig();
  useEffect(() => {
    const replaced = document.title;
    document.title = title;
    return () => {
      if (document.title === title) document.title = replaced;
    };
  }, [title, cfg]);
  return null;
}
