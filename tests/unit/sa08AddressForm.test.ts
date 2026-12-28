import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SA-08 · the address form: a new PIN replaces what the old PIN filled, and
 * State is a list. The suite has no DOM, so the form's own hooks are run by
 * hand (as in addressFormGstin.test.ts), and each PIN lookup is answered when
 * the test says so.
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
const { AddressForm, PIN_LOOKUP_FAILED } = await import('../../src/components/AddressForm');
const { STATE_NAMES, listedState } = await import('../../src/lib/stateList');
const { gstStateCode } = await import('../../src/lib/gst-states');

type Initial = Parameters<typeof AddressForm>[0]['initial'];
type El = ReactElement<Record<string, unknown>>;
const HYDERABAD = { District: 'Hyderabad', State: 'Telangana' };
const BENGALURU = { District: 'Bengaluru', State: 'Karnataka' };
const SAVED = { id: 'addr-1', name: 'Asha Rao', line1: '1 Test Lane', city: 'Hyderabad', state: 'Telangana', pincode: '500034' };

let initial: Initial;
let saved: Record<string, unknown>[];
let lookups: Record<string, (office: object | null | 'down') => Promise<void>>;

function elements(node: unknown, out: El[] = []): El[] {
  if (Array.isArray(node)) node.forEach((n) => elements(n, out));
  else if (isValidElement(node)) { const el = node as El; out.push(el); elements(el.props.children, out); }
  return out;
}
function form(): El {
  hooks.on = true;
  hooks.at = 0;
  try { return AddressForm({ initial, onSubmit: (v) => { saved.push({ ...v }); } }); } finally { hooks.on = false; }
}
const field = (label: string) => elements(form()).find((e) => e.props.label === label)!.props as { value: string; options: string[]; onChange: (v: string) => void };
const type = (label: string, v: string) => field(label).onChange(v);
const place = () => [field('City').value, field('State').value];
const hint = () => elements(form()).find((e) => e.props.role === 'status')?.props.children;
const save = () => (form().props.onSubmit as (e: unknown) => void)({ preventDefault: () => {}, currentTarget: { querySelector: () => null } });

beforeEach(() => {
  hooks.slots = [];
  initial = undefined;
  saved = [];
  lookups = {};
  vi.stubGlobal('window', { setTimeout: () => 0, clearTimeout: () => {} });
  vi.stubGlobal('fetch', (url: string) => new Promise((resolve, reject) => {
    lookups[url.slice(-6)] = async (office) => {
      if (office === 'down') reject(new Error('made-up failure'));
      else resolve(new Response(JSON.stringify([{ PostOffice: office ? [office] : null }])));
      for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    };
  }));
});

describe('a new PIN replaces what the old PIN filled (F7)', () => {
  it('500034, then 560034: city and state follow', async () => {
    type('Pincode', '500034');
    await lookups['500034'](HYDERABAD);
    expect(place()).toEqual(['Hyderabad', 'Telangana']);
    type('Pincode', '560034');
    await lookups['560034'](BENGALURU);
    expect(place()).toEqual(['Bengaluru', 'Karnataka']);
  });

  it('until the new PIN is answered, the old city and state are gone, so they cannot be saved with it', async () => {
    type('Pincode', '500034');
    await lookups['500034'](HYDERABAD);
    type('Pincode', '560034');
    expect(place()).toEqual(['', '']);
  });

  it.each([[null], ['down' as const]])('a PIN that cannot be looked up (%s) after a good one: both empty, and the hint shows', async (answer) => {
    type('Pincode', '500034');
    await lookups['500034'](HYDERABAD);
    type('Pincode', '560034');
    await lookups['560034'](answer);
    expect(place()).toEqual(['', '']);
    expect(hint()).toBe(PIN_LOOKUP_FAILED);
  });

  it('a city typed by hand stays, and only the state follows', async () => {
    type('Pincode', '500034');
    await lookups['500034'](HYDERABAD);
    type('City', 'Secunderabad');
    type('Pincode', '560034');
    await lookups['560034'](BENGALURU);
    expect(place()).toEqual(['Secunderabad', 'Karnataka']);
  });

  it('a city typed before any PIN, the same as the lookup gives, still counts as typed', async () => {
    type('City', 'Hyderabad');
    type('Pincode', '500034');
    await lookups['500034'](HYDERABAD);
    type('Pincode', '560034');
    await lookups['560034'](BENGALURU);
    expect(place()).toEqual(['Hyderabad', 'Karnataka']);
  });

  // The browser's own autofill reports each field as typed. The state decides the GST split.
  it('a state filled in by the browser that the lookup agrees with belongs to that PIN: a corrected PIN replaces it', async () => {
    type('Pincode', '500034');
    type('State', 'Telangana');
    await lookups['500034'](HYDERABAD);
    type('Pincode', '560034');
    expect(place()).toEqual(['', '']);
    await lookups['560034'](BENGALURU);
    expect(place()).toEqual(['Bengaluru', 'Karnataka']);
  });

  it('a city and state picked while the lookup is still going stay', async () => {
    type('Pincode', '560034');
    type('City', 'Koramangala');
    type('State', 'Kerala');
    await lookups['560034'](BENGALURU);
    expect(place()).toEqual(['Koramangala', 'Kerala']);
  });

  it('a slow first answer after a fast second one: the second wins', async () => {
    type('Pincode', '500034');
    type('Pincode', '560034');
    await lookups['560034'](BENGALURU);
    await lookups['500034'](HYDERABAD);
    expect(place()).toEqual(['Bengaluru', 'Karnataka']);
  });

  it('a digit taken off and typed again changes nothing, even when the lookup is down', async () => {
    initial = { ...SAVED, city: 'Secunderabad' };
    type('Pincode', '50003');
    expect(place()).toEqual(['Secunderabad', 'Telangana']);
    type('Pincode', '500034');
    await lookups['500034']('down');
    expect(place()).toEqual(['Secunderabad', 'Telangana']);
  });
});

describe('editing a saved address', () => {
  it('changing only its PIN: city and state follow, and that is what is saved', async () => {
    initial = SAVED;
    type('Pincode', '560034');
    await lookups['560034'](BENGALURU);
    save();
    expect(saved).toMatchObject([{ line1: '1 Test Lane', city: 'Bengaluru', state: 'Karnataka', pincode: '560034' }]);
  });

  it.each([
    ['TELANGANA', 'Telangana'],
    ['TS', 'Telangana'],
    ['Orissa', 'Odisha'],
    ['Jammu & Kashmir', 'Jammu and Kashmir'],
    ['Test State', ''],
  ])('a state saved as %j opens as %j', (was, shown) => {
    initial = { ...SAVED, state: was };
    expect(field('State').value).toBe(shown);
  });
});

describe('the State list (F7)', () => {
  it('has the 36 GST states, A to Z, and each one gives a code', () => {
    expect(STATE_NAMES).toHaveLength(36);
    expect(STATE_NAMES[0]).toBe('Andaman and Nicobar Islands');
    expect(STATE_NAMES.at(-1)).toBe('West Bengal');
    expect([...STATE_NAMES].sort()).toEqual(STATE_NAMES);
    expect(STATE_NAMES.filter((name) => !gstStateCode(name))).toEqual([]);
    expect(field('State').options).toEqual(STATE_NAMES);
  });

  it('is a required select the browser can fill in', () => {
    const select = renderToStaticMarkup(createElement(AddressForm, { onSubmit: () => {} })).match(/<select[^>]*>/)![0].toLowerCase();
    expect(select).toContain('name="state"');
    expect(select).toContain('autocomplete="address-level1"');
    expect(select).toContain('required');
  });

  it.each([
    ['Andaman & Nicobar Islands', 'Andaman and Nicobar Islands'],
    ['Chattisgarh', 'Chhattisgarh'],
    ['Pondicherry', 'Puducherry'],
    [undefined, ''],
  ])('matches the lookup\'s %j to %j', (theirs, ours) => {
    expect(listedState(theirs)).toBe(ours);
  });
});
