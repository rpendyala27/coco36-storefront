import { useEffect, useRef, type ReactNode } from 'react';

/**
 * The thank-you that takes the place of an enquiry form once it is sent
 * (Trade, Partnerships, Request a product).
 *
 * The form it replaces is much taller and held the keyboard focus. Without
 * this the page keeps its scroll position, so on a phone the thank-you is far
 * above the screen, nothing is read out, and the next Tab starts from the top
 * of the page. So when it appears it takes focus without scrolling, and then
 * comes into view by the shortest move (`scroll-mt-28` keeps it clear of the
 * fixed header). Inside the search overlay only the overlay scrolls: the page
 * behind stays where it was.
 */
export function EnquirySent({ className = '', children }: { className?: string; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, []);
  return (
    <div ref={panel} tabIndex={-1} className={`scroll-mt-28 ${className}`}>
      {children}
    </div>
  );
}
