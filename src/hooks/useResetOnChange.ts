import { useState } from 'react';

/**
 * Runs `reset` when `key` (the order id and the shopper) changes, during the
 * render itself: React then renders again before it paints, so one order's data
 * is never on screen under another's address.
 */
export function useResetOnChange(key: string, reset: () => void): void {
  const [shownKey, setShownKey] = useState(key);
  if (shownKey !== key) {
    setShownKey(key);
    reset();
  }
}
