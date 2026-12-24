import { isValidElement, type ReactElement } from 'react';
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
  };
});
vi.mock('../../src/lib/supabase', () => ({ API_URL: 'https://admin.example.test', isSupabaseConfigured: true, supabase: {} }));

const { Trade } = await import('../../src/pages/Trade');
const { Partnerships } = await import('../../src/pages/Partnerships');
const { RequestProduct } = await import('../../src/components/RequestProduct');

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
  name: 'Your name', company: 'Company', email: 'Work email', phone: 'Phone', city: 'City',
  volume: 'Est. monthly volume', products: 'Products of interest', requestType: 'What are you requesting?', message: 'Message',
} as const;
const TRADE_GSTIN = 'GSTIN / business type';
const PARTNERSHIPS = {
  name: 'Your Name', company: 'Company', email: 'Work Email', volume: 'Est. Annual Volume', application: 'Application', message: 'Brief',
} as const;
const REQUEST = { name: 'Your name', email: 'Email' } as const;

/** Type into the field with this label (or, before SF-04, this placeholder). */
function type(tree: ReactElement | null, label: string, value: string): void {
  const all = elements(tree);
  const event = { target: { value } };
  const own = all.find((e) => props(e).label === label);
  if (own) { (props(own).onChange as (e: unknown) => void)(event); return; }
  for (const box of all) {
    const kids = ([] as unknown[]).concat(props(box).children ?? []).filter(isValidElement) as ReactElement[];
    if (!kids.some((k) => k.type === 'label' && text(k) === label)) continue;
    const control = kids.find((k) => k.type === 'input' || k.type === 'select' || k.type === 'textarea');
    if (control) { (props(control).onChange as (e: unknown) => void)(event); return; }
  }
  const bare = all.find((e) => e.type === 'input' && props(e).placeholder === label);
  if (bare) { (props(bare).onChange as (e: unknown) => void)(event); return; }
  throw new Error(`no "${label}" field on the page`);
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

  it('GSTIN and business type', async () => {
    await trade({ ...ASHA, city: 'Pune', requestType: 'Wholesale account', message: 'Hello.' }, [[TRADE_GSTIN, '29ABCDE1234F1Z5, bakery']]);
    expect(posted().map((r) => r.body)).toEqual([
      '{"source":"trade","name":"Asha Rao","email":"asha@example.test","organisation":"Test Bakery","application":"Wholesale account","message":"City: Pune\\nGSTIN / business type: 29ABCDE1234F1Z5, bakery\\n\\nHello."}',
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
