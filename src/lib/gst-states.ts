/**
 * GST state codes from an address's state as typed ("Andhra Pradesh",
 * "ANDHRA PRADESH", "AndhraPradesh", "AP", "37" → "37").
 *
 * MIRROR of public.gst_state_code() in
 * supabase/migrations/20261103052358_phase1_tax_data_and_product_guards.sql.
 * tests/db/gst-state-code.test.ts checks every alias here against the SQL.
 *
 * ⚠️ MIRROR: coco36-next/lib/tax/states.ts (canonical; the SQL and its test are
 * there) and coco36-storefront/src/lib/gst-states.ts are byte-identical. Edit
 * both together.
 */

export const GST_STATES: Record<string, { name: string; aliases: string[] }> = {
  '01': { name: 'Jammu and Kashmir', aliases: ['jammuandkashmir', 'jammukashmir', 'jk'] },
  '02': { name: 'Himachal Pradesh', aliases: ['himachalpradesh', 'hp'] },
  '03': { name: 'Punjab', aliases: ['punjab', 'pb'] },
  '04': { name: 'Chandigarh', aliases: ['chandigarh', 'ch'] },
  '05': { name: 'Uttarakhand', aliases: ['uttarakhand', 'uttaranchal', 'uk'] },
  '06': { name: 'Haryana', aliases: ['haryana', 'hr'] },
  '07': { name: 'Delhi', aliases: ['delhi', 'newdelhi', 'nctofdelhi', 'dl'] },
  '08': { name: 'Rajasthan', aliases: ['rajasthan', 'rj'] },
  '09': { name: 'Uttar Pradesh', aliases: ['uttarpradesh', 'up'] },
  '10': { name: 'Bihar', aliases: ['bihar', 'br'] },
  '11': { name: 'Sikkim', aliases: ['sikkim', 'sk'] },
  '12': { name: 'Arunachal Pradesh', aliases: ['arunachalpradesh', 'ar'] },
  '13': { name: 'Nagaland', aliases: ['nagaland', 'nl'] },
  '14': { name: 'Manipur', aliases: ['manipur', 'mn'] },
  '15': { name: 'Mizoram', aliases: ['mizoram', 'mz'] },
  '16': { name: 'Tripura', aliases: ['tripura', 'tr'] },
  '17': { name: 'Meghalaya', aliases: ['meghalaya', 'ml'] },
  '18': { name: 'Assam', aliases: ['assam', 'as'] },
  '19': { name: 'West Bengal', aliases: ['westbengal', 'wb'] },
  '20': { name: 'Jharkhand', aliases: ['jharkhand', 'jh'] },
  '21': { name: 'Odisha', aliases: ['odisha', 'orissa', 'od', 'or'] },
  '22': { name: 'Chhattisgarh', aliases: ['chhattisgarh', 'chattisgarh', 'cg', 'ct'] },
  '23': { name: 'Madhya Pradesh', aliases: ['madhyapradesh', 'mp'] },
  '24': { name: 'Gujarat', aliases: ['gujarat', 'gj'] },
  '26': { name: 'Dadra and Nagar Haveli and Daman and Diu', aliases: ['dadraandnagarhavelianddamananddiu', 'dadraandnagarhaveli', 'dadranagarhaveli', 'damananddiu', 'dnhdd', 'dn', 'dd'] },
  '27': { name: 'Maharashtra', aliases: ['maharashtra', 'mh'] },
  '29': { name: 'Karnataka', aliases: ['karnataka', 'ka'] },
  '30': { name: 'Goa', aliases: ['goa', 'ga'] },
  '31': { name: 'Lakshadweep', aliases: ['lakshadweep', 'ld'] },
  '32': { name: 'Kerala', aliases: ['kerala', 'kl'] },
  '33': { name: 'Tamil Nadu', aliases: ['tamilnadu', 'tn'] },
  '34': { name: 'Puducherry', aliases: ['puducherry', 'pondicherry', 'py'] },
  '35': { name: 'Andaman and Nicobar Islands', aliases: ['andamanandnicobarislands', 'andamanandnicobar', 'an'] },
  '36': { name: 'Telangana', aliases: ['telangana', 'ts', 'tg'] },
  '37': { name: 'Andhra Pradesh', aliases: ['andhrapradesh', 'ap'] },
  '38': { name: 'Ladakh', aliases: ['ladakh', 'la'] },
};

const LOOKUP = new Map<string, string>();
for (const [code, { aliases }] of Object.entries(GST_STATES)) {
  LOOKUP.set(code, code);
  for (const a of aliases) LOOKUP.set(a, code);
}

/** GST state code, or null when the text isn't a recognisable Indian state. */
export function gstStateCode(state: string | null | undefined): string | null {
  const key = (state ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return LOOKUP.get(key) ?? null;
}

/**
 * The state named on the Place of Supply line. Usually the ship-to state; a
 * pickup order (P47b) is taxed at the seller state, so when the document's
 * code differs from the ship-to state's, the code's own state is named.
 */
export function placeOfSupplyName(shipState: string, code: string | null | undefined): string {
  if (!code || gstStateCode(shipState) === code) return shipState;
  return GST_STATES[code]?.name ?? shipState;
}

/** State code from a GSTIN (its first two digits), or null if malformed. */
export function stateCodeFromGstin(gstin: string | null | undefined): string | null {
  return gstin && /^[0-9]{2}[A-Z0-9]{13}$/.test(gstin) ? gstin.slice(0, 2) : null;
}
