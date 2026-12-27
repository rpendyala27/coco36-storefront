import { useEffect, type MouseEvent } from 'react';
import { LOAD_FAILED } from '../content/accountCopy';

/** Outside the page, so it is still there when Retry takes the block away. */
function loadingStatus() {
  const old = document.getElementById('retry-status');
  if (old) return old;
  const el = document.createElement('p');
  el.id = 'retry-status';
  el.className = 'sr-only';
  el.setAttribute('role', 'status');
  document.body.append(el);
  return el;
}

/** The button goes away when it is pressed: put focus on the part of the page it was in. */
function focusPlace(button: HTMLElement) {
  const place = button.closest<HTMLElement>('section, main');
  if (!place) return;
  place.setAttribute('tabindex', '-1');
  place.addEventListener('blur', () => place.removeAttribute('tabindex'), { once: true });
  place.focus({ preventScroll: true });
}

/** In place of data that could not be read. Never for data that is not there. */
export function LoadFailed({ onRetry, message = LOAD_FAILED }: { onRetry: () => void; message?: string }) {
  // A screen reader only hears a status that was on the page before its words.
  useEffect(() => { loadingStatus(); }, []);

  const retry = (e: MouseEvent<HTMLButtonElement>) => {
    const button = e.currentTarget;
    const before = document.activeElement;
    onRetry();
    // Search puts focus back in its box and says "Loading…" itself.
    if (document.activeElement !== before) return;
    focusPlace(button);
    const status = loadingStatus();
    status.textContent = 'Loading…';
    setTimeout(() => { status.textContent = ''; }, 1000);
  };

  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-brand-surface border border-brand-line px-4 py-2 text-left">
      <p className="text-sm text-brand-ink">{message}</p>
      <button type="button" onClick={retry} className="inline-flex min-h-11 min-w-11 items-center justify-center text-sm font-bold text-brand-leaf underline underline-offset-4">
        Retry
      </button>
    </div>
  );
}
