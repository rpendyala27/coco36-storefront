import { describe, expect, it } from 'vitest';
import { matchesSearch } from '../../src/lib/catalogSearch';
import { readShopFilters, withShopFilters } from '../../src/lib/shopFilters';

/** SA-07: search by words, and shop filters that live in the address. */

const LIGHT = { name: 'Light Muscovado Sugar', brand: 'Test Mill', origin: 'Mauritius · Plaine', category: 'Muscovado', categoryText: 'Muscovado Sugars & Sweeteners' };
const PYRAMID = { name: 'Pyramid Crystals', brand: 'Test Salt Co', origin: 'India', category: 'Finishing', categoryText: 'Finishing Salts' };

describe('search by words', () => {
  it.each(['sugar light', 'light sugar', 'muscovado light', '  LIGHT   sugar ', 'mauritius sweeteners', 'mill musc'])('%j finds Light Muscovado Sugar', (query) => {
    expect(matchesSearch(LIGHT, query)).toBe(true);
    expect(matchesSearch(PYRAMID, query)).toBe(false);
  });

  it('a category or its parent finds the product', () => {
    expect(matchesSearch(PYRAMID, 'finishing')).toBe(true);
    expect(matchesSearch(PYRAMID, 'salts crystals')).toBe(true);
  });

  it('every word has to appear, spelled as it is', () => {
    expect(matchesSearch(LIGHT, 'light vanilla')).toBe(false);
    expect(matchesSearch(LIGHT, 'muscavado')).toBe(false);
  });

  it('two fields never run together into a word', () => {
    expect(matchesSearch(LIGHT, 'sugartest')).toBe(false);
  });

  it('uses the category name when the parents are not known, and an empty search finds everything', () => {
    expect(matchesSearch({ ...PYRAMID, categoryText: undefined }, 'finishing')).toBe(true);
    expect(matchesSearch(LIGHT, '  ')).toBe(true);
  });
});

describe('shop filters in the address', () => {
  const read = (query: string) => readShopFilters(new URLSearchParams(query));

  it('reads all four', () => {
    expect(read('origin=India&origin=Sri+Lanka&max=900&sort=price-asc&designation=bestseller')).toEqual({
      origins: ['India', 'Sri Lanka'], maxRupees: 900, sort: 'price-asc', designation: 'bestseller',
    });
  });

  it('a plain address is the defaults', () => {
    expect(read('q=vanilla&tag=baking')).toEqual({ origins: [], maxRupees: null, sort: 'recommended', designation: null });
  });

  it.each(['max=abc', 'max=-500', 'max=199', 'max=950.5', 'max=950', 'max=', 'sort=cheapest', 'sort=toString', 'origin=', 'origin=+', 'designation='])('ignores %s', (query) => {
    expect(read(query)).toEqual({ origins: [], maxRupees: null, sort: 'recommended', designation: null });
  });

  it('reads the same origin once', () => {
    expect(read('origin=India&origin=India').origins).toEqual(['India']);
  });

  it('writes what changed, leaves defaults out and keeps the rest of the address', () => {
    const start = new URLSearchParams('q=sugar&tag=baking&origin=India&max=900&sort=name');
    expect(withShopFilters(start, { origins: ['India', 'Mauritius'] }).toString()).toBe('q=sugar&tag=baking&max=900&sort=name&origin=India&origin=Mauritius');
    expect(withShopFilters(start, { origins: [], maxRupees: null, sort: 'recommended', designation: null }).toString()).toBe('q=sugar&tag=baking');
    expect(withShopFilters(start, { designation: 'bestseller' }).get('designation')).toBe('bestseller');
    expect(start.toString()).toBe('q=sugar&tag=baking&origin=India&max=900&sort=name');
  });

  it('what is written is read back', () => {
    const filters = { origins: ["Côte d'Ivoire", 'São Tomé & Príncipe'], maxRupees: 1200, sort: 'newest' as const, designation: 'limited-edition' };
    expect(read(withShopFilters(new URLSearchParams(), filters).toString())).toEqual(filters);
  });
});
