import { useId, type HTMLAttributes } from 'react';
import { fieldTone } from './fieldTone';

/**
 * One labelled text input, shared by the address form and checkout. The
 * label is a real `<label for>`, so a tap on it focuses the input and a
 * screen reader reads it out.
 *
 * `prefix` is fixed text shown before the input (the "+91" on a phone
 * number). It is not part of the value.
 *
 * `error` is what is wrong with the value. It shows under the input and is
 * read out with it.
 *
 * `onDark` is for a field on a forest section (the enquiry forms). It changes
 * the colours only: see `fieldTone`.
 *
 * `maxLength` is the most the browser lets a visitor type. A field given none
 * has no limit.
 */
export function FormField({ label, value, onChange, name, type = 'text', required, placeholder, autoComplete, inputMode, readOnly, prefix, error, onDark, maxLength }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  name?: string;
  type?: string;
  required?: boolean;
  placeholder?: string;
  autoComplete?: string;
  inputMode?: HTMLAttributes<HTMLInputElement>['inputMode'];
  readOnly?: boolean;
  prefix?: string;
  error?: string | null;
  onDark?: boolean;
  maxLength?: number;
}) {
  const id = useId();
  const prefixId = `${id}-prefix`;
  const errorId = `${id}-error`;
  const tone = fieldTone(onDark);
  const describedBy = [prefix && prefixId, error && errorId].filter(Boolean).join(' ');
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={`block text-[13px] font-medium ${tone.label}`}>{label}</label>
      <div className={`flex items-baseline gap-2 border-b ${tone.line}`}>
        {prefix ? <span id={prefixId} className={`text-base ${tone.aside}`}>{prefix}</span> : null}
        <input
          id={id}
          name={name}
          type={type}
          value={value}
          onChange={(e) => {
            const el = e.target;
            const typed = el.value;
            const caret = el.selectionStart;
            onChange(typed);
            // The page may refuse the edit or clean it up (a full phone field,
            // a typed space). The browser then leaves the cursor at the end, and
            // the next Backspace would take the last digit. Once React has put
            // the value shown back, keep the same text to the right of the cursor.
            if (caret === null) return;
            queueMicrotask(() => {
              if (el.value === typed || el.ownerDocument.activeElement !== el) return;
              const at = Math.max(0, el.value.length - (typed.length - caret));
              el.setSelectionRange(at, at);
            });
          }}
          required={required}
          placeholder={placeholder}
          autoComplete={autoComplete}
          inputMode={inputMode}
          readOnly={readOnly}
          maxLength={maxLength}
          aria-describedby={describedBy || undefined}
          aria-invalid={error ? true : undefined}
          className={`w-full min-w-0 bg-transparent py-3 text-base focus:outline-none ${tone.placeholder} placeholder:not-italic ${readOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
        />
      </div>
      {error ? <p id={errorId} role="alert" className={`text-sm ${tone.error}`}>{error}</p> : null}
    </div>
  );
}
