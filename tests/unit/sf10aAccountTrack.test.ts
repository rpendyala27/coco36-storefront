import { htmlTreeAsString } from '@sentry/browser-utils';
import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SF-10a · the account, order and tracking pages on a phone.
 *
 * The suite has no DOM (see accountInvoices.test.ts): `mount()` runs a page's
 * own hooks by hand, so a test reads the page's HTML or presses a button in
 * the element tree. Pixel sizes are measured in a browser and written in the
 * PR; here the size classes guard against a regression.
 */

const hooks = vi.hoisted(() => ({ on: false, at: 0, state: [] as unknown[], effects: [] as (() => unknown)[] }));
const db = vi.hoisted(() => ({ orders: [] as Record<string, unknown>[], shipment: null as Record<string, unknown> | null }));
const route = vi.hoisted(() => ({ params: {} as Record<string, string> }));
const book = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], setDefault: [] as unknown[][], removed: [] as unknown[][] }));

vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  return {
    ...real,
    useState: (init: unknown) => {
      if (!hooks.on) return real.useState(init);
      const k = hooks.at++;
      if (!(k in hooks.state)) hooks.state[k] = typeof init === 'function' ? init() : init;
      return [hooks.state[k], (v: unknown) => { hooks.state[k] = typeof v === 'function' ? v(hooks.state[k]) : v; }];
    },
    useRef: (init: unknown) => {
      if (!hooks.on) return real.useRef(init);
      const k = hooks.at++;
      return (hooks.state[k] ??= { current: init });
    },
    useEffect: (fn: () => void, deps?: unknown[]) => (hooks.on ? void hooks.effects.push(fn) : real.useEffect(fn, deps)),
    useCallback: (fn: () => void, deps: unknown[]) => (hooks.on ? fn : real.useCallback(fn, deps)),
  };
});

vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => () => {},
  useParams: () => route.params,
}));

vi.mock('../../src/context/AuthContext', () => ({
  AuthPending: () => null,
  useAuth: () => ({ user: { id: 'u1', email: 'asha@example.test' }, profile: null, loading: false, signingOut: false }),
}));

vi.mock('../../src/lib/supabase', () => {
  const from = (table: string) => {
    let one = false;
    const result = () => {
      if (table === 'orders') return { data: one ? db.orders[0] ?? null : db.orders, error: null };
      if (table === 'shipments') return { data: db.shipment, error: null };
      return { data: one ? null : [], error: null };
    };
    const b: Record<string, unknown> = {
      select: () => b,
      maybeSingle: async () => { one = true; return result(); },
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, no),
    };
    for (const m of ['eq', 'in', 'is', 'order', 'limit']) b[m] = () => b;
    return b;
  };
  return { supabase: { from }, isSupabaseConfigured: true, API_URL: 'https://admin.example.test' };
});

vi.mock('../../src/lib/addresses', async (original) => ({
  ...(await original<typeof import('../../src/lib/addresses')>()),
  listAddresses: async () => book.rows,
  setDefaultAddress: async (...args: unknown[]) => { book.setDefault.push(args); },
  softDeleteAddress: async (...args: unknown[]) => { book.removed.push(args); },
}));

const { Account } = await import('../../src/pages/Account');
const { AccountOrderDetail } = await import('../../src/pages/AccountOrderDetail');
const { Track } = await import('../../src/pages/Track');
const { AddressForm } = await import('../../src/components/AddressForm');
const { resetStoreConfigCache } = await import('../../src/lib/storeConfig');
const { DEFAULT_POLICY } = await import('../../src/seo/site');
const { SUPPORT_EMAIL } = await import('../../src/lib/supportContact');

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const ORDER_NUMBER = 'SO-W-261208-001';
const AWB = 'AWB123';
const ORDER_LINK = `/account/orders/${ORDER_ID}`;
const INVOICE_LINK = `${ORDER_LINK}/invoice`;

const HOME = { id: 'addr-1', label: 'Home', name: 'Asha Rao', line1: '1 Test Lane', line2: null, city: 'Test City', state: 'Test State', pincode: '500001', gstin: null, is_default: true, created_at: '2026-12-01T06:00:00Z' };
const SHOP = { ...HOME, id: 'addr-2', label: 'Shop', line1: '2 Market Road', is_default: false };

function setOrder(extra: Record<string, unknown> = {}) {
  db.orders = [{
    id: ORDER_ID, order_number: ORDER_NUMBER, status: 'delivered', payment_method: 'prepaid', placed_at: '2026-12-08T06:00:00Z', cancel_reason: null,
    subtotal_paise: 105000, shipping_paise: 0, total_paise: 105000, order_items: [{ id: 'i1' }, { id: 'i2' }], items: [], shipping: null,
    shipment: [{ awb: AWB, courier: 'Test Courier', status: 'delivered' }],
    invoice: [{ id: 'inv1', status: 'issued', invoice_number: 'INV-1', buyer_name: null, buyer_gstin: null, buyer_state: null, buyer_state_code: null }],
    bill: { gstin: null }, ...extra,
  }];
}

// ── The store settings the admin reports (GET {API_URL}/api/public/config) ──
const admin = { payload: null as unknown, down: false };
const adminConfig = (returnWindowDays: number) => ({ ...DEFAULT_POLICY, returnWindowDays });

type Page = () => ReactElement | null;
const tick = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };

function render(page: Page): ReactElement | null {
  hooks.on = true;
  hooks.at = 0;
  try { return page(); } finally { hooks.on = false; }
}

/** First render, the effects, the reads, then the tree the shopper sees. */
async function mount(page: Page): Promise<ReactElement | null> {
  Object.assign(hooks, { at: 0, state: [], effects: [] });
  render(page);
  for (const run of hooks.effects.splice(0)) run();
  await tick();
  return render(page);
}

const html = (tree: ReactElement | null) => renderToStaticMarkup(createElement(MemoryRouter, null, tree));
const open = async (page: Page) => html(await mount(page));

type Props = Record<string, unknown> & { children?: unknown; className?: string; onClick?: () => unknown };
const props = (el: ReactElement) => el.props as Props;

function elements(node: unknown, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) node.forEach((n) => elements(n, out));
  else if (isValidElement(node)) { out.push(node); elements(props(node).children, out); }
  return out;
}

function text(node: unknown): string {
  if (Array.isArray(node)) return node.map(text).join('');
  if (isValidElement(node)) return text(props(node).children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}

/** The address card with this first line, then its action button by label. */
function addressAction(tree: ReactElement | null, line1: string, label: string): ReactElement {
  const card = elements(tree).find((el) => el.type === 'li' && text(el).includes(line1));
  const button = elements(card).find((el) => el.type === 'button' && text(el).trim() === label);
  if (!button) throw new Error(`no "${label}" button on the ${line1} card`);
  return button;
}

/** Every opening tag of this name in the HTML, as attribute maps. */
function tags(markup: string, name: string): Record<string, string>[] {
  return [...markup.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'g'))].map((m) =>
    Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])));
}
const link = (markup: string, href: string) => tags(markup, 'a').find((a) => a.href === href);
const classes = (el: { class?: string } | undefined) => (el?.class ?? '').split(/\s+/);

/** How deep `<a>` is nested at its deepest: 1 means no link sits inside another. */
function deepestLink(markup: string): number {
  let depth = 0;
  let deepest = 0;
  for (const m of markup.matchAll(/<a\b|<\/a>/g)) {
    depth += m[0] === '</a>' ? -1 : 1;
    deepest = Math.max(deepest, depth);
  }
  return deepest;
}

/** Just enough of a browser element for Sentry's own naming function. */
class FakeElement {
  constructor(readonly tagName: string, readonly attrs: Record<string, string>, readonly parentNode: FakeElement | null) {}
  get id() { return this.attrs.id ?? ''; }
  get className() { return this.attrs.class ?? ''; }
  get dataset() { return { sentryComponent: this.attrs['data-sentry-component'], sentryElement: this.attrs['data-sentry-element'] }; }
  getAttribute(name: string) { return this.attrs[name] ?? null; }
}

/** The name Sentry gives each element of this HTML, in page order. */
function sentryNames(markup: string): string[] {
  vi.stubGlobal('HTMLElement', FakeElement);
  const names: string[] = [];
  let parent: FakeElement | null = null;
  for (const [, close, tag, attrs, selfClosed] of markup.matchAll(/<(\/?)([\w-]+)([^>]*?)(\/?)>/g)) {
    if (close) { parent = parent?.parentNode ?? null; continue; }
    const el: FakeElement = new FakeElement(tag.toUpperCase(), Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])), parent);
    names.push(htmlTreeAsString(el));
    if (!selfClosed) parent = el;
  }
  return names;
}

beforeEach(() => {
  setOrder();
  route.params = { id: ORDER_ID, awb: AWB };
  db.shipment = null;
  Object.assign(book, { rows: [HOME, SHOP], setDefault: [], removed: [] });
  Object.assign(admin, { payload: null, down: false });
  resetStoreConfigCache();
  vi.stubGlobal('fetch', async (url: unknown) => {
    if (admin.down) throw new Error('offline');
    if (String(url) === 'https://admin.example.test/api/public/config') return { ok: true, json: async () => admin.payload };
    return { ok: false, json: async () => null };
  });
});

afterEach(() => { vi.unstubAllGlobals(); });

describe('/account order list (A1)', () => {
  it('has no link inside a link', async () => {
    const page = await open(Account);
    expect(link(page, ORDER_LINK)).toBeDefined();
    expect(link(page, INVOICE_LINK)).toBeDefined();
    expect(deepestLink(page)).toBe(1);
  });

  it('puts the order link first, then the invoice link, in one row', async () => {
    const page = await open(Account);
    const row = /<li\b[^>]*>(?:(?!<\/li>)[\s\S])*<\/li>/g;
    const rows = [...page.matchAll(row)].map((m) => m[0]).filter((r) => r.includes(ORDER_NUMBER));
    expect(rows).toHaveLength(1);
    expect(tags(rows[0], 'a').map((a) => a.href)).toEqual([ORDER_LINK, INVOICE_LINK]);
  });

  it('keeps the order number on one line', async () => {
    const page = await open(Account);
    const number = new RegExp(`<p class="([^"]*)">${ORDER_NUMBER}</p>`).exec(page);
    expect(number?.[1].split(/\s+/)).toContain('whitespace-nowrap');
  });

  it('gives the invoice link a 44px target and a name that says which order', async () => {
    const invoice = link(await open(Account), INVOICE_LINK);
    expect(classes(invoice)).toEqual(expect.arrayContaining(['min-w-11', 'min-h-11']));
    expect(invoice?.['aria-label']).toBe(`View invoice for order ${ORDER_NUMBER}`);
  });
});

describe('/account address book (A2)', () => {
  it('Set default, Edit and Delete are each at least 44px tall', async () => {
    const tree = await mount(Account);
    for (const label of ['Set default', 'Edit', 'Delete']) {
      expect(props(addressAction(tree, SHOP.line1, label)).className?.split(/\s+/), label).toContain('min-h-11');
    }
  });

  it('Delete sits apart from Edit, also when the row wraps on a narrow phone', async () => {
    const tree = await mount(Account);
    const card = elements(tree).find((el) => el.type === 'li' && text(el).includes(SHOP.line1));
    const row = elements(card).find((el) => el.type === 'div' && (props(el).className ?? '').split(/\s+/).includes('border-t'));
    expect(props(addressAction(tree, SHOP.line1, 'Delete')).className?.split(/\s+/)).toContain('ml-auto');
    expect(row && props(row).className?.split(/\s+/)).toContain('gap-y-2');
  });

  it('Set default still makes that address the default', async () => {
    const tree = await mount(Account);
    await props(addressAction(tree, SHOP.line1, 'Set default')).onClick?.();
    expect(book.setDefault).toEqual([['u1', SHOP.id]]);
    expect(book.removed).toEqual([]);
  });

  it('Edit still opens that address in the form', async () => {
    const tree = await mount(Account);
    props(addressAction(tree, SHOP.line1, 'Edit')).onClick?.();
    const form = elements(render(Account)).find((el) => el.type === AddressForm);
    expect(form && props(form).initial).toEqual(SHOP);
    expect(book.setDefault).toEqual([]);
    expect(book.removed).toEqual([]);
  });

  it('Delete still asks first, then removes that address', async () => {
    const answers = [false, true];
    const asked: string[] = [];
    vi.stubGlobal('window', { confirm: (q: string) => { asked.push(q); return answers.shift(); } });
    const tree = await mount(Account);

    await props(addressAction(tree, SHOP.line1, 'Delete')).onClick?.();
    expect(book.removed).toEqual([]);

    await props(addressAction(tree, SHOP.line1, 'Delete')).onClick?.();
    expect(book.removed).toEqual([['u1', SHOP.id]]);
    expect(asked).toEqual(['Remove this address from your book?', 'Remove this address from your book?']);
    expect(book.setDefault).toEqual([]);
  });
});

describe('order page (O1, O2, O3)', () => {
  it('Track shipment is 14px with a 44px tap area', async () => {
    const track = link(await open(AccountOrderDetail), `/track/${AWB}`);
    expect(classes(track)).toEqual(expect.arrayContaining(['text-sm', 'min-h-11']));
    expect(classes(track)).not.toContain('text-[10px]');
  });

  it.each([10, 14])('the return text names the %i days from store settings', async (days) => {
    admin.payload = adminConfig(days);
    const page = await open(AccountOrderDetail);
    expect(page).toContain(`Damaged, wrong, missing, or expired or near-expiry items can be reported within ${days} days of delivery.`);
    expect(page).not.toContain('eligibility window');
    expect(page).not.toContain('Not satisfied?');
  });

  it('the return text falls back to the default days when settings cannot be read', async () => {
    admin.down = true;
    const page = await open(AccountOrderDetail);
    expect(DEFAULT_POLICY.returnWindowDays).toBe(7);
    expect(page).toContain('Damaged, wrong, missing, or expired or near-expiry items can be reported within 7 days of delivery.');
    expect(page).not.toContain('eligibility window');
  });

  it.each(['delivered', 'shipped', 'confirmed'])('a %s order shows the support contact', async (status) => {
    setOrder({ status });
    const page = await open(AccountOrderDetail);
    expect(page).toMatch(/Need help\?/);
    expect(classes(link(page, `mailto:${SUPPORT_EMAIL}`))).toContain('min-h-11');
  });

  it('the return section still shows only on a delivered order', async () => {
    expect(await open(AccountOrderDetail)).toContain('Request Return');
    setOrder({ status: 'shipped' });
    const shipped = await open(AccountOrderDetail);
    expect(shipped).not.toContain('Request Return');
    expect(shipped).not.toContain('can be reported within');
  });
});

describe('/track heading', () => {
  it('a long AWB breaks onto the next line, not off the screen', async () => {
    db.shipment = { awb: AWB, courier: 'Test Courier', status: 'in_transit', order_id: ORDER_ID, shiprocket_shipment_id: 42, order: { status: 'shipped' } };
    const heading = tags(await open(Track), 'h1')[0];
    expect(classes(heading)).toContain('break-words');
  });
});

describe('/track timeline (T2)', () => {
  // Already right on main (Track.tsx reached ? leaf : grey). This pins it.
  it('an in-transit shipment shows two steps reached and two grey', async () => {
    db.shipment = { awb: AWB, courier: 'Test Courier', status: 'in_transit', order_id: ORDER_ID, shiprocket_shipment_id: 42, order: { status: 'shipped' } };
    const page = await open(Track);
    const steps = [...page.matchAll(/<li class="flex items-start gap-4"><div class="([^"]*)">[\s\S]*?<p class="([^"]*)">([^<]*)<\/p>/g)]
      .map((m) => ({ label: m[3], icon: m[1].split(/\s+/), words: m[2].split(/\s+/) }));
    expect(steps.map((s) => s.label)).toEqual(['Pickup Scheduled', 'In Transit', 'Out for Delivery', 'Delivered']);
    expect(steps.map((s) => s.icon.includes('bg-brand-leaf'))).toEqual([true, true, false, false]);
    expect(steps.map((s) => s.icon.includes('bg-brand-surface') && s.icon.includes('text-brand-muted'))).toEqual([false, false, true, true]);
    expect(steps.map((s) => s.words.includes('text-brand-muted'))).toEqual([false, false, true, true]);
    expect(page.match(/Current Status/g)).toHaveLength(1);
  });
});

describe('element names', () => {
  const OTHER = { id: '22222222-2222-4222-8222-222222222222', number: 'SO-W-261209-002', awb: 'AWB456' };
  const showOrder = (id: string, number: string, awb: string) => {
    route.params = { id, awb };
    db.shipment = { awb, courier: 'Test Courier', status: 'in_transit', order_id: id, shiprocket_shipment_id: 42, order: { status: 'shipped' } };
    setOrder({ id, order_number: number, shipment: [{ awb, courier: 'Test Courier', status: 'delivered' }] });
  };

  it.each<[string, Page]>([['account', Account], ['order', AccountOrderDetail], ['track', Track]])('the %s page names its elements the same for every order', async (_name, page) => {
    showOrder(ORDER_ID, ORDER_NUMBER, AWB);
    const first = await open(page);
    showOrder(OTHER.id, OTHER.number, OTHER.awb);
    const second = await open(page);
    expect(second).not.toBe(first);
    expect(sentryNames(first).length).toBeGreaterThan(10);
    expect(sentryNames(second)).toEqual(sentryNames(first));
  });

  it('the invoice link has a fixed name, also for the icon inside it', async () => {
    const names = sentryNames(await open(Account));
    expect(names.filter((n) => n.endsWith('order-invoice-link'))).toHaveLength(1);
    expect(names.some((n) => n.includes('order-invoice-link > svg'))).toBe(true);
  });
});
