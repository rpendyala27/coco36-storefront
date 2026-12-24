import { isSupabaseConfigured, supabase } from './supabase';
import type { LiveVariantReader } from './cartReconcile';

/** Packs the shop still sells, by the anon read (P31 policy hides archived products' packs). Null on any failure. */
export const readLiveVariants: LiveVariantReader = async (ids) => {
  if (!isSupabaseConfigured || ids.length === 0) return null;
  try {
    const { data, error } = await supabase.from('product_variants').select('id, selling_price_paise').in('id', ids).is('deleted_at', null);
    if (error || !data) return null;
    return new Map(data.map((r: { id: string; selling_price_paise: number }) => [r.id, r.selling_price_paise]));
  } catch {
    return null;
  }
};
