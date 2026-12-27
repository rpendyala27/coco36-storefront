import type React from 'react';
import { useState } from 'react';
import { motion } from 'motion/react';
import { API_URL } from '../lib/supabase';
import { PARTNERSHIPS_AUTO_REPLY, type EnquirySource } from '../content/enquiryCopy';
import {
  Beaker, Layers, Tag, Cpu, ArrowRight, Building2, IceCream, CookingPot, Wine, Send, Check,
} from 'lucide-react';
import { FormField } from '../components/FormField';
import { FormSelect, FormTextArea } from '../components/FormControls';
import { EnquiryPrivacyLine } from '../components/EnquiryPrivacyLine';
import { EnquirySent } from '../components/EnquirySent';
import { look } from '../components/businessPageLook';
import { LINE_LIMIT, MESSAGE_LIMIT, emailProblem, missing, problems, tooLong, useFirstInvalidFocus } from '../lib/enquiryForm';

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
      message: missing(form.message, 'Enter your brief.') ?? tooLong(form.message),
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
      <section className={look.hero}>
        <div className={look.container}>
          <p className={`${look.eyebrow} mb-4`}>
            Partnerships & Innovation
          </p>
          <h1 className={`${look.h1} mb-6`}>
            Innovations<br />
            for food makers.
          </h1>
          <p className={`${look.lede} max-w-2xl mb-8`}>
            From concept to production, we partner with brands to co-create scalable ingredient solutions, from custom cocoa blends to ready-to-use mixes.
          </p>
          <a
            href="#discuss"
            className="btn-primary !px-8 !py-4"
          >
            Discuss a project <ArrowRight size={14} />
          </a>
        </div>
      </section>

      {/* OFFERINGS */}
      <section className={`${look.section} border-b border-brand-line`}>
        <div className={look.container}>
          <header className="mb-10 md:mb-12 max-w-3xl">
            <p className={`${look.eyebrow} mb-3`}>What We Offer</p>
            <h2 className={`${look.h2} mb-4`}>Built for brands.</h2>
            <p className={look.lede}>
              Four pillars of co-creation, backed by hands-on R&D and application support.
            </p>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {OFFERINGS.map((o, i) => (
              <motion.article
                key={o.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1, duration: 0.6 }}
                className={look.card}
              >
                <div className={look.icon}>
                  <o.icon size={20} strokeWidth={1.5} />
                </div>
                <h3 className={`${look.h3} mb-2`}>{o.title}</h3>
                <p className={look.body}>{o.description}</p>
              </motion.article>
            ))}
          </div>
        </div>
      </section>

      {/* INDUSTRIES */}
      <section className={`${look.section} bg-brand-surface`}>
        <div className={look.container}>
          <header className="mb-10 md:mb-12 max-w-3xl">
            <p className={`${look.eyebrow} mb-3`}>Industries We Serve</p>
            <h2 className={look.h2}>Where we work.</h2>
          </header>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {INDUSTRIES.map((ind, i) => (
              <motion.div
                key={ind.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.08, duration: 0.6 }}
                className={look.card}
              >
                <div className={look.icon}>
                  <ind.icon size={20} strokeWidth={1.5} />
                </div>
                <h3 className={`${look.h3} mb-2`}>{ind.title}</h3>
                <p className="eyebrow">{ind.stat}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* PROCESS */}
      <section className={look.section}>
        <div className={look.container}>
          <header className="mb-10 md:mb-12 max-w-3xl">
            <p className={`${look.eyebrow} mb-3`}>Our Process</p>
            <h2 className={`${look.h2} mb-4`}>Brief → Scale in five.</h2>
            <p className={look.lede}>
              A repeatable, transparent path, typically 3-6 months from first conversation to commercial launch.
            </p>
          </header>

          <div className="relative">
            <div aria-hidden className="absolute left-2 md:left-1/2 top-0 bottom-0 w-px bg-brand-line md:-translate-x-1/2" />
            <ol role="list" className="space-y-10 md:space-y-12">
              {PROCESS.map((step, i) => {
                // On a wide screen the steps take turns either side of the line. A
                // right-hand step is right-aligned, heading and paragraph alike.
                const right = i % 2 === 1;
                return (
                  <motion.li
                    key={step.num}
                    initial={{ opacity: 0, y: 20 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ delay: i * 0.08, duration: 0.6 }}
                    className={`relative flex flex-col md:flex-row gap-6 items-start ${right ? 'md:flex-row-reverse md:text-right' : ''}`}
                  >
                    {/* Diamond node */}
                    <div aria-hidden className="absolute left-2 md:left-1/2 size-4 rotate-45 bg-brand-leaf -translate-x-1/2 top-1" />
                    <div className="md:w-1/2 pl-10 md:px-12">
                      <p className={`${look.eyebrow} mb-2`}>Step {step.num}</p>
                      <h3 className={`${look.h3} mb-2`}>{step.title}</h3>
                      <p className={`${look.body} max-w-md ${right ? 'md:ml-auto' : ''}`}>
                        {step.desc}
                      </p>
                    </div>
                    <div className="hidden md:block md:w-1/2" />
                  </motion.li>
                );
              })}
            </ol>
          </div>
        </div>
      </section>

      {/* CONTACT FORM. The last band of the page, and the footer under it is forest too.
          The footer starts 32px lower (`mt-8` in App.tsx), which between two forest bands
          shows as a white stripe; so this band reaches the footer and ends in a hairline. */}
      <section id="discuss" className={`${look.section} scroll-mt-20 -mb-8 bg-brand-forest text-brand-paper border-b border-brand-paper/15`}>
        <div className={look.container}>
          {submitted ? (
            <EnquirySent className="max-w-2xl py-8">
              <div className={look.sentMark}>
                <Check size={28} strokeWidth={2} />
              </div>
              <h2 className={`${look.h2OnForest} mb-4`}>Brief received.</h2>
              <p className={look.ledeOnForest}>
                {PARTNERSHIPS_AUTO_REPLY}
              </p>
            </EnquirySent>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16">
              <header className="lg:col-span-4">
                <p className={`${look.eyebrowOnForest} mb-3`}>Discuss a Project</p>
                <h2 className={`${look.h2OnForest} mb-4`}>Tell us what you're building.</h2>
                <p className={look.ledeOnForest}>
                  Volume, application, timing, the more context, the faster we can match you to the right specialist.
                </p>
              </header>

              <form ref={formRef} onSubmit={handleSubmit} noValidate className="lg:col-span-8 space-y-8">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
                  <FormField onDark label="Your name (required)" name="name" autoComplete="name" required maxLength={LINE_LIMIT} value={form.name} onChange={set('name')} error={errors.name} />
                  <FormField onDark label="Company (required)" name="organization" autoComplete="organization" required maxLength={LINE_LIMIT} value={form.company} onChange={set('company')} error={errors.company} />
                  <FormField onDark label="Work email (required)" name="email" type="email" inputMode="email" autoComplete="email" required maxLength={LINE_LIMIT} value={form.email} onChange={set('email')} error={errors.email} />
                  <FormField onDark label="Est. annual volume (required)" name="volume" autoComplete="off" required maxLength={LINE_LIMIT} value={form.volume} onChange={set('volume')} placeholder="e.g. 5 tonnes / yr" error={errors.volume} />
                </div>

                <FormSelect onDark label="Application (required)" name="application" required options={APPLICATIONS} value={form.application} onChange={set('application')} error={errors.application} />

                <FormTextArea
                  onDark
                  label="Brief (required)"
                  name="message"
                  required
                  limit={MESSAGE_LIMIT}
                  value={form.message}
                  onChange={set('message')}
                  placeholder="Tell us what you're building, target launch date, sensory profile, anything else relevant…"
                  error={errors.message}
                />

                {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-4 rounded-full bg-white text-brand-forest font-semibold flex items-center justify-center gap-2 hover:bg-brand-band transition-colors disabled:opacity-50"
                >
                  {submitting ? 'Sending…' : <>Submit brief <Send size={14} /></>}
                </button>
                <EnquiryPrivacyLine onDark />
              </form>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
