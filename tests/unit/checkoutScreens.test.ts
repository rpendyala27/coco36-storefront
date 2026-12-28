import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CartItem } from '../../src/types';

vi.mock('../../src/lib/supabase', () => ({ API_URL: '', RAZORPAY_KEY_ID: '', isSupabaseConfigured: false, supabase: {} }));

import { PaymentResult } from '../../src/components/PaymentResult';
import { CartChangeDialog, TotalChangedDialog } from '../../src/components/ConfirmDialog';
import { PriceChangeNotice } from '../../src/components/CartSummary';
import { finishedOnReturn } from '../../src/pages/usePrepaidCheckout';
import { MemoryRouter } from 'react-router-dom';

/** What the shopper reads in the pop-ups and on the result screens. */

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, el)).replace(/&#x27;/g, "'");
const item = (sizeId: string, name: string, over: Partial<CartItem> = {}): CartItem => ({
  productId: sizeId, sizeId, name, sizeLabel: '250 g', quantity: 2, unitPriceInPaise: 10_000, image: '', ...over,
});

describe('result screens', () => {
  const page = (phase: Parameters<typeof PaymentResult>[0]['phase'], over = {}) =>
    html(createElement(PaymentResult, { phase, orderNumber: 'C36-1', totalPaise: 12_000, ...over }));

  it('paid but the stock had gone: refund is reviewed, with no automatic or timed promise', () => {
    const p = page('paid_cancelled');
    expect(p).toContain('₹120');
    expect(p).toContain('COCO36 will review your refund');
    expect(p).toContain('Order C36-1');
    expect(p).toContain('mailto:');
    expect(p).not.toMatch(/automatic|working day|within|being processed|Order confirmed/i);
  });

  it('paid, under review: not confirmed, do not pay again', () => {
    const p = page('paid_under_review');
    expect(p).toContain("Don't pay again");
    expect(p).toContain('mailto:');
    expect(p).not.toMatch(/Order confirmed/);
  });

  it('no order yet: no empty order number, and a way to check again', () => {
    const p = page('checking', { orderNumber: '', totalPaise: 0, onCheckAgain: () => {} });
    expect(p).not.toContain('>Order ');
    expect(p).toContain('Check again');
    expect(page('checking')).not.toContain('Check again');
  });

  it('coming back after the tab closed mid-payment', () => {
    expect(page('probing', { orderNumber: '' })).toContain('Checking your last payment…');
  });
});

describe('sold-out pop-up', () => {
  const items = [item('a', 'Rice'), item('b', 'Sugar')];
  const pop = (qty: number[]) => html(createElement(CartChangeDialog, {
    items, changes: qty.map((q, i) => ({ sizeId: items[i].sizeId, qty: q, why: 'stock' as const })), onAgree: () => {}, onClose: () => {},
  }));
  it('names the item and asks', () => {
    expect(pop([0])).toContain('Rice (250 g) is out of stock.');
    expect(pop([0])).toContain('Continue without it?');
    // SA-14: Cancel first, so the browser puts focus on it.
    expect(pop([0])).toMatch(/>Cancel<[\s\S]*>Continue</);
  });
  it('everything out: nothing to continue with', () => {
    expect(pop([0, 0])).toContain('Everything in your cart is out of stock.');
    expect(pop([0, 0])).not.toContain('>Continue<');
    expect(pop([0, 0])).toContain('>OK<');
  });
});

describe('price changes', () => {
  it('the pop-up shows the new total', () => {
    const p = html(createElement(TotalChangedDialog, { totalPaise: 12_000, onAgree: () => {}, onClose: () => {} }));
    expect(p).toContain('Your total is now ₹120');
    expect(p).toMatch(/>Cancel<[\s\S]*>Pay ₹120</);
  });
  it('the notice names the item, new price and old price', () => {
    const p = html(createElement(PriceChangeNotice, { items: [item('a', 'Rice', { unitPriceInPaise: 12_000, priceWasInPaise: 10_000 }), item('b', 'Sugar')] }));
    expect(p).toContain('Rice (250 g) is now ₹120 (was ₹100).');
    expect(p).not.toContain('Sugar');
    expect(html(createElement(PriceChangeNotice, { items: [item('b', 'Sugar')] }))).toBe('');
  });
});

describe('checkout page wiring', () => {
  const src = readFileSync(path.resolve(__dirname, '../../src/pages/Checkout.tsx'), 'utf8');
  const submit = src.slice(src.indexOf('const handleSubmit'), src.indexOf('// Wait for the session'));

  it('online payments start a checkout and never reach orders/create, unless an older unpaid order is being paid', () => {
    const online = submit.indexOf("if (paymentMethod === 'prepaid' && !unpaidOrder)");
    const create = submit.indexOf('/api/orders/create');
    expect(online).toBeGreaterThan(-1);
    expect(create).toBeGreaterThan(online);
    expect(submit.slice(online, create)).toContain('payPrepaid({');
    expect(submit.slice(online, create)).toMatch(/payPrepaid\([\s\S]*?\n {8}return;\r?\n/);
    expect(submit.match(/\/api\/orders\/create/g)).toHaveLength(1);
  });

  it('cash on delivery still creates the order at once, after checking the last online payment', () => {
    const create = submit.indexOf('/api/orders/create');
    expect(submit.slice(0, create)).toContain('if (!(await lastCheckoutClear(last))) return;');
    expect(submit.slice(create)).toContain("setConfirmedOrder({ orderId, orderNumber, total_paise: amount, phase: 'confirmed' });");
  });

  it('an online checkout leaves the cart only when the server says confirmed', () => {
    const hook = readFileSync(path.resolve(__dirname, '../../src/pages/usePrepaidCheckout.ts'), 'utf8');
    expect(src.match(/takePaid\(/g)).toHaveLength(1);
    expect(hook).toContain("if (state === 'confirmed') latest.current.onConfirmed(order, last.lines);");
    expect(hook.match(/onConfirmed\(/g)).toHaveLength(1);
  });

  it('the total to agree to is the one on screen at the tap, not one that arrived meanwhile', () => {
    expect(src).toContain('const sameAsPage = total === summary.total &&');
    expect(src).not.toContain('pageTotal');
  });

  it('a finished result makes way when the shopper goes to checkout again', () => {
    expect(finishedOnReturn('confirmed')).toBe(true);
    expect(finishedOnReturn('paid_cancelled')).toBe(true);
    for (const p of ['confirming', 'checking', 'probing', 'paid_under_review'] as const) expect(finishedOnReturn(p)).toBe(false);
    expect(src).toContain('const visit = useLocation().key;');
    expect(src).toMatch(/usePrepaidCheckout\(\{\s*uid,\s*submitLock,\s*visit,/);
  });

  it('a signed-out shopper is sent to sign in and back to checkout', () => {
    expect(src).toContain("if (!user) navigate('/auth?redirect=/checkout', { replace: true });");
  });
});
