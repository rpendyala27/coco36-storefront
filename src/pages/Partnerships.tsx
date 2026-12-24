import type React from 'react';
import { useState } from 'react';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { API_URL } from '../lib/supabase';
import { PARTNERSHIPS_AUTO_REPLY, type EnquirySource } from '../content/enquiryCopy';
import {
  Beaker, Layers, Tag, Cpu, ArrowRight, Building2, IceCream, CookingPot, Wine, Send, Check,
} from 'lucide-react';
import { FormField } from '../components/FormField';
import { FormSelect, FormTextArea } from '../components/FormControls';
import { EnquiryPrivacyLine } from '../components/EnquiryPrivacyLine';
import { emailProblem, missing, problems, useFirstInvalidFocus } from '../lib/enquiryForm';

const OFFERINGS = [
  {
    icon: Layers,
    title: 'Custom Cocoa Blends',
    description: 'Bespoke couverture profiles, single-origin matched to your application, from confectionery to ice cream.',
  },
  {
    icon: Beaker,
    title: 'Co-Developed Mixes',
    description: 'Pre-portioned baking and ingredient mixes engineered with your R&D team. From prototype to production.',
  },
  {
    icon: Tag,
    title: 'Private Label',
    description: 'Origin-driven ingredients packaged under your brand, with provenance documents on request.',
  },
  {
    icon: Cpu,
    title: 'Technical Support',
    description: 'Hands-on application support: sensory panels, R&D pilots, and regulatory dossiers for your target market.',
  },
];

const INDUSTRIES = [
  { icon: Building2, title: 'Confectionery Manufacturers', stat: 'Single-origin couverture' },
  { icon: CookingPot, title: 'Industrial Bakeries',         stat: 'Custom flour & grain blends' },
  { icon: IceCream,  title: 'Frozen Dessert Brands',        stat: 'Custom inclusion blends' },
  { icon: Wine,      title: 'Beverage Brands',              stat: 'Cold-extraction profiles' },
];

const PROCESS = [
  { num: '01', title: 'Brief',         desc: 'Initial scope: volumes, regulatory, sensory targets, timeline.' },
  { num: '02', title: 'Prototype',     desc: 'Lab-scale samples, typically 3-4 iterations over 4-6 weeks.' },
  { num: '03', title: 'Pilot',         desc: 'Production-floor trial run, full QA panel, packaging validation.' },
  { num: '04', title: 'Scale',         desc: 'Commercial launch with dedicated supply commitments.' },
  { num: '05', title: 'Optimization',  desc: 'Quarterly reviews, ongoing R&D, harvest-driven refinements.' },
];

const APPLICATIONS = ['Confectionery / Chocolate', 'Bakery / Pastry', 'Frozen Dessert / Ice Cream', 'Beverage', 'Other'] as const;

const EMPTY_FORM = { name: '', company: '', email: '', volume: '', application: '', message: '' };
type FormKey = keyof typeof EMPTY_FORM;

export const Partnerships = () => {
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
      volume: missing(form.volume, 'Enter your estimated annual volume.'),
      application: missing(form.application, 'Choose an application.'),
      message: missing(form.message, 'Enter your brief.'),
    });
    setErrors(wrong);
    setError(null);
    if (Object.keys(wrong).length) { focusFirstInvalid(); return; }
    setSubmitting(true);
    try {
      const res = await fetch(`${API_URL}/api/enquiry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'partnerships' satisfies EnquirySource,
          name: form.name,
          email: form.email,
          organisation: form.company,
          application: form.application,
          message: `Annual volume: ${form.volume || '(not specified)'}\n\n${form.message}`,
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
              Partnerships & Innovation
            </p>
            <h1 className="text-5xl md:text-7xl lg:text-8xl mb-8 leading-[0.95]">
              Innovations<br />
              <span className="italic">for food makers.</span>
            </h1>
            <p className="text-lg md:text-xl text-brand-ink/70 leading-relaxed font-display italic max-w-2xl mb-10">
              From concept to production, we partner with brands to co-create scalable ingredient solutions, from custom cocoa blends to ready-to-use mixes.
            </p>
            <a
              href="#discuss"
              className="btn-primary !px-8 !py-4"
            >
              Discuss a project <ArrowRight size={14} />
            </a>
          </div>
          <div className="lg:col-span-5 hidden lg:block">
            <motion.div
              initial={{ opacity: 0, scale: 1.05 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 1.4 }}
              className="aspect-[4/5] overflow-hidden bg-brand-surface"
            >
              <img
                src="https://images.unsplash.com/photo-1556909114-f6e7ad7d3136?auto=format&fit=crop&q=85&w=1000"
                alt="R&D facility"
                className="w-full h-full object-cover grayscale-[0.3]"
              />
            </motion.div>
          </div>
        </div>
      </section>

      {/* OFFERINGS */}
      <section className="px-6 md:px-12 lg:px-20 py-24 border-b border-brand-ink/10">
        <div className="max-w-7xl mx-auto">
          <header className="mb-16 max-w-3xl">
            <p className="text-[10px] uppercase tracking-[0.3em] text-brand-leaf font-bold mb-4">What We Offer</p>
            <h2 className="text-4xl md:text-6xl mb-6">Built for brands.</h2>
            <p className="text-lg text-brand-ink/65 leading-relaxed font-display italic">
              Four pillars of co-creation, backed by hands-on R&D and application support.
            </p>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-brand-ink/10 border border-brand-ink/10">
            {OFFERINGS.map((o, i) => (
              <motion.article
                key={o.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1, duration: 0.6 }}
                className="bg-brand-paper p-8 md:p-12 group hover:bg-brand-surface/30 transition-colors"
              >
                <div className="w-12 h-12 border border-brand-ink/20 group-hover:border-brand-leaf group-hover:bg-brand-leaf group-hover:text-brand-paper transition-all duration-500 flex items-center justify-center mb-6">
                  <o.icon size={20} strokeWidth={1.5} />
                </div>
                <h3 className="text-2xl mb-3">{o.title}</h3>
                <p className="text-base text-brand-ink/65 leading-relaxed font-display italic">{o.description}</p>
              </motion.article>
            ))}
          </div>
        </div>
      </section>

      {/* INDUSTRIES */}
      <section className="px-6 md:px-12 lg:px-20 py-24 border-b border-brand-ink/10 bg-brand-surface">
        <div className="max-w-7xl mx-auto">
          <header className="mb-14 text-center max-w-2xl mx-auto">
            <p className="text-[10px] uppercase tracking-[0.3em] text-brand-leaf font-bold mb-4">Industries We Serve</p>
            <h2 className="text-4xl md:text-6xl">Where we work.</h2>
          </header>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {INDUSTRIES.map((ind, i) => (
              <motion.div
                key={ind.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.08, duration: 0.6 }}
                className="bg-brand-paper p-8 border border-brand-ink/10 hover:border-brand-ink/30 transition-all"
              >
                <ind.icon size={28} strokeWidth={1.5} className="text-brand-leaf mb-6" />
                <h3 className="text-xl mb-3 leading-tight">{ind.title}</h3>
                <p className="text-[10px] uppercase tracking-widest text-brand-muted font-bold">{ind.stat}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* PROCESS */}
      <section className="px-6 md:px-12 lg:px-20 py-24 border-b border-brand-ink/10">
        <div className="max-w-7xl mx-auto">
          <header className="mb-16 max-w-3xl">
            <p className="text-[10px] uppercase tracking-[0.3em] text-brand-leaf font-bold mb-4">Our Process</p>
            <h2 className="text-4xl md:text-6xl mb-6">Brief → Scale in five.</h2>
            <p className="text-lg text-brand-ink/65 leading-relaxed font-display italic">
              A repeatable, transparent path, typically 3-6 months from first conversation to commercial launch.
            </p>
          </header>

          <div className="relative">
            <div className="absolute left-[34px] md:left-1/2 top-0 bottom-0 w-px bg-brand-ink/10 md:-translate-x-1/2" />
            <ul className="space-y-12">
              {PROCESS.map((step, i) => (
                <motion.li
                  key={step.num}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.08, duration: 0.6 }}
                  className={`relative flex flex-col md:flex-row gap-6 items-start ${i % 2 === 1 ? 'md:flex-row-reverse md:text-right' : ''}`}
                >
                  {/* Diamond node */}
                  <div className="absolute left-[34px] md:left-1/2 w-4 h-4 rotate-45 bg-brand-leaf -translate-x-1/2 top-3" />
                  <div className="md:w-1/2 pl-20 md:pl-0 md:px-12">
                    <p className="text-[10px] uppercase tracking-[0.3em] text-brand-leaf font-bold mb-2">Step {step.num}</p>
                    <h3 className="text-3xl mb-3">{step.title}</h3>
                    <p className="text-base text-brand-ink/65 leading-relaxed font-display italic max-w-md">
                      {step.desc}
                    </p>
                  </div>
                  <div className="md:w-1/2" />
                </motion.li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* CONTACT FORM */}
      <section id="discuss" className="px-6 md:px-12 lg:px-20 py-24 bg-brand-ink text-brand-paper">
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
              <h2 className="text-5xl mb-6 text-brand-paper">Brief received.</h2>
              <p className="text-lg text-brand-paper/70 leading-relaxed font-display italic max-w-md mx-auto">
                {PARTNERSHIPS_AUTO_REPLY}
              </p>
            </motion.div>
          ) : (
            <>
              <header className="text-center mb-14">
                <p className="text-[10px] uppercase tracking-[0.3em] text-brand-leaf font-bold mb-4">Discuss a Project</p>
                <h2 className="text-4xl md:text-5xl mb-4 text-brand-paper">Tell us what you're building.</h2>
                <p className="text-lg text-brand-paper/70 font-display italic">
                  Volume, application, timing, the more context, the faster we can match you to the right specialist.
                </p>
              </header>

              <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-8">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
                  <FormField onDark label="Your name (required)" name="name" autoComplete="name" required value={form.name} onChange={set('name')} error={errors.name} />
                  <FormField onDark label="Company (required)" name="organization" autoComplete="organization" required value={form.company} onChange={set('company')} error={errors.company} />
                  <FormField onDark label="Work email (required)" name="email" type="email" inputMode="email" autoComplete="email" required value={form.email} onChange={set('email')} error={errors.email} />
                  <FormField onDark label="Est. annual volume (required)" name="volume" autoComplete="off" required value={form.volume} onChange={set('volume')} placeholder="e.g. 5 tonnes / yr" error={errors.volume} />
                </div>

                <FormSelect onDark label="Application (required)" name="application" required options={APPLICATIONS} value={form.application} onChange={set('application')} error={errors.application} />

                <FormTextArea
                  onDark
                  label="Brief (required)"
                  name="message"
                  required
                  value={form.message}
                  onChange={set('message')}
                  placeholder="Tell us what you're building, target launch date, sensory profile, anything else relevant…"
                  error={errors.message}
                />

                {error && <p role="alert" className="text-sm text-red-300 text-center">{error}</p>}
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-4 rounded-full bg-white text-brand-forest font-semibold flex items-center justify-center gap-2 hover:bg-brand-band transition-colors disabled:opacity-50"
                >
                  {submitting ? 'Sending…' : <>Submit brief <Send size={14} /></>}
                </button>
                <EnquiryPrivacyLine onDark className="text-center" />
              </form>
            </>
          )}
        </div>
      </section>

      {/* CTA */}
      <section className="px-6 md:px-12 lg:px-20 py-20 text-center">
        <p className="text-[10px] uppercase tracking-widest text-brand-muted font-bold mb-4">Already in the network?</p>
        <Link
          to="/auth"
          className="text-2xl font-display italic text-brand-leaf hover:underline"
        >
          Login to your partner portal →
        </Link>
      </section>
    </div>
  );
};
