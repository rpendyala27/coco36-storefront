/**
 * The top menu, shared by the desktop bar and the phone menu. Each label is
 * the name of the page it opens (SF-03).
 *
 * /recipes is a published index. It stays out of this list so the existing
 * destinations keep their places; the footer and the recipe pages link it.
 * /36-steps is out too: the home hero, the footer, Impact, the product pages
 * and the lot passport link it.
 */
export const NAV_LINKS = [
  { to: '/shop',         label: 'Shop' },
  { to: '/guides',       label: 'Baking notes' },
  { to: '/ingredients',  label: 'Ingredient guides' },
  { to: '/partnerships', label: 'Partnerships' },
  { to: '/impact',       label: 'Impact' },
];
