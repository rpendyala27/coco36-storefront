/**
 * /track timeline (F55). A manual AWB (no Shiprocket shipment id) has no
 * courier feed: its shipment row stays at in_transit while the admin moves
 * the order to Delivered. The timeline is the further of the shipment status
 * and the order status, so /track matches the admin. Courier scans (live
 * courier on) still move the shipment status, and the further step wins.
 * Courier-scan events are P30 (post-launch).
 *
 * SA-09: a delivery that failed or came back has its own line, and stops at the
 * step it really reached.
 */

import { TRACK_CAME_BACK, TRACK_COMING_BACK, TRACK_LOST, TRACK_NDR, TRACK_PROBLEM } from '../content/accountCopy';

export const TRACK_STEPS = ['pickup_scheduled', 'in_transit', 'out_for_delivery', 'delivered'] as const;
export type TrackStep = (typeof TRACK_STEPS)[number];

export interface TrackInput {
  shipmentStatus: string | null | undefined;
  orderStatus: string | null | undefined;
  /** True when the shipment has no Shiprocket shipment id. */
  manual: boolean;
}

export interface TrackView {
  /** Index into TRACK_STEPS of the furthest step reached, or -1. */
  activeIndex: number;
  cancelled: boolean;
  returned: boolean;
  /** The line for a delivery that failed or came back. Null when there is none. */
  problem: string | null;
}

function orderStepIndex(orderStatus: string | null | undefined, manual: boolean): number {
  switch (orderStatus) {
    case 'delivered':
    case 'returned':
      return TRACK_STEPS.indexOf('delivered');
    case 'shipped':
      // A manual AWB is handed to the courier when it is entered.
      return TRACK_STEPS.indexOf(manual ? 'in_transit' : 'pickup_scheduled');
    default:
      return -1;
  }
}

/** What went wrong, and the furthest step reached (null: the order's own step). */
function failedDelivery(shipmentStatus: string, orderStatus: string | null | undefined): { line: string; step: TrackStep | null } | null {
  if (orderStatus === 'delivered') return null;
  if (shipmentStatus === 'rto_delivered' || shipmentStatus === 'returned') return { line: TRACK_CAME_BACK, step: 'in_transit' };
  if (shipmentStatus.startsWith('rto_')) return { line: TRACK_COMING_BACK, step: 'in_transit' };
  // A returned order keeps its own line unless the parcel came back undelivered.
  if (orderStatus === 'returned') return null;
  switch (shipmentStatus) {
    case 'ndr': return { line: TRACK_NDR, step: 'out_for_delivery' };
    case 'lost': return { line: TRACK_LOST, step: 'in_transit' };
    case 'exception':
    case 'courier_cancelled': return { line: TRACK_PROBLEM, step: null };
    default: return null;
  }
}

export function trackView(input: TrackInput): TrackView {
  const cancelled = input.shipmentStatus === 'cancelled' || input.orderStatus === 'cancelled';
  if (cancelled) return { activeIndex: -1, cancelled: true, returned: false, problem: null };
  const orderIndex = orderStepIndex(input.orderStatus, input.manual);
  const failure = failedDelivery(input.shipmentStatus ?? '', input.orderStatus);
  if (failure) {
    const activeIndex = failure.step ? TRACK_STEPS.indexOf(failure.step) : orderIndex;
    return { activeIndex, cancelled: false, returned: false, problem: failure.line };
  }
  const shipIndex = TRACK_STEPS.indexOf(input.shipmentStatus as TrackStep);
  const activeIndex = Math.max(shipIndex, orderIndex);
  return { activeIndex, cancelled: false, returned: input.orderStatus === 'returned', problem: null };
}
