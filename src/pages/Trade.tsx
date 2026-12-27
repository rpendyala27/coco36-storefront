import type React from 'react';
import { useState } from 'react';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { API_URL } from '../lib/supabase';
import { SALES_AUTO_REPLY, type EnquirySource } from '../content/enquiryCopy';
import {
  Boxes, FileCheck2, CalendarClock, Sprout, ArrowRight, Send, Check,
} from 'lucide-react';
import { TRADE_GUIDE_HREF, TRADE_GUIDE_LABEL, TRADE_STEPS } from '../content/tradeSteps';
import { FormField } from '../components/FormField';
import { FormSelect, FormTextArea } from '../components/FormControls';
import { EnquiryPrivacyLine } from '../components/EnquiryPrivacyLine';
import { EnquirySent } from '../components/EnquirySent';
import { look } from '../components/businessPageLook';
import { LINE_LIMIT, MESSAGE_LIMIT, PHONE_LIMIT, emailProblem, missing, problems, tooLong, useFirstInvalidFocus } from '../lib/enquiryForm';

/**
 * /trade — the B2B buyer / wholesale program.
 *
 * Distinct from /partnerships (product innovation / co-development). Trade is
 * for kitchens, cafés, bakeries and brands buying the EXISTING catalogue at
 * volume: bulk pricing, supplier papers, and ongoing wholesale accounts.
 *
 * Shares one backend with Partnerships — both POST to the admin `/api/enquiry`
 * endpoint, differentiated by `source` so they land tagged in one inbox.
 * Trade uses source `wholesale` (already accepted by the live endpoint).
 */

const VALUE_PROPS = [
  {
    icon: Boxes,
    title: 'Volume pricing',
    description: 'Tiered rates for bulk and repeat orders. Share your products and quantities and we quote you directly.',
  },
  {
    icon: FileCheck2,
    title: 'Supplier papers',
    description: "Ask for the supplier's papers for a lot before you commit.",
  },
  {
    icon: CalendarClock,
    title: 'Consistent supply',
    description: 'Share a forecast or set standing orders against your production calendar, so we can plan consistent lots with you.',
  },
  {
    icon: Sprout,
    title: 'Direct from the maker',
    description: 'The same direct-from-the-maker sourcing as our retail catalogue, on trade terms.',
  },
];

const REQUEST_TYPES = ['Bulk pricing', 'Supplier papers', 'Wholesale account', 'Trial pack', 'Other'] as const;

const EMPTY_FORM = {
  name: '', company: '', email: '', phone: '', city: '',
  gstin: '', businessType: '', volume: '', products: '', requestType: '', message: '',
};
type FormKey = keyof typeof EMPTY_FORM;

export const Trade = () => {
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  // What is wrong with each field, shown under it. Checked when the form is sent.
  const [errors, setErrors] = useState<Partial<Record<FormKey, string>>>({});
  const [formRef, focusFirstInvalid] = useFirstInvalidFocus();

  const set = (key: FormKey) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const wrong = problems({
      name: missing(form.name, 'Enter your name.'),
      company: missing(form.company, 'Enter your company name.'),
      email: emailProblem(form.email, 'Enter your work email.'),
      requestType: missing(form.requestType, 'Choose what you are requesting.'),
      message: missing(form.message, 'Enter a message.') ?? tooLong(form.message),
    });
    setErrors(wrong);
    setError(null);
    if (Object.keys(wrong).length) { focusFirstInvalid(); return; }
    setSubmitting(true);
    try {
      const message = [
        form.city    ? `City: ${form.city}` : '',
        form.gstin   ? `GSTIN: ${form.gstin}` : '',
        form.businessType ? `Business type: ${form.businessType}` : '',
        form.volume  ? `Est. monthly volume: ${form.volume}` : '',
        form.products ? `Products of interest: ${form.products}` : '',
        '',
        form.message,
      ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');

      const res = await fetch(`${API_URL}/api/enquiry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'trade' satisfies EnquirySource,
          name: form.name,
          email: form.email,
          phone: form.phone || undefined,
          organisation: form.company,
          application: form.requestType || 'Trade enquiry',
          message,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Submission failed');
      }
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-brand-paper">
      {/* HERO */}
      <section className={look.hero}>
        <div className={look.container}>
          <p className={`${look.eyebrow} mb-4`}>
            Trade &amp; Wholesale
          </p>
          <h1 className={`${look.h1} mb-6`}>
            Buy at volume,<br />
            from select origins.
          </h1>
          <p className={`${look.lede} max-w-2xl mb-8`}>
            Bulk pricing, supplier papers and consistent lots for kitchens, cafés, bakeries and brands.
          </p>
          <a href="#enquire" className="btn-primary !px-8 !py-4">
            Request trade pricing <ArrowRight size={14} aria-hidden />
          </a>
        </div>
      </section>

      {/* VALUE PROPS */}
      <section className={`${look.section} border-b border-brand-line`}>
        <div className={look.container}>
          <header className="mb-10 md:mb-12 max-w-3xl">
            <p className={`${look.eyebrow} mb-3`}>Why buy trade</p>
            <h2 className={`${look.h2} mb-4`}>Built for production kitchens.</h2>
            <p className={look.lede}>
              The same ingredients you see in the shop, supplied at the scale and documentation your operation needs.
            </p>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {VALUE_PROPS.map((v, i) => (
              <motion.article
                key={v.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1, duration: 0.6 }}
                className={look.card}
              >
                <div className={look.icon}>
                  <v.icon size={20} strokeWidth={1.5} aria-hidden />
                </div>
                <h3 className={`${look.h3} mb-2`}>{v.title}</h3>
                <p className={look.body}>{v.description}</p>
              </motion.article>
            ))}
          </div>
        </div>
      </section>

      {/* WHAT YOU CAN REQUEST */}
      <section className={`${look.section} bg-brand-surface`}>
        <div className={look.container}>
          <header className="mb-10 md:mb-12 max-w-3xl">
            <p className={`${look.eyebrow} mb-3`}>How it works</p>
            <h2 className={look.h2}>Four steps to start.</h2>
            <p className="mt-3">
              <Link to={TRADE_GUIDE_HREF} className={look.link}>{TRADE_GUIDE_LABEL}</Link>
            </p>
          </header>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {TRADE_STEPS.map((s, i) => (
              <motion.div
                key={s.n}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.08, duration: 0.6 }}
                className={look.card}
              >
                <p className={`${look.eyebrow} mb-3`}>{s.n}</p>
                <h3 className={`${look.h3} mb-2`}>{s.title}</h3>
                <p className={look.body}>{s.body}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ENQUIRY FORM */}
      <section id="enquire" className={`${look.section} scroll-mt-20 bg-brand-forest text-brand-paper`}>
        <div className={look.container}>
          {submitted ? (
            <EnquirySent className="max-w-2xl py-8">
              <div className={look.sentMark}>
                <Check size={28} strokeWidth={2} aria-hidden />
              </div>
              <h2 className={`${look.h2OnForest} mb-4`}>Enquiry received.</h2>
              <p className={look.ledeOnForest}>
                {SALES_AUTO_REPLY}
              </p>
            </EnquirySent>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16">
              <header className="lg:col-span-4">
                <p className={`${look.eyebrowOnForest} mb-3`}>Trade enquiry</p>
                <h2 className={`${look.h2OnForest} mb-4`}>Tell us what you need.</h2>
                <p className={look.ledeOnForest}>
                  The more detail you share, the faster we can quote.
                </p>
              </header>

              <form ref={formRef} onSubmit={handleSubmit} noValidate className="lg:col-span-8 space-y-8">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
                  <FormField onDark label="Your name (required)" name="name" autoComplete="name" required maxLength={LINE_LIMIT} value={form.name} onChange={set('name')} error={errors.name} />
                  <FormField onDark label="Company (required)" name="organization" autoComplete="organization" required maxLength={LINE_LIMIT} value={form.company} onChange={set('company')} error={errors.company} />
                  <FormField onDark label="Work email (required)" name="email" type="email" inputMode="email" autoComplete="email" required maxLength={LINE_LIMIT} value={form.email} onChange={set('email')} error={errors.email} />
                  <FormField onDark label="Phone (optional)" name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={PHONE_LIMIT} value={form.phone} onChange={set('phone')} />
                  <FormField onDark label="City (optional)" name="city" autoComplete="address-level2" maxLength={LINE_LIMIT} value={form.city} onChange={set('city')} />
                  <FormField onDark label="GSTIN (optional)" name="gstin" autoComplete="off" maxLength={LINE_LIMIT} value={form.gstin} onChange={set('gstin')} />
                  <FormField onDark label="Business type (optional)" name="business-type" autoComplete="off" maxLength={LINE_LIMIT} value={form.businessType} onChange={set('businessType')} placeholder="e.g. bakery, café, brand" />
                  <FormField onDark label="Est. monthly volume (optional)" name="volume" autoComplete="off" maxLength={LINE_LIMIT} value={form.volume} onChange={set('volume')} placeholder="e.g. 50 kg / month" />
                  <div className="sm:col-span-2">
                    <FormField onDark label="Products of interest (optional)" name="products" autoComplete="off" maxLength={LINE_LIMIT} value={form.products} onChange={set('products')} placeholder="e.g. couverture, vanilla" />
                  </div>
                </div>

                <FormSelect onDark label="What are you requesting? (required)" name="request-type" required options={REQUEST_TYPES} value={form.requestType} onChange={set('requestType')} error={errors.requestType} />

                <FormTextArea
                  onDark
                  label="Message (required)"
                  name="message"
                  required
                  limit={MESSAGE_LIMIT}
                  value={form.message}
                  onChange={set('message')}
                  placeholder="Tell us about your operation, order cadence, target pricing, anything else relevant…"
                  error={errors.message}
                />

                {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-4 rounded-full bg-white text-brand-forest font-semibold flex items-center justify-center gap-2 hover:bg-brand-band transition-colors disabled:opacity-50"
                >
                  {submitting ? 'Sending…' : <>Send trade enquiry <Send size={14} aria-hidden /></>}
                </button>
                <EnquiryPrivacyLine onDark />
              </form>
            </div>
          )}
        </div>
      </section>

      {/* CTA */}
      <section className={look.section}>
        <div className={look.container}>
          <p className="eyebrow mb-1">Looking to co-develop a product?</p>
          <Link to="/partnerships" className={`${look.link} font-display font-bold text-xl md:text-2xl`}>
            Explore Partnerships &amp; innovation →
          </Link>
        </div>
      </section>
    </div>
  );
};
