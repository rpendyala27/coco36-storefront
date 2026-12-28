import { describe, expect, it } from 'vitest';
import { buildTree, type Category } from '../../src/lib/categoryTree';
import { productCount, shopTabs } from '../../src/lib/shopTopRow';

/**
 * SA-18 · the shop's top row: which tabs it has, which one is selected, and
 * what the count says.
 */

const cat = (id: string, name: string, imageUrl: string | null, parentId: string | null = null): Category =>
  ({ id, slug: id, name, parentId, sortOrder: 0, imageUrl, description: null });
const TREE = buildTree([
  cat('extracts', 'Extracts & Flavors', 'https://img.example.test/e.jpg'), cat('vanilla', 'Vanilla', null, 'extracts'),
  cat('sugars', 'Sugars', null),
  cat('flours', 'Flours & Grains', 'https://img.example.test/f.jpg'),
]);
const roots = (ids: string[]) => ids.map((id) => TREE.byId.get(id)!);
const DESIGNATIONS = [{ slug: 'bestseller', label: 'Bestsellers' }, { slug: 'new-arrival', label: 'New arrivals' }];
const base = { roots: TREE.roots, stocked: roots(['extracts', 'sugars']), designations: DESIGNATIONS, rootId: null, designation: null, nothingChosen: true };
const labels = (tabs: { label: string }[]) => tabs.map((t) => t.label);
const selected = (tabs: { label: string; selected: boolean }[]) => tabs.filter((t) => t.selected).map((t) => t.label);

describe('shop tabs', () => {
  it('are "All", the designations in their order, then every top category with products', () => {
    expect(labels(shopTabs(base))).toEqual(['All', 'Bestsellers', 'New arrivals', 'Extracts & Flavors', 'Sugars']);
  });

  it('a category without a photo has a tab', () => {
    const sugars = shopTabs(base).find((t) => t.label === 'Sugars');
    expect(sugars).toMatchObject({ kind: 'category', id: 'sugars', selected: false });
    expect(TREE.byId.get('sugars')!.imageUrl).toBeNull();
  });

  it('the category you are in has a tab even with nothing in it, in the tree\'s order', () => {
    const tabs = shopTabs({ ...base, stocked: roots(['extracts']), rootId: 'flours', nothingChosen: false });
    expect(labels(tabs)).toEqual(['All', 'Bestsellers', 'New arrivals', 'Extracts & Flavors', 'Flours & Grains']);
    expect(selected(tabs)).toEqual(['Flours & Grains']);
  });

  it('"All" is selected only when nothing at all is chosen', () => {
    expect(selected(shopTabs(base))).toEqual(['All']);
    // A search, an origin or a price alone: no tab is selected.
    expect(selected(shopTabs({ ...base, nothingChosen: false }))).toEqual([]);
    expect(selected(shopTabs({ ...base, designation: 'bestseller', nothingChosen: false }))).toEqual(['Bestsellers']);
    expect(selected(shopTabs({ ...base, rootId: 'extracts', nothingChosen: false }))).toEqual(['Extracts & Flavors']);
  });

  it('only "All" cannot be removed', () => {
    expect(shopTabs(base).filter((t) => !t.removable).map((t) => t.label)).toEqual(['All']);
  });
});

describe('product count', () => {
  it('says how many products there are', () => {
    expect(productCount(40, 40, false)).toBe('40 products');
    expect(productCount(1, 1, false)).toBe('1 product');
  });

  it('says how many of them show when something is chosen', () => {
    expect(productCount(12, 40, true)).toBe('12 of 40 products');
    expect(productCount(0, 40, true)).toBe('0 of 40 products');
    expect(productCount(1, 40, true)).toBe('1 of 40 products');
    expect(productCount(1, 1, true)).toBe('1 of 1 product');
  });
});
