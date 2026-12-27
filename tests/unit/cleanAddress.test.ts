import { describe, expect, it } from 'vitest';
import { ALLOWED_QUERY_NAMES, cleanAddress } from '../../src/lib/cleanAddress';

/** Every value below is made up. */
const ORIGIN = 'https://coco36.com';
const ORDER = '6f1b6c1e-0c55-4c7e-9a43-8f3f6f1c0a01';
const NOTE = '0d9b7c1a-2f44-4b1e-8c55-1a2b3c4d5e6f';

describe('clean page address', () => {
  it.each([
    // [what it is, address in, path out]
    ['a plain page', '/shop', '/shop'],
    ['the home page', '/', '/'],
    ['a hash', '/36-steps#quality', '/36-steps'],
    ['made-up values in the hash', '/auth#access_token=made-up-a&refresh_token=made-up-b&provider_token=made-up-c', '/auth'],
    ['made-up values in the query', '/auth?code=made-up-a&token_hash=made-up-b&access_token=made-up-c&mode=forgot', '/auth?mode=forgot'],
    ['an order page', `/account/orders/${ORDER}`, '/account/orders/:id'],
    ['an order page with a trailing slash', `/account/orders/${ORDER}/`, '/account/orders/:id/'],
    ['an order page in capitals', `/Account/Orders/${ORDER}`, '/Account/Orders/:id'],
    ['an invoice page', `/account/orders/${ORDER}/invoice`, '/account/orders/:id/invoice'],
    ['a credit-note page', `/account/orders/${ORDER}/credit-notes/${NOTE}`, '/account/orders/:id/credit-notes/:id'],
    ['an unknown page under an order', `/account/orders/${ORDER}/other/${NOTE}`, '/account/orders/:id/:id/:id'],
    ['the orders list', '/account/orders', '/account/orders'],
    ['a tracking page', '/track/SR123456789?src=email', '/track/:awb?src=email'],
    ['an order page with escaped letters', `/%61ccount/%6Frders/${ORDER}/invoice`, '/account/orders/:id/invoice'],
    ['an order page with escaped slashes', `/account%2Forders%2f${ORDER}`, '/account/orders/:id'],
    ['a tracking page with an escaped letter and a broken escape', '/%74rack/SR123456789%ZZ', '/track/:awb'],
    ['any other escaped path, as written', '/shop/caf%C3%A9%20%2F', '/shop/caf%C3%A9%20%2F'],
    ['a return path', `/auth?redirect=%2Faccount%2Forders%2F${ORDER}`, '/auth'],
    ['a return path next to an allowed name', `/auth?oauth=google&redirect=%2Ftrack%2FSR123456789&next=%2Faccount`, '/auth?oauth=google'],
    ['a search with two tags', '/shop?q=vanilla&tag=a&tag=b', '/shop?q=vanilla&tag=a&tag=b'],
    ['shop filters', '/shop?origin=India&origin=Sri+Lanka&max=900&sort=price-asc&designation=bestseller', '/shop?origin=India&origin=Sri+Lanka&max=900&sort=price-asc&designation=bestseller'],
    ['campaign and ad-click names', '/?utm_source=insta&utm_campaign=x%20y&gclid=g1&gbraid=g2&wbraid=g3&fbclid=f1&msclkid=m1', '/?utm_source=insta&utm_campaign=x%20y&gclid=g1&gbraid=g2&wbraid=g3&fbclid=f1&msclkid=m1'],
    ['a name nobody listed', '/shop?q=a&phone=made-up&Q=b', '/shop?q=a'],
    ['an escaped name', '/shop?%71=a&%63ode=made-up', '/shop?%71=a'],
  ])('%s', (_what, address, path) => {
    expect(cleanAddress(ORIGIN + address)).toEqual({ origin: ORIGIN, path, href: ORIGIN + path });
  });

  it('keeps another site as its origin and cleans the rest', () => {
    expect(cleanAddress('https://www.google.com/').href).toBe('https://www.google.com/');
    expect(cleanAddress('https://user:made-up@db.example.test/verify?token=made-up&type=x').href).toBe('https://db.example.test/verify');
    expect(cleanAddress('android-app://com.google.android.gm/').href).toBe('android-app://com.google.android.gm/');
  });

  it.each([
    '', 'not an address', '/auth#access_token=made-up', 'access_token:made-up', 'https://', 'https://[made-up', 'data:text/plain,made-up',
  ])('gives the site origin and / for %j', (address) => {
    expect(cleanAddress(address)).toEqual({ origin: ORIGIN, path: '/', href: `${ORIGIN}/` });
  });

  it('has one list of allowed names', () => {
    expect([...ALLOWED_QUERY_NAMES].sort()).toEqual([
      'cat', 'category', 'designation', 'fbclid', 'gbraid', 'gclid', 'max', 'mode', 'msclkid', 'oauth', 'origin', 'q', 'sort', 'src', 'tab', 'tag', 'wbraid',
    ]);
  });
});
