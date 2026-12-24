import { Link } from 'react-router-dom';
import { ENQUIRY_PRIVACY_LINK, ENQUIRY_PRIVACY_TEXT } from '../content/enquiryCopy';

/**
 * The approved privacy line that sits under an enquiry form's submit button.
 * `onNavigate` runs when the link is followed, for a form inside something
 * that outlives the page change (the header search overlay).
 */
export function EnquiryPrivacyLine({ onDark, className = '', onNavigate }: { onDark?: boolean; className?: string; onNavigate?: () => void }) {
  return (
    <p className={`text-xs ${onDark ? 'text-brand-paper' : 'text-brand-muted'} ${className}`}>
      {ENQUIRY_PRIVACY_TEXT}{' '}
      <Link to="/privacy" onClick={onNavigate} className={`underline underline-offset-2 ${onDark ? 'hover:text-brand-lime' : 'text-brand-forest hover:text-brand-leaf'}`}>{ENQUIRY_PRIVACY_LINK}</Link>.
    </p>
  );
}
