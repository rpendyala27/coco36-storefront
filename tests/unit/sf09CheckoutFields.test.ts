import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SF-09 · checkout, address and sign-in fields: real labels, the right
 * keyboards, and nothing different in what is sent.
 *
 * "What checkout posts": the shopper types a name and a phone number on the
 * real Checkout page and presses the button; the test reads the request body,
 * as text, at both endpoints: POST /api/checkout/start (online) and POST
 * /api/orders/create (cash on delivery). The expected bodies are literals, and
 * those tests passed unchanged on the commit before SF-09 (c1b8ea2, see
 * 09f5c61).
 *
 * The suite has no DOM (see sf10aAccountTrack.test.ts): a page's own hooks
 * are run by hand and its fields are found by their label in the element tree.
 * Pixel sizes and contrast are measured in a browser and written in the PR.
 */

type Effect = { fn: () => unknown; deps?: unknown[]; ran?: unknown[]; pending: boolean };
const hooks = vi.hoisted(() => ({ on: false, at: 0, slots: [] as unknown[] }));
const book = vi.hoisted(() => ({ list: null as null | (() => Promise<unknown[]>), added: null as Record<string, unknown> | null | Promise<unknown>, replaced: [] as unknown[][], oldRemoved: true, checkedPins: [] as string[] }));
/** Set when stock cut the line (SA-05). */
const cut = vi.hoisted(() => ({ from: undefined as number | undefined }));
const sent = vi.hoisted(() => ({ requests: [] as { url: string; method?: string; body?: string }[] }));

vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  const slot = <T,>(make: () => T): { k: number; v: T } => {
    const k = hooks.at++;
    if (!(k in hooks.slots)) hooks.slots[k] = make();
    return { k, v: hooks.slots[k] as T };
  };
  return {
    ...real,
    useState: (init: unknown) => {
      if (!hooks.on) return real.useState(init);
      const { k, v } = slot(() => (typeof init === 'function' ? (init as () => unknown)() : init));
      return [v, (next: unknown) => { hooks.slots[k] = typeof next === 'function' ? (next as (p: unknown) => unknown)(hooks.slots[k]) : next; }];
    },
    useRef: (init: unknown) => (hooks.on ? slot(() => ({ current: init })).v : real.useRef(init)),
    useId: () => (hooks.on ? slot(() => `field-${hooks.at}`).v : real.useId()),
    useMemo: (fn: () => unknown, deps: unknown[]) => (hooks.on ? fn() : real.useMemo(fn, deps)),
    useCallback: (fn: () => unknown, deps: unknown[]) => (hooks.on ? fn : real.useCallback(fn, deps)),
    useEffect: (fn: () => void, deps?: unknown[]) => {
      if (!hooks.on) return real.useEffect(fn, deps);
      const e = slot<Effect>(() => ({ fn, pending: false })).v;
      e.fn = fn;
      e.deps = deps;
      e.pending = !deps || !e.ran || deps.some((d, i) => !Object.is(d, e.ran![i]));
      return undefined;
    },
  };
});

vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => () => {},
  useLocation: () => ({ key: 'visit-1' }),
  useSearchParams: () => [new URLSearchParams(), () => {}],
}));

const VARIANT = '22222222-2222-4222-8222-222222222222';
const HOME = { id: 'addr-1', label: 'Home', name: 'Asha Rao', line1: '1 Test Lane', line2: null, city: 'Test City', state: 'Telangana', pincode: '500001', gstin: null, is_default: true, created_at: '2026-12-01T06:00:00Z' };
const account = vi.hoisted(() => ({ signedIn: true, uid: 'u1', profile: null as Record<string, unknown> | null, returnWindowDays: 7 }));

vi.mock('../../src/context/CartContext', () => ({
  useCart: () => ({
    items: [{ productId: 'p1', sizeId: '22222222-2222-4222-8222-222222222222', quantity: 2, name: 'Vanilla Beans', sizeLabel: '5 beans', unitPriceInPaise: 89_900, image: 'https://img.example.test/vanilla.jpg', sku: 'VAN-5', ...(cut.from ? { quantityWas: cut.from } : {}) }],
    clear: () => {}, changeItems: () => {}, subtotal: 179_800, stock: null, setMaxQty: () => {}, refreshStock: () => {},
    removedLines: [], dismissRemovedLines: () => {},
  }),
}));
vi.mock('../../src/context/AuthContext', () => ({
  AuthPending: () => null,
  useAuth: () => ({
    user: account.signedIn ? { id: account.uid, email: 'asha@example.test' } : null, profile: account.profile, loading: false,
    passwordRecovery: false, authLinkError: null, clearAuthLinkError: () => {},
  }),
}));
vi.mock('../../src/lib/supabase', () => ({ API_URL: 'https://admin.example.test', RAZORPAY_KEY_ID: 'rzp_test_x', isSupabaseConfigured: true, supabase: {} }));
vi.mock('../../src/lib/apiAuth', async (original) => ({
  ...(await original<typeof import('../../src/lib/apiAuth')>()),
  authHeader: async () => ({ Authorization: 'Bearer test-token' }),
}));
vi.mock('../../src/lib/storeConfig', async (original) => {
  const real = await original<typeof import('../../src/lib/storeConfig')>();
  return { ...real, useStoreConfig: () => ({ ...real.DEFAULT_CONFIG, codEnabled: true, orderingOpen: true, returnWindowDays: account.returnWindowDays }) };
});
vi.mock('../../src/lib/addresses', async (original) => ({
  ...(await original<typeof import('../../src/lib/addresses')>()),
  listAddresses: async () => (book.list ? book.list() : [HOME]),
  addAddress: async () => book.added,
  replaceAddress: async (...args: unknown[]) => { book.replaced.push(args); const created = await book.added; return { created, oldRemoved: created !== null && book.oldRemoved }; },
}));
vi.mock('../../src/lib/delivery', async (original) => ({
  ...(await original<typeof import('../../src/lib/delivery')>()),
  checkDelivery: async (pin: string) => { book.checkedPins.push(pin); return { deliverable: true, codAllowed: true }; },
  rememberPincode: () => {},
}));
vi.mock('../../src/lib/codGate', async (original) => ({
  ...(await original<typeof import('../../src/lib/codGate')>()),
  fetchCodEnabled: async () => true,
}));
vi.mock('../../src/lib/checkout', async (original) => ({
  ...(await original<typeof import('../../src/lib/checkout')>()),
  newIdempotencyKey: () => 'key-1',
}));
vi.mock('../../src/lib/analytics', () => ({ trackBeginCheckout: () => {}, trackPurchase: () => {} }));
vi.mock('../../src/lib/userStorage', async (original) => ({
  ...(await original<typeof import('../../src/lib/userStorage')>()),
  browserStores: () => ({ local: null, session: null }),
}));
vi.mock('../../src/pages/useCheckoutResume', () => ({ useCheckoutResume: () => ({ notice: null, checking: null }) }));
vi.mock('../../src/pages/usePrepaidCheckout', () => {
  const here = { current: new AbortController() };
  return {
    finishedOnReturn: () => false,
    usePrepaidCheckout: () => ({ result: null, here, load: () => [], save: () => {}, forget: () => {}, settle: () => {}, confirming: () => {} }),
  };
});

const { Checkout } = await import('../../src/pages/Checkout');
const { AddressForm } = await import('../../src/components/AddressForm');
const { AuthPage } = await import('../../src/pages/Auth');
const { FormField } = await import('../../src/components/FormField');
const { PHONE_INVALID_MESSAGE, PHONE_REQUIRED_MESSAGE, mobileDigits, mobileFieldEdit, normaliseIndianMobile } = await import('../../src/lib/phone');

type Props = Record<string, unknown> & { children?: unknown };
const props = (el: ReactElement) => el.props as Props;
const tick = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };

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

type Component<P> = (props: P) => ReactElement | null;
/** One render of a component with its hooks run by hand. Call again to see the next state. */
function run<P>(component: Component<P>, p: P): ReactElement | null {
  hooks.on = true;
  hooks.at = 0;
  try { return component(p); } finally { hooks.on = false; }
}
const render = () => run(Checkout as Component<object>, {});
/** Render, then run the effects whose inputs changed, until the page settles. */
async function settle(): Promise<ReactElement | null> {
  for (let pass = 0; pass < 6; pass++) {
    render();
    const due = (hooks.slots as Effect[]).filter((s) => s && typeof s === 'object' && 'pending' in s && s.pending);
    if (!due.length) break;
    for (const e of due) { e.pending = false; e.ran = e.deps ?? []; e.fn(); }
    await tick();
  }
  return render();
}

const field = (tree: ReactElement | null, label: string) => {
  const el = elements(tree).find((e) => props(e).label === label);
  if (!el) throw new Error(`no "${label}" field on the page`);
  return props(el) as Record<string, unknown> & { value: string; onChange: (v: string) => void };
};
const html = (tree: ReactElement | null) => renderToStaticMarkup(createElement(MemoryRouter, null, tree)).replace(/&amp;/g, '&');

/** Every opening tag of this name in the HTML, as attribute maps with lower-case names (React writes `autoComplete`). */
function tags(markup: string, name: string): Record<string, string>[] {
  return [...markup.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'g'))].map((m) =>
    Object.fromEntries([...m[1].matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((a) => [a[1].toLowerCase(), a[2] ?? ''])));
}
/** The text inputs a screen reader would announce with no name: no `<label for>` points at them. */
function unlabelled(markup: string): Record<string, string>[] {
  const named = new Set(tags(markup, 'label').map((l) => l.for).filter(Boolean));
  return tags(markup, 'input').filter((i) => i.type !== 'checkbox' && !(i.id && named.has(i.id)));
}
/** The input (or select) the label with this exact text points at. */
function inputFor(markup: string, label: string, tag = 'input'): Record<string, string> {
  const m = [...markup.matchAll(/<label\b([^>]*)>([^<]*)<\/label>/g)].find((l) => l[2] === label);
  const id = m?.[1].match(/for="([^"]*)"/)?.[1];
  const input = tags(markup, tag).find((i) => id && i.id === id);
  if (!input) throw new Error(`no input is labelled "${label}"`);
  return input;
}
const alertText = (tree: ReactElement | null) => text(elements(tree).find((e) => props(e).role === 'alert'));

/** Type the contact details, choose how to pay, press the button. Returns the page afterwards. */
async function checkOut(contact: { name: string; phone: string }, pay: 'online' | 'cod'): Promise<ReactElement | null> {
  let tree = await settle();
  field(tree, 'Full Name').onChange(contact.name);
  tree = render();
  field(tree, 'Phone').onChange(contact.phone);
  tree = render();
  if (pay === 'cod') {
    const cod = elements(tree).find((e) => props(e).testId === 'payment-cod');
    (props(cod!).onSelect as () => void)();
    tree = await settle();
  }
  const button = elements(tree).find((e) => e.type === 'button' && /^(Pay|Place order) — /.test(text(e).trim()));
  await (props(button!).onClick as () => Promise<void>)();
  await tick();
  return render();
}

const posted = (path: string) => sent.requests.filter((r) => r.url === `https://admin.example.test${path}`);

beforeEach(() => {
  Object.assign(hooks, { on: false, at: 0, slots: [] });
  sent.requests = [];
  cut.from = undefined;
  Object.assign(book, { list: null, added: null, replaced: [], oldRemoved: true, checkedPins: [] });
  account.signedIn = true;
  account.uid = 'u1';
  account.profile = null;
  account.returnWindowDays = 7;
  vi.stubGlobal('window', { Razorpay: class {}, setTimeout, clearTimeout });
  vi.stubGlobal('fetch', async (input: unknown, init?: { method?: string; body?: string }) => {
    sent.requests.push({ url: String(input), method: init?.method, body: init?.body });
    // The server refuses: the test only reads what was sent.
    return new Response(JSON.stringify({ error: 'Refused by the test.' }), { status: 400, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

/** The same number, the ways shoppers type it. Each was accepted before SF-09. */
const TYPED = ['9848022338', '+91 98480 22338', '+919848022338', '98480 22338', '098480-22338', '919848022338', '(98480) 22338'];

describe('online payment: POST /api/checkout/start', () => {
  it.each(TYPED)('typing %j posts the same body as before', async (phone) => {
    await checkOut({ name: 'Asha Rao', phone }, 'online');
    const [req, ...more] = posted('/api/checkout/start');
    expect(more).toEqual([]);
    expect(req.method).toBe('POST');
    expect(req.body).toBe(`{"items":[{"variantId":"${VARIANT}","qty":2}],"shipAddressId":"addr-1","billAddressId":"addr-1","customerName":"Asha Rao","customerPhone":"9848022338"}`);
    expect(posted('/api/orders/create')).toEqual([]);
  });
});

describe('cash on delivery: POST /api/orders/create', () => {
  it.each(TYPED)('typing %j posts the same body as before', async (phone) => {
    await checkOut({ name: 'Asha Rao', phone }, 'cod');
    const [req, ...more] = posted('/api/orders/create');
    expect(more).toEqual([]);
    expect(req.method).toBe('POST');
    expect(req.body).toBe(`{"items":[{"variantId":"${VARIANT}","qty":2}],"shipAddressId":"addr-1","billAddressId":"addr-1","customerName":"Asha Rao","customerPhone":"9848022338","paymentMethod":"cod","idempotencyKey":"key-1"}`);
    expect(posted('/api/checkout/start')).toEqual([]);
  });
});

describe('a line that stock cut from 5 to 2 (SA-05)', () => {
  it.each([
    ['online', '/api/checkout/start', ''],
    ['cod', '/api/orders/create', ',"paymentMethod":"cod","idempotencyKey":"key-1"'],
  ] as const)('%s: the page says so, and the posted body is the same', async (pay, path, rest) => {
    cut.from = 5;
    const tree = await checkOut({ name: 'Asha Rao', phone: '9848022338' }, pay);
    expect(html(tree)).toContain('>Changed from 5 to 2<');
    expect(posted(path).map((r) => r.body)).toEqual([
      `{"items":[{"variantId":"${VARIANT}","qty":2}],"shipAddressId":"addr-1","billAddressId":"addr-1","customerName":"Asha Rao","customerPhone":"9848022338"${rest}}`,
    ]);
  });
});

describe('typed one key at a time, as on a phone keyboard', () => {
  it.each(['9848022338', '919848022338', '09848022338', '+91 98480 22338'])('%j posts the same number as before', async (keys) => {
    await settle();
    for (const key of keys) field(render(), 'Phone').onChange(field(render(), 'Phone').value + key);
    const tree = render();
    field(tree, 'Full Name').onChange('Asha Rao');
    const button = elements(render()).find((e) => e.type === 'button' && /^Pay — /.test(text(e).trim()));
    await (props(button!).onClick as () => Promise<void>)();
    await tick();
    expect(posted('/api/checkout/start').map((r) => r.body)).toEqual([
      `{"items":[{"variantId":"${VARIANT}","qty":2}],"shipAddressId":"addr-1","billAddressId":"addr-1","customerName":"Asha Rao","customerPhone":"9848022338"}`,
    ]);
  });
});

describe('a number that is not an Indian mobile is still refused, and nothing is posted', () => {
  it.each([
    ['12345', PHONE_INVALID_MESSAGE],
    ['5848022338', PHONE_INVALID_MESSAGE],
    ['9999999999', PHONE_INVALID_MESSAGE],
    ['', PHONE_REQUIRED_MESSAGE],
  ])('typing %j', async (phone, message) => {
    for (const pay of ['online', 'cod'] as const) {
      Object.assign(hooks, { at: 0, slots: [] });
      const tree = await checkOut({ name: 'Asha Rao', phone }, pay);
      // SA-14: the message is the field's own, under it, and nowhere else.
      expect(field(tree, 'Phone').error).toBe(message);
      expect(alertText(tree)).toBe('');
    }
    expect(posted('/api/checkout/start')).toEqual([]);
    expect(posted('/api/orders/create')).toEqual([]);
  });
});

describe('the phone saved on the account', () => {
  it('is posted as it was before when the shopper does not touch the field', async () => {
    account.profile = { id: 'u1', name: 'Asha Rao', phone: '9848022338', email: 'asha@example.test' };
    const tree = await settle();
    const button = elements(tree).find((e) => e.type === 'button' && /^Pay — /.test(text(e).trim()));
    await (props(button!).onClick as () => Promise<void>)();
    await tick();
    expect(posted('/api/checkout/start').map((r) => r.body)).toEqual([
      `{"items":[{"variantId":"${VARIANT}","qty":2}],"shipAddressId":"addr-1","billAddressId":"addr-1","customerName":"Asha Rao","customerPhone":"9848022338"}`,
    ]);
  });
});

describe('the shared form field', () => {
  const one = (extra: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(FormField, { label: 'City', value: 'Pune', onChange: () => {}, ...extra }));

  it('links its label to its input, and two fields never share an id', () => {
    const markup = renderToStaticMarkup(createElement('div', null,
      createElement(FormField, { label: 'City', value: '', onChange: () => {} }),
      createElement(FormField, { label: 'State', value: '', onChange: () => {} })));
    expect(unlabelled(markup)).toEqual([]);
    const ids = tags(markup, 'input').map((i) => i.id);
    expect(new Set(ids).size).toBe(2);
    expect(tags(markup, 'label').map((l) => l.for)).toEqual(ids);
  });

  it('shows the label at 12px or more, at full strength', () => {
    const cls = (tags(one(), 'label')[0].class ?? '').split(/\s+/);
    expect(cls.some((c) => ['text-xs', 'text-[13px]', 'text-sm'].includes(c))).toBe(true);
    expect(cls.some((c) => /^opacity-|^text-\[(9|10|11)px\]$/.test(c))).toBe(false);
  });

  it('shows placeholder text at full strength too (it was 2:1 on white at half strength)', () => {
    const cls = (tags(one({ placeholder: '6-digit PIN' }), 'input')[0].class ?? '').split(/\s+/);
    expect(cls).toContain('placeholder:text-brand-muted');
    expect(cls.some((c) => /^placeholder:text-brand-muted\//.test(c))).toBe(false);
  });

  it('passes the name, the autofill hint, the keyboard and the rest to the input', () => {
    const input = tags(one({ name: 'pincode', autoComplete: 'postal-code', inputMode: 'numeric', required: true, placeholder: '6-digit PIN' }), 'input')[0];
    expect(input).toMatchObject({ name: 'pincode', autocomplete: 'postal-code', inputmode: 'numeric', placeholder: '6-digit PIN', type: 'text', value: 'Pune' });
    expect(input).toHaveProperty('required');
    expect(tags(one({ readOnly: true, type: 'email' }), 'input')[0]).toMatchObject({ type: 'email', readonly: '' });
  });

  it('shows a fixed prefix beside the input and reads it out with the field', () => {
    const markup = one({ prefix: '+91' });
    const input = tags(markup, 'input')[0];
    expect(markup).toContain(`<span id="${input['aria-describedby']}"`);
    expect(markup).toMatch(new RegExp(`<span id="${input['aria-describedby']}"[^>]*>\\+91</span>`));
    expect(tags(one(), 'input')[0]).not.toHaveProperty('aria-describedby');
  });
});

describe('the shared form field keeps the cursor where the shopper was editing', () => {
  /**
   * One edit in a browser input. `typed` is what the input holds after the
   * key or paste, with the cursor after `caret` characters; `shown` is what
   * the page then shows (the edit refused, or cleaned up). Returns where the
   * field moved the cursor to, if it did.
   */
  async function edit(typed: string, caret: number | null, shown: string, focused = true): Promise<number[][]> {
    const tree = run(FormField as Component<{ label: string; value: string; onChange: (v: string) => void }>, { label: 'Phone', value: shown, onChange: () => {} });
    const input = elements(tree).find((e) => e.type === 'input')!;
    const moved: number[][] = [];
    const el = {
      value: typed,
      selectionStart: caret,
      setSelectionRange: (from: number, to: number) => { moved.push([from, to]); },
      ownerDocument: { activeElement: null as unknown },
    };
    if (focused) el.ownerDocument.activeElement = el;
    (props(input).onChange as (e: { target: typeof el }) => void)({ target: el });
    el.value = shown; // React puts the value it was given back in the input, with the cursor at the end
    await tick();
    return moved;
  }

  it.each([
    // [in the input after the edit, cursor, shown by the page, cursor wanted]
    ['98480722338', 6, '9848022338', 5],   // 98480|22338 and a "7" the full field refuses (staging, 24 Dec 2026)
    ['79848022338', 1, '9848022338', 0],   // refused at the front
    ['98480223389', 11, '9848022338', 10], // refused at the end
    ['98480 22338', 6, '9848022338', 5],   // a space, cleaned away
    ['98480-2233', 6, '984802233', 5],     // a dash in a field that is not full
    ['5609001', 4, '560001', 3],           // 560|001 and a seventh PIN digit
    ['919848022338', 12, '9848022338', 10], // the twelfth digit after "91": the 91 comes off
    ['919848002233', 7, '9848002233', 5],  // 919848|02233 and a "0": twelve digits, so the 91 comes off
    ['9198480002233', 8, '91984802233', 6], // 919848|02233 and "00" pasted: too many, refused
    ['+91 98480 22338', 15, '9848022338', 10], // a paste
  ])('%j with the cursor at %i, shown as %j: the cursor goes to %i', async (typed, caret, shown, wanted) => {
    expect(await edit(typed, caret, shown)).toEqual([[wanted, wanted]]);
  });

  it('leaves the cursor to the browser when the input holds what was typed', async () => {
    expect(await edit('984822338', 4, '984822338')).toEqual([]);
  });

  it('never moves the cursor in a field the shopper is not in (browser autofill)', async () => {
    expect(await edit('+919848022338', 13, '9848022338', false)).toEqual([]);
  });

  it('leaves an input that has no cursor position to read (type="email") alone', async () => {
    expect(await edit('a b@example.test', null, 'ab@example.test')).toEqual([]);
  });
});

describe('the address form (account and checkout)', () => {
  const saved: unknown[] = [];
  const form = () => run(AddressForm as Component<{ onSubmit: (v: unknown) => void }>, { onSubmit: (v) => { saved.push(v); } });
  beforeEach(() => { saved.length = 0; });

  it('every field has a linked label, a name, and the browser autofill hint', () => {
    const markup = renderToStaticMarkup(createElement(AddressForm, { onSubmit: () => {} }));
    expect(unlabelled(markup)).toEqual([]);
    expect(inputFor(markup, 'Full Name')).toMatchObject({ name: 'name', autocomplete: 'name' });
    expect(inputFor(markup, 'Pincode')).toMatchObject({ name: 'pincode', autocomplete: 'postal-code', inputmode: 'numeric' });
    expect(inputFor(markup, 'Address Line 1')).toMatchObject({ name: 'line1', autocomplete: 'address-line1' });
    expect(inputFor(markup, 'Address Line 2 (optional)')).toMatchObject({ name: 'line2', autocomplete: 'address-line2' });
    expect(inputFor(markup, 'City')).toMatchObject({ name: 'city', autocomplete: 'address-level2' });
    expect(inputFor(markup, 'State', 'select')).toMatchObject({ name: 'state', autocomplete: 'address-level1' });
    expect(inputFor(markup, 'GSTIN (optional — for a GST invoice)')).toMatchObject({ name: 'gstin' });
    expect(new Set(tags(markup, 'input').map((i) => i.name)).size).toBe(tags(markup, 'input').length);
  });

  it.each([
    ['560001', '560001'],
    ['560 001', '560001'],
    ['PIN 56', '56'],
  ])('the PIN field takes six digits only: %j shows %j', (typed, shown) => {
    field(form(), 'Pincode').onChange(typed);
    expect(field(form(), 'Pincode').value).toBe(shown);
  });

  it('a full PIN field refuses a seventh digit, wherever it is typed: no digit falls off the end', () => {
    field(form(), 'Pincode').onChange('560001');
    field(form(), 'Pincode').onChange('1560001');
    expect(field(form(), 'Pincode').value).toBe('560001');
    field(form(), 'Pincode').onChange('5600019');
    expect(field(form(), 'Pincode').value).toBe('560001');
    expect(sent.requests.map((r) => r.url)).toEqual(['https://api.postalpincode.in/pincode/560001']);
  });

  it('looks up the city and state with the cleaned PIN', () => {
    field(form(), 'Pincode').onChange('560 001');
    expect(sent.requests.map((r) => r.url)).toEqual(['https://api.postalpincode.in/pincode/560001']);
  });

  it('saves the same address values as before', () => {
    const type = (label: string, v: string) => field(form(), label).onChange(v);
    type('Full Name', ' Asha Rao ');
    type('Pincode', '411001');
    type('Address Line 1', '1 Test Lane');
    type('City', 'Pune');
    type('State', 'Maharashtra');
    type('GSTIN (optional — for a GST invoice)', '27aaaaa0000a1z5');
    const el = form()!;
    (props(el).onSubmit as (e: { preventDefault: () => void }) => void)({ preventDefault: () => {} });
    expect(saved).toEqual([{ label: null, name: 'Asha Rao', line1: '1 Test Lane', line2: null, city: 'Pune', state: 'Maharashtra', pincode: '411001', gstin: '27AAAAA0000A1Z5', is_default: false }]);
  });
});

describe('mobileDigits: what the phone field shows', () => {
  it.each([
    ['9848022338', '9848022338'],
    ['+91 98480 22338', '9848022338'],
    ['+919848022338', '9848022338'],
    ['919848022338', '9848022338'],
    ['098480-22338', '9848022338'],
    ['(98480) 22338', '9848022338'],
    ['98480', '98480'],
    ['+91', '91'],
    ['91984802', '91984802'],
    ['9198480223', '9198480223'],
    ['91984802233', '91984802233'],
    ['phone', ''],
    ['', ''],
  ])('%j becomes %j', (typed, held) => {
    expect(mobileDigits(typed)).toBe(held);
  });

  it('agrees with the rule that decides what is sent, for every number that rule accepts', () => {
    for (const typed of [...TYPED, '9198480223', '6000000001', '09198480223']) {
      expect(normaliseIndianMobile(typed), typed).not.toBeNull();
      expect(normaliseIndianMobile(mobileDigits(typed)), typed).toBe(normaliseIndianMobile(typed));
    }
  });
});

describe('mobileFieldEdit: an edit that would not fit is refused, never cut', () => {
  it.each([
    // [what the input holds after the edit, what the field held before, what it holds now]
    ['98480223389', '9848022338', '9848022338'],  // an eleventh digit at the end
    ['79848022338', '9848022338', '9848022338'],  // a digit put in at the front: the last digit must not fall off
    ['98480 22338 ext 12', '', ''],               // a paste that is not a phone number
    ['984802233', '9848022338', '984802233'],     // deleting
    ['+91 98480 22338', '', '9848022338'],
    ['91984802233', '9198480223', '91984802233'], // typing after "91": one digit to go
    ['919848022338', '91984802233', '9848022338'],
    ['9198480223389', '91984802233', '91984802233'],
  ])('%j over %j gives %j', (typed, before, after) => {
    expect(mobileFieldEdit(typed, before)).toBe(after);
  });

  // The field before SF-09 took any text, so a number saved by it (a draft in an open
  // tab, an old profile row) can be longer than this field allows.
  it.each([
    ['44791112345', '447911123456', '44791112345'],          // Backspace at the end of twelve digits
    ['47911123456', '447911123456', '47911123456'],          // Delete at the front
    ['00919848022338', '009198480223389', '00919848022338'], // still too long, but shorter
    ['4479111234567', '447911123456', '447911123456'],       // a digit more is still refused
    ['557911123456', '447911123456', '447911123456'],        // as is a too-long number of the same length
  ])('a number saved too long can be shortened: %j over %j gives %j', (typed, before, after) => {
    expect(mobileFieldEdit(typed, before)).toBe(after);
  });
});

describe('checkout contact fields', () => {
  it('the phone field is ten digits after a fixed +91, with the number keyboard', async () => {
    const phone = field(await settle(), 'Phone');
    expect(phone).toMatchObject({ prefix: '+91', inputMode: 'numeric', type: 'tel', autoComplete: 'tel', name: 'phone', required: true });
    expect(phone.placeholder).toBeUndefined();
  });

  it.each([
    ['+91 98480 22338', '9848022338'],
    ['098480 22338', '9848022338'],
    ['98480', '98480'],
    ['91984802233', '91984802233'],
    ['98480 22338 ext 12', ''],
    ['nine', ''],
  ])('typing or pasting %j shows %j', async (typed, shown) => {
    field(await settle(), 'Phone').onChange(typed);
    expect(field(render(), 'Phone').value).toBe(shown);
  });

  it('a full field refuses another digit, wherever it is typed', async () => {
    field(await settle(), 'Phone').onChange('9848022338');
    field(render(), 'Phone').onChange('79848022338');
    expect(field(render(), 'Phone').value).toBe('9848022338');
    field(render(), 'Phone').onChange('98480223389');
    expect(field(render(), 'Phone').value).toBe('9848022338');
  });

  it('a number saved with +91 shows as its ten digits', async () => {
    account.profile = { id: 'u1', name: 'Asha Rao', phone: '+91 98480 22338', email: 'asha@example.test' };
    expect(field(await settle(), 'Phone').value).toBe('9848022338');
  });

  it('a number saved too long can be deleted one key at a time, down to nothing', async () => {
    account.profile = { id: 'u1', name: 'Asha Rao', phone: '+44 7911 123456', email: 'asha@example.test' };
    expect(field(await settle(), 'Phone').value).toBe('447911123456');
    for (let left = 11; left >= 0; left--) {
      const now = field(render(), 'Phone');
      now.onChange(now.value.slice(0, -1));
      expect(field(render(), 'Phone').value).toBe('447911123456'.slice(0, left));
    }
  });

  it('name, email and phone each have a linked label and a name', async () => {
    const markup = html(await settle());
    expect(unlabelled(markup)).toEqual([]);
    expect(inputFor(markup, 'Full Name')).toMatchObject({ name: 'name', autocomplete: 'name' });
    expect(inputFor(markup, 'Email')).toMatchObject({ name: 'email', type: 'email', readonly: '', value: 'asha@example.test' });
    expect(inputFor(markup, 'Phone')).toMatchObject({ name: 'phone', type: 'tel', autocomplete: 'tel' });
  });
});

describe('checkout wording', () => {
  const SECURITY_LINE = 'Payments are processed by Razorpay over an encrypted connection.';

  it('says how payments are protected once, in plain words, with no TLS version', async () => {
    const tree = await settle();
    const markup = html(tree);
    expect(markup.split(SECURITY_LINE)).toHaveLength(2);
    expect(markup).not.toMatch(/TLS|256-bit/);
    const online = elements(tree).find((e) => props(e).testId === 'payment-prepaid');
    expect(props(online!).hint).toBe('Powered by Razorpay');
  });

  it.each([7, 14])('says "Report issues within %i days", from the store setting, not "-day returns"', async (days) => {
    account.returnWindowDays = days;
    const markup = html(await settle());
    expect(markup).toContain(`Report issues within ${days} days`);
    expect(markup).not.toMatch(/day returns/i);
  });

  it('no file in src/ says "-day returns"', () => {
    const src = path.resolve(__dirname, '../../src');
    const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.(ts|tsx|css)$/.test(f));
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter((f) => readFileSync(path.join(src, f), 'utf8').includes('-day returns'))).toEqual([]);
  });
});

describe('sign-in and sign-up fields', () => {
  const page = () => run(AuthPage as Component<object>, {});
  // No `window`: the page's animation wrapper renders as it does on the server.
  beforeEach(() => { account.signedIn = false; vi.unstubAllGlobals(); });

  it('sign in: email and password each have a linked label', () => {
    const markup = html(page());
    expect(unlabelled(markup)).toEqual([]);
    expect(inputFor(markup, 'Email address')).toMatchObject({ type: 'email', autocomplete: 'email' });
    expect(inputFor(markup, 'Password')).toMatchObject({ type: 'password', autocomplete: 'current-password' });
  });

  it('sign up: name, phone, email and password each have a linked label', () => {
    const toggle = elements(page()).find((e) => e.type === 'button' && text(e).includes('Sign up'));
    (props(toggle!).onClick as () => void)();
    const markup = html(page());
    expect(unlabelled(markup)).toEqual([]);
    expect(tags(markup, 'input')).toHaveLength(4);
    expect(inputFor(markup, 'Name')).toMatchObject({ type: 'text', autocomplete: 'name' });
    expect(inputFor(markup, 'Phone (optional)')).toMatchObject({ type: 'tel', autocomplete: 'tel' });
    expect(inputFor(markup, 'Email address')).toMatchObject({ type: 'email', autocomplete: 'email' });
    expect(inputFor(markup, 'Password')).toMatchObject({ type: 'password', autocomplete: 'new-password' });
  });
});

describe('checkout when the address book cannot be read (SA-03)', () => {
  const FAILED = "We couldn't load this. Try again.";
  const down = async (): Promise<unknown[]> => { throw new Error('made-up failure'); };
  const button = (tree: ReactElement | null, label: string) => {
    const el = elements(tree).find((e) => (props(e).onClick || props(e).onRetry) && (html(e).includes(label)));
    return props(el!) as { onClick?: () => void; onRetry?: () => void };
  };
  const page = async () => { const tree = await settle(); return { tree, words: html(tree).replace(/&#x27;/g, "'") }; };
  const chosen = (words: string) => /border-brand-leaf bg-brand-leaf\/5"[^>]*>(?:(?!<\/button>)[\s\S])*1 Test Lane/.test(words);
  const saved = { ...HOME, id: 'addr-2', label: 'Shop', line1: '2 Market Road', is_default: false };
  const save = async () => {
    const form = elements(await settle()).find((e) => e.type === AddressForm);
    await (props(form!).onSubmit as (v: unknown) => Promise<void>)({});
  };

  it('says so with Retry, not "add an address", and the form is one press away', async () => {
    book.list = down;
    let { tree, words } = await page();
    expect(words).toContain(FAILED);
    expect(words).not.toContain('Add a shipping address');
    button(tree, 'Add a new address').onClick!();
    ({ words } = await page());
    expect(words).toContain('New address');
    expect(words).toContain('Set as my default address');
  });

  it('Retry reads again and picks the default address', async () => {
    book.list = down;
    let { tree, words } = await page();
    book.list = null;
    button(tree, 'Retry').onRetry!();
    ({ words } = await page());
    expect(words).not.toContain(FAILED);
    expect(chosen(words)).toBe(true);
  });

  // SA-14: blank cards and no form until the list has answered.
  it('while the read is still going, it says it is loading addresses and shows no form', async () => {
    book.list = () => new Promise(() => {});
    const { words } = await page();
    expect(words).toContain('Loading addresses…');
    expect(words).not.toContain('Add a shipping address');
    expect(words).not.toContain('Add a new address');
  });

  it('no saved address still opens the form at once', async () => {
    book.list = async () => [];
    const { words } = await page();
    expect(words).toContain('Add a shipping address');
    expect(words).not.toContain(FAILED);
  });

  it('a save that worked is chosen and shown when the list cannot be read again, and the other address stays', async () => {
    let { tree } = await page();
    button(tree, 'Add a new address').onClick!();
    Object.assign(book, { list: down, added: saved });
    await save();
    const { words } = await page();
    expect(words).toMatch(/border-brand-leaf bg-brand-leaf\/5"[^>]*>(?:(?!<\/button>)[\s\S])*2 Market Road/);
    expect(words).toContain('1 Test Lane');
    expect(words).toContain(FAILED);
    expect(words).not.toContain("couldn't save");
  });

  it.each([['worked', saved], ['failed', null]])('a save that %s after another shopper took over changes nothing on their page', async (_name, answer) => {
    let { tree } = await page();
    button(tree, 'Add a new address').onClick!();
    let finish!: (v: unknown) => void;
    book.added = new Promise((resolve) => { finish = resolve; });
    const open = elements((await page()).tree).find((e) => e.type === AddressForm);
    const saving = (props(open!).onSubmit as (v: unknown) => Promise<void>)({});
    await tick();
    account.uid = 'u2';
    book.list = async () => [{ ...HOME, id: 'addr-9', line1: '9 Hill View' }];
    let { words } = await page();
    // The first shopper's open form went with them.
    expect(words).not.toContain('New address');
    ({ tree } = await page());
    button(tree, 'Add a new address').onClick!();
    book.list = down;
    finish(answer);
    await saving;
    ({ words } = await page());
    expect(words).toContain('New address');
    expect(words).not.toContain("couldn't save");
    const form = elements(render()).find((e) => e.type === AddressForm);
    expect(props(form!).busy).toBe(false);
    (props(form!).onCancel as () => void)();
    ({ words } = await page());
    expect(words).not.toContain('2 Market Road');
    expect(words).toMatch(/border-brand-leaf bg-brand-leaf\/5"[^>]*>(?:(?!<\/button>)[\s\S])*9 Hill View/);
  });

  it('another shopper never sees the last one\'s details, not even before the page\'s effects run', async () => {
    field((await page()).tree, 'Full Name').onChange('Asha Rao');
    expect(html(render())).toContain('1 Test Lane');
    account.uid = 'u2';
    render(); // React throws this pass away: the page resets during it
    const words = html(render());
    expect(words).not.toContain('1 Test Lane');
    expect(words).not.toContain('Asha Rao');
  });

  it('a save that failed still says so and keeps the chosen address', async () => {
    const { tree } = await page();
    button(tree, 'Add a new address').onClick!();
    await save();
    const { words } = await page();
    expect(words).toContain("We couldn't save this address. Please try again.");
    const form = elements(render()).find((e) => e.type === AddressForm);
    (props(form!).onCancel as () => void)();
    expect(chosen((await page()).words)).toBe(true);
  });
});

describe('editing a saved address at checkout (SA-08, F7)', () => {
  const REMOVE = "We couldn't remove this address. Please try again.";
  const OTHER = { ...HOME, id: 'addr-2', label: 'Shop', line1: '2 Market Road', is_default: false };
  const EDITED = { ...HOME, id: 'addr-3', city: 'Bengaluru', state: 'Karnataka', pincode: '560034' };
  type Card = { a: { id: string }; selected: boolean; showGstin?: boolean; error: string | null; onSelect: () => void; onEdit?: () => void };
  /** The cards of one list on the page, by address id. */
  const cards = (tree: ReactElement | null, list: 'shipping' | 'billing') => Object.fromEntries(elements(tree)
    .filter((e) => 'onEdit' in props(e) && Boolean(props(e).showGstin) === (list === 'billing'))
    .map((e) => [(props(e) as unknown as Card).a.id, props(e) as unknown as Card]));
  const openForm = (tree: ReactElement | null) => elements(tree).find((e) => e.type === AddressForm);
  const separateBilling = async () => {
    const box = elements(await settle()).find((e) => e.type === 'input' && 'checked' in props(e))!;
    (props(box).onChange as (e: unknown) => void)({ target: { checked: false } });
    return settle();
  };
  /** Press Edit on a card, save the form; the database then answers with the new row. */
  const edit = async (list: 'shipping' | 'billing', id: string, after: unknown[]) => {
    cards(await settle(), list)[id].onEdit!();
    const form = props(openForm(await settle())!);
    Object.assign(book, { added: EDITED, list: async () => after });
    await (form.onSubmit as (v: unknown) => Promise<void>)({ pincode: '560034' });
    return settle();
  };
  const pay = async (how: 'online' | 'cod' = 'online') => { await checkOut({ name: 'Asha Rao', phone: '9848022338' }, how); };
  const body = (ship: string, bill: string, rest = '') => `{"items":[{"variantId":"${VARIANT}","qty":2}],"shipAddressId":"${ship}","billAddressId":"${bill}","customerName":"Asha Rao","customerPhone":"9848022338"${rest}}`;
  beforeEach(() => { book.list = async () => [HOME, OTHER]; });

  it.each([
    ['online', '/api/checkout/start', ''],
    ['cod', '/api/orders/create', ',"paymentMethod":"cod","idempotencyKey":"key-1"'],
  ] as const)('the chosen shipping address, %s: the new row is chosen, its PIN is checked, its id is posted, and nothing else differs', async (how, path, rest) => {
    const tree = await edit('shipping', 'addr-1', [EDITED, OTHER]);
    expect(book.replaced).toEqual([['u1', 'addr-1', { pincode: '560034' }]]);
    expect(openForm(tree)).toBeUndefined();
    expect(cards(tree, 'shipping')['addr-3'].selected).toBe(true);
    expect(cards(tree, 'shipping')['addr-1']).toBeUndefined();
    expect(book.checkedPins.at(-1)).toBe('560034');
    await pay(how);
    expect(posted(path).map((r) => r.body)).toEqual([body('addr-3', 'addr-3', rest)]);
  });

  it('opens the form filled in, with the default tick hidden on the default address', async () => {
    cards(await settle(), 'shipping')['addr-1'].onEdit!();
    expect(props(openForm(await settle())!)).toMatchObject({ initial: HOME, showDefaultToggle: false, submitLabel: 'Save changes' });
  });

  it('the billing address alone', async () => {
    cards(await separateBilling(), 'billing')['addr-2'].onSelect();
    const tree = await edit('billing', 'addr-2', [HOME, { ...EDITED, is_default: false }]);
    expect(cards(tree, 'billing')['addr-3'].selected).toBe(true);
    expect(cards(tree, 'shipping')['addr-1'].selected).toBe(true);
    await pay();
    expect(posted('/api/checkout/start').map((r) => r.body)).toEqual([body('addr-1', 'addr-3')]);
  });

  it('one address chosen for both: both follow', async () => {
    await separateBilling();
    const tree = await edit('billing', 'addr-1', [EDITED, OTHER]);
    expect([cards(tree, 'shipping')['addr-3'].selected, cards(tree, 'billing')['addr-3'].selected]).toEqual([true, true]);
    await pay();
    expect(posted('/api/checkout/start').map((r) => r.body)).toEqual([body('addr-3', 'addr-3')]);
  });

  it('an address that is not chosen: the choice stays', async () => {
    const tree = await edit('shipping', 'addr-2', [HOME, { ...EDITED, is_default: false }]);
    expect(cards(tree, 'shipping')['addr-1'].selected).toBe(true);
    await pay();
    expect(posted('/api/checkout/start').map((r) => r.body)).toEqual([body('addr-1', 'addr-1')]);
  });

  it('the old row could not be hidden: its card says so, and the new one is chosen', async () => {
    book.oldRemoved = false;
    const list = cards(await edit('shipping', 'addr-1', [EDITED, { ...HOME, is_default: false }, OTHER]), 'shipping');
    expect(Object.values(list).map((c) => [c.a.id, c.selected, c.error])).toEqual([['addr-3', true, null], ['addr-1', false, REMOVE], ['addr-2', false, null]]);
  });

  it('a save that failed keeps the form open, says so, and the old address stays chosen', async () => {
    cards(await settle(), 'shipping')['addr-1'].onEdit!();
    await (props(openForm(await settle())!).onSubmit as (v: unknown) => Promise<void>)({});
    let tree = await settle();
    expect(html(tree)).toContain('We couldn&#x27;t save this address. Please try again.');
    (props(openForm(tree)!).onCancel as () => void)();
    tree = await settle();
    expect(cards(tree, 'shipping')['addr-1'].selected).toBe(true);
  });

  it('one form at a time: while an address is open, the other list has no Edit, and "same as shipping" closes a billing one', async () => {
    cards(await separateBilling(), 'billing')['addr-1'].onEdit!();
    let tree = await settle();
    expect(cards(tree, 'shipping')['addr-1'].onEdit).toBeUndefined();
    const box = elements(tree).find((e) => e.type === 'input' && 'checked' in props(e))!;
    (props(box).onChange as (e: unknown) => void)({ target: { checked: true } });
    tree = await settle();
    expect(openForm(tree)).toBeUndefined();
    expect(cards(tree, 'shipping')['addr-1'].onEdit).toBeTypeOf('function');
  });

  it('while an edit is being saved: Pay waits, and no Edit comes back, not even after Cancel', async () => {
    const payButton = (tree: ReactElement | null) => props(elements(tree).find((e) => e.type === 'button' && /^Pay — /.test(text(e).trim()))!);
    cards(await settle(), 'shipping')['addr-1'].onEdit!();
    let saved = (_row: unknown) => {};
    Object.assign(book, { added: new Promise((r) => { saved = r; }), list: async () => [EDITED, OTHER] });
    const form = props(openForm(await settle())!);
    expect(payButton(render()).disabled).toBe(false);
    const saving = (form.onSubmit as (v: unknown) => Promise<void>)({ pincode: '560034' });
    expect(payButton(render()).disabled).toBe(true);
    (form.onCancel as () => void)();
    expect(Object.values(cards(render(), 'shipping')).map((c) => c.onEdit)).toEqual([undefined, undefined]);
    saved(EDITED);
    await saving;
    const tree = await settle();
    expect(payButton(tree).disabled).toBe(false);
    expect(cards(tree, 'shipping')['addr-3']).toMatchObject({ selected: true, onEdit: expect.any(Function) });
  });

  it('Edit is its own 44px button beside the card, not inside it, and is described by the card', async () => {
    const markup = html(await settle());
    // SA-14: the card is the label of a radio button; Edit stands after it.
    const [, id, inside, attrs] = markup.match(/<label id="([^"]*)"[^>]*>((?:(?!<\/label>)[\s\S])*1 Test Lane(?:(?!<\/label>)[\s\S])*)<\/label><\/div><button ([^>]*)>/)!;
    expect(inside).not.toContain('Edit');
    expect(attrs).toContain(`aria-describedby="${id}"`);
    expect(attrs).toMatch(/\bmin-h-11\b.*\bmin-w-11\b/);
  });

  it('another shopper does not get the open form', async () => {
    cards(await settle(), 'shipping')['addr-1'].onEdit!();
    expect(openForm(await settle())).toBeDefined();
    account.uid = 'u2';
    expect(openForm(await settle())).toBeUndefined();
  });

  it('the order summary asks for a small photo (F76)', async () => {
    const markup = html(await settle());
    expect(markup).toContain('src="https://img.example.test/vanilla.jpg"'); // not one of ours: left alone
    expect(readFileSync(path.resolve(__dirname, '../../src/pages/Checkout.tsx'), 'utf8')).toContain('imageUrl(item.image, 160)');
  });
});
