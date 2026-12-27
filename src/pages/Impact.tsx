import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { Leaf, Handshake, Eye, ArrowRight, Network } from 'lucide-react';
import { look } from '../components/businessPageLook';

/**
 * /impact — our commitments page.
 *
 * Soft-launch honest: COCO36 is early, so we publish the STANDARDS we hold
 * ourselves to, not fabricated metrics or testimonials. Numbers are shared
 * only once they are measured. No vanity numbers before they're true.
 */

const COMMITMENTS = [
  {
    icon: Leaf,
    title: 'Regenerative farming',
    description: 'We prefer growers who look after their soil.',
  },
  {
    icon: Handshake,
    title: 'Direct partnerships',
    description: 'Direct from named farms and makers, never anonymous brokers.',
  },
  {
    icon: Eye,
    title: 'Traceability',
    description: 'We record every lot we receive.',
  },
];

const PRINCIPLES = [
  { n: '01', t: 'Source direct', d: 'We buy from named estates and collectives, not anonymous commodity channels, so the people who grew it are part of the story.' },
  { n: '02', t: 'Measured, not estimated', d: 'No estimates made to look good.' },
];

export const Impact = () => {
  return (
    <div className="bg-brand-paper">
      {/* HERO */}
      <section className={look.hero}>
        <div className={look.container}>
          <p className={`${look.eyebrow} mb-4`}>
            Our commitments
          </p>
          <h1 className={`${look.h1} mb-6`}>
            Impact from<br />
            the ground up.
          </h1>
          <p className={`${look.lede} max-w-2xl`}>
            We're building COCO36 to measure success in soil health and fair farmer income. Not just kilos shipped.
          </p>
        </div>
      </section>

      {/* HONEST NOTE */}
      <section className={`${look.section} bg-brand-forest text-brand-paper`}>
        <div className={look.container}>
          <p className="text-lg md:text-xl leading-relaxed max-w-3xl">
            We're early. Rather than publish numbers we can't yet stand behind, we're sharing the
            standards we hold ourselves to from day one. We share numbers only once they are
            measured.
          </p>
        </div>
      </section>

      {/* COMMITMENTS */}
      <section className={`${look.section} border-b border-brand-line`}>
        <div className={look.container}>
          <header className="mb-10 md:mb-12 max-w-3xl">
            <p className={`${look.eyebrow} mb-3`}>What we hold ourselves to</p>
            <h2 className={`${look.h2} mb-4`}>Three commitments.</h2>
            <p className={look.lede}>
              Every commercial decision is weighed against these.
            </p>
          </header>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {COMMITMENTS.map((c, i) => (
              <motion.article
                key={c.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1, duration: 0.6 }}
                className={look.card}
              >
                <div className={look.icon}>
                  <c.icon size={20} strokeWidth={1.5} aria-hidden />
                </div>
                <h3 className={`${look.h3} mb-2`}>{c.title}</h3>
                <p className={look.body}>
                  {c.description}
                </p>
              </motion.article>
            ))}
          </div>
        </div>
      </section>

      {/* HOW WE WORK */}
      <section className={`${look.section} bg-brand-surface`}>
        <div className={look.container}>
          <header className="mb-10 md:mb-12 max-w-3xl">
            <p className={`${look.eyebrow} mb-3`}>How we work with origin</p>
            <h2 className={look.h2}>From farm to your kitchen.</h2>
          </header>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {PRINCIPLES.map((p, i) => (
              <motion.div
                key={p.n}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.08, duration: 0.6 }}
                className={look.card}
              >
                <p className={`${look.eyebrow} mb-3`}>{p.n}</p>
                <h3 className={`${look.h3} mb-2`}>{p.t}</h3>
                <p className={look.body}>{p.d}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className={look.section}>
        <div className={look.container}>
          <h2 className={`${look.h2} mb-6`}>See it for yourself.</h2>
          <div className="flex flex-wrap items-center gap-4">
            <Link to="/36-steps" className="btn-primary !px-8 !py-4">
              <Network size={15} aria-hidden /> Read about our 36 steps
            </Link>
            <Link to="/" className="inline-flex items-center gap-2 text-sm font-medium text-brand-forest border border-brand-line rounded-full px-7 py-4 hover:border-brand-forest transition-colors">
              Shop ingredients <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
};
