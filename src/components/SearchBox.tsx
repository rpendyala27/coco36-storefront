import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import type { SearchProduct } from '../services/productService';
import { imageUrl } from '../lib/img';
import { productPath } from '../lib/productPath';
import { matchesSearch } from '../lib/catalogSearch';
import { RequestProduct } from './RequestProduct';
import { ShopNotOpen } from './ShopNotOpen';
import { LoadFailed } from './LoadFailed';

/**
 * Shared catalogue search with typeahead.
 *
 * - Suggestions appear as you type (every word appears in the name, brand,
 *   origin or category, see lib/catalogSearch.ts).
 * - Click a suggestion → product page. Enter / "see all" → catalogue filtered
 *   by `?q=`, then anchor-scrolls to the grid (no manual scrolling).
 * - Zero matches → inline "Request this product" (RequestProduct → /api/enquiry),
 *   or "The shop opens soon" when the catalogue has no product at all (SF-01).
 *   Neither shows before the catalogue is in, or when it could not be read (SA-04).
 *
 * Used in two places: the global header overlay (`variant="overlay"`, navigates)
 * and the Shop hero (`variant="hero"`, the parent runs the filter + scroll via
 * `onSubmitQuery`).
 */

const SCROLL_FLAG = 'coco36.scrollCatalog';

interface Props {
  products:       SearchProduct[];
  /** The catalogue has loaded and has no product. Not just "still loading". */
  shopEmpty:      boolean;
  /** The catalogue is still on its way. */
  loading?:       boolean;
  /** The catalogue could not be read. */
  failed?:        boolean;
  onRetry?:       () => void;
  variant?:       'hero' | 'overlay';
  /** The search in the address. */
  initialValue?:  string;
  autoFocus?:     boolean;
  /** hero: parent applies the query (set ?q + scroll). If omitted we navigate. */
  onSubmitQuery?: (q: string) => void;
  /** overlay: called after we navigate away (a result, or the link in the no-match form), so the parent can close. */
  onNavigated?:   () => void;
}

/** What the dropdown shows when the query matches nothing. */
export function SearchNoMatch({ query, shopEmpty, loading, failed, onRetry, onNavigated }: {
  query: string; shopEmpty: boolean; loading?: boolean; failed?: boolean; onRetry?: () => void; onNavigated?: () => void;
}) {
  if (loading) return <p className="px-4 py-4 text-[13px] text-brand-muted" role="status">Loading…</p>;
  if (failed) return <LoadFailed onRetry={() => onRetry?.()} />;
  return shopEmpty ? <ShopNotOpen compact /> : <RequestProduct query={query} compact onNavigated={onNavigated} />;
}

export function SearchBox({
  products, shopEmpty, loading, failed, onRetry, variant = 'hero', initialValue = '', autoFocus, onSubmitQuery, onNavigated,
}: Props) {
  const navigate = useNavigate();
  const [q, setQ]       = useState(initialValue);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => {
    if (!q.trim()) return [];
    return products.filter((p) => matchesSearch(p, q)).slice(0, 6);
  }, [q, products]);

  // Follow the search in the address, but never over what someone is typing.
  const typing = useRef(false);
  useEffect(() => {
    if (typing.current && document.activeElement === inputRef.current) return;
    typing.current = false;
    setQ(initialValue);
  }, [initialValue]);

  const showDropdown = open && q.trim().length > 0;

  // Close the dropdown on an outside click.
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const goToResults = (raw: string) => {
    const query = raw.trim();
    typing.current = false;
    setOpen(false);
    if (onSubmitQuery) {
      onSubmitQuery(query);                       // hero: same page, parent scrolls
      return;
    }
    // overlay / cross-page: flag the destination to scroll to the grid on arrival
    try { if (query) sessionStorage.setItem(SCROLL_FLAG, '1'); } catch { /* private mode */ }
    navigate(query ? `/shop?q=${encodeURIComponent(query)}` : '/shop');
    onNavigated?.();
  };

  const pickProduct = (p: SearchProduct) => {
    setOpen(false);
    navigate(productPath(p));
    onNavigated?.();
  };

  // The Retry button goes away when it is pressed: put the cursor back in the box.
  const retry = () => { inputRef.current?.focus(); onRetry?.(); };

  return (
    <div ref={wrapRef} className="relative w-full">
      {/* hero: the .co-glow wrapper draws the rotating teal→green ring around
          the pill; overlay: display:contents so layout is unchanged */}
      <div className={variant === 'hero' ? 'co-glow' : 'contents'}>
      <form
        onSubmit={(e) => { e.preventDefault(); goToResults(q); }}
        className={`flex items-center gap-2 bg-white rounded-full pl-5 pr-2 py-2 shadow-[0_2px_10px_rgba(0,0,0,0.06)] transition-colors ${
          variant === 'hero'
            ? ''                                                          // ring lives on the wrapper
            : 'border border-brand-line focus-within:border-brand-leaf'
        }`}
      >
        <Search size={18} className="text-brand-leaf shrink-0" />
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => { typing.current = true; setQ(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          autoFocus={autoFocus}
          placeholder="Search ingredients"
          aria-label="Search the catalogue"
          className="flex-1 bg-transparent text-base placeholder:text-brand-muted/70 focus:outline-none text-brand-forest min-w-0"
        />
        {q && (
          <button type="button" onClick={() => { setQ(''); setOpen(false); }} className="text-brand-muted hover:text-brand-forest p-1.5 shrink-0" aria-label="Clear search">
            <X size={16} />
          </button>
        )}
      </form>
      </div>

      {showDropdown && (
        <div className="absolute left-0 right-0 top-full mt-2 bg-white border border-brand-line rounded-2xl shadow-[0_12px_32px_rgba(0,0,0,0.16)] z-50 overflow-hidden">
          {matches.length > 0 ? (
            <ul className="py-1 max-h-[60vh] overflow-y-auto">
              {matches.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pickProduct(p)}
                    className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-brand-surface text-left transition-colors"
                  >
                    <img src={imageUrl(p.image, 80)} alt="" loading="lazy" className="size-9 rounded object-cover bg-brand-surface shrink-0" onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm text-brand-forest truncate">{p.name}</span>
                      <span className="block text-xs text-brand-muted truncate">{p.origin || p.brand}</span>
                    </span>
                  </button>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => goToResults(q)}
                  className="w-full text-left px-4 py-2.5 text-[12px] font-medium text-brand-leaf border-t border-brand-line hover:bg-brand-surface transition-colors"
                >
                  See all results for “{q.trim()}” →
                </button>
              </li>
            </ul>
          ) : (
            <SearchNoMatch query={q.trim()} shopEmpty={shopEmpty} loading={loading} failed={failed} onRetry={retry} onNavigated={onNavigated} />
          )}
        </div>
      )}
    </div>
  );
}
