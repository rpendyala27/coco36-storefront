import React, { useEffect, useRef, useState } from 'react';
import type { AddressInput } from '../lib/addresses';
import { pinProblem } from '../lib/delivery';
import { cleanGstin, gstinProblem } from '../lib/gstin';
import { listedState, STATE_NAMES } from '../lib/stateList';
import { fetchJson, READ_LIMIT_MS, withTimeLimit } from '../lib/timeLimit';
import { FormSelect } from './FormControls';
import { FormField } from './FormField';

export const PIN_LOOKUP_SLOW = 'Looking up that PIN…';
export const PIN_LOOKUP_FAILED = "We couldn't fill the city and state from that PIN. You can type them.";
const PIN_LOOKUP_SLOW_MS = 600;

/**
 * Shared add/edit form for a book address. Used by /account (manage book) and
 * by Checkout's "add a new address" inline panel. Purely presentational — the
 * caller owns persistence (addAddress / replaceAddress) and list refresh.
 */

export interface AddressFormInitial extends Partial<AddressInput> {
  id?: string;
}

interface Props {
  initial?:           AddressFormInitial;
  defaultName?:       string;
  submitLabel?:       string;
  busy?:              boolean;
  showDefaultToggle?: boolean;
  showNickname?:      boolean;
  onSubmit:           (input: AddressInput) => void;
  onCancel?:          () => void;
  /** Told on opening, and whenever it turns: does the form hold something the shopper typed or changed? */
  onChanged?:         (changed: boolean) => void;
}

interface Fields {
  label: string; name: string; pincode: string; line1: string; line2: string; city: string; state: string; gstin: string;
  is_default: boolean; placePin: string; cityFromPin: boolean; stateFromPin: boolean;
}

/** A city or state that came with the PIN was not typed. In a new address an empty box is nothing typed, also where the name was prefilled. */
function isChanged(now: Fields, opened: Fields, isNew: boolean): boolean {
  const typed = (k: 'label' | 'name' | 'pincode' | 'line1' | 'line2' | 'city' | 'state' | 'gstin') => {
    const v = now[k].trim();
    return v !== opened[k].trim() && !(isNew && !v);
  };
  return typed('label') || typed('name') || typed('pincode') || typed('line1') || typed('line2') || typed('gstin')
    || (!now.cityFromPin && typed('city')) || (!now.stateFromPin && typed('state'))
    || now.is_default !== opened.is_default;
}

/** Its own component, so a form without `onChanged` (Account) has no effect to run. */
function TellChanged({ changed, onChanged }: { changed: boolean; onChanged: (changed: boolean) => void }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- when the answer turns, not when the page draws again
  useEffect(() => { onChanged(changed); }, [changed]);
  return null;
}

export function AddressForm({
  initial, defaultName, submitLabel = 'Save address', busy,
  showDefaultToggle = true, showNickname = true, onSubmit, onCancel, onChanged,
}: Props) {
  const [pinHint, setPinHint] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [gstinError, setGstinError] = useState<string | null>(null);
  const pinReq = useRef(0);
  const [f, setF] = useState<Fields>({
    label:   initial?.label   ?? '',
    name:    initial?.name    ?? defaultName ?? '',
    pincode: initial?.pincode ?? '',
    line1:   initial?.line1   ?? '',
    line2:   initial?.line2   ?? '',
    city:    initial?.city    ?? '',
    state:   listedState(initial?.state),
    gstin:   initial?.gstin   ?? '',
    is_default: initial?.is_default ?? false,
    // The PIN the city and state belong to, and whether each came with it
    // (a lookup, or the saved address) or was typed since.
    placePin:     initial?.pincode ?? '',
    cityFromPin:  true,
    stateFromPin: true,
  });
  const opened = useRef(f);
  const set = (k: keyof typeof f, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));

  /** A new whole PIN takes away what came with the old one, before the lookup: a slow or failed answer must not leave it. */
  const changePin = (pin: string) => {
    setF((p) => (pin.length < 6 || pin === p.placePin ? { ...p, pincode: pin } : {
      ...p,
      pincode: pin,
      placePin: pin,
      city:  p.cityFromPin  ? '' : p.city,
      state: p.stateFromPin ? '' : p.state,
    }));
    lookupPincode(pin);
  };

  // Pincode → city/state (only fills empties, preserves edits).
  const lookupPincode = async (pin: string) => {
    if (!/^\d{6}$/.test(pin)) { pinReq.current += 1; setPinHint(null); return; }
    const req = ++pinReq.current;
    const slow = setTimeout(() => {
      if (pinReq.current === req) setPinHint(PIN_LOOKUP_SLOW);
    }, PIN_LOOKUP_SLOW_MS);
    try {
      const res = await withTimeLimit(READ_LIMIT_MS, (signal) => fetchJson(`https://api.postalpincode.in/pincode/${pin}`, { signal }));
      const po = res.ok ? res.body?.[0]?.PostOffice?.[0] : null;
      if (pinReq.current !== req) return;
      if (po) {
        const state = listedState(po.State);
        setF((p) => ({
          ...p,
          ...(p.city ? {} : { city: po.District, cityFromPin: true }),
          // The same state counts as this PIN's too: the browser may have filled it in.
          ...(p.state && p.state !== state ? {} : { state, stateFromPin: true }),
        }));
        setPinHint(null);
      } else {
        setPinHint(PIN_LOOKUP_FAILED);
      }
    } catch {
      if (pinReq.current === req) setPinHint(PIN_LOOKUP_FAILED);
    } finally {
      clearTimeout(slow);
    }
  };

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const pinErr = pinProblem(f.pincode.trim());
    const gstinErr = gstinProblem(f.gstin);
    setFormError(pinErr);
    setGstinError(gstinErr);
    if (gstinErr) {
      // The first wrong field in form order. This form's own: checkout can show two.
      e.currentTarget.querySelector<HTMLInputElement>(`input[name="${pinErr ? 'pincode' : 'gstin'}"]`)?.focus();
    }
    if (pinErr || gstinErr) return;
    onSubmit({
      label:   f.label.trim() || null,
      name:    f.name.trim(),
      line1:   f.line1.trim(),
      line2:   f.line2.trim() || null,
      city:    f.city.trim(),
      state:   f.state,
      pincode: f.pincode.trim(),
      gstin:   cleanGstin(f.gstin),
      is_default: f.is_default,
    });
  };

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4">
      {onChanged && <TellChanged changed={isChanged(f, opened.current, !initial)} onChanged={onChanged} />}
      {showNickname && (
        <FormField label="Nickname (optional)" name="label" value={f.label} onChange={(v) => set('label', v)} placeholder="Home, Office, Warehouse…" autoComplete="off" />
      )}
      <FormField label="Full Name" name="name" value={f.name} onChange={(v) => set('name', v)} required autoComplete="name" />
      <FormField
        label="Pincode"
        name="pincode"
        value={f.pincode}
        // Six digits only; a seventh is refused, as maxLength does. Not maxLength itself:
        // the browser cuts a pasted "560 001" to "560 00" before this runs.
        onChange={(v) => {
          const pin = v.replace(/\D/g, '');
          if (pin.length > 6) return;
          setFormError(null); changePin(pin);
        }}
        required
        autoComplete="postal-code"
        inputMode="numeric"
        placeholder="6-digit PIN — city & state auto-fill"
      />
      {pinHint && <p role="status" className="text-xs text-brand-muted -mt-2">{pinHint}</p>}
      {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
      <FormField label="Address Line 1" name="line1" value={f.line1} onChange={(v) => set('line1', v)} required autoComplete="address-line1" />
      <FormField label="Address Line 2 (optional)" name="line2" value={f.line2} onChange={(v) => set('line2', v)} autoComplete="address-line2" />
      <div className="grid grid-cols-2 gap-4">
        <FormField label="City" name="city" value={f.city} onChange={(v) => setF((p) => ({ ...p, city: v, cityFromPin: false }))} required autoComplete="address-level2" />
        <FormSelect label="State" name="state" value={f.state} onChange={(v) => setF((p) => ({ ...p, state: v, stateFromPin: false }))} options={STATE_NAMES} required autoComplete="address-level1" />
      </div>
      <FormField
        label="GSTIN (optional — for a GST invoice)"
        name="gstin"
        value={f.gstin}
        // Never cut to 15: a longer paste would then look valid.
        onChange={(v) => { set('gstin', v.toUpperCase()); setGstinError(null); }}
        placeholder="22AAAAA0000A1Z5"
        autoComplete="off"
        error={gstinError}
      />

      {showDefaultToggle && (
        <label className="flex items-center gap-2 text-sm text-brand-ink cursor-pointer select-none">
          <input type="checkbox" checked={f.is_default} onChange={(e) => set('is_default', e.target.checked)} className="accent-brand-leaf size-4" />
          Set as my default address
        </label>
      )}

      <div className="flex gap-3 pt-1">
        <button type="submit" disabled={busy} className="btn-primary !px-6 !py-3 disabled:opacity-50">
          {busy ? 'Saving…' : submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn-ghost !px-6 !py-3">Cancel</button>
        )}
      </div>
    </form>
  );
}
