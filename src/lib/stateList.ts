import { GST_STATES, gstStateCode } from './gst-states';

/** The states and union territories an address can have, A to Z. The server finds the GST code of each. */
export const STATE_NAMES: string[] = Object.values(GST_STATES).map((s) => s.name).sort();

/** The list's own name for a looked-up or saved state ("TS", "Orissa", "Jammu & Kashmir"), or '' when it is none of them. */
export function listedState(state: string | null | undefined): string {
  const code = gstStateCode(state?.replace(/&/g, 'and'));
  return code ? GST_STATES[code].name : '';
}
