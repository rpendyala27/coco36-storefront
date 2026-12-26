import { cleanAddress } from './cleanAddress';

/** Vercel Web Analytics gets the same cleaned page address as Google (cleanAddress.ts). */
export function scrubAnalyticsUrl(url: string): string {
  return cleanAddress(url).href;
}

export function scrubVercelPageView<E extends { url: string }>(event: E): E {
  const url = scrubAnalyticsUrl(event.url);
  return url === event.url ? event : { ...event, url };
}
