import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SA-08 · the address book says when a change did not work, and never ends
 * with no default because of a failure. The fake table applies the filters
 * the code sends; `db.fail` makes the updates that match it fail.
 */
type Row = Record<string, unknown> & { id: string; customer_id: string; is_default: boolean; deleted_at: string | null };
type Patch = Partial<Row>;
const db = vi.hoisted(() => ({ rows: [] as Row[], fail: (() => false) as (patch: Patch) => boolean, unreadable: false }));

vi.mock('../../src/lib/customerSync', () => ({ ensureCustomer: async () => {} }));
vi.mock('../../src/lib/supabase', () => ({
  supabase: {
    from: () => {
      const tests: Array<(r: Row) => boolean> = [];
      let patch: Patch | null = null;
      let added: Row | null = null;
      const run = () => {
        if (patch ? db.fail(patch) : db.unreadable) return { data: null, error: { message: 'made-up failure' } };
        const hit = db.rows.filter((r) => tests.every((t) => t(r)));
        if (patch) for (const r of hit) Object.assign(r, patch);
        return { data: hit.map((r) => ({ ...r })), error: null };
      };
      const q = {
        select: () => q,
        order: () => q,
        abortSignal: () => q,
        update: (p: Patch) => { patch = p; return q; },
        insert: (r: Partial<Row>) => { added = { deleted_at: null, ...r, id: 'new' } as Row; db.rows.push(added); return q; },
        eq: (c: string, v: unknown) => { tests.push((r) => r[c] === v); return q; },
        neq: (c: string, v: unknown) => { tests.push((r) => r[c] !== v); return q; },
        is: (c: string, v: unknown) => { tests.push((r) => r[c] === v); return q; },
        single: async () => ({ data: added, error: null }),
        then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, bad),
      };
      return q;
    },
  },
}));

const { addAddress, replaceAddress, setDefaultAddress, softDeleteAddress } = await import('../../src/lib/addresses');

const row = (id: string, is_default: boolean): Row => ({ id, customer_id: 'me', is_default, deleted_at: null });
const defaults = () => db.rows.filter((r) => r.is_default && !r.deleted_at).map((r) => r.id);
const live = () => db.rows.filter((r) => !r.deleted_at).map((r) => r.id);
const input = { name: 'Asha', line1: '1 Test Lane', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' };

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db.rows = [row('a', true), row('b', false)];
  db.fail = () => false;
  db.unreadable = false;
});

describe('set default (F28)', () => {
  it('works: one default, the new one', async () => {
    expect(await setDefaultAddress('me', 'b')).toBe(true);
    expect(defaults()).toEqual(['b']);
  });
  it('fails at step one: says so, the old default is untouched', async () => {
    db.fail = (p) => p.is_default === true;
    expect(await setDefaultAddress('me', 'b')).toBe(false);
    expect(defaults()).toEqual(['a']);
  });
  it('fails at step two: says so, and there is still a default', async () => {
    db.fail = (p) => p.is_default === false;
    expect(await setDefaultAddress('me', 'b')).toBe(false);
    expect(defaults()).toEqual(['a', 'b']);
  });
  it('an address that is gone changes no row: says so, the old default is untouched', async () => {
    db.rows[1].deleted_at = '2026-12-01T00:00:00Z';
    expect(await setDefaultAddress('me', 'b')).toBe(false);
    expect(defaults()).toEqual(['a']);
  });
});

describe('delete (F28)', () => {
  it('works', async () => {
    expect(await softDeleteAddress('me', 'b')).toBe(true);
    expect(live()).toEqual(['a']);
  });
  it('fails: says so', async () => {
    db.fail = () => true;
    expect(await softDeleteAddress('me', 'b')).toBe(false);
  });
  it('that changed no row: says so', async () => {
    expect(await softDeleteAddress('me', 'gone')).toBe(false);
  });
});

describe('edit = a new row, and the old one hidden', () => {
  it('works, and the default mark moves', async () => {
    expect(await replaceAddress('me', 'a', { ...input, is_default: true })).toMatchObject({ created: { id: 'new' }, oldRemoved: true });
    expect(live()).toEqual(['b', 'new']);
    expect(defaults()).toEqual(['new']);
  });
  it('cannot hide the old row: the new one is saved, says so, and there is still a default', async () => {
    db.fail = (p) => 'deleted_at' in p;
    expect(await replaceAddress('me', 'a', { ...input, is_default: true })).toMatchObject({ created: { id: 'new' }, oldRemoved: false });
    expect(live()).toEqual(['a', 'b', 'new']);
    expect(defaults()).toEqual(['new']);
  });
});

describe('a first address is the default (F41)', () => {
  // The form always sends its tick, and the tick is hidden for a first address.
  it('even though the form sends "not default"', async () => {
    db.rows = [];
    await addAddress('me', { ...input, is_default: false });
    expect(defaults()).toEqual(['new']);
  });
  it('a second one is not', async () => {
    await addAddress('me', { ...input, is_default: false });
    expect(defaults()).toEqual(['a']);
  });
  it('a list that could not be read is not an empty list', async () => {
    db.unreadable = true;
    await addAddress('me', { ...input, is_default: false });
    expect(defaults()).toEqual(['a']);
  });
});
