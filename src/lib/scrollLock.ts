/**
 * Hide document scrolling while a dialog is open. A refcount covers two open
 * dialogs and StrictMode's setup/cleanup/setup, and restores the overflow
 * that was there before the first lock.
 */
const bodyLocks = new WeakMap<object, { count: number; overflow: string }>();

export function lockBodyScroll(body: { style: { overflow: string } } = document.body): () => void {
  const state = bodyLocks.get(body) ?? { count: 0, overflow: body.style.overflow };
  if (state.count === 0) state.overflow = body.style.overflow;
  state.count += 1;
  body.style.overflow = 'hidden';
  bodyLocks.set(body, state);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    state.count -= 1;
    if (state.count <= 0) {
      state.count = 0;
      body.style.overflow = state.overflow;
    }
  };
}
