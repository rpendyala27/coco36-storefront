import { useId, type HTMLAttributes } from 'react';

/**
 * One labelled text input, shared by the address form, checkout and the
 * enquiry forms. The label is a real `<label for>`, so a tap on it focuses
 * the input and a screen reader reads it out.
 *
 * `prefix` is fixed text shown before the input (the "+91" on a phone
 * number). It is not part of the value.
 */
export function FormField({ label, value, onChange, name, type = 'text', required, placeholder, autoComplete, inputMode, readOnly, prefix }: {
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
}) {
  const id = useId();
  const prefixId = `${id}-prefix`;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[13px] font-medium text-brand-muted">{label}</label>
      <div className="flex items-baseline gap-2 border-b border-brand-ink/50 focus-within:border-brand-leaf">
        {prefix ? <span id={prefixId} className="text-base text-brand-muted">{prefix}</span> : null}
        <input
          id={id}
          name={name}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required={required}
          placeholder={placeholder}
          autoComplete={autoComplete}
          inputMode={inputMode}
          readOnly={readOnly}
          aria-describedby={prefix ? prefixId : undefined}
          className={`w-full min-w-0 bg-transparent py-3 text-base focus:outline-none placeholder:text-brand-muted/50 placeholder:not-italic ${readOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
        />
      </div>
    </div>
  );
}
