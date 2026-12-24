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
import { emailProblem, missing, problems, useFirstInvalidFocus } from '../lib/enquiryForm';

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
    description: 'Reserve stock and set standing orders against your production calendar, so you never run short mid-run.',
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
      message: missing(form.message, 'Enter a message.'),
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
      <section className="relative pt-36 pb-24 px-6 md:px-12 lg:px-20 border-b border-brand-ink/10 overflow-hidden">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7">
            <p className="text-[10px] uppercase tracking-[0.4em] text-brand-leaf font-bold mb-6">
              Trade &amp; Wholesale
            </p>
            <h1 className="text-5xl md:text-7xl lg:text-8xl mb-8 leading-[0.95]">
              Buy at volume,<br />
              <span className="italic">from select origins.</span>
            </h1>
            <p className="text-lg md:text-xl text-brand-ink/70 leading-relaxed font-display italic max-w-2xl mb-10">
              Bulk pricing, supplier papers and consistent lots for kitchens, cafés, bakeries and brands. One account, transparent terms.
            </p>
            <a href="#enquire" className="btn-primary !px-8 !py-4">
              Request trade pricing <ArrowRight size={14} />
            </a>
          </div>
          <div className="lg:col-span-5 hidden lg:block">
            <motion.div
              initial={{ opacity: 0, scale: 1.05 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 1.4 }}
              className="aspect-[4/5] overflow-hidden bg-brand-surface rounded-2xl"
            >
              <img
                src="https://images.unsplash.com/photo-1607920591413-4ec007e70023?auto=format&fit=crop&q=85&w=1000"
                alt="Bulk ingredient supply"
                className="w-full h-full object-cover grayscale-[0.2]"
              />
            </motion.div>
          </div>
        </div>
      </section>

      {/* VALUE PROPS */}
      <section className="px-6 md:px-12 lg:px-20 py-24 border-b border-brand-ink/10">
        <div className="max-w-7xl mx-auto">
          <header className="mb-16 max-w-3xl">
            <p className="text-[10px] uppercase tracking-[0.3em] text-brand-leaf font-bold mb-4">Why buy trade</p>
            <h2 className="text-4xl md:text-6xl mb-6">Built for production kitchens.</h2>
            <p className="text-lg text-brand-ink/65 leading-relaxed font-display italic">
              The same ingredients you see in the shop, supplied at the scale and documentation your operation needs.
            </p>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-brand-ink/10 border border-brand-ink/10">
            {VALUE_PROPS.map((v, i) => (
              <motion.article
                key={v.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1, duration: 0.6 }}
                className="bg-brand-paper p-8 md:p-12 group hover:bg-brand-surface/30 transition-colors"
              >
                <div className="w-12 h-12 border border-brand-ink/20 group-hover:border-brand-leaf group-hover:bg-brand-leaf group-hover:text-brand-paper transition-all duration-500 flex items-center justify-center mb-6">
                  <v.icon size={20} strokeWidth={1.5} />
                </div>
                <h3 className="text-2xl mb-3">{v.title}</h3>
                <p className="text-base text-brand-ink/65 leading-relaxed font-display italic">{v.description}</p>
              </motion.article>
            ))}
          </div>
        </div>
      </section>

      {/* WHAT YOU CAN REQUEST */}
      <section className="px-6 md:px-12 lg:px-20 py-24 border-b border-brand-ink/10 bg-brand-surface">
        <div className="max-w-7xl mx-auto">
          <header className="mb-14 max-w-2xl">
            <p className="text-[10px] uppercase tracking-[0.3em] text-brand-leaf font-bold mb-4">How it works</p>
            <h2 className="text-4xl md:text-6xl">Four steps to start.</h2>
            <p className="mt-6">
              <Link to={TRADE_GUIDE_HREF} className="text-brand-leaf hover:underline">{TRADE_GUIDE_LABEL}</Link>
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
                className="bg-brand-paper p-8 border border-brand-ink/10"
              >
                <p className="font-display font-bold text-[11px] uppercase tracking-[0.2em] text-brand-leaf mb-4">{s.n}</p>
                <h3 className="text-2xl mb-3">{s.title}</h3>
                <p className="text-base text-brand-ink/65 leading-relaxed font-display italic">{s.body}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ENQUIRY FORM */}
      <section id="enquire" className="px-6 md:px-12 lg:px-20 py-24 bg-brand-ink text-brand-paper">
        <div className="max-w-3xl mx-auto">
          {submitted ? (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-center py-20"
            >
              <div className="w-20 h-20 rounded-full bg-brand-leaf text-brand-paper flex items-center justify-center mx-auto mb-8">
                <Check size={36} strokeWidth={1.5} />
              </div>
              <h2 className="text-5xl mb-6 text-brand-paper">Enquiry received.</h2>
              <p className="text-lg text-brand-paper/70 leading-relaxed font-display italic max-w-md mx-auto">
                {SALES_AUTO_REPLY}
              </p>
            </motion.div>
          ) : (
            <>
              <header className="text-center mb-14">
                <p className="text-[10px] uppercase tracking-[0.3em] text-brand-leaf font-bold mb-4">Trade enquiry</p>
                <h2 className="text-4xl md:text-5xl mb-4 text-brand-paper">Tell us what you need.</h2>
                <p className="text-lg text-brand-paper/70 font-display italic">
                  The more detail you share, the faster we can quote.
                </p>
              </header>

              <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-8">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
                  <FormField onDark label="Your name (required)" name="name" autoComplete="name" required value={form.name} onChange={set('name')} error={errors.name} />
                  <FormField onDark label="Company (required)" name="organization" autoComplete="organization" required value={form.company} onChange={set('company')} error={errors.company} />
                  <FormField onDark label="Work email (required)" name="email" type="email" inputMode="email" autoComplete="email" required value={form.email} onChange={set('email')} error={errors.email} />
                  <FormField onDark label="Phone (optional)" name="phone" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={set('phone')} />
                  <FormField onDark label="City (optional)" name="city" autoComplete="address-level2" value={form.city} onChange={set('city')} />
                  <FormField onDark label="GSTIN (optional)" name="gstin" autoComplete="off" value={form.gstin} onChange={set('gstin')} />
                  <FormField onDark label="Business type (optional)" name="business-type" autoComplete="off" value={form.businessType} onChange={set('businessType')} placeholder="e.g. bakery, café, brand" />
                  <FormField onDark label="Est. monthly volume (optional)" name="volume" autoComplete="off" value={form.volume} onChange={set('volume')} placeholder="e.g. 50 kg / month" />
                  <div className="sm:col-span-2">
                    <FormField onDark label="Products of interest (optional)" name="products" autoComplete="off" value={form.products} onChange={set('products')} placeholder="e.g. couverture, vanilla" />
                  </div>
                </div>

                <FormSelect onDark label="What are you requesting? (required)" name="request-type" required options={REQUEST_TYPES} value={form.requestType} onChange={set('requestType')} error={errors.requestType} />

                <FormTextArea
                  onDark
                  label="Message (required)"
                  name="message"
                  required
                  value={form.message}
                  onChange={set('message')}
                  placeholder="Tell us about your operation, order cadence, target pricing, anything else relevant…"
                  error={errors.message}
                />

                {error && <p role="alert" className="text-sm text-red-300 text-center">{error}</p>}
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-4 rounded-full bg-white text-brand-forest font-semibold flex items-center justify-center gap-2 hover:bg-brand-band transition-colors disabled:opacity-50"
                >
                  {submitting ? 'Sending…' : <>Send trade enquiry <Send size={14} /></>}
                </button>
                <EnquiryPrivacyLine onDark className="text-center" />
              </form>
            </>
          )}
        </div>
      </section>

      {/* CTA */}
      <section className="px-6 md:px-12 lg:px-20 py-20 text-center">
        <p className="text-[10px] uppercase tracking-widest text-brand-muted font-bold mb-4">Looking to co-develop a product?</p>
        <Link to="/partnerships" className="text-2xl font-display italic text-brand-leaf hover:underline">
          Explore Partnerships &amp; innovation →
        </Link>
      </section>
    </div>
  );
};
