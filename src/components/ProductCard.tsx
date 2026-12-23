import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowRight, Plus, Check } from 'lucide-react';
import { Product, ProductSize } from '../types';
import { useCart } from '../context/CartContext';
import { formatMoney } from '../lib/currency';
import { imageUrl, imageSrcSet } from '../lib/img';
import { productPath } from '../lib/productPath';
import { productBadges } from '../lib/badges';
import { CertStamp } from './CertStamp';
import { DesignationBadges } from './DesignationBadges';
import { NotifyMe } from './NotifyMe';
import { isFssaiClaim } from '../lib/fssai';
import { allPacksOut, buyableSizes, isComingSoon, liveSizes, productAvailability } from '../lib/availability';
import { useLiveStock } from '../lib/liveStock';

interface Props {
  product: Product;
  index?: number;
}

export const ProductCard: React.FC<Props> = ({ product, index = 0 }) => {
  const { addItem } = useCart();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [added, setAdded] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const addBtnRef = useRef<HTMLButtonElement>(null);

  // Dismiss the size popover on any pointer-down outside it (and outside the
  // Add button, which handles its own toggle). `pointerdown` covers mouse +
  // touch, so on tablet/mobile a tap anywhere closes it instead of it lingering
  // over the card image; desktop keeps the Add-button toggle and gains
  // outside-click-to-close too.
  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (pickerRef.current?.contains(t) || addBtnRef.current?.contains(t)) return;
      setPickerOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [pickerOpen]);

  // Same availability source as the product page and the snapshot (R13):
  // coming soon or sold out shows Notify me instead of Add.
  const liveStock     = useLiveStock(product.sizes.map((s) => s.id));
  const inStockSizes  = buyableSizes(product, liveStock);
  const isOutOfStock  = productAvailability(product, liveStock) !== 'available';
  const comingSoon    = isComingSoon(product);
  const minPricePaise = product.sizes.length ? Math.min(...product.sizes.map((s) => s.priceInPaise)) : 0;
  const hasOptions    = product.sizes.length > 1;
  const unitLabel     = product.sizes.length === 1 ? product.sizes[0].label : '';

  // Designation badges stay up when the pack is sold out. Coming Soon
  // replaces the Out of stock pill. Cert + dietary chips are separate.
  const badgeItems = productBadges({ ...product, sizes: liveSizes(product.sizes, liveStock) });
  const certTags = (product.tags ?? [])
    .filter((t) => (t.kind === 'certification' || t.kind === 'dietary') && !isFssaiClaim(t.slug, t.label))
    .slice(0, 5);

  const flash = () => { setAdded(true); setTimeout(() => setAdded(false), 1200); };
  const add = (size: ProductSize, e?: React.MouseEvent) => {
    e?.preventDefault(); e?.stopPropagation();
    addItem(product, size, 1);
    setPickerOpen(false);
    flash();
  };
  const onAddClick = (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (isOutOfStock) return;
    if (hasOptions) setPickerOpen((o) => !o);
    else if (inStockSizes[0]) add(inStockSizes[0]);
  };

  return (
    <motion.article
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-50px' }}
      transition={{ delay: Math.min(index * 0.04, 0.32), duration: 0.5 }}
      className="card group flex flex-col h-full"
    >
      {/* Image. Badges live OUTSIDE the link (pointer-events-none, clicks fall
          through) so the link's accessible text is the product name from the
          img alt — not "Bestseller"/"New Arrival". */}
      <div className="relative">
        <Link to={productPath(product)} className="block relative overflow-hidden aspect-[4/3] bg-brand-surface">
          {product.image ? (
            <img
              src={imageUrl(product.image, 600)}
              srcSet={imageSrcSet(product.image)}
              sizes="(min-width: 1024px) 24vw, 46vw"
              alt={product.name}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              loading="lazy"
              onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
            />
          ) : (
            // Clean "awaiting photo" placeholder (light, not a dark void) — until the catalog reseed adds real images.
            <div className="absolute inset-0 flex items-center justify-center bg-brand-surface">
              <span aria-hidden="true" className="font-display text-5xl text-brand-forest/15 select-none">{product.name.charAt(0)}</span>
              <span className="sr-only">{product.name}</span>
            </div>
          )}
          <span className="absolute bottom-3.5 right-3.5 size-9 rounded-full bg-white/92 backdrop-blur-sm border border-brand-line/60 text-brand-forest flex items-center justify-center">
            <ArrowRight size={15} strokeWidth={2} />
          </span>
          {allPacksOut(product, liveStock) && <div aria-hidden className="absolute inset-0 bg-white/55" />}
        </Link>
        {/* Phone-width cards shorten New and Limited. Coming Soon stays the
            full label and may use the card width. The sold-out wash stays on
            the image when Coming Soon has taken the pill's place. */}
        <DesignationBadges chips={badgeItems} variant="card" className="absolute top-2.5 left-2.5 right-2.5 md:right-auto md:top-3.5 md:left-3.5" />
      </div>

      {/* Body */}
      <div className="p-3.5 md:p-5 flex flex-col flex-1 relative">
        <span className="eyebrow leading-tight mb-2">{product.origin || product.brand}</span>

        <Link to={productPath(product)} className="font-display font-bold text-[18px] md:text-[22px] leading-[1.15] tracking-[-0.005em] text-brand-forest hover:text-brand-leaf transition-colors">
          {product.name}
        </Link>

        {certTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mt-3 text-brand-forest/75">
            {certTags.map((t) => (
              <CertStamp key={t.slug} slug={t.slug} label={t.label} size={22} />
            ))}
          </div>
        )}

        {/* Price + quick-add */}
        <div className="mt-auto pt-4 border-t border-brand-line flex items-end justify-between gap-2 md:gap-3">
          <div className="leading-none min-w-0">
            <span className="font-sans font-bold text-lg md:text-xl text-brand-forest tabular-nums">{formatMoney(minPricePaise)}</span>
            {unitLabel && <span className="block truncate text-xs text-brand-muted">/ {unitLabel}</span>}
            {hasOptions && <div className="text-xs text-brand-muted mt-1">From</div>}
          </div>
          {isOutOfStock ? (
            <NotifyMe productKey={product.id} productName={product.name} comingSoon={comingSoon} className="!px-3 md:!px-4 !py-2 text-[13px] whitespace-nowrap" />
          ) : (
            <button
              ref={addBtnRef}
              onClick={onAddClick}
              className="btn-primary !px-3 md:!px-4 !py-2 text-[13px] whitespace-nowrap"
            >
              {added
                ? <><Check size={14} strokeWidth={3} /> Added</>
                : <><Plus size={14} strokeWidth={2.5} /> {hasOptions ? 'Add' : <>Add<span className="hidden sm:inline"> to bag</span></>}</>}
            </button>
          )}
        </div>

        {/* Quick-add size popover — adds without a PDP detour */}
        {pickerOpen && hasOptions && (
          <div ref={pickerRef} className="absolute left-4 right-4 bottom-16 z-20 bg-white border border-brand-line rounded-xl shadow-[0_8px_24px_rgba(0,0,0,0.18)] p-2">
            <div className="font-display font-bold text-[11px] uppercase tracking-wide text-brand-muted px-2 py-1.5">Pick a size</div>
            {inStockSizes.map((s) => (
              <button key={s.id} onClick={(e) => add(s, e)} className="w-full flex justify-between items-center px-2 py-2 rounded hover:bg-brand-surface text-left">
                <span className="text-sm text-brand-forest">{s.label}</span>
                <span className="text-sm font-semibold text-brand-forest tabular-nums">{formatMoney(s.priceInPaise)}</span>
              </button>
            ))}
            <Link to={productPath(product)} className="block text-center text-[12px] text-brand-leaf py-1.5 mt-1 border-t border-brand-line">View full details →</Link>
          </div>
        )}
      </div>
    </motion.article>
  );
};
