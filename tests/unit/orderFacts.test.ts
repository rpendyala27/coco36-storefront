import { describe, expect, it } from 'vitest';
import { customerOrderHeadline, customerStatusLabel } from '../../src/lib/orderHeadline';
import { cancelReasonPlain } from '../../src/lib/refundCopy';
import { isOwnReference, liveShipment } from '../../src/lib/shipments';
import { trackView } from '../../src/lib/trackStatus';

/** SA-09 · the words on an order follow its rows. All orders here are made up. */

const PREPARING = 'We’re preparing your order.';
const UNPAID = 'Payment not completed yet.';

describe('headline and list badge', () => {
  it.each([
    ['placed', 'prepaid', 'courier', UNPAID, 'Awaiting payment'],
    ['placed', 'prepaid', 'pickup', UNPAID, 'Awaiting payment'],
    ['placed', 'prepaid', 'hand', UNPAID, 'Awaiting payment'],
    ['placed', 'cod', 'courier', PREPARING, null],
    ['placed', 'cod', 'pickup', PREPARING, null],
    ['placed', 'cod', 'hand', PREPARING, null],
    ['placed', 'credit', 'courier', PREPARING, null],
    ['placed', 'credit', 'pickup', PREPARING, null],
    ['placed', 'credit', 'hand', PREPARING, null],
    ['shipped', 'prepaid', 'courier', 'On its way.', null],
    ['shipped', 'prepaid', 'pickup', 'Collected.', null],
    ['shipped', 'prepaid', 'hand', 'On its way.', null],
    ['shipped', 'cod', 'courier', 'On its way.', null],
    ['shipped', 'cod', 'pickup', 'Collected.', null],
    ['shipped', 'cod', 'hand', 'On its way.', null],
    ['shipped', 'credit', 'courier', 'On its way.', null],
    ['shipped', 'credit', 'pickup', 'Collected.', null],
    ['shipped', 'credit', 'hand', 'On its way.', null],
    // A web order has no ship method.
    ['placed', 'prepaid', null, UNPAID, 'Awaiting payment'],
    ['shipped', 'prepaid', null, 'On its way.', null],
  ])('%s, %s, %s: "%s", badge %s', (status, method, ship, headline, badge) => {
    expect(customerOrderHeadline(status, method, ship)).toBe(headline);
    expect(customerStatusLabel(status, method)).toBe(badge);
  });
});

describe('our own references', () => {
  it.each(['PICK-SO-M-1', 'HAND-SO-M-1', 'TEST-1', 'pick-so-m-1', 'Hand-SO-M-1', 'test-1'])('%s is not an AWB', (ref) => {
    expect(isOwnReference(ref)).toBe(true);
  });
  it.each(['AWB123', '1234567890', 'PICKUP1', 'X-PICK-1', '', null, undefined])('%s is not one of ours', (ref) => {
    expect(isOwnReference(ref)).toBe(false);
  });
});

describe('the live shipment', () => {
  const old = { awb: 'OLD', status: 'cancelled' };
  const live = { awb: 'LIVE', status: 'in_transit' };
  it('is the row that is not cancelled, in any order and any shape', () => {
    expect(liveShipment([old, live])).toBe(live);
    expect(liveShipment([live, old])).toBe(live);
    expect(liveShipment(live)).toBe(live);
  });
  it('is none when every row is cancelled or there is no row', () => {
    for (const rows of [[old, old], [old], old, [], null, undefined]) expect(liveShipment(rows)).toBeNull();
  });
});

describe('/track, a delivery that failed or came back', () => {
  const NDR = 'The courier could not deliver your parcel yet.';
  const PROBLEM = 'There is a problem with this shipment. Contact us and we will look into it.';
  const LOST = 'The courier has reported this parcel lost. Contact us and we will sort it out.';
  const COMING_BACK = 'This parcel is on its way back to us.';
  const CAME_BACK = 'This parcel came back to us.';
  const RTO_OPEN = ['rto_initiated', 'rto_acknowledged', 'rto_in_transit', 'rto_ofd', 'rto_ndr', 'rto_lock'];
  /** Steps: 0 pickup, 1 in transit, 2 out for delivery, 3 delivered. */
  const see = (shipmentStatus: string, orderStatus: string, manual = false) => {
    const { problem, activeIndex, cancelled, returned } = trackView({ shipmentStatus, orderStatus, manual });
    return { problem, activeIndex, cancelled, returned };
  };

  it.each([
    ['ndr', NDR, 2],
    ['exception', PROBLEM, 0],
    ['courier_cancelled', PROBLEM, 0],
    ['lost', LOST, 1],
    ...RTO_OPEN.map((s) => [s, COMING_BACK, 1] as const),
    ['rto_delivered', CAME_BACK, 1],
    ['returned', CAME_BACK, 1],
  ] as const)('%s on a shipped order: "%s", furthest step %i', (status, line, step) => {
    expect(see(status, 'shipped')).toEqual({ problem: line, activeIndex: step, cancelled: false, returned: false });
  });

  it('a problem keeps the step the order itself reached', () => {
    expect(see('exception', 'shipped', true).activeIndex).toBe(1);
    expect(see('courier_cancelled', 'packed').activeIndex).toBe(-1);
  });

  it.each(['ndr', 'exception', 'courier_cancelled', 'lost', ...RTO_OPEN, 'rto_delivered', 'returned'])('a delivered order wins over %s', (status) => {
    expect(see(status, 'delivered')).toEqual({ problem: null, activeIndex: 3, cancelled: false, returned: false });
  });

  it.each([
    ...RTO_OPEN.map((s) => [s, COMING_BACK] as const),
    ['rto_delivered', CAME_BACK],
    ['returned', CAME_BACK],
  ] as const)('a returned order with %s never reached Delivered', (status, line) => {
    expect(see(status, 'returned')).toEqual({ problem: line, activeIndex: 1, cancelled: false, returned: false });
  });

  it.each(['in_transit', 'delivered'])('a returned order with %s reads as before', (status) => {
    expect(see(status, 'returned')).toEqual({ problem: null, activeIndex: 3, cancelled: false, returned: true });
  });

  it('a cancelled order still says cancelled', () => {
    expect(see('ndr', 'cancelled')).toEqual({ problem: null, activeIndex: -1, cancelled: true, returned: false });
  });
});

describe('cancel reason with no code', () => {
  it('an unknown label blames nobody', () => {
    expect(cancelReasonPlain({ cancelReason: 'Changed their mind' })).toBeNull();
    expect(cancelReasonPlain({ cancelReason: 'Something new', reasonCode: 'not a code' })).toBeNull();
  });
  it('known codes, known labels and the payment time-out stay', () => {
    expect(cancelReasonPlain({ cancelReason: 'Something new', reasonCode: 'ADM_OUT_OF_STOCK' })).toBe('Cancelled by us');
    expect(cancelReasonPlain({ cancelReason: 'Something new', reasonCode: 'CUST_CHANGED_MIND' })).toBe('Cancelled at your request');
    expect(cancelReasonPlain({ cancelReason: 'Changed my mind: found it' })).toBe('Cancelled at your request');
    expect(cancelReasonPlain({ cancelReason: 'Payment not completed in time; stock released' })).toBe('Payment not completed in time');
  });
});
