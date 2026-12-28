/** The parts of the checkout page a refusal can send focus to. */
export interface CheckoutAreas {
  /** Holds the name and the phone field. */
  contact: ParentNode | null;
  /** The shipping cards and forms, without billing. */
  shipping: ParentNode | null;
  shippingHeading: HTMLElement | null;
  /** The "Same as shipping address" box. */
  billingSame: HTMLElement | null;
}

type Control = Element & { required?: boolean; value?: string; type?: string };

/**
 * Where focus goes after Pay was refused for `part`. Null: the message is
 * above Pay, and focus stays there.
 */
export function refusalTarget(part: string | undefined, areas: CheckoutAreas): HTMLElement | null {
  switch (part) {
    case 'name':
    case 'phone':
      return areas.contact?.querySelector<HTMLElement>(`input[name="${part}"]`) ?? null;
    case 'shipping': {
      const form = areas.shipping?.querySelector('form');
      if (!form) return areas.shippingHeading;
      const controls = Array.from(form.elements) as Control[];
      const target = controls.find((c) => c.required && !c.value?.trim()) ?? controls.find((c) => c.type === 'submit');
      return (target as HTMLElement | undefined) ?? areas.shippingHeading;
    }
    case 'billing':
      return areas.billingSame;
    default:
      return null;
  }
}
