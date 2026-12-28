import { useId, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { fieldTone } from './fieldTone';
import { count } from '../lib/enquiryForm';

/**
 * A labelled select and a labelled textarea, for the enquiry forms (the
 * address form uses the select too). They take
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

/** The label above, the underline around the control, then a note (the counter) and the error below. */
function Labelled({ id, label, error, onDark, note, children }: Pick<Shared, 'label' | 'error' | 'onDark'> & { id: string; note?: ReactNode; children: ReactNode }) {
  const tone = fieldTone(onDark);
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={`block text-[13px] font-medium ${tone.label}`}>{label}</label>
      <div className={`relative border-b ${tone.line}`}>{children}</div>
      {note}
      {error ? <p id={`${id}-error`} role="alert" className={`text-sm ${tone.error}`}>{error}</p> : null}
    </div>
  );
}

/** `options` are both what is shown and what is sent. The first choice is empty. */
export function FormSelect({ label, value, onChange, name, required, error, onDark, options, placeholder = 'Select…', autoComplete }: Shared & {
  options: readonly string[];
  placeholder?: string;
  autoComplete?: string;
}) {
  const id = useId();
  // The list a browser opens takes each option's own colours, not the page's.
  const option = onDark ? 'bg-brand-forest text-brand-paper' : undefined;
  return (
    <Labelled id={id} label={label} error={error} onDark={onDark}>
      <select
        id={id}
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        autoComplete={autoComplete}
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

/**
 * `limit` shows a counter under the box ("120 of 2,900"). It does not stop the
 * typing: a `maxLength` would cut a pasted brief without a word, so the page
 * checks the length when the form is sent. The box is described by the
 * counter, or by the error alone once there is one.
 */
export function FormTextArea({ label, value, onChange, name, required, error, onDark, rows = 5, placeholder, limit }: Shared & {
  rows?: number;
  placeholder?: string;
  limit?: number;
}) {
  const id = useId();
  const tone = fieldTone(onDark);
  const counterId = `${id}-count`;
  const counter = limit === undefined ? null : (
    <p id={counterId} className={`text-xs ${value.length > limit ? tone.error : tone.aside}`}>{count(value.length)} of {count(limit)}</p>
  );
  return (
    <Labelled id={id} label={label} error={error} onDark={onDark} note={counter}>
      <textarea
        id={id}
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        required={required}
        placeholder={placeholder}
        aria-describedby={error ? `${id}-error` : counter ? counterId : undefined}
        aria-invalid={error ? true : undefined}
        className={`block w-full min-w-0 resize-none bg-transparent py-3 text-base focus:outline-none ${tone.placeholder} placeholder:not-italic`}
      />
    </Labelled>
  );
}
