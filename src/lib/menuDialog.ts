/**
 * Where Tab goes inside an open dialog with `count` controls, when focus is on
 * control `active` (-1: focus is outside the dialog). Null leaves the key to
 * the browser; a number is the control to focus instead.
 */
export function nextTabStop(count: number, active: number, shift: boolean): number | null {
  if (count === 0) return null;
  if (active < 0) return shift ? count - 1 : 0;
  if (shift && active === 0) return count - 1;
  if (!shift && active === count - 1) return 0;
  return null;
}

/** The topbar's rotating word only moves on a visible tab, and never under reduced motion. */
export function rotationAllowed({ hidden, reducedMotion }: { hidden: boolean; reducedMotion: boolean }): boolean {
  return !hidden && !reducedMotion;
}

/**
 * The header stays clickable above the open menu. A press there closes the
 * menu, except on the menu button, which toggles it itself.
 */
export function pressClosesMenu({ inHeader, onMenuButton }: { inHeader: boolean; onMenuButton: boolean }): boolean {
  return inHeader && !onMenuButton;
}
