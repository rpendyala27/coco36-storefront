import { describe, expect, it } from 'vitest';
import { GST_STATES, gstStateCode, placeOfSupplyName } from '../../src/lib/gst-states';

/** Copy of admin lib/tax/states.ts, which is checked against the SQL there. */
describe('GST state table', () => {
  it('finds every state by code, name and alias, and no alias twice', () => {
    expect(Object.keys(GST_STATES)).toHaveLength(36);
    for (const [code, { name, aliases }] of Object.entries(GST_STATES)) {
      for (const s of [code, name, name.toUpperCase(), ...aliases]) expect(gstStateCode(s)).toBe(code);
    }
    const all = Object.values(GST_STATES).flatMap((s) => s.aliases);
    expect(new Set(all).size).toBe(all.length);
  });

  it.each([['Atlantis'], [''], [null], [undefined]])('no code for %s', (s) => {
    expect(gstStateCode(s)).toBeNull();
  });

  it('names the state of the code; keeps the ship-to spelling when it matches, or with no or an unknown code', () => {
    expect(placeOfSupplyName('Telangana', '37')).toBe('Andhra Pradesh');
    expect(placeOfSupplyName('telangana', '36')).toBe('telangana');
    expect(placeOfSupplyName('Telangana', null)).toBe('Telangana');
    expect(placeOfSupplyName('Telangana', '99')).toBe('Telangana');
  });
});
