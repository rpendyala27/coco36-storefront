/**
 * A server-rendered page without the legal footer block (SF-D5-LEGAL). That
 * block is on every page and prints the registered office and the FSSAI
 * licence number, so a test about a page's own copy drops it first.
 */
export const ownContent = (html: string) => html.replace(/<address>[\s\S]*?<\/address>/g, '');
