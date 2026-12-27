import { LOAD_FAILED } from '../content/accountCopy';

/** In place of data that could not be read. Never for data that is not there. */
export function LoadFailed({ onRetry, message = LOAD_FAILED }: { onRetry: () => void; message?: string }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-brand-surface border border-brand-line px-4 py-2 text-left">
      <p className="text-sm text-brand-ink">{message}</p>
      <button type="button" onClick={onRetry} className="inline-flex min-h-11 min-w-11 items-center justify-center text-sm font-bold text-brand-leaf underline underline-offset-4">
        Retry
      </button>
    </div>
  );
}
