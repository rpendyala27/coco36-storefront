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
 * arrive; this follows the same settings and runs after it. The fixed title is
 * the one analytics sends for account pages (lib/analytics.ts).
 */
export function DocumentTabTitle({ title }: { title: string }): null {
  const cfg = useStoreConfig();
  useEffect(() => {
    document.title = title;
  }, [title, cfg]);
  return null;
}
