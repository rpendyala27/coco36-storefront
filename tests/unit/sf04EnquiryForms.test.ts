import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

/**
 * SF-04 · enquiry forms (Trade, Partnerships, Request a product): real
 * labels, the right keyboards, readable errors, and nothing different in
 * what is sent apart from the GSTIN and business type split.
 *
 * "What each form posts": the visitor fills the real page and presses the
 * button; the test reads the request body, as text, at POST /api/enquiry.
 * The expected bodies are literals. They passed on the commit before SF-04
 * (1f35ed0) with only the "how a field is found" helpers below different.
 *
 * The suite has no DOM (see sf09CheckoutFields.test.ts): a page's own hooks
 * are run by hand and its fields are found in the element tree. Pixel sizes
 * and contrast are measured in a browser and written in the PR.
 */

const hooks = vi.hoisted(() => ({ on: false, at: 0, slots: [] as unknown[] }));
const sent = vi.hoisted(() => ({ requests: [] as { url: string; method?: string; body?: string }[], ok: false }));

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
    useEffect: (fn: () => void, deps?: unknown[]) => (hooks.on ? void slot(() => fn).v : real.useEffect(fn, deps)),
    useMemo: (make: () => unknown, deps: unknown[]) => (hooks.on ? make() : real.useMemo(make, deps)),
  };
});
// The search box asks the router for `navigate`, and the header for the current path (it closes
// its phone menu on a new page). Run by hand they have no router, and no test here navigates.
vi.mock('react-router-dom', async (original) => {
  const real = await original<typeof import('react-router-dom')>();
  return {
    ...real,
    useNavigate: () => (hooks.on ? () => {} : real.useNavigate()),
    useLocation: () => (hooks.on ? { pathname: '/' } : real.useLocation()),
  };
});
vi.mock('../../src/lib/supabase', () => ({ API_URL: 'https://admin.example.test', isSupabaseConfigured: true, supabase: {} }));

vi.mock('../../src/hooks/useProducts', () => ({
  useProducts: () => ({ products: [], loading: false }),
  useSearchIndex: () => ({ products: [], loaded: true }),
}));
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../../src/context/CartContext', () => ({ useCart: () => ({ addItem: () => 0, openCart: () => {}, stock: null }) }));

const { Trade } = await import('../../src/pages/Trade');
const { Partnerships } = await import('../../src/pages/Partnerships');
const { RequestProduct } = await import('../../src/components/RequestProduct');
const { SearchBox, SearchNoMatch } = await import('../../src/components/SearchBox');
const { EnquiryPrivacyLine } = await import('../../src/components/EnquiryPrivacyLine');
const { Navigation } = await import('../../src/components/Navigation');
const { QuickOrder } = await import('../../src/pages/QuickOrder');
const { Privacy } = await import('../../src/pages/Privacy');
const { CheckDelivery } = await import('../../src/components/CheckDelivery');
const { FormField } = await import('../../src/components/FormField');
const { FormSelect, FormTextArea } = await import('../../src/components/FormControls');
const { ENQUIRY_PRIVACY_LINE } = await import('../../src/content/enquiryCopy');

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

// ── How a field is found on each page ────────────────────────────────────
// Only this block differs between the commit before SF-04 and after it.

const TRADE = {
  name: 'Your name (required)', company: 'Company (required)', email: 'Work email (required)', phone: 'Phone (optional)', city: 'City (optional)',
  volume: 'Est. monthly volume (optional)', products: 'Products of interest (optional)', requestType: 'What are you requesting? (required)', message: 'Message (required)',
} as const;
const TRADE_GSTIN = 'GSTIN (optional)';
const TRADE_BUSINESS_TYPE = 'Business type (optional)';
const PARTNERSHIPS = {
  name: 'Your name (required)', company: 'Company (required)', email: 'Work email (required)', volume: 'Est. annual volume (required)',
  application: 'Application (required)', message: 'Brief (required)',
} as const;
const REQUEST = { name: 'Your name (required)', email: 'Email (required)' } as const;

type Field = { label: string; value: string; onChange: (v: string) => void; error?: string | null; required?: boolean };
/** The shared field with this label, as the page gave it. */
function field(tree: ReactElement | null, label: string): Field {
  const el = elements(tree).find((e) => props(e).label === label);
  if (!el) throw new Error(`no "${label}" field on the page`);
  return props(el) as unknown as Field;
}
/** Type into the field with this label. */
function type(tree: ReactElement | null, label: string, value: string): void {
  field(tree, label).onChange(value);
}

// ── End of the helpers that changed ──────────────────────────────────────

/** Fill a page's fields one at a time, as a visitor does, then press the button. */
async function send<P, K extends string>(page: Component<P>, p: P, labels: Record<K, string>, values: Partial<Record<K, string>>, extra: [string, string][] = []): Promise<ReactElement | null> {
  for (const [key, value] of Object.entries(values) as [K, string][]) type(run(page, p), labels[key], value);
  for (const [label, value] of extra) type(run(page, p), label, value);
  const form = elements(run(page, p)).find((e) => e.type === 'form');
  await (props(form!).onSubmit as (e: unknown) => Promise<void>)({ preventDefault: () => {} });
  await tick();
  return run(page, p);
}
const trade = (values: Partial<Record<keyof typeof TRADE, string>>, extra: [string, string][] = []) => send(Trade as Component<object>, {}, TRADE, values, extra);
const partnerships = (values: Partial<Record<keyof typeof PARTNERSHIPS, string>>) => send(Partnerships as Component<object>, {}, PARTNERSHIPS, values);
const request = (values: Partial<Record<keyof typeof REQUEST, string>>, query = 'tonka beans') =>
  send(RequestProduct as Component<{ query: string }>, { query }, REQUEST, values);

const posted = () => sent.requests.filter((r) => r.url === 'https://admin.example.test/api/enquiry');

beforeEach(() => {
  Object.assign(hooks, { on: false, at: 0, slots: [] });
  sent.requests = [];
  sent.ok = false;
  vi.stubGlobal('fetch', async (input: unknown, init?: { method?: string; body?: string }) => {
    sent.requests.push({ url: String(input), method: init?.method, body: init?.body });
    // Nothing leaves the test. By default the server refuses: the test only reads what was sent.
    return sent.ok
      ? new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } })
      : new Response(JSON.stringify({ error: 'Refused by the test.' }), { status: 400, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

const ASHA = { name: 'Asha Rao', company: 'Test Bakery', email: 'asha@example.test' } as const;

describe('Trade: POST /api/enquiry', () => {
  it('the required fields alone post the same body as before', async () => {
    await trade({ ...ASHA, requestType: 'Bulk pricing', message: 'Two lines.\nSecond line.' });
    const [req, ...more] = posted();
    expect(more).toEqual([]);
    expect(req.method).toBe('POST');
    expect(req.body).toBe('{"source":"trade","name":"Asha Rao","email":"asha@example.test","organisation":"Test Bakery","application":"Bulk pricing","message":"\\nTwo lines.\\nSecond line."}');
  });

  it('phone, city, volume and products post the same body as before', async () => {
    await trade({ ...ASHA, phone: '+91 98480 22338', city: 'Pune', volume: '50 kg / month', products: 'couverture, vanilla', requestType: 'Trial pack', message: 'Hello.' });
    expect(posted().map((r) => r.body)).toEqual([
      '{"source":"trade","name":"Asha Rao","email":"asha@example.test","phone":"+91 98480 22338","organisation":"Test Bakery","application":"Trial pack","message":"City: Pune\\n\\nEst. monthly volume: 50 kg / month\\nProducts of interest: couverture, vanilla\\n\\nHello."}',
    ]);
  });

  it.each([
    [{ city: 'Pune' }, 'City: Pune\\n\\nHello.'],
    [{ products: 'vanilla' }, '\\nProducts of interest: vanilla\\n\\nHello.'],
    [{ city: 'Pune', products: 'vanilla' }, 'City: Pune\\n\\nProducts of interest: vanilla\\n\\nHello.'],
    [{ volume: '5 kg' }, '\\nEst. monthly volume: 5 kg\\n\\nHello.'],
  ])('the lines above the message keep their order and blank lines: %j', async (optional, message) => {
    await trade({ ...ASHA, ...optional, requestType: 'Other', message: 'Hello.' });
    expect(posted().map((r) => r.body)).toEqual([
      `{"source":"trade","name":"Asha Rao","email":"asha@example.test","organisation":"Test Bakery","application":"Other","message":"${message}"}`,
    ]);
  });

  it('what is typed is sent as typed: no trimming, no change of case', async () => {
    await trade({ name: ' asha rao ', company: 'Test Bakery ', email: 'Asha@Example.test', requestType: 'Other', message: ' Hello. ' });
    expect(posted().map((r) => r.body)).toEqual([
      '{"source":"trade","name":" asha rao ","email":"Asha@Example.test","organisation":"Test Bakery ","application":"Other","message":"\\n Hello. "}',
    ]);
  });

  // Before SF-04 this was one field, "GSTIN / business type", sent as one line:
  //   "City: Pune\nGSTIN / business type: 29ABCDE1234F1Z5, bakery\n\nHello."
  it('GSTIN and business type are two fields and two lines, each sent only when filled', async () => {
    const body = (message: string) =>
      `{"source":"trade","name":"Asha Rao","email":"asha@example.test","organisation":"Test Bakery","application":"Wholesale account","message":"${message}"}`;
    const both = { ...ASHA, city: 'Pune', requestType: 'Wholesale account', message: 'Hello.' };
    await trade(both, [[TRADE_GSTIN, '29ABCDE1234F1Z5'], [TRADE_BUSINESS_TYPE, 'bakery']]);
    Object.assign(hooks, { at: 0, slots: [] });
    await trade(both, [[TRADE_GSTIN, '29ABCDE1234F1Z5']]);
    Object.assign(hooks, { at: 0, slots: [] });
    await trade(both, [[TRADE_BUSINESS_TYPE, 'bakery']]);
    Object.assign(hooks, { at: 0, slots: [] });
    await trade({ ...ASHA, requestType: 'Wholesale account', message: 'Hello.' }, [[TRADE_BUSINESS_TYPE, 'bakery']]);
    expect(posted().map((r) => r.body)).toEqual([
      body('City: Pune\\nGSTIN: 29ABCDE1234F1Z5\\nBusiness type: bakery\\n\\nHello.'),
      body('City: Pune\\nGSTIN: 29ABCDE1234F1Z5\\n\\nHello.'),
      body('City: Pune\\n\\nBusiness type: bakery\\n\\nHello.'),
      body('\\nBusiness type: bakery\\n\\nHello.'),
    ]);
  });

  // main's rule is unchanged: an empty field between two filled ones leaves one
  // blank line. Business type is now such a field, so this case gains a blank
  // line that the single "GSTIN / business type" line did not have.
  it('a GSTIN with no business type leaves a blank line before the next filled line, as any empty field there does', async () => {
    await trade({ ...ASHA, city: 'Pune', volume: '50 kg', requestType: 'Wholesale account', message: 'Hello.' }, [[TRADE_GSTIN, '29ABCDE1234F1Z5']]);
    Object.assign(hooks, { at: 0, slots: [] });
    await trade({ ...ASHA, city: 'Pune', products: 'couverture', requestType: 'Wholesale account', message: 'Hello.' });
    const body = (message: string) =>
      `{"source":"trade","name":"Asha Rao","email":"asha@example.test","organisation":"Test Bakery","application":"Wholesale account","message":"${message}"}`;
    expect(posted().map((r) => r.body)).toEqual([
      body('City: Pune\\nGSTIN: 29ABCDE1234F1Z5\\n\\nEst. monthly volume: 50 kg\\n\\nHello.'),
      body('City: Pune\\n\\nProducts of interest: couverture\\n\\nHello.'),
    ]);
  });

  it('the GSTIN is optional and is sent as typed', async () => {
    expect(field(run(Trade as Component<object>, {}), TRADE_GSTIN).required).toBeFalsy();
    await trade({ ...ASHA, requestType: 'Other', message: 'Hello.' }, [[TRADE_GSTIN, ' not a gstin ']]);
    expect(posted().map((r) => r.body)).toEqual([
      '{"source":"trade","name":"Asha Rao","email":"asha@example.test","organisation":"Test Bakery","application":"Other","message":"\\nGSTIN:  not a gstin \\n\\nHello."}',
    ]);
  });
});

describe('Partnerships: POST /api/enquiry', () => {
  it('posts the same body as before', async () => {
    await partnerships({ ...ASHA, volume: '5 tonnes / yr', application: 'Bakery / Pastry', message: 'A brief.\nSecond line.' });
    const [req, ...more] = posted();
    expect(more).toEqual([]);
    expect(req.method).toBe('POST');
    expect(req.body).toBe('{"source":"partnerships","name":"Asha Rao","email":"asha@example.test","organisation":"Test Bakery","application":"Bakery / Pastry","message":"Annual volume: 5 tonnes / yr\\n\\nA brief.\\nSecond line."}');
  });

  it('what is typed is sent as typed: no trimming, no change of case', async () => {
    await partnerships({ name: ' asha rao ', company: 'Test Bakery ', email: 'Asha@Example.test', volume: ' 5 t ', application: 'Other', message: ' A brief. ' });
    expect(posted().map((r) => r.body)).toEqual([
      '{"source":"partnerships","name":" asha rao ","email":"Asha@Example.test","organisation":"Test Bakery ","application":"Other","message":"Annual volume:  5 t \\n\\n A brief. "}',
    ]);
  });
});

describe('Request a product: POST /api/enquiry', () => {
  it('posts the same body as before, with the name and email trimmed', async () => {
    await request({ name: ' Asha Rao ', email: ' asha@example.test ' });
    const [req, ...more] = posted();
    expect(more).toEqual([]);
    expect(req.method).toBe('POST');
    expect(req.body).toBe('{"source":"product_request","name":"Asha Rao","email":"asha@example.test","message":"Product request via storefront search: \\"tonka beans\\". Customer would like us to stock / notify them about this."}');
  });

  it.each([
    [{ name: '', email: 'asha@example.test' }],
    [{ name: '   ', email: 'asha@example.test' }],
    [{ name: 'Asha Rao', email: '' }],
    [{ name: 'Asha Rao', email: 'asha@example' }],
    [{ name: 'Asha Rao', email: 'asha example@x.test' }],
  ])('posts nothing without a name and a valid email: %j', async (values) => {
    await request(values);
    expect(posted()).toEqual([]);
  });
});

// ── What the visitor sees ────────────────────────────────────────────────

const html = (tree: ReactElement | null) => renderToStaticMarkup(createElement(MemoryRouter, null, tree)).replace(/&amp;/g, '&').replace(/&#x27;/g, "'");
const page = (component: unknown, p: object = {}) => html(createElement(component as Component<object>, p));
/** The enquiry form alone: the rest of a page has its own headings and links. */
const formOf = (markup: string) => markup.match(/<form\b[\s\S]*<\/form>/)![0];

type Tag = Record<string, string>;
/** Every opening tag of this name in the HTML, as attribute maps with lower-case names (React writes `autoComplete`). */
function tags(markup: string, name: string): Tag[] {
  return [...markup.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'g'))].map((m) =>
    Object.fromEntries([...m[1].matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((a) => [a[1].toLowerCase(), a[2] ?? ''])));
}
/** Everything a visitor types or chooses in: inputs, selects and textareas. */
const controls = (markup: string) => ['input', 'select', 'textarea'].flatMap((n) => tags(markup, n)).filter((c) => c.type !== 'file');
const labelled = (markup: string) => [...markup.matchAll(/<label\b([^>]*)>([^<]*)<\/label>/g)].map((m) => ({ for: m[1].match(/for="([^"]*)"/)?.[1], class: m[1].match(/class="([^"]*)"/)?.[1] ?? '', text: m[2] }));
/** The controls a screen reader would announce with no name: no `<label for>` points at them. */
function unlabelled(markup: string): Tag[] {
  const named = new Set(labelled(markup).map((l) => l.for).filter(Boolean));
  return controls(markup).filter((c) => !(c.id && named.has(c.id)));
}
/** The control the label with this exact text points at. */
function controlFor(markup: string, label: string): Tag {
  const id = labelled(markup).find((l) => l.text === label)?.for;
  const control = controls(markup).find((c) => id && c.id === id);
  if (!control) throw new Error(`no field is labelled "${label}"`);
  return control;
}
/** The text of each element a control is described by, in reading order. */
const described = (markup: string, control: Tag) =>
  (control['aria-describedby'] ?? '').split(' ').filter(Boolean).map((id) => markup.match(new RegExp(`id="${id}"[^>]*>([^<]*)<`))?.[1]);
/** A class that fades text: 10px or 11px, an opacity, or a colour at part strength. */
const faint = (cls: string) => cls.split(/\s+/).filter((c) => /^text-\[(9|10|11)px\]$|^opacity-|^text-[a-z-]+\/\d+$/.test(c));
const readable = (cls: string) => cls.split(/\s+/).some((c) => ['text-xs', 'text-[13px]', 'text-sm', 'text-base'].includes(c));
const alerts = (tree: ReactElement | null) => elements(tree).filter((e) => props(e).role === 'alert');

const FORMS: [string, () => string][] = [
  ['Trade', () => formOf(page(Trade))],
  ['Partnerships', () => formOf(page(Partnerships))],
  ['Request a product', () => formOf(page(RequestProduct, { query: 'tonka beans' }))],
  ['Request a product, in the search dropdown', () => formOf(page(RequestProduct, { query: 'tonka beans', compact: true }))],
];

describe.each(FORMS)('%s: every field', (_name, form) => {
  it('has a linked label, and no two fields share an id or a name', () => {
    const markup = form();
    expect(unlabelled(markup)).toEqual([]);
    const all = controls(markup);
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    expect(all.filter((c) => !c.name)).toEqual([]);
    expect(new Set(all.map((c) => c.name)).size).toBe(all.length);
  });

  it('shows its label at 12px or more, at full strength', () => {
    for (const label of labelled(form())) {
      expect(readable(label.class), label.text).toBe(true);
      expect(faint(label.class), label.text).toEqual([]);
    }
  });

  it('says in words whether it is required, and the browser is told the same', () => {
    const markup = form();
    for (const label of labelled(markup)) {
      const control = controlFor(markup, label.text);
      expect(label.text).toMatch(/ \((required|optional)\)$/);
      expect('required' in control, label.text).toBe(label.text.endsWith('(required)'));
    }
  });

  it('is checked by the page, not by a browser bubble that hides the message', () => {
    expect(tags(form(), 'form')[0]).toHaveProperty('novalidate');
  });
});

describe('the right keyboard and autofill for each field', () => {
  it('Trade', () => {
    const markup = formOf(page(Trade));
    expect(controlFor(markup, TRADE.name)).toMatchObject({ type: 'text', name: 'name', autocomplete: 'name' });
    expect(controlFor(markup, TRADE.company)).toMatchObject({ name: 'organization', autocomplete: 'organization' });
    expect(controlFor(markup, TRADE.email)).toMatchObject({ type: 'email', name: 'email', autocomplete: 'email', inputmode: 'email' });
    expect(controlFor(markup, TRADE.phone)).toMatchObject({ type: 'tel', name: 'phone', autocomplete: 'tel', inputmode: 'tel' });
    expect(controlFor(markup, TRADE.city)).toMatchObject({ name: 'city', autocomplete: 'address-level2' });
    expect(controlFor(markup, TRADE_GSTIN)).toMatchObject({ name: 'gstin', autocomplete: 'off' });
    expect(controlFor(markup, TRADE_BUSINESS_TYPE)).toMatchObject({ name: 'business-type' });
    expect(controlFor(markup, TRADE.requestType)).toMatchObject({ name: 'request-type' });
    expect(controlFor(markup, TRADE.message)).toMatchObject({ name: 'message' });
    expect(labelled(markup).map((l) => l.text)).not.toContain('GSTIN / business type');
  });

  it('Partnerships', () => {
    const markup = formOf(page(Partnerships));
    expect(controlFor(markup, PARTNERSHIPS.name)).toMatchObject({ type: 'text', name: 'name', autocomplete: 'name' });
    expect(controlFor(markup, PARTNERSHIPS.company)).toMatchObject({ name: 'organization', autocomplete: 'organization' });
    expect(controlFor(markup, PARTNERSHIPS.email)).toMatchObject({ type: 'email', name: 'email', autocomplete: 'email', inputmode: 'email' });
    expect(controlFor(markup, PARTNERSHIPS.volume)).toMatchObject({ name: 'volume' });
    expect(controlFor(markup, PARTNERSHIPS.application)).toMatchObject({ name: 'application' });
    expect(controlFor(markup, PARTNERSHIPS.message)).toMatchObject({ name: 'message' });
  });

  it('Request a product', () => {
    const markup = formOf(page(RequestProduct, { query: 'tonka beans' }));
    expect(controlFor(markup, REQUEST.name)).toMatchObject({ type: 'text', name: 'name', autocomplete: 'name' });
    expect(controlFor(markup, REQUEST.email)).toMatchObject({ type: 'email', name: 'email', autocomplete: 'email', inputmode: 'email' });
  });

  it('Quick order: each row has its own SKU and quantity labels, and the number keyboard for quantity', () => {
    const markup = page(QuickOrder);
    expect(unlabelled(markup)).toEqual([]);
    const all = controls(markup);
    expect(all).toHaveLength(6);
    expect(new Set(all.map((c) => c.id)).size).toBe(6);
    expect(labelled(markup).map((l) => l.text).filter((t) => /row/.test(t))).toEqual(['SKU, row 1', 'Quantity, row 1', 'SKU, row 2', 'Quantity, row 2', 'SKU, row 3', 'Quantity, row 3']);
    expect(controlFor(markup, 'SKU, row 2')).toMatchObject({ name: 'sku-2', autocomplete: 'off', autocapitalize: 'characters' });
    expect(controlFor(markup, 'Quantity, row 2')).toMatchObject({ name: 'qty-2', type: 'number', inputmode: 'numeric', autocomplete: 'off' });
    // The column headings a sighted visitor reads are 12px or more.
    expect(markup).not.toMatch(/text-\[(9|10|11)px\]/);
  });
});

describe('Trade: what is wrong is said under the field', () => {
  const view = () => run(Trade as Component<object>, {});

  it('an empty form posts nothing and names each required field', async () => {
    const tree = await trade({});
    expect(posted()).toEqual([]);
    expect(field(tree, TRADE.name).error).toBe('Enter your name.');
    expect(field(tree, TRADE.company).error).toBe('Enter your company name.');
    expect(field(tree, TRADE.email).error).toBe('Enter your work email.');
    expect(field(tree, TRADE.requestType).error).toBe('Choose what you are requesting.');
    expect(field(tree, TRADE.message).error).toBe('Enter a message.');
    for (const optional of [TRADE.phone, TRADE.city, TRADE_GSTIN, TRADE_BUSINESS_TYPE, TRADE.volume, TRADE.products]) expect(field(tree, optional).error).toBeFalsy();
  });

  it('each message is read out with its field, in the error colour for a black background', async () => {
    const markup = formOf(html(await trade({})));
    for (const [label, message] of [[TRADE.name, 'Enter your name.'], [TRADE.requestType, 'Choose what you are requesting.'], [TRADE.message, 'Enter a message.']]) {
      const control = controlFor(markup, label);
      expect(control['aria-invalid']).toBe('true');
      expect(described(markup, control)).toEqual([message]);
    }
    const shown = tags(markup, 'p').filter((p) => p.role === 'alert');
    expect(shown).toHaveLength(5);
    for (const p of shown) expect(p.class.split(/\s+/)).toEqual(expect.arrayContaining(['text-sm', 'text-red-300']));
    expect(controlFor(markup, TRADE.phone)).not.toHaveProperty('aria-invalid');
  });

  it.each(['asha', 'asha@example', 'asha example@x.test', '@example.test'])('an email like %j is refused, and nothing is posted', async (email) => {
    const tree = await trade({ ...ASHA, email, requestType: 'Other', message: 'Hello.' });
    expect(posted()).toEqual([]);
    expect(field(tree, TRADE.email).error).toBe('Enter an email address like name@example.com.');
    expect(alerts(tree)).toEqual([]);
  });

  it('a name of spaces is not a name', async () => {
    const tree = await trade({ ...ASHA, name: '   ', requestType: 'Other', message: 'Hello.' });
    expect(posted()).toEqual([]);
    expect(field(tree, TRADE.name).error).toBe('Enter your name.');
  });

  it('a message goes away when its field is edited, and the others stay', async () => {
    await trade({});
    type(view(), TRADE.name, 'A');
    expect(field(view(), TRADE.name).error).toBeFalsy();
    expect(field(view(), TRADE.company).error).toBe('Enter your company name.');
  });

  it('a refusal from the server is shown once, as an alert in the error colour, not in a green box', async () => {
    const tree = await trade({ ...ASHA, requestType: 'Other', message: 'Hello.' });
    expect(posted()).toHaveLength(1);
    const [alert, ...more] = alerts(tree);
    expect(more).toEqual([]);
    expect(text(alert)).toBe("We couldn't send this. Please try again in a minute.");
    const cls = String(props(alert).className).split(/\s+/);
    expect(cls).toContain('text-red-300');
    expect(cls.filter((c) => /leaf|green/.test(c))).toEqual([]);
    expect(field(tree, TRADE.name).error).toBeFalsy();
  });

  it('still shows the approved reply when the enquiry is accepted', async () => {
    sent.ok = true;
    const tree = await trade({ ...ASHA, requestType: 'Other', message: 'Hello.' });
    expect(text(tree)).toContain('Enquiry received.');
    expect(elements(tree).filter((e) => e.type === 'form')).toEqual([]);
  });
});

describe('Partnerships: what is wrong is said under the field', () => {
  it('an empty form posts nothing and names each field', async () => {
    const tree = await partnerships({});
    expect(posted()).toEqual([]);
    expect(field(tree, PARTNERSHIPS.name).error).toBe('Enter your name.');
    expect(field(tree, PARTNERSHIPS.company).error).toBe('Enter your company name.');
    expect(field(tree, PARTNERSHIPS.email).error).toBe('Enter your work email.');
    expect(field(tree, PARTNERSHIPS.volume).error).toBe('Enter your estimated annual volume.');
    expect(field(tree, PARTNERSHIPS.application).error).toBe('Choose an application.');
    expect(field(tree, PARTNERSHIPS.message).error).toBe('Enter your brief.');
    const markup = formOf(html(tree));
    expect(described(markup, controlFor(markup, PARTNERSHIPS.application))).toEqual(['Choose an application.']);
    for (const p of tags(markup, 'p').filter((t) => t.role === 'alert')) expect(p.class.split(/\s+/)).toContain('text-red-300');
  });

  it('a bad email is refused, and nothing is posted', async () => {
    const tree = await partnerships({ ...ASHA, email: 'asha@example', volume: '5 t', application: 'Other', message: 'A brief.' });
    expect(posted()).toEqual([]);
    expect(field(tree, PARTNERSHIPS.email).error).toBe('Enter an email address like name@example.com.');
  });

  it('a refusal from the server is shown once, as an alert in the error colour, not in green', async () => {
    const tree = await partnerships({ ...ASHA, volume: '5 t', application: 'Other', message: 'A brief.' });
    expect(posted()).toHaveLength(1);
    const [alert, ...more] = alerts(tree);
    expect(more).toEqual([]);
    expect(text(alert)).toBe("We couldn't send this. Please try again in a minute.");
    const cls = String(props(alert).className).split(/\s+/);
    expect(cls).toContain('text-red-300');
    expect(cls.filter((c) => /leaf|green/.test(c))).toEqual([]);
  });

  it('still shows the approved reply when the brief is accepted', async () => {
    sent.ok = true;
    expect(text(await partnerships({ ...ASHA, volume: '5 t', application: 'Other', message: 'A brief.' }))).toContain('Brief received.');
  });
});

describe('Request a product: what is wrong is said under the field', () => {
  it('names the field that is wrong, read out with it, in the error colour for a light background', async () => {
    const tree = await request({});
    expect(field(tree, REQUEST.name).error).toBe('Enter your name.');
    expect(field(tree, REQUEST.email).error).toBe('Enter your email address.');
    const markup = formOf(html(tree));
    expect(described(markup, controlFor(markup, REQUEST.email))).toEqual(['Enter your email address.']);
    for (const p of tags(markup, 'p').filter((t) => t.role === 'alert')) expect(p.class.split(/\s+/)).toContain('text-red-700');
  });

  it('a bad email names only the email', async () => {
    const tree = await request({ name: 'Asha Rao', email: 'asha@example' });
    expect(field(tree, REQUEST.name).error).toBeFalsy();
    expect(field(tree, REQUEST.email).error).toBe('Enter an email address like name@example.com.');
  });

  it('a refusal from the server is shown as an alert', async () => {
    const tree = await request({ name: 'Asha Rao', email: 'asha@example.test' });
    expect(posted()).toHaveLength(1);
    expect(alerts(tree).map(text)).toEqual(["We couldn't send this. Please try again in a minute."]);
  });
});

describe('the privacy line (option 7a, Rohan 20 Dec 2026)', () => {
  it('is the approved sentence', () => {
    expect(ENQUIRY_PRIVACY_LINE).toBe('We use these details to reply to you. Read our privacy notice.');
  });

  it.each(FORMS)('%s: sits under the submit button and links to /privacy', (_name, form) => {
    const markup = form();
    const after = markup.slice(markup.lastIndexOf('</button>'));
    const line = after.match(/<p\b([^>]*)>(.*?)<\/p>/)!;
    expect(line[2].replace(/<[^>]+>/g, '')).toBe(ENQUIRY_PRIVACY_LINE);
    expect(line[2]).toMatch(/<a\b[^>]*href="\/privacy"[^>]*>Read our privacy notice<\/a>\.$/);
    const cls = line[1].match(/class="([^"]*)"/)![1];
    expect(readable(cls)).toBe(true);
    expect(markup.split('href="/privacy"')).toHaveLength(2);
  });

  // The header search is an overlay that stays up when the page behind it
  // changes (Navigation sits outside the routes), so a link inside it has to
  // close it. A click is the link's own onClick here: the suite has no DOM.
  const privacyLink = (tree: ReactElement | null) => {
    const line = elements(tree).find((e) => e.type === EnquiryPrivacyLine);
    if (!line) throw new Error('no privacy line on the form');
    const link = elements(EnquiryPrivacyLine(props(line) as Parameters<typeof EnquiryPrivacyLine>[0])).find((e) => props(e).to === '/privacy');
    if (!link) throw new Error('no link to /privacy in the privacy line');
    return props(link) as { onClick?: (e: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean }) => void };
  };

  it('in the header search, following the link closes the search overlay', () => {
    const closed = vi.fn();
    const box = { products: [], shopEmpty: false, variant: 'overlay' as const, onNavigated: closed };
    const input = elements(run(SearchBox, box)).find((e) => props(e)['aria-label'] === 'Search the catalogue')!;
    (props(input).onChange as (e: unknown) => void)({ target: { value: 'tonka beans' } });
    const noMatch = elements(run(SearchBox, box)).find((e) => e.type === SearchNoMatch)!;
    const form = SearchNoMatch(props(noMatch) as Parameters<typeof SearchNoMatch>[0]);
    expect(form.type).toBe(RequestProduct);
    Object.assign(hooks, { at: 0, slots: [] });
    const link = privacyLink(run(RequestProduct, props(form) as Parameters<typeof RequestProduct>[0]));
    expect(closed).not.toHaveBeenCalled();
    // Ctrl, Cmd, Shift or Alt with the click opens the notice somewhere else:
    // this page stays, so the overlay and what was typed in it stay too.
    for (const held of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }]) link.onClick!(held);
    expect(closed).not.toHaveBeenCalled();
    link.onClick!({});
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('on the shop card, which leaves with its page, it is a plain link', () => {
    expect(privacyLink(run(RequestProduct, { query: 'tonka beans' })).onClick).toBeUndefined();
  });

  it('Quick order sends nothing, so it has no privacy line', () => {
    expect(page(QuickOrder)).not.toContain('/privacy');
  });

  it('the privacy notice says what an enquiry form collects (7b)', () => {
    const collect = page(Privacy).match(/<h2[^>]*>What we collect<\/h2>([\s\S]*?)<\/section>/)![1];
    expect(collect).toContain('<li>Enquiries: the name, contact and business details you send us through a form.</li>');
  });
});

describe('the header search on a short screen', () => {
  // Measured in a browser at 667x375 (a phone on its side, or a laptop at 200%
  // zoom): with its labels, errors and privacy line the no-match form ends at
  // 425px. The overlay is fixed to the screen, so unless it scrolls itself the
  // button and the privacy line cannot be reached.
  it('the overlay scrolls, so the whole product request can be reached', () => {
    const nav = Navigation as Component<object>;
    const open = elements(run(nav, {})).find((e) => props(e)['aria-label'] === 'Search')!;
    (props(open).onClick as () => void)();
    const overlay = elements(run(nav, {})).find((e) => /\bfixed inset-0\b/.test(String(props(e).className)) && elements(e).some((c) => c.type === SearchBox))!;
    expect(String(props(overlay).className).split(' ')).toContain('overflow-y-auto');
  });
});

describe('Check delivery', () => {
  const box = () => run(CheckDelivery as Component<object>, {});
  const input = () => elements(box()).find((e) => e.type === 'input')!;
  const typed = (value: string) => { (props(input()).onChange as (e: unknown) => void)({ target: { value } }); return props(input()).value; };

  it('the Check button is a 44px target', () => {
    const button = tags(renderToStaticMarkup(createElement(CheckDelivery)), 'button')[0];
    expect(button.class.split(/\s+/)).toEqual(expect.arrayContaining(['min-h-11', 'px-3']));
  });

  // maxLength={6} made the browser cut a pasted "560 001" to "560 00" before the
  // page saw it, so the box checked 56000. The six-digit limit is kept in the handler.
  it('has no HTML maxLength, so a pasted "560 001" reaches the page whole', () => {
    expect(tags(renderToStaticMarkup(createElement(CheckDelivery)), 'input')[0]).not.toHaveProperty('maxlength');
  });

  it.each([
    ['560 001', '560001'],
    ['560-001', '560001'],
    ['PIN 560001', '560001'],
    ['5600019', '560001'],
    ['56', '56'],
  ])('typing or pasting %j shows %j: digits only, six at most', (value, shown) => {
    expect(typed(value)).toBe(shown);
  });
});

describe('the shared field on a black background', () => {
  const one = (extra: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(FormField, { label: 'City', value: 'Pune', onChange: () => {}, ...extra }));
  const classes = (markup: string, tag: string) => tags(markup, tag)[0].class.split(/\s+/);

  it('looks as it did on a light page unless it is told the background is dark', () => {
    // The HTML of the field as SF-S3 left it on main (99a475c), byte for byte.
    expect(one({ name: 'city', prefix: '+91', placeholder: 'e.g. Pune', error: 'Enter a city.' }).replace(/_R_\w*_|:r\w*:/g, 'ID')).toBe(
      '<div class="space-y-1"><label for="ID" class="block text-[13px] font-medium text-brand-muted">City</label>'
      + '<div class="flex items-baseline gap-2 border-b border-brand-ink/50 focus-within:border-brand-leaf"><span id="ID-prefix" class="text-base text-brand-muted">+91</span>'
      + '<input id="ID" type="text" placeholder="e.g. Pune" aria-describedby="ID-prefix ID-error" aria-invalid="true" class="w-full min-w-0 bg-transparent py-3 text-base focus:outline-none placeholder:text-brand-muted placeholder:not-italic " name="city" value="Pune"/></div>'
      + '<p id="ID-error" role="alert" class="text-sm text-red-700">Enter a city.</p></div>');
    expect(one({ onDark: false })).toBe(one());
    expect(one({ onDark: undefined })).toBe(one());
  });

  it('uses white for the label, a lighter underline and a lighter red for the error', () => {
    const markup = one({ onDark: true, prefix: '+91', placeholder: 'e.g. Pune', error: 'Enter a city.' });
    expect(classes(markup, 'label')).toEqual(expect.arrayContaining(['text-[13px]', 'font-medium', 'text-brand-paper']));
    expect(faint(tags(markup, 'label')[0].class)).toEqual([]);
    expect(markup).not.toMatch(/brand-muted|brand-ink|red-700|brand-leaf/);
    expect(classes(markup, 'p')).toEqual(expect.arrayContaining(['text-sm', 'text-red-300']));
    expect(tags(markup, 'p')[0].role).toBe('alert');
  });

  it.each([
    ['select', (extra: object) => createElement(FormSelect, { label: 'Application', value: '', onChange: () => {}, options: ['One', 'Two'], ...extra })],
    ['textarea', (extra: object) => createElement(FormTextArea, { label: 'Brief', value: '', onChange: () => {}, ...extra })],
  ])('the %s has the same label, error and colours as the text field, on both backgrounds', (tag, make) => {
    for (const onDark of [false, true]) {
      const text = one({ onDark, error: 'Wrong.' });
      const markup = renderToStaticMarkup(make({ onDark, error: 'Wrong.', name: 'x', required: true }));
      expect(tags(markup, 'label')[0].class).toBe(tags(text, 'label')[0].class);
      expect(tags(markup, 'p')[0].class).toBe(tags(text, 'p')[0].class);
      expect(tags(markup, 'p')[0].role).toBe('alert');
      // The underline is on the box around the control, as on the text field.
      expect(tags(markup, 'div')[1].class.split(/\s+/)).toEqual(expect.arrayContaining(tags(text, 'div')[1].class.split(/\s+/).filter((c) => /border/.test(c))));
      const control = tags(markup, tag)[0];
      expect(control).toMatchObject({ name: 'x', 'aria-invalid': 'true' });
      expect(control).toHaveProperty('required');
      expect(tags(markup, 'label')[0].for).toBe(control.id);
      expect(described(markup, control)).toEqual(['Wrong.']);
      const quiet = renderToStaticMarkup(make({ onDark }));
      expect(quiet).not.toMatch(/aria-invalid|aria-describedby|role="alert"/);
    }
  });

  it('the select sends the option text, as the bare <option> did', () => {
    const markup = renderToStaticMarkup(createElement(FormSelect, { label: 'Application', value: 'Two', onChange: () => {}, options: ['One', 'Two'] }));
    expect(tags(markup, 'option').map((o) => o.value)).toEqual(['', 'One', 'Two']);
    expect(markup).toMatch(/<option[^>]*value="Two"[^>]*selected=""[^>]*>Two<\/option>/);
  });
});

describe('the black enquiry sections', () => {
  const section = (markup: string, id: string) => markup.match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`))![0];
  const css = readFileSync(path.resolve(__dirname, '../../src/index.css'), 'utf8');

  // Headings are near-black by default (index.css). On the black section that was black on black.
  it.each([
    ['Trade', Trade, 'enquire', 'Tell us what you need.', 'Enquiry received.'],
    ['Partnerships', Partnerships, 'discuss', "Tell us what you're building.", 'Brief received.'],
  ])('%s: the heading over the form, and the one after it is sent, are white', async (_name, component, id, before, after) => {
    const heading = (markup: string) => section(markup, id).match(/<h2 class="([^"]*)">([^<]*)<\/h2>/)!;
    const [, cls, words] = heading(page(component));
    expect(words).toBe(before);
    expect(cls.split(/\s+/)).toContain('text-brand-paper');
    sent.ok = true;
    const done = component === Trade
      ? await trade({ ...ASHA, requestType: 'Other', message: 'Hello.' })
      : await partnerships({ ...ASHA, volume: '5 t', application: 'Other', message: 'A brief.' });
    const [, doneCls, doneWords] = heading(html(done));
    expect(doneWords).toBe(after);
    expect(doneCls.split(/\s+/)).toContain('text-brand-paper');
  });

  it('keyboard focus is ringed in lime there, as in the footer', () => {
    expect(css).toMatch(/#enquire :focus-visible, #discuss :focus-visible \{\s*outline-color: var\(--color-brand-lime\);\s*\}/);
    expect(page(Trade)).toContain('<section id="enquire"');
    expect(page(Partnerships)).toContain('<section id="discuss"');
  });
});
