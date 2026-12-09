import React, { type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import type { BookAddress } from '../lib/addresses';

export const AddressPickCard: React.FC<{
  a: BookAddress;
  selected: boolean;
  onSelect: () => void;
  showGstin?: boolean;
}> = ({ a, selected, onSelect, showGstin }) => {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`text-left border p-3.5 rounded-xl transition-colors ${selected ? 'border-brand-leaf bg-brand-leaf/5' : 'border-brand-line hover:border-brand-forest'}`}
    >
      <div className="flex items-center gap-2 mb-1 flex-wrap">
        {a.label && <span className="text-[11px] font-bold text-brand-ink">{a.label}</span>}
        {a.is_default && <span className="text-[9px] uppercase tracking-widest font-bold text-brand-leaf bg-brand-leaf/10 px-1.5 py-0.5 rounded">Default</span>}
        {showGstin && a.gstin && <span className="text-[9px] uppercase tracking-widest font-bold text-brand-muted bg-brand-band px-1.5 py-0.5 rounded">GST</span>}
      </div>
      <p className="text-sm text-brand-forest leading-snug">{a.line1}{a.line2 ? `, ${a.line2}` : ''}</p>
      <p className="text-xs text-brand-muted mt-0.5">{a.city}, {a.state} {a.pincode}</p>
      {showGstin && a.gstin && <p className="text-[11px] text-brand-muted mt-1 font-mono">GSTIN: {a.gstin}</p>}
    </button>
  );
}

export function AddNewCard({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left border border-dashed border-brand-line p-3.5 rounded-xl text-sm font-medium text-brand-muted hover:border-brand-forest hover:text-brand-forest transition-colors inline-flex items-center gap-2"
    >
      <Plus size={14} /> Add a new address
    </button>
  );
}

export function Field({ label, value, onChange, type = 'text', required, placeholder, autoComplete, readOnly }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  placeholder?: string;
  autoComplete?: string;
  readOnly?: boolean;
}) {
  return (
    <div className="space-y-1">
      <label className="text-[10px] uppercase tracking-widest font-bold opacity-50 block">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        placeholder={placeholder}
        autoComplete={autoComplete}
        readOnly={readOnly}
        className={`w-full bg-transparent border-b border-brand-line py-3 focus:outline-none focus:border-brand-leaf text-lg placeholder:text-brand-muted/50 placeholder:not-italic ${readOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
      />
    </div>
  );
}

export function PaymentOption({ selected, onSelect, title, hint, icon, testId }: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  hint: string;
  icon: ReactNode;
  testId?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onSelect}
      className={`w-full flex items-center gap-4 px-5 py-4 border-2 rounded-xl transition-all text-left ${
        selected
          ? 'border-brand-leaf bg-brand-leaf/5'
          : 'border-brand-ink/15 hover:border-brand-ink/40'
      }`}
    >
      <div className={`w-10 h-10 flex items-center justify-center ${selected ? 'text-brand-leaf' : 'text-brand-muted'}`}>
        {icon}
      </div>
      <div className="flex-1">
        <p className="text-sm font-bold">{title}</p>
        <p className="text-[10px] uppercase tracking-widest text-brand-muted">{hint}</p>
      </div>
      <div className={`w-4 h-4 rounded-full border-2 ${selected ? 'border-brand-leaf bg-brand-leaf' : 'border-brand-ink/30'}`} />
    </button>
  );
}
