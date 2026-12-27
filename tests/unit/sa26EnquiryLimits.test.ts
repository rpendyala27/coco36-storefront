import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

/**
 * SA-26 · what the enquiry forms let a visitor type, and the thank-you that
 * replaces a form.
 *
 * The admin endpoint refuses a name, email or company over 200 characters, a
 * phone over 40 and a message over 4,000. The message it gets is the visitor's
 * own plus the lines the page puts above it, so the visitor's part stops at
 * 2,900.
 *
 * The suite has no DOM (see sf04EnquiryForms.test.ts): a page's own hooks are
 * run by hand and its fields are found in the element tree. Nothing is sent:
 * `fetch` is replaced.
 */

const hooks = vi.hoisted(() => ({ on: false, at: 0, slots: [] as unknown[] }));
const sent = vi.hoisted(() => ({ requests: [] as { url: string; body?: string }[], ok: false }));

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
    // Run by hand, an effect is kept, not run: a test calls it when it wants what a browser would do.
    useEffect: (fn: () => void, deps?: unknown[]) => (hooks.on ? void (hooks.slots[hooks.at++] = fn) : real.useEffect(fn, deps)),
  };
});
vi.mock('../../src/lib/supabase', () => ({ API_URL: 'https://admin.example.test', isSupabaseConfigured: true, supabase: {} }));

const { Trade } = await import('../../src/pages/Trade');
const { Partnerships } = await import('../../src/pages/Partnerships');
const { RequestProduct } = await import('../../src/components/RequestProduct');
const { FormField } = await import('../../src/components/FormField');
const { FormTextArea } = await import('../../src/components/FormControls');
const { EnquirySent } = await import('../../src/components/EnquirySent');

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

type Field = { label: string; value: string; onChange: (v: string) => void; error?: string | null };
function field(tree: ReactElement | null, label: string): Field {
  const el = elements(tree).find((e) => props(e).label === label);
  if (!el) throw new Error(`no "${label}" field on the page`);
  return props(el) as unknown as Field;
}

/** Fill a page's fields one at a time, as a visitor does, then press the button. */
async function send<P>(page: Component<P>, p: P, values: Record<string, string>): Promise<ReactElement | null> {
  for (const [label, value] of Object.entries(values)) field(run(page, p), label).onChange(value);
  const form = elements(run(page, p)).find((e) => e.type === 'form');
  await (props(form!).onSubmit as (e: unknown) => Promise<void>)({ preventDefault: () => {} });
  await tick();
  return run(page, p);
}
const trade = (values: Record<string, string>) => send(Trade as Component<object>, {}, values);
const partnerships = (values: Record<string, string>) => send(Partnerships as Component<object>, {}, values);

const posted = () => sent.requests.filter((r) => r.url === 'https://admin.example.test/api/enquiry');
const html = (tree: ReactElement | null) => renderToStaticMarkup(createElement(MemoryRouter, null, tree)).replace(/&amp;/g, '&').replace(/&#x27;/g, "'");
const page = (component: unknown, p: object = {}) => html(createElement(component as Component<object>, p));
const formOf = (markup: string) => markup.match(/<form\b[\s\S]*<\/form>/)![0];

type Tag = Record<string, string>;
function tags(markup: string, name: string): Tag[] {
  return [...markup.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'g'))].map((m) =>
    Object.fromEntries([...m[1].matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((a) => [a[1].toLowerCase(), a[2] ?? ''])));
}

beforeEach(() => {
  Object.assign(hooks, { on: false, at: 0, slots: [] });
  sent.requests = [];
  sent.ok = false;
  vi.stubGlobal('fetch', async (input: unknown, init?: { body?: string }) => {
    sent.requests.push({ url: String(input), body: init?.body });
    return sent.ok
      ? new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } })
      : new Response(JSON.stringify({ error: 'Refused by the test.' }), { status: 400, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

const of = (length: number, letter = 'a') => letter.repeat(length);
/** A valid address of exactly 200 characters. */
const EMAIL_200 = `${of(187)}@example.test`;

const TRADE_REQUIRED = {
  'Your name (required)': 'Asha Rao', 'Company (required)': 'Test Bakery', 'Work email (required)': 'asha@example.test',
  'What are you requesting? (required)': 'Other',
};
const PARTNERSHIPS_REQUIRED = {
  'Your name (required)': 'Asha Rao', 'Company (required)': 'Test Bakery', 'Work email (required)': 'asha@example.test',
  'Est. annual volume (required)': '5 t', 'Application (required)': 'Other',
};

describe('the message stops at 2,900 characters', () => {
  it('Trade: 2,901 characters post nothing, and the message field says why', async () => {
    const tree = await trade({ ...TRADE_REQUIRED, 'Message (required)': of(2901) });
    expect(posted()).toEqual([]);
    expect(field(tree, 'Message (required)').error).toBe('Keep this under 2,900 characters.');
    expect(field(tree, 'Your name (required)').error).toBeFalsy();
  });

  it('Partnerships: 2,901 characters post nothing, and the brief field says why', async () => {
    const tree = await partnerships({ ...PARTNERSHIPS_REQUIRED, 'Brief (required)': of(2901) });
    expect(posted()).toEqual([]);
    expect(field(tree, 'Brief (required)').error).toBe('Keep this under 2,900 characters.');
  });

  it('an empty message is still asked for by name, not told it is too long', async () => {
    expect(field(await trade({ ...TRADE_REQUIRED, 'Message (required)': '   ' }), 'Message (required)').error).toBe('Enter a message.');
  });

  // Worked by hand. Trade puts five lines above the message:
  //   "City: " 6, "GSTIN: " 7, "Business type: " 15, "Est. monthly volume: " 21, "Products of interest: " 22 = 71
  //   five values of 200 = 1,000; six line breaks (five lines, one blank line) = 6; the message = 2,900.
  it('Trade, the longest it can be: every field full posts a message of 3,977 characters', async () => {
    await trade({
      'Your name (required)': of(200), 'Company (required)': of(200), 'Work email (required)': EMAIL_200, 'Phone (optional)': of(40, '9'),
      'City (optional)': of(200), 'GSTIN (optional)': of(200), 'Business type (optional)': of(200), 'Est. monthly volume (optional)': of(200),
      'Products of interest (optional)': of(200), 'What are you requesting? (required)': 'Wholesale account', 'Message (required)': of(2900),
    });
    expect(posted()).toHaveLength(1);
    const body = JSON.parse(posted()[0].body!) as Record<string, string>;
    expect(body.message).toHaveLength(3977);
    expect(body.message.length).toBeLessThanOrEqual(4000);
    expect([body.name.length, body.email.length, body.organisation.length, body.phone.length]).toEqual([200, 200, 200, 40]);
  });

  // "Annual volume: " 15, the volume 200, a blank line 2, the brief 2,900.
  it('Partnerships, the longest it can be: every field full posts a message of 3,117 characters', async () => {
    await partnerships({
      'Your name (required)': of(200), 'Company (required)': of(200), 'Work email (required)': EMAIL_200,
      'Est. annual volume (required)': of(200), 'Application (required)': 'Confectionery / Chocolate', 'Brief (required)': of(2900),
    });
    expect(posted()).toHaveLength(1);
    expect((JSON.parse(posted()[0].body!) as Record<string, string>).message).toHaveLength(3117);
  });
});

describe('what a field lets a visitor type', () => {
  const lengths = (markup: string) => Object.fromEntries(tags(formOf(markup), 'input').map((i) => [i.name, i.maxlength]));

  it('Trade: 200 characters in each one-line field, 40 in the phone', () => {
    expect(lengths(page(Trade))).toEqual({
      name: '200', organization: '200', email: '200', phone: '40', city: '200', gstin: '200', 'business-type': '200', volume: '200', products: '200',
    });
  });

  it('Partnerships: 200 characters in each one-line field', () => {
    expect(lengths(page(Partnerships))).toEqual({ name: '200', organization: '200', email: '200', volume: '200' });
  });

  it('Request a product: 200 characters in the name and the email', () => {
    expect(lengths(page(RequestProduct, { query: 'tonka beans' }))).toEqual({ name: '200', email: '200' });
  });

  // The browser would cut a pasted brief at the limit without a word.
  it.each([['Trade', Trade], ['Partnerships', Partnerships]])('%s: the message box has no maxlength', (_name, component) => {
    expect(tags(formOf(page(component)), 'textarea')[0]).not.toHaveProperty('maxlength');
  });

  it('a field given no limit has no maxlength', () => {
    const markup = renderToStaticMarkup(createElement(FormField, { label: 'City', value: 'Pune', onChange: () => {} }));
    expect(tags(markup, 'input')[0]).not.toHaveProperty('maxlength');
  });
});

describe('the counter under the message box', () => {
  const box = (extra: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(FormTextArea, { label: 'Message', value: of(120), onChange: () => {}, limit: 2900, onDark: true, ...extra }));
  const counter = (markup: string) => markup.match(/<p id="([^"]*)" class="([^"]*)">([^<]*)<\/p>/)!;

  it('says how much is typed and how much fits, and is read out with the box', () => {
    const markup = box();
    const [, id, , words] = counter(markup);
    expect(words).toBe('120 of 2,900');
    expect(tags(markup, 'textarea')[0]['aria-describedby']).toBe(id);
  });

  it('is 12px or more, and not an alert: it changes with every letter', () => {
    const [whole, , cls] = counter(box());
    expect(cls.split(/\s+/)).toContain('text-xs');
    expect(whole).not.toContain('role=');
  });

  it('with an error, the box is described by the error alone; the counter stays on screen', () => {
    const markup = box({ value: of(2901), error: 'Keep this under 2,900 characters.' });
    const area = tags(markup, 'textarea')[0];
    const error = tags(markup, 'p').find((p) => p.role === 'alert')!;
    expect(area['aria-describedby']).toBe(error.id);
    expect(counter(markup)[3]).toBe('2,901 of 2,900');
  });

  it('a box given no limit has no counter', () => {
    const markup = box({ limit: undefined });
    expect(markup).not.toContain(' of ');
    expect(tags(markup, 'textarea')[0]).not.toHaveProperty('aria-describedby');
  });

  it.each([['Trade', Trade], ['Partnerships', Partnerships]])('%s shows it, at "0 of 2,900" before anything is typed', (_name, component) => {
    expect(formOf(page(component))).toContain('>0 of 2,900</p>');
  });
});

// ── The thank-you (F51) ──────────────────────────────────────────────────

describe('the thank-you that replaces a sent form', () => {
  const request = (values: Record<string, string>, extra: object = {}) =>
    send(RequestProduct as Component<{ query: string }>, { query: 'tonka beans', ...extra }, values);
  const REQUEST = { 'Your name (required)': 'Asha Rao', 'Email (required)': 'asha@example.test' };
  /** The panel the page shows, and what is inside it. */
  const panel = (tree: ReactElement | null) => {
    const [el, ...more] = elements(tree).filter((e) => e.type === EnquirySent);
    expect(more).toEqual([]);
    return el;
  };

  it.each([
    ['Trade', () => trade({ ...TRADE_REQUIRED, 'Message (required)': 'Hello.' }), 'Enquiry received.', "We've received your enquiry and will reply from sales@coco36.com within 1 business day."],
    ['Partnerships', () => partnerships({ ...PARTNERSHIPS_REQUIRED, 'Brief (required)': 'A brief.' }), 'Brief received.', "We've received your partnership enquiry and will reply from sales@coco36.com within 1 business day."],
    ['Request a product', () => request(REQUEST), 'Request sent. Thank you.', "Thanks, we've got your message and will reply from support@coco36.com within 1 business day."],
    ['Request a product, in the search dropdown', () => request(REQUEST, { compact: true }), 'Request sent. Thank you.', "Thanks, we've got your message and will reply from support@coco36.com within 1 business day."],
  ])('%s: the heading and the approved sentence are inside the one panel that takes focus', async (_name, sendIt, heading, sentence) => {
    sent.ok = true;
    const tree = await sendIt();
    expect(elements(tree).filter((e) => e.type === 'form')).toEqual([]);
    const words = text(panel(tree));
    expect(words).toContain(heading);
    expect(words).toContain(sentence);
    // In the page it is one element that can hold focus but is not a Tab stop.
    const markup = html(tree);
    expect(markup.match(/tabindex="-1"/g)).toHaveLength(1);
    expect(markup).toMatch(/<div tabindex="-1" class="scroll-mt-28 [^"]*">/);
  });

  it('a refused enquiry shows no thank-you', async () => {
    const tree = await trade({ ...TRADE_REQUIRED, 'Message (required)': 'Hello.' });
    expect(elements(tree).filter((e) => e.type === EnquirySent)).toEqual([]);
  });

  it('Request a product no longer says "Request logged"', async () => {
    sent.ok = true;
    expect(text(await request(REQUEST))).not.toContain('Request logged');
  });

  // The suite has no DOM. The effect is what the browser runs once the panel is
  // on the page; here it is run by hand against a stand-in for the element.
  it('when it appears it takes focus without scrolling, then comes into view by the shortest move', () => {
    run(EnquirySent as Component<{ children: string }>, { children: 'Thanks.' });
    const [ref, effect] = hooks.slots as [{ current: unknown }, () => void];
    const calls: [string, unknown][] = [];
    ref.current = {
      focus: (options: unknown) => calls.push(['focus', options]),
      scrollIntoView: (options: unknown) => calls.push(['scrollIntoView', options]),
    };
    effect();
    expect(calls).toEqual([
      ['focus', { preventScroll: true }],
      ['scrollIntoView', { block: 'nearest', behavior: 'instant' }],
    ]);
  });
});
