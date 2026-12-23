/**
 * True when copy would name FSSAI. Product badges and tags that do are hidden.
 * The licence number is printed as text with the seller's statutory details
 * (FSSAI_LICENCE_NO in src/seo/site.ts); an FSSAI mark on a product waits for
 * the per-product label work.
 */
export function isFssaiClaim(...parts: Array<string | null | undefined>): boolean {
  return parts.some((part) => typeof part === 'string' && /fssai/i.test(part));
}
