import { useState } from 'react';
import { imageUrl, imageSrcSet } from '../lib/img';
import { DesignationBadges } from './DesignationBadges';
import type { BadgeChip } from '../lib/badges';
import type { Product } from '../types';

/** The most images the product page shows (Rohan, 22 Dec 2026). */
export const GALLERY_MAX = 5;

/**
 * The product's saved images in the order the catalogue gives them (primary
 * first, then the admin's sort order), capped at GALLERY_MAX. A product with
 * no image list (the static warm-start catalogue) falls back to the card pair.
 */
function galleryShots(product: Product): { url: string }[] {
  const saved = product.images?.length
    ? product.images
    : [product.image, product.imageHover].filter(Boolean).map((url) => ({ url: url as string }));
  return saved.slice(0, GALLERY_MAX);
}

/**
 * Product page gallery: the chosen image shown whole (one of them is the back
 * of the pack, and its label has to stay readable), and one thumbnail per image.
 */
export function ProductGallery({ product, chips, soldOut }: { product: Product; chips: readonly BadgeChip[]; soldOut: boolean }) {
  // Kept by URL, so moving to another product starts again at its first image.
  const [activeUrl, setActiveUrl] = useState<string | null>(null);
  const shots = galleryShots(product);
  const shown = shots.find((shot) => shot.url === activeUrl) ?? shots[0];

  return (
    <div className="lg:sticky lg:top-28">
      <div className="relative">
        <div className="aspect-square rounded-2xl overflow-hidden border border-brand-line bg-brand-surface">
          {shown
            // The saved alt text is the uploaded file's name (admin ImageUploadZone), so the product name is read out.
            ? <img key={shown.url} src={imageUrl(shown.url, 900)} srcSet={imageSrcSet(shown.url, [600, 900, 1200])} sizes="(min-width: 1024px) 45vw, 100vw" alt={product.name} className="w-full h-full object-contain" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
            // Light "awaiting photo" placeholder — matches the ProductCard treatment.
            : <div className="w-full h-full flex items-center justify-center"><span className="font-display text-8xl text-brand-forest/15 select-none">{product.name.charAt(0)}</span></div>}
          {soldOut && <div aria-hidden className="absolute inset-0 bg-white/55" />}
        </div>
        <DesignationBadges chips={chips} variant="overlay" className="absolute top-3.5 left-3.5 right-3.5 md:right-auto" />
      </div>
      {shots.length > 1 && (
        <div className="flex gap-2 sm:gap-3 mt-3">
          {shots.map((shot, i) => (
            <button
              key={`${i}:${shot.url}`}
              type="button"
              onClick={() => setActiveUrl(shot.url)}
              aria-label={`Show image ${i + 1} of ${shots.length}`}
              aria-pressed={shot === shown}
              className={`size-14 sm:size-20 shrink-0 rounded-xl overflow-hidden border-2 transition-colors ${shot === shown ? 'border-brand-leaf' : 'border-brand-line'}`}
            >
              <img src={imageUrl(shot.url, 160)} alt="" loading="lazy" className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
