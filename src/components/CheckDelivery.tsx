import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { MapPin, Check, X, Loader2 } from 'lucide-react';
import { formatMoney } from '../lib/currency';
import {
  checkDelivery, etaText, forgetPincode, joinWaitlist, pinProblem, rememberPincode, savedPincode, showsWaitlist,
  type DeliveryCheck,
} from '../lib/delivery';

/**
 * "Check delivery" box (product page and cart). Remembers the PIN, shows the
 * ETA and fee, or "Not available here yet" with a "Notify me" email capture.
 * Checkout enforces delivery on the real address; this box only informs.
 */
export function CheckDelivery({ variantIds = [], compact = false }: { variantIds?: string[]; compact?: boolean }) {
  const [pin, setPin] = useState('');
  /** With the PIN it is about: shown only while that PIN is in the box. */
  const [answer, setAnswer] = useState<{ pin: string; result?: DeliveryCheck; error?: string } | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  /** Only the newest question may answer. */
  const newest = useRef(0);
  const idsKey = variantIds.join(',');

  const run = async (p: string) => {
    const question = ++newest.current;
    const problem = pinProblem(p);
    if (problem) { setAnswer({ pin: p, error: problem }); setChecking(null); return; }
    setChecking(p);
    try {
      const r = await checkDelivery(p, { variantIds });
      if (question !== newest.current) return;
      setAnswer({ pin: p, result: r });
      // Only a PIN we deliver to is remembered and pre-filled next time (F45).
      if (r.deliverable) rememberPincode(p);
      // Not after a courier error or a restricted item: that says nothing about the PIN.
      else if (showsWaitlist(r)) forgetPincode();
    } catch (e) {
      if (question === newest.current) setAnswer({ pin: p, error: (e as Error).message });
    } finally {
      if (question === newest.current) setChecking(null);
    }
  };
  const busy = checking !== null && checking === pin;
  const shown = answer?.pin === pin ? answer : null;

  // A remembered PIN is checked straight away (and again when the items change).
  useEffect(() => {
    const p = savedPincode();
    if (p) { setPin(p); void run(p); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);

  const onSubmit = (e: React.FormEvent) => { e.preventDefault(); if (!busy) void run(pin.trim()); };

  return (
    <div className={compact ? 'text-sm' : 'border border-brand-line/60 rounded-xl p-4 text-sm'} data-testid="check-delivery">
      <form onSubmit={onSubmit} className="flex items-center gap-2">
        <MapPin size={16} className="text-brand-leaf shrink-0" aria-hidden />
        <label htmlFor={`pin-${compact ? 'c' : 'p'}`} className="sr-only">Delivery PIN code</label>
        <input
          id={`pin-${compact ? 'c' : 'p'}`}
          inputMode="numeric" placeholder="Delivery PIN code" value={pin}
          // Six digits, kept here and not with maxLength: the browser would cut
          // a pasted "560 001" to "560 00" before this runs.
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
          className="flex-1 min-w-0 min-h-11 text-base placeholder:text-brand-muted bg-transparent border-b border-brand-line/70 py-1 focus:outline-none focus:border-brand-forest"
        />
        {/* Not `disabled` while busy: that would drop the focus. */}
        <button type="submit" aria-disabled={busy} className="min-h-11 px-3 inline-flex items-center justify-center text-xs font-bold uppercase tracking-widest text-brand-forest aria-disabled:opacity-40">
          {busy ? <Loader2 size={14} className="animate-spin" /> : 'Check'}
        </button>
      </form>
      {shown?.error && <p role="alert" className="mt-2 text-red-700">{shown.error}</p>}
      {shown?.result && <DeliveryAnswer pin={shown.pin} result={shown.result} tall />}
    </div>
  );
}

/**
 * `tall`: the waitlist form at 44px. Checkout shows this answer too, and keeps the small one.
 * `noFee`: leave the delivery fee out. Checkout sets it when its total already says shipping is free.
 */
export function DeliveryAnswer({ pin, result, tall = false, noFee = false }: { pin: string; result: DeliveryCheck; tall?: boolean; noFee?: boolean }) {
  if (result.deliverable) {
    const eta = etaText(result);
    const fee = result.shippingFeePaise;
    const free = result.freeThresholdPaise;
    return (
      <p className="mt-2 flex items-start gap-1.5 text-brand-forest" data-testid="delivery-ok">
        <Check size={15} className="mt-0.5 shrink-0" aria-hidden />
        <span>
          {eta ?? 'We deliver here'}
          {!noFee && fee != null && <> · {fee === 0 ? 'free delivery' : `${formatMoney(fee)} delivery`}{free != null && fee > 0 ? `, free over ${formatMoney(free)}` : ''}</>}
          {!result.codAllowed && <> · pay online only</>}
        </span>
      </p>
    );
  }
  return (
    <div className="mt-2" data-testid="delivery-no">
      <p className="flex items-start gap-1.5 text-brand-muted">
        <X size={15} className="mt-0.5 shrink-0" aria-hidden />
        <span>{result.message ?? `Not available at ${pin} yet.`}</span>
      </p>
      {showsWaitlist(result) && <NotifyMe key={pin} pin={pin} tall={tall} />}
    </div>
  );
}

const NotifyMe: React.FC<{ pin: string; tall: boolean }> = ({ pin, tall }) => {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | string>('idle');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('busy');
    try { await joinWaitlist(email.trim(), pin); setState('done'); } catch (err) { setState((err as Error).message); }
  };
  if (state === 'done') return <p className="mt-2 text-brand-forest">Thanks. We&apos;ll email you when we deliver to {pin}.</p>;
  return (
    <form onSubmit={submit} className={`mt-2 flex items-center gap-2${tall ? ' flex-wrap' : ''}`}>
      <label htmlFor="notify-email" className="sr-only">Email</label>
      <input id="notify-email" type="email" required placeholder="Email me when you deliver here" value={email}
        onChange={(e) => setEmail(e.target.value)}
        className={`${tall ? 'min-h-11 basis-60 text-base placeholder:text-brand-muted ' : ''}flex-1 min-w-0 bg-transparent border-b border-brand-line/70 py-1 focus:outline-none focus:border-brand-forest`} />
      <button type="submit" disabled={state === 'busy'} className={`${tall ? 'ml-auto min-h-11 px-3 inline-flex items-center justify-center ' : ''}text-xs font-bold uppercase tracking-widest text-brand-forest disabled:opacity-40`}>Notify me</button>
      {state !== 'idle' && state !== 'busy' && <span role="alert" className="text-red-700 text-xs">{state}</span>}
    </form>
  );
};
