import { describe, expect, it } from 'vitest';
import { scrubAnalyticsUrl, scrubVercelPageView } from '../../src/lib/vercelAnalyticsPath';

describe('Vercel analytics path scrub', () => {
  it('replaces order ids and airway bills and leaves other URLs alone', () => {
    expect(scrubAnalyticsUrl('https://coco36.com/account/orders/6f1b6c1e-0c55-4c7e-9a43-8f3f6f1c0a01')).toBe(
      'https://coco36.com/account/orders/:id',
    );
    expect(scrubAnalyticsUrl('https://coco36.com/account/orders/6f1b6c1e-0c55-4c7e-9a43-8f3f6f1c0a01/invoice')).toBe(
      'https://coco36.com/account/orders/:id/invoice',
    );
    expect(scrubAnalyticsUrl('https://coco36.com/track/SR123456789?src=email')).toBe(
      'https://coco36.com/track/:awb?src=email',
    );
    expect(scrubAnalyticsUrl('https://coco36.com/shop')).toBe('https://coco36.com/shop');
    expect(scrubAnalyticsUrl('https://coco36.com/account/orders')).toBe('https://coco36.com/account/orders');
  });

  it('drops the hash and every query name that is not on the allowed list', () => {
    expect(scrubAnalyticsUrl('https://coco36.com/auth?redirect=%2Faccount%2Forders%2Fmade-up#access_token=made-up')).toBe('https://coco36.com/auth');
    expect(scrubAnalyticsUrl('https://coco36.com/account/orders/made-up-1/credit-notes/made-up-2')).toBe(
      'https://coco36.com/account/orders/:id/credit-notes/:id',
    );
    expect(scrubAnalyticsUrl('https://coco36.com/shop?q=vanilla&tag=a&utm_source=insta&gclid=g1')).toBe(
      'https://coco36.com/shop?q=vanilla&tag=a&utm_source=insta&gclid=g1',
    );
  });

  it('returns the same event when the URL has nothing to strip', () => {
    const event = { type: 'pageview' as const, url: 'https://coco36.com/' };
    expect(scrubVercelPageView(event)).toBe(event);
    const search = { type: 'pageview' as const, url: 'https://coco36.com/shop?q=brown%20sugar&tag=a&tag=b' };
    expect(scrubVercelPageView(search)).toBe(search);
    expect(scrubVercelPageView({ type: 'pageview', url: 'https://coco36.com/track/AWB1' }).url).toBe(
      'https://coco36.com/track/:awb',
    );
  });
});
