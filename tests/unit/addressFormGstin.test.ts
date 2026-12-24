import { isValidElement, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SF-S3 · the address form refuses a bad GSTIN before it is saved. /account
 * and checkout both use this form. The suite has no DOM, so the form's own
 * hooks are run by hand (as in sf09CheckoutFields.test.ts).
 */
const hooks = vi.hoisted(() => ({ on: false, at: 0, slots: [] as unknown[] }));
vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  const slot = (init: unknown) => {
    const k = hooks.at++;
    if (!(k in hooks.slots)) hooks.slots[k] = init;
    return k;
  };
  return {
    ...real,
    useState: (init: unknown) => {
      if (!hooks.on) return real.useState(init);
      const k = slot(init);
      return [hooks.slots[k], (next: unknown) => { hooks.slots[k] = typeof next === 'function' ? next(hooks.slots[k]) : next; }];
    },
    useRef: (init: unknown) => (hooks.on ? hooks.slots[slot({ current: init })] : real.useRef(init)),
  };
});
const { AddressForm } = await import('../../src/components/AddressForm');
type FormProps = Parameters<typeof AddressForm>[0];
type FieldProps = { value: string; error?: string | null; onChange: (v: string) => void };

const GSTIN = 'GSTIN (optional — for a GST invoice)';
const BAD_GSTIN = 'Enter a valid 15-character GSTIN';
const GOOD = '29ABCDE1234F1Z5';
const HOME = { id: 'addr-1', name: 'Asha Rao', line1: '1 Test Lane', city: 'Test City', state: 'Test State', pincode: '500001' };

let initial: FormProps['initial'];
let saved: unknown[];
let focused: string[];

type Element = ReactElement<Record<string, unknown>>;
function elements(node: unknown, out: Element[] = []): Element[] {
  if (Array.isArray(node)) node.forEach((n) => elements(n, out));
  else if (isValidElement(node)) { const el = node as Element; out.push(el); elements(el.props.children, out); }
  return out;
}
function form(): Element {
  hooks.on = true;
  hooks.at = 0;
  try { return AddressForm({ initial, onSubmit: (v) => { saved.push(v.gstin); } }); } finally { hooks.on = false; }
}
const field = (label: string) => elements(form()).find((e) => e.props.label === label)!.props as unknown as FieldProps;
const pageAlert = () => elements(form()).find((e) => e.type === 'p' && e.props.role === 'alert')?.props.children;
/** Press Save. The form element hands back an input by its name, as a browser does. */
function save() {
  const currentTarget = {
    querySelector: (selector: string) => ({ focus: () => { focused.push(selector.match(/name="(\w+)"/)![1]); } }),
  };
  (form().props.onSubmit as (e: unknown) => void)({ preventDefault: () => {}, currentTarget });
}

beforeEach(() => {
  hooks.slots = [];
  initial = HOME;
  saved = [];
  focused = [];
  vi.stubGlobal('window', { setTimeout: () => 0, clearTimeout: () => {} });
  vi.stubGlobal('fetch', async () => new Response('[]'));
});

describe('saving an address with a GSTIN', () => {
  it('refuses a bad one: message on the field, focus on the field, nothing saved', () => {
    field(GSTIN).onChange('29ABCDE1234F1Z');
    save();
    expect(saved).toEqual([]);
    expect(field(GSTIN).error).toBe(BAD_GSTIN);
    expect(focused).toEqual(['gstin']);
  });

  it('drops the message when the field is edited, and saves the corrected number', () => {
    field(GSTIN).onChange('29ABCDE1234F1Z');
    save();
    field(GSTIN).onChange(GOOD);
    expect(field(GSTIN).error).toBeNull();
    save();
    expect(saved).toEqual([GOOD]);
  });

  it.each([
    ['blank', '', null],
    ['only spaces', '   ', null],
    ['valid, lower case, spaces around it', '  29abcde1234f1z5 ', GOOD],
  ])('saves %s', (_n, typed, wanted) => {
    field(GSTIN).onChange(typed);
    save();
    expect(saved).toEqual([wanted]);
    expect(focused).toEqual([]);
  });

  it('refuses a 16-character paste: it is shown whole, not cut to a number that looks valid', () => {
    field(GSTIN).onChange(`${GOOD}5`);
    expect(field(GSTIN).value).toBe(`${GOOD}5`);
    save();
    expect(saved).toEqual([]);
    expect(field(GSTIN).error).toBe(BAD_GSTIN);
  });

  it.each([['corrected', GOOD, GOOD], ['cleared', '', null]])(
    'an old address holding a bad GSTIN is refused until it is %s', (_n, typed, wanted) => {
      initial = { ...HOME, gstin: '29ABCDE1234F0Z5' };
      save();
      expect(saved).toEqual([]);
      expect(field(GSTIN).error).toBe(BAD_GSTIN);
      field(GSTIN).onChange(typed);
      save();
      expect(saved).toEqual([wanted]);
    });
});

describe('a bad PIN and a bad GSTIN', () => {
  it('shows both messages and focuses the PIN, which comes first', () => {
    initial = { ...HOME, pincode: '5000', gstin: 'ABC' };
    save();
    expect(saved).toEqual([]);
    expect(pageAlert()).toMatch(/PIN/i);
    expect(field(GSTIN).error).toBe(BAD_GSTIN);
    expect(focused).toEqual(['pincode']);
  });

  it('a bad PIN alone behaves as before: its message, no focus move', () => {
    initial = { ...HOME, pincode: '5000' };
    save();
    expect(saved).toEqual([]);
    expect(pageAlert()).toMatch(/PIN/i);
    expect(field(GSTIN).error).toBeNull();
    expect(focused).toEqual([]);
  });
});
