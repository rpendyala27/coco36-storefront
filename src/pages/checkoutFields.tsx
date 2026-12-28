import React, { useId, type ReactNode } from 'react';
import { Check, Pencil, Plus } from 'lucide-react';
import { AddressSaveAlert } from '../components/AddressSaveAlert';
import type { BookAddress } from '../lib/addresses';

/**
 * The cards of checkout. An address or a payment method is a real radio
 * button: the card is its label, so the keyboard and a screen reader get one
 * group with one choice. `name` is the group; the cards of one list share it.
 */

/** Drawn on every card: a tick on the chosen one, an empty ring on the others. The radio itself says it to a screen reader. */
function ChosenMark({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${on ? 'border-brand-leaf bg-brand-leaf text-white' : 'border-brand-muted'}`}>
      {on && <Check size={12} strokeWidth={3} />}
    </span>
  );
}

/** The keyboard's focus ring, on the card of the radio that has it. */
const FOCUS_RING = 'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-leaf';

/** One saved address: the card picks it, Edit beside it opens it in the form. No `onEdit`, no Edit. */
export const AddressPickCard: React.FC<{
  a: BookAddress;
  selected: boolean;
  onSelect: () => void;
  onEdit?: () => void;
  error?: string | null;
  showGstin?: boolean;
  name?: string;
}> = ({ a, selected, onSelect, onEdit, error = null, showGstin, name }) => {
  const id = useId();
  const cardId = `${id}-card`;
  return (
    <div className="flex flex-col">
      <div className="flex flex-1 items-stretch gap-1">
        <div className="relative flex flex-1 min-w-0">
          <input type="radio" id={id} name={name} checked={selected} onChange={onSelect} className="peer sr-only" />
          <label
            id={cardId}
            htmlFor={id}
            className={`flex flex-1 min-w-0 cursor-pointer items-start gap-3 border p-3.5 rounded-xl transition-colors ${FOCUS_RING} ${selected ? 'border-brand-leaf bg-brand-leaf/5' : 'border-brand-line hover:border-brand-forest'}`}
          >
            <span className="block flex-1 min-w-0">
              <span className="flex items-center gap-2 mb-1 flex-wrap">
                {a.label && <span className="text-xs font-bold text-brand-ink">{a.label}</span>}
                {a.is_default && <span className="text-xs font-bold text-brand-forest bg-brand-leaf/10 px-1.5 py-0.5 rounded">Default</span>}
                {showGstin && a.gstin && <span className="text-xs font-bold text-brand-ink bg-brand-band px-1.5 py-0.5 rounded">GST</span>}
              </span>
              <span className="block text-sm text-brand-forest leading-snug">{a.line1}{a.line2 ? `, ${a.line2}` : ''}</span>
              <span className="block text-xs text-brand-muted mt-0.5">{a.city}, {a.state} {a.pincode}</span>
              {showGstin && a.gstin && <span className="block text-xs text-brand-muted mt-1 font-mono">GSTIN: {a.gstin}</span>}
            </span>
            <ChosenMark on={selected} />
          </label>
        </div>
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            aria-describedby={cardId}
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 px-2 text-sm text-brand-muted hover:text-brand-ink transition-colors"
          >
            <Pencil size={14} aria-hidden /> Edit
          </button>
        )}
      </div>
      <AddressSaveAlert message={error} />
    </div>
  );
};

export function AddNewCard({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-11 text-left border border-dashed border-brand-line p-3.5 rounded-xl text-sm font-medium text-brand-muted hover:border-brand-forest hover:text-brand-forest transition-colors inline-flex items-center gap-2"
    >
      <Plus size={14} aria-hidden /> Add a new address
    </button>
  );
}

/**
 * In place of the cards until the address list has answered: one address card,
 * the "add" card and the delivery line, each as high as the real one, so the
 * page below does not move when a shopper's one saved address arrives.
 */
export function LoadingCards() {
  return (
    <div aria-hidden>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
        <div className="border border-brand-line p-3.5 rounded-xl">
          <span className="block h-5 mb-1"><span className="block h-3 w-1/4 rounded skeleton" /></span>
          <span className="block text-sm leading-snug"><span className="inline-block h-3 w-3/4 rounded skeleton" /></span>
          <span className="block text-xs mt-0.5"><span className="inline-block h-3 w-1/2 rounded skeleton" /></span>
        </div>
        <div className="min-h-11 border border-dashed border-brand-line p-3.5 rounded-xl text-sm">&nbsp;</div>
      </div>
      <p className="mt-2 mb-3 text-sm">&nbsp;</p>
    </div>
  );
}

export function PaymentOption({ selected, onSelect, title, hint, icon, testId, name }: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  hint: string;
  icon: ReactNode;
  testId?: string;
  name?: string;
}) {
  const id = useId();
  return (
    <div className="relative">
      <input type="radio" id={id} name={name} checked={selected} onChange={onSelect} className="peer sr-only" />
      <label
        htmlFor={id}
        data-testid={testId}
        className={`w-full flex items-center gap-4 px-5 py-4 border-2 rounded-xl transition-colors cursor-pointer ${FOCUS_RING} ${
          selected
            ? 'border-brand-leaf bg-brand-leaf/5'
            : 'border-brand-ink/15 hover:border-brand-ink/40'
        }`}
      >
        <span aria-hidden className={`w-10 h-10 flex items-center justify-center ${selected ? 'text-brand-leaf' : 'text-brand-muted'}`}>
          {icon}
        </span>
        <span className="block flex-1">
          <span className="block text-sm font-bold">{title}</span>
          <span className="block text-xs text-brand-muted">{hint}</span>
        </span>
        <ChosenMark on={selected} />
      </label>
    </div>
  );
}
