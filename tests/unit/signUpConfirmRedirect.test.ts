import { describe, expect, it } from 'vitest';
import { signUpConfirmRedirectTo } from '../../src/lib/apiAuth';

/** Where the sign-up confirmation email brings the shopper back to. */
describe('signUpConfirmRedirectTo', () => {
  it('carries the page the shopper came from', () => {
    expect(signUpConfirmRedirectTo('https://coco36.com', '/checkout'))
      .toBe('https://coco36.com/auth?redirect=%2Fcheckout');
  });

  it.each([
    ['nothing', null],
    ['home', '/'],
    ['another site', 'https://other.example'],
    ['another site without a scheme', '//other.example'],
    ['another site behind a backslash', '/\\other.example'],
  ])('is plain /auth for %s', (_name, from) => {
    expect(signUpConfirmRedirectTo('https://coco36.com', from)).toBe('https://coco36.com/auth');
  });
});
