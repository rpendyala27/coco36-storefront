import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * F112: addAddress must ensure the customers row (signup upsert, not a client
 * insert — RLS has no customers insert) and retry once on 23503. A failed
 * save shows a visible error instead of returning null with no UI.
 */

type InsertResult = { data: Record<string, unknown> | null; error: { message: string; code?: string } | null };

let customerRow: { name: string | null; phone: string | null } | null = null;
let customerError: { message: string } | null = null;
let insertResults: InsertResult[] = [];
let addressRows: Array<{ id: string; is_default: boolean }> = [];
let listError: { message: string } | null = null;
const inserted: unknown[] = [];
const customerOps: string[] = [];
const addressOps: string[] = [];

vi.mock('../../src/lib/supabase', () => ({
  API_URL: 'https://admin.example.test',
  supabase: {
    auth: {
      getSession: async () => ({
        data: {
          session: {
            access_token: 'a.b.c',
            user: { id: 'user-1', user_metadata: { full_name: 'Asha Rao', name: 'Asha' } },
          },
        },
      }),
    },
    from: (table: string) => {
      if (table === 'customers') {
        customerOps.push('select');
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: customerRow, error: customerError }),
            }),
          }),
          insert: () => { customerOps.push('insert'); throw new Error('RLS: customers insert is not allowed'); },
          upsert: () => { customerOps.push('upsert'); throw new Error('RLS: customers upsert is not allowed'); },
        };
      }
      if (table !== 'addresses') throw new Error(`unexpected table ${table}`);
      return {
        select: () => ({
          eq: () => ({
            is: () => ({
              order: () => ({
                order: () => ({
                  abortSignal: async () => ({ data: listError ? null : addressRows, error: listError }),
                }),
              }),
            }),
          }),
        }),
        update: () => {
          const filters: Record<string, unknown> = {};
          const api = {
            eq(col: string, val: unknown) { filters[col] = val; return api; },
            neq(col: string, val: unknown) { filters[`neq:${col}`] = val; return api; },
            is() {
              addressOps.push(`update:${JSON.stringify(filters)}`);
              return Promise.resolve({ error: null });
            },
          };
          return api;
        },
        insert: (row: unknown) => {
          addressOps.push('insert');
          inserted.push(row);
          return {
            select: () => ({
              single: async () => insertResults.shift() ?? { data: null, error: { message: 'missing', code: '23503' } },
            }),
          };
        },
      };
    },
  },
}));

const { addAddress, listAddresses, withSavedAddress, ADDRESS_SAVE_FAILED_MESSAGE } = await import('../../src/lib/addresses');
const { AddressSaveAlert } = await import('../../src/components/AddressSaveAlert');

const read = (rel: string) => readFileSync(path.resolve(__dirname, '../..', rel), 'utf8');

const input = {
  name: 'Asha',
  line1: '1 Beach Road',
  city: 'Chennai',
  state: 'Tamil Nadu',
  pincode: '600001',
};

const saved = {
  id: 'addr-1',
  label: null,
  name: 'Asha',
  line1: '1 Beach Road',
  line2: null,
  city: 'Chennai',
  state: 'Tamil Nadu',
  pincode: '600001',
  gstin: null,
  is_default: true,
  created_at: '2026-11-26T00:00:00.000Z',
};

const fk = {
  data: null,
  error: {
    code: '23503',
    message: 'insert or update on table "addresses" violates foreign key constraint "addresses_customer_id_fkey"',
  },
};

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  customerRow = null;
  customerError = null;
  insertResults = [];
  addressRows = [];
  listError = null;
  inserted.length = 0;
  customerOps.length = 0;
  addressOps.length = 0;
});

describe('23503 retry', () => {
  it('ensures the customers row via signup and retries the address insert once on 23503', async () => {
    insertResults = [fk, { data: saved, error: null }];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));

    const row = await addAddress('user-1', input);

    expect(row).toEqual(saved);
    expect(inserted).toHaveLength(2);
    expect(inserted[0]).toMatchObject({ customer_id: 'user-1', line1: '1 Beach Road' });
    expect(inserted[1]).toMatchObject({ customer_id: 'user-1', line1: '1 Beach Road' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://admin.example.test/api/customers/signup');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer a.b.c');
    expect(JSON.parse(init.body as string)).toEqual({ name: 'Asha Rao' });
    expect(customerOps).not.toContain('insert');
    expect(customerOps).not.toContain('upsert');
  });

  it('does not insert a third time when the retry is also 23503', async () => {
    insertResults = [fk, fk];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    expect(await addAddress('user-1', input)).toBeNull();
    expect(inserted).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a non-23503 failure, and prefers the saved customers row on the upsert', async () => {
    customerRow = { name: 'Saved Name', phone: '9876543210' };
    insertResults = [{ data: null, error: { code: '42501', message: 'permission denied' } }];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    expect(await addAddress('user-1', input)).toBeNull();
    expect(inserted).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string)).toEqual({
      name: 'Saved Name',
      phone: '9876543210',
    });
    expect(customerOps).not.toContain('insert');
    expect(customerOps).not.toContain('upsert');
  });
});

describe('default address is cleared only after a successful save', () => {
  it('leaves the current default in place when the new address insert fails', async () => {
    addressRows = [{ id: 'old-addr', is_default: true }];
    insertResults = [fk, fk];
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));

    expect(await addAddress('user-1', { ...input, is_default: true })).toBeNull();
    expect(addressOps.filter((op) => op.startsWith('update'))).toEqual([]);
    expect(addressOps.filter((op) => op === 'insert')).toHaveLength(2);
  });

  it('clears other defaults only after the new default row exists, and keeps that row', async () => {
    addressRows = [{ id: 'old-addr', is_default: true }];
    insertResults = [{ data: { ...saved, id: 'addr-new' }, error: null }];
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));

    const row = await addAddress('user-1', { ...input, is_default: true });
    expect(row?.id).toBe('addr-new');
    expect(addressOps).toEqual([
      'insert',
      'update:{"customer_id":"user-1","neq:id":"addr-new"}',
    ]);
  });
});

describe('an address list that cannot be read', () => {
  beforeEach(() => {
    listError = { message: 'made-up failure' };
    insertResults = [{ data: { ...saved, id: 'addr-new' }, error: null }];
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
  });

  it('is an error, not an empty book', async () => {
    await expect(listAddresses('user-1')).rejects.toThrow();
    listError = null;
    expect(await listAddresses('user-1')).toEqual([]);
  });

  it('does not make a new address the default on its own', async () => {
    expect((await addAddress('user-1', input))?.id).toBe('addr-new');
    expect(inserted[0]).toMatchObject({ is_default: false });
    expect(addressOps).toEqual(['insert']);
  });

  it("the form's own tick still sets it, and the old default is cleared", async () => {
    await addAddress('user-1', { ...input, is_default: true });
    expect(inserted[0]).toMatchObject({ is_default: true });
    expect(addressOps).toEqual(['insert', 'update:{"customer_id":"user-1","neq:id":"addr-new"}']);
  });
});

describe('the saved row on the list already on screen', () => {
  const row = (id: string, is_default = false) => ({ ...saved, id, is_default });
  const shown = [row('a', true), row('b')];
  const ids = (rows: { id: string; is_default: boolean }[]) => rows.map((r) => `${r.id}${r.is_default ? '*' : ''}`);

  it('goes first among the others, after the default', () => {
    expect(ids(withSavedAddress(shown, row('new')))).toEqual(['a*', 'new', 'b']);
  });
  it('as the new default, takes the mark from the old one', () => {
    expect(ids(withSavedAddress(shown, row('new', true)))).toEqual(['new*', 'a', 'b']);
  });
  it('replaces the row it was edited from', () => {
    expect(ids(withSavedAddress(shown, row('new'), 'b'))).toEqual(['a*', 'new']);
  });
});

describe('visible address save error', () => {
  it("renders We couldn't save this address. Please try again. as an alert", () => {
    expect(ADDRESS_SAVE_FAILED_MESSAGE).toBe("We couldn't save this address. Please try again.");
    const html = renderToStaticMarkup(createElement(AddressSaveAlert, { message: ADDRESS_SAVE_FAILED_MESSAGE }));
    expect(html).toContain('role="alert"');
    // renderToStaticMarkup escapes the apostrophe; the shopper still reads the copy.
    expect(html).toContain('couldn&#x27;t save this address. Please try again.');
    expect(renderToStaticMarkup(createElement(AddressSaveAlert, { message: null }))).toBe('');
  });

  it('account and checkout show that alert and keep the form open when addAddress returns null', () => {
    const account = read('src/pages/Account.tsx');
    const checkout = read('src/pages/Checkout.tsx');
    for (const src of [account, checkout]) {
      expect(src).toContain('ADDRESS_SAVE_FAILED_MESSAGE');
      expect(src).toContain('<AddressSaveAlert message={addressError} />');
      expect(src).toContain('if (!created)');
    }
    const addShip = checkout.slice(checkout.indexOf('const addShipAddress'), checkout.indexOf('const addBillAddress'));
    expect(addShip.indexOf('if (!created) return;')).toBeGreaterThan(-1);
    expect(addShip.indexOf('if (!created) return;')).toBeLessThan(addShip.indexOf('setAddingShip(false)'));
    expect(account).not.toContain('await addAddress(user.id, input);\n    await refreshAddresses();');
  });
});
