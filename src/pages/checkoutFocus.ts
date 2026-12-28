/** The parts of the checkout page a refusal can send focus to. */
export interface CheckoutAreas {
  /** Holds the name and the phone field. */
  contact: ParentNode | null;
  /** The shipping cards and forms, without billing. */
  shipping: ParentNode | null;
  shippingHeading: HTMLElement | null;
  /** The billing form, when what is typed there is not saved. */
  billing?: ParentNode | null;
  /** The "Same as shipping address" box. */
  billingSame: HTMLElement | null;
}

type Control = Element & { required?: boolean; value?: string; type?: string };

/** The first empty required box of the open form, else its Save button. */
function formTarget(block?: ParentNode | null): HTMLElement | null {
  const form = block?.querySelector('form');
  if (!form) return null;
  const controls = Array.from(form.elements) as Control[];
  const target = controls.find((c) => c.required && !c.value?.trim()) ?? controls.find((c) => c.type === 'submit');
  return (target as HTMLElement | undefined) ?? null;
}

/**
 * Where focus goes after Pay was refused for `part`. Null: the message is
 * above Pay, and focus stays there.
 */
export function refusalTarget(part: string | undefined, areas: CheckoutAreas): HTMLElement | null {
  switch (part) {
    case 'name':
    case 'phone':
      return areas.contact?.querySelector<HTMLElement>(`input[name="${part}"]`) ?? null;
    case 'shipping':
      return formTarget(areas.shipping) ?? areas.shippingHeading;
    case 'billing':
      return formTarget(areas.billing) ?? areas.billingSame;
    default:
      return null;
  }
}
