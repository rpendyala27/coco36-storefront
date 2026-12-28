import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The addresses RLS policies let a super_admin read and update every row, so
 * the book itself must filter by customer. This fake applies only the filters
 * the code sends, as the database does for a super_admin.
 */

type Row = Record<string, unknown> & { id: string; customer_id: string; is_default: boolean; deleted_at: string | null };

const db = vi.hoisted(() => ({ rows: [] as Row[] }));

vi.mock('../../src/lib/customerSync', () => ({ ensureCustomer: async () => {} }));
vi.mock('../../src/lib/supabase', () => ({
  supabase: {
    from: () => {
      const tests: Array<(r: Row) => boolean> = [];
      let patch: Partial<Row> | null = null;
      let added: Row | null = null;
      const run = () => {
        const hit = db.rows.filter((r) => tests.every((t) => t(r)));
        if (patch) for (const r of hit) Object.assign(r, patch);
        return { data: hit.map((r) => ({ ...r })), error: null };
      };
      const q = {
        select: () => q,
        order: () => q,
        abortSignal: () => q,
        update: (p: Partial<Row>) => { patch = p; return q; },
        insert: (r: Partial<Row>) => {
          added = { deleted_at: null, ...r, id: 'mine-new' } as Row;
          db.rows.push(added);
          return q;
        },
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

const { listAddresses, addAddress, replaceAddress, softDeleteAddress, setDefaultAddress } =
  await import('../../src/lib/addresses');

const row = (id: string, customer_id: string, is_default: boolean): Row => ({ id, customer_id, is_default, deleted_at: null });
const byId = (id: string) => db.rows.find((r) => r.id === id)!;
const input = { name: 'Asha', line1: '1 Beach Road', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' };

beforeEach(() => {
  db.rows = [row('theirs', 'other', true), row('mine-1', 'me', true), row('mine-2', 'me', false)];
});

describe('the address book is limited to its owner', () => {
  it("lists only this customer's addresses", async () => {
    expect((await listAddresses('me')).map((a) => a.id)).toEqual(['mine-1', 'mine-2']);
  });

  it("does not delete another customer's address, and deletes its own", async () => {
    await softDeleteAddress('me', 'theirs');
    expect(byId('theirs').deleted_at).toBeNull();
    await softDeleteAddress('me', 'mine-2');
    expect(byId('mine-2').deleted_at).not.toBeNull();
  });

  it("does not make another customer's address the default, and changes its own", async () => {
    byId('theirs').is_default = false;
    await setDefaultAddress('me', 'theirs');
    expect(byId('theirs').is_default).toBe(false);
    await setDefaultAddress('me', 'mine-2');
    expect([byId('mine-1').is_default, byId('mine-2').is_default]).toEqual([false, true]);
  });

  it("does not remove another customer's address on edit", async () => {
    await replaceAddress('me', 'theirs', input);
    expect(byId('theirs').deleted_at).toBeNull();
  });

  it("a first address becomes the default even when other customers have addresses", async () => {
    db.rows = [row('theirs', 'other', true)];
    await addAddress('me', input);
    expect(byId('mine-new').is_default).toBe(true);
  });
});
