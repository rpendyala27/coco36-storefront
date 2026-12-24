/**
 * The colours of a labelled form field, for the page it sits on. `light` is
 * the white and grey pages (checkout, account); `dark` is the black enquiry
 * sections on /trade and /partnerships. The text field, the select and the
 * textarea all read from here, so they cannot drift apart.
 */
export const FIELD_TONE = {
  light: {
    label: 'text-brand-muted',
    line: 'border-brand-ink/50 focus-within:border-brand-leaf',
    aside: 'text-brand-muted',
    placeholder: 'placeholder:text-brand-muted',
    error: 'text-red-700',
  },
  dark: {
    label: 'text-brand-paper',
    line: 'border-brand-paper/50 focus-within:border-brand-lime',
    aside: 'text-brand-paper/70',
    placeholder: 'placeholder:text-brand-paper/70',
    error: 'text-red-300',
  },
} as const;

export const fieldTone = (onDark?: boolean) => FIELD_TONE[onDark ? 'dark' : 'light'];
