import { useId, useLayoutEffect, useRef } from 'react';
import type { CartItem } from '../types';
import { changePrompt, type LineChange } from '../lib/cartCheck';
import { formatMoney } from '../lib/currency';

/**
 * A yes/no pop-up. The browser's own modal <dialog>: it keeps the keyboard
 * inside, closes on Esc, sits above the cart drawer, and puts focus back on
 * the button that opened it. Render it only while it should be open.
 *
 * Cancel is the first button, in the code and on screen at every width, so
 * the browser puts focus on it: Enter never goes on to pay by itself.
 */
function ConfirmDialog({ text, question, confirmLabel, onAgree, onClose }: {
  text: string[];
  /** Null: nothing to agree to, only OK. */
  question: string | null;
  confirmLabel: string;
  onAgree: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const textId = useId();
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={textId}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-brand-line bg-white p-6 text-brand-forest shadow-2xl backdrop:bg-brand-ink/50"
    >
      <div id={textId} className="space-y-2 text-base leading-relaxed">
        {text.map((t) => <p key={t}>{t}</p>)}
        {question && <p className="font-semibold">{question}</p>}
      </div>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} className="btn-ghost">{question ? 'Cancel' : 'OK'}</button>
        {question && <button type="button" onClick={onAgree} className="btn-primary">{confirmLabel}</button>}
      </div>
    </dialog>
  );
}

/** "Rice (250 g) is out of stock. Continue without it?" Cancel leaves the cart as it was. */
export function CartChangeDialog({ items, changes, onAgree, onClose }: {
  items: readonly CartItem[]; changes: readonly LineChange[]; onAgree: () => void; onClose: () => void;
}) {
  return <ConfirmDialog {...changePrompt(items, changes)} confirmLabel="Continue" onAgree={onAgree} onClose={onClose} />;
}

/** The server's total is not the one the shopper last agreed to. */
export function TotalChangedDialog({ totalPaise, onAgree, onClose }: { totalPaise: number; onAgree: () => void; onClose: () => void }) {
  const total = formatMoney(totalPaise);
  return (
    <ConfirmDialog
      text={[`Prices have changed. Your total is now ${total}.`]}
      question="Continue to payment?"
      confirmLabel={`Pay ${total}`}
      onAgree={onAgree}
      onClose={onClose}
    />
  );
}
