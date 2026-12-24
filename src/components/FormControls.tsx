import { useId, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { fieldTone } from './fieldTone';

/**
 * A labelled select and a labelled textarea, for the enquiry forms. They take
 * the same `label`, `error` and `onDark` as `FormField` and share its colours
 * (`fieldTone`), so a form can mix all three.
 */

type Shared = {
  label: string;
  value: string;
  onChange: (v: string) => void;
  name?: string;
  required?: boolean;
  error?: string | null;
  onDark?: boolean;
};

/** The label above, the underline around the control, the error below. */
function Labelled({ id, label, error, onDark, children }: Pick<Shared, 'label' | 'error' | 'onDark'> & { id: string; children: ReactNode }) {
  const tone = fieldTone(onDark);
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={`block text-[13px] font-medium ${tone.label}`}>{label}</label>
      <div className={`relative border-b ${tone.line}`}>{children}</div>
      {error ? <p id={`${id}-error`} role="alert" className={`text-sm ${tone.error}`}>{error}</p> : null}
    </div>
  );
}

/** `options` are both what is shown and what is sent. The first choice is empty. */
export function FormSelect({ label, value, onChange, name, required, error, onDark, options, placeholder = 'Select…' }: Shared & {
  options: readonly string[];
  placeholder?: string;
}) {
  const id = useId();
  // The list a browser opens takes each option's own colours, not the page's.
  const option = onDark ? 'bg-brand-ink text-brand-paper' : undefined;
  return (
    <Labelled id={id} label={label} error={error} onDark={onDark}>
      <select
        id={id}
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        aria-describedby={error ? `${id}-error` : undefined}
        aria-invalid={error ? true : undefined}
        className="w-full min-w-0 appearance-none bg-transparent py-3 pr-8 text-base focus:outline-none"
      >
        <option value="" className={option}>{placeholder}</option>
        {options.map((o) => <option key={o} value={o} className={option}>{o}</option>)}
      </select>
      <ChevronDown size={18} aria-hidden className={`pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 ${fieldTone(onDark).aside}`} />
    </Labelled>
  );
}

export function FormTextArea({ label, value, onChange, name, required, error, onDark, rows = 5, placeholder }: Shared & {
  rows?: number;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <Labelled id={id} label={label} error={error} onDark={onDark}>
      <textarea
        id={id}
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        required={required}
        placeholder={placeholder}
        aria-describedby={error ? `${id}-error` : undefined}
        aria-invalid={error ? true : undefined}
        className={`block w-full min-w-0 resize-none bg-transparent py-3 text-base focus:outline-none ${fieldTone(onDark).placeholder} placeholder:not-italic`}
      />
    </Labelled>
  );
}
