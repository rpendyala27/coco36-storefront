import React, { useState } from 'react';
import { Check, Send } from 'lucide-react';
import { API_URL } from '../lib/supabase';
import { SUPPORT_AUTO_REPLY, type EnquirySource } from '../content/enquiryCopy';
import { FormField } from './FormField';
import { EnquiryPrivacyLine } from './EnquiryPrivacyLine';
import { EnquirySent } from './EnquirySent';
import { LINE_LIMIT, emailProblem, missing, problems, useFirstInvalidFocus } from '../lib/enquiryForm';

/**
 * "Request this product" — shown when a search yields no catalogue match.
 * Posts to the existing admin `/api/enquiry` (source: 'product_request') so the request
 * lands in the same inbox as other enquiries. No admin/DB change required.
 *
 * `compact` renders the inline variant used inside the search dropdown; the
 * default renders the larger empty-state card used in the catalogue grid.
 */

export function RequestProduct({
  query,
  onClear,
  compact = false,
  onNavigated,
  children,
}: {
  query: string;
  onClear?: () => void;
  compact?: boolean;
  /** Called when the visitor follows the privacy link, so the search overlay can close. */
  onNavigated?: () => void;
  /** Other places to look, above the form. Full card only. */
  children?: React.ReactNode;
}) {
  const [name, setName]   = useState('');
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent]   = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What is wrong with each field, shown under it. Checked when the form is sent.
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({});
  const [formRef, focusFirstInvalid] = useFirstInvalidFocus();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const wrong = problems({
      name: missing(name, 'Enter your name.'),
      email: emailProblem(email, 'Enter your email address.'),
    });
    setErrors(wrong);
    if (Object.keys(wrong).length) { focusFirstInvalid(); return; }
    setSending(true);
    try {
      const res = await fetch(`${API_URL}/api/enquiry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'product_request' satisfies EnquirySource,
          name: name.trim(),
          email: email.trim(),
          message: `Product request via storefront search: "${query}". Customer would like us to stock / notify them about this.`,
        }),
      });
      if (!res.ok) {
        const p = await res.json().catch(() => ({}));
        throw new Error(p.error ?? 'Could not send your request.');
      }
      setSent(true);
    } catch (err: any) {
      setError(err?.message ?? 'Something went wrong. Please try again.');
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <EnquirySent className={compact ? 'px-4 py-5 text-center' : 'py-16 text-center border border-dashed border-brand-line rounded-xl bg-brand-surface'}>
        <div className="inline-flex items-center justify-center size-10 rounded-full bg-brand-leaf/10 text-brand-leaf mb-3">
          <Check size={20} strokeWidth={2} />
        </div>
        <p className="text-sm text-brand-forest font-medium">Request sent. Thank you.</p>
        <p className="text-[12px] text-brand-muted mt-1">{SUPPORT_AUTO_REPLY}</p>
      </EnquirySent>
    );
  }

  return (
    <div className={compact ? 'px-4 py-4' : 'py-12 px-6 text-center border border-dashed border-brand-line rounded-xl bg-brand-surface'}>
      {!compact && (
        <p className="font-display italic text-2xl text-brand-leaf mb-1">No match for “{query}”.</p>
      )}
      {!compact && children}
      <p className={`text-brand-muted ${compact ? 'text-[12px] mb-3' : 'text-sm mb-5'}`}>
        {compact ? `Can't find “${query}”?` : "Looking for something specific?"} Request it and our sourcing team will follow up.
      </p>

      <form ref={formRef} onSubmit={submit} noValidate className={`flex flex-col gap-3 text-left ${compact ? '' : 'max-w-sm mx-auto'}`}>
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1 min-w-0">
            <FormField
              label="Your name (required)"
              name="name"
              value={name}
              onChange={(v) => { setName(v); setErrors((e) => ({ ...e, name: undefined })); }}
              required
              maxLength={LINE_LIMIT}
              autoComplete="name"
              error={errors.name}
            />
          </div>
          <div className="flex-1 min-w-0">
            <FormField
              label="Email (required)"
              name="email"
              type="email"
              inputMode="email"
              value={email}
              onChange={(v) => { setEmail(v); setErrors((e) => ({ ...e, email: undefined })); }}
              required
              maxLength={LINE_LIMIT}
              autoComplete="email"
              error={errors.email}
            />
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={sending} className="btn-primary text-sm justify-center disabled:opacity-50">
          <Send size={14} /> {sending ? 'Sending…' : 'Request this product'}
        </button>
        <EnquiryPrivacyLine className={compact ? '' : 'text-center'} onNavigate={onNavigated} />
      </form>

      {onClear && !compact && (
        <button onClick={onClear} className="mt-4 text-[12px] text-brand-muted hover:text-brand-forest underline">
          Clear search
        </button>
      )}
    </div>
  );
}
