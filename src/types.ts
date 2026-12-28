export interface Ingredient {
  id: string;
  name: string;
  origin: string;
  tag: string;
  image: string;
  description?: string;
  specs?: { label: string; value: string }[];
}

/** Grams, millilitres or pieces (`pack_sizes.unit`). */
export type PackUnit = 'g' | 'ml' | 'pc';

export interface ProductSize {
  /** Variant ID from Supabase, or a stable slug for static catalogue items. */
  id: string;
  label: string;          // "2 oz", "8 oz", "1 lb"
  /** Canonical price in INR paise. 1 INR = 100 paise. */
  priceInPaise: number;
  inStock: boolean;
  /** The pack's SKU, <CAT3>-<PROD4>-<PACK>, e.g. SGR-MUSD-1KG (product_variants.sku_code). Absent on static catalogue items. */
  sku?: string;
  /** How much is in the pack, from its pack size (not the typed label). Absent when the pack has none. */
  netQuantity?: { value: number; unit: PackUnit };
  /** Maximum retail price in INR paise. Absent when not set or below the price. */
  mrpInPaise?: number;
}

/** Display label for a designation badge. Sourced from `designation`-kind tags
 *  (or the static catalogue) — no longer a hardcoded union. */
export type ProductBadge = string;

/** Loosened from a hardcoded 6-name union — categories are now DB-driven and
 *  hierarchical. Filtering uses `categoryId` (subtree rollup) with the tree from
 *  `useCategories`; `category` stays as the display name. */
export type ProductCategory = string;

/** Semantic class of a tag — drives the storefront filter groups + badges,
 *  replacing the old hardcoded slug sets. Mirrors `tags.kind` in Postgres. */
export type TagKind = 'certification' | 'dietary' | 'designation' | 'use_case' | 'attribute';

/** A product_tag resolved to its label + kind. */
export interface ProductTag {
  slug: string;
  label: string;
  kind: TagKind;
}

export interface Product {
  id: string;
  name: string;
  brand: string;          // maker/estate label — Supplier → Brand → Product
  origin: string;
  /** `products.origin_country` on its own (e.g. "French Polynesia"). */
  originCountry?: string;
  tag: string;
  image: string;
  imageHover?: string;
  /** All images, primary first. */
  images?: { url: string; alt: string | null }[];
  /** Display name of the product's category. Hierarchical filtering uses
   *  `categoryId` (rolled up over the subtree), not this string. */
  category: ProductCategory;
  /** DB category id — the real filter key (any level of the tree). */
  categoryId?: string;
  /** Category slug — used for URL state on the shop. */
  categorySlug?: string;
  description: string;
  /** Designation badges (Best Seller, New…) — derived from `designation` tags. */
  badges?: ProductBadge[];
  /** All product_tags with their `kind`. The storefront groups filters by kind
   *  (certification / dietary / use_case) and renders designation tags as badges. */
  tags?: ProductTag[];
  sizes: ProductSize[];
  /** Shelf life in days, as typed in the admin. Absent when not set. */
  shelfLifeDays?: number;
  /** ISO timestamp of the last edit — sitemap <lastmod>. */
  updatedAt?: string;
  rating?: number;
  reviewCount?: number;
}

export interface CartItem {
  productId: string;
  /** Variant ID — matches Supabase `product_variants.id` when sourced from DB. */
  sizeId: string;
  quantity: number;
  /** What the shopper asked for, when stock cut the line. Set until they change the line or agree. */
  quantityWas?: number;
  // denormalized for display
  name: string;
  sizeLabel: string;
  /** Canonical price in INR paise. */
  unitPriceInPaise: number;
  /** The price before it changed in the shop. Set until the shopper confirms the new total. */
  priceWasInPaise?: number;
  image: string;
  /** Pack SKU when the catalogue had one. Absent on older saved carts. */
  sku?: string;
}
