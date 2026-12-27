import { useEffect, useState } from 'react';
import type * as React from 'react';
import { useParams, Link } from 'react-router-dom';
import { Package, Truck, CheckCircle2, ArrowRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { LoadFailed } from '../components/LoadFailed';
import { SupportContactLink } from '../components/SupportContact';
import { useResetOnChange } from '../hooks/useResetOnChange';
import { trackView } from '../lib/trackStatus';
import { isOwnReference } from '../lib/shipments';
import {
  TRACK_CANCELLED, TRACK_MANUAL_NOTE, TRACK_NOT_FOUND, TRACK_RETURNED, TRACK_SIGN_IN,
} from '../content/accountCopy';

interface Shipment {
  awb:        string;
  courier:    string;
  status:     string;
  order_id:   string;
  shiprocket_shipment_id: number | null;
  order:      { status: string } | { status: string }[] | null;
}

/**
 * /track/[awb] — branded tracking shell.
 *
 * Looks up shipment by AWB and renders a clean status timeline.
 * For real-time courier events we link out to the Shiprocket tracking
 * deep-link (until we wire the Shiprocket tracking webhook → tracking_events).
 *
 * RLS (customers_read_own_shipments) returns the row only to the signed-in
 * customer who placed the order. A manual AWB (no Shiprocket shipment id)
 * follows the order status (F55) and has no Shiprocket link. Our own pickup and
 * hand-delivery references are not AWBs: they are answered without a read.
 */
export const Track = () => {
  const { awb } = useParams<{ awb: string }>();
  const { user, loading: authLoading } = useAuth();
  const uid = user?.id;
  const [shipment, setShipment] = useState<Shipment | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useResetOnChange(`${uid} ${awb}`, () => {
    setShipment(null);
    setFailed(false);
    setLoading(true);
  });

  useEffect(() => {
    if (authLoading) return;
    if (!awb) return;
    if (isOwnReference(awb)) {
      setLoading(false);
      return;
    }
    let live = true;
    (async () => {
      const { data, error } = await supabase
        .from('shipments')
        .select('awb, courier, status, order_id, shiprocket_shipment_id, order:orders ( status )')
        .eq('awb', awb)
        .maybeSingle();
      if (!live) return;
      // After a failed read, a shipment already on screen stays.
      if (!error) setShipment(data as Shipment | null);
      setFailed(Boolean(error));
      setLoading(false);
    })().catch(() => {
      if (!live) return;
      setFailed(true);
      setLoading(false);
    });
    return () => { live = false; };
  }, [authLoading, awb, uid, attempt]);

  const STATES: Array<{ id: string; label: string; icon: React.ReactNode }> = [
    { id: 'pickup_scheduled', label: 'Pickup Scheduled',  icon: <Package size={18} strokeWidth={1.5} /> },
    { id: 'in_transit',       label: 'In Transit',        icon: <Truck size={18} strokeWidth={1.5} /> },
    { id: 'out_for_delivery', label: 'Out for Delivery',  icon: <Truck size={18} strokeWidth={1.5} /> },
    { id: 'delivered',        label: 'Delivered',         icon: <CheckCircle2 size={18} strokeWidth={1.5} /> },
  ];

  const orderRow = Array.isArray(shipment?.order) ? shipment?.order[0] ?? null : shipment?.order ?? null;
  const manual = !!shipment && shipment.shiprocket_shipment_id == null;
  const view = trackView({ shipmentStatus: shipment?.status, orderStatus: orderRow?.status, manual });
  const activeIndex = view.activeIndex;
  const statusLine = view.cancelled ? TRACK_CANCELLED : view.problem ?? (view.returned ? TRACK_RETURNED : null);

  return (
    <div className="bg-brand-paper min-h-screen pt-20 md:pt-24">
      <div className="max-w-3xl mx-auto px-6 md:px-10 lg:px-16 py-12 space-y-10">

        <header className="border-b border-brand-ink/10 pb-6">
          <p className="text-[10px] uppercase tracking-[0.3em] text-brand-leaf font-bold mb-2">Shipment Tracking</p>
          <h1 className="text-4xl break-words">AWB {awb}</h1>
        </header>

        {(authLoading || (loading && !shipment)) && <p className="text-sm text-brand-muted">Looking up your shipment…</p>}

        {/* Signed out, the answer is to sign in whatever the read said. */}
        {!authLoading && !loading && !shipment && user && failed && (
          <LoadFailed onRetry={() => { setLoading(true); setAttempt((n) => n + 1); }} />
        )}

        {!authLoading && !loading && !shipment && !(user && failed) && (
          <div className="bg-white border border-brand-ink/10 p-8 text-center">
            <p className="text-sm text-brand-muted mb-4">{user ? TRACK_NOT_FOUND : TRACK_SIGN_IN}</p>
            {user ? (
              <Link to="/" className="text-[10px] uppercase tracking-widest font-bold text-brand-leaf hover:underline">
                Back to home →
              </Link>
            ) : (
              <Link
                to={`/auth?redirect=${encodeURIComponent(`/track/${awb ?? ''}`)}`}
                className="text-[10px] uppercase tracking-widest font-bold text-brand-leaf hover:underline"
              >
                Sign in →
              </Link>
            )}
          </div>
        )}

        {!authLoading && shipment && (
          <>
            {/* Carrier card */}
            <div className="bg-white border border-brand-ink/10 p-6 flex items-center justify-between">
              <div>
                <p className="text-[10px] uppercase tracking-widest text-brand-muted font-bold mb-1">Courier</p>
                <p className="font-bold text-brand-ink">{shipment.courier || '—'}</p>
              </div>
              {manual ? (
                <p className="text-xs text-brand-muted text-right max-w-[14rem]">{TRACK_MANUAL_NOTE}</p>
              ) : (
                <a
                  href={`https://shiprocket.co/tracking/${shipment.awb}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-[10px] uppercase tracking-widest font-bold text-brand-leaf hover:underline"
                >
                  Live updates <ArrowRight size={12} />
                </a>
              )}
            </div>

            {statusLine && (
              <p className="bg-white border border-brand-ink/10 p-4 text-sm text-brand-ink" role="status">
                {statusLine}
              </p>
            )}

            {/* Timeline */}
            {!view.cancelled && <div className="bg-white border border-brand-ink/10 p-6">
              <ol className="space-y-6">
                {STATES.map((s, i) => {
                  const reached = activeIndex >= i;
                  const current = activeIndex === i && !view.problem;
                  return (
                    <li key={s.id} className="flex items-start gap-4">
                      <div
                        className={`size-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                          reached ? 'bg-brand-leaf text-white' : 'bg-brand-surface text-brand-muted'
                        }`}
                      >
                        {s.icon}
                      </div>
                      <div className="flex-1 pt-1">
                        <p className={`text-sm font-bold ${reached ? 'text-brand-ink' : 'text-brand-muted'}`}>
                          {s.label}
                        </p>
                        {current && (
                          <p className="text-xs text-brand-leaf uppercase tracking-widest font-bold mt-1">
                            Current Status
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>}

            <p className="text-xs text-brand-muted text-center">
              Need help?{' '}
              <SupportContactLink className="text-brand-leaf hover:underline font-bold" />
            </p>
          </>
        )}
      </div>
    </div>
  );
};
