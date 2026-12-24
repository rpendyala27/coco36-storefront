import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChefHat, Factory, Sprout, Truck } from 'lucide-react';
import { ACTORS, PHASES, type Step, type StepActor } from '../data/thirtySixSteps';
import { Coco36Seal } from '../components/Coco36Seal';
import { PhaseScene, StepScene } from '../components/ThirtySixScenes';
import './ThirtySixSteps.css';

/**
 * The 36 Steps page: six phases, each opened by a dark header band with its
 * drawn scene, and under it, on white, its six steps, each with its own small
 * picture, its approved words and who does it. Every step is on the page and
 * in view; nothing plays by itself and there is nothing to operate.
 *
 * The section ids (#origin … #kitchen) are deep-link targets (links already
 * shared and indexed): do not rename them.
 *
 * Spacing is one scale, in px: 4, 8, 12 inside a step; 16 or 24 between a
 * step's picture and its words and between a phase's header and its steps;
 * 20 or 40 between a phase header's words and its scene; 24 or 32 round a
 * phase's header; 48 or 64 between phases; 64 or 96 around page sections.
 */

const pad = (n: number) => String(n).padStart(2, '0');
const PAGE_X = 'px-5 md:px-12 lg:px-20';

const ICONS = { grower: Sprout, maker: Factory, courier: Truck, you: ChefHat };

/** An actor's picture. COCO36's is its own mark, from the file: never redrawn. */
function ActorIcon({ id, size = 16 }: { id: StepActor; size?: number }) {
  if (id === 'coco36') {
    return <img src="/coco36-floral-48.png" alt="" width={size} height={size} loading="lazy" className="shrink-0" style={{ width: size, height: size }} />;
  }
  const Icon = ICONS[id];
  return <Icon size={size} strokeWidth={2} aria-hidden="true" className="shrink-0" />;
}

/** Who does a step, in words. */
function DoneBy({ step }: { step: Step }) {
  return (
    <span className="eyebrow inline-flex flex-wrap items-center gap-x-2 text-brand-forest">
      <span className="font-semibold">Done by </span>
      {ACTORS.filter((a) => step.by.includes(a.id)).map((a, i) => (
        // One piece per name: its icon, and the slash before a second name, wrap with it, never alone.
        <span key={a.id} data-by={a.id} className="inline-flex flex-wrap items-center gap-x-2">
          {i > 0 ? ' / ' : null}
          <ActorIcon id={a.id} size={14} />
          {a.label}
        </span>
      ))}
    </span>
  );
}

const delay = (ms: number) => ({ '--d': `${ms}ms` }) as React.CSSProperties;

// React.FC, as elsewhere in src/: the repo has no React types, so only an FC takes `key`.
const StepRow: React.FC<{ step: Step }> = ({ step }: { step: Step }) => (
  <li data-step={step.number} className="grid grid-cols-[88px_minmax(0,1fr)] items-start gap-x-4 py-4 md:grid-cols-[128px_minmax(0,1fr)] md:gap-x-6">
    {/* The step's picture. Decoration: the words beside it say the step. Its column is in px, so a
        reader's larger text goes to the words, not the picture; a word too long for them breaks. */}
    <div aria-hidden="true" className="overflow-hidden rounded-xl bg-brand-band">
      <StepScene n={step.number} />
    </div>
    <div className="break-words">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className="font-mono text-sm font-medium tabular-nums text-brand-leaf">{pad(step.number)}</span>
        <h3 className="min-w-0 text-lg leading-snug">{step.title}</h3>
      </div>
      <p className="mt-1 max-w-[60ch] text-base leading-relaxed text-brand-ink/80">{step.description}</p>
      <p className="mt-2"><DoneBy step={step} /></p>
    </div>
  </li>
);

export const ThirtySixSteps = () => (
    <div className="bg-brand-paper">
      <section className={`bg-brand-band pb-10 pt-28 md:pb-16 ${PAGE_X}`}>
        <div className="mx-auto max-w-6xl">
          <h1 className="steps-rise text-[clamp(2.25rem,6vw,4rem)] leading-[1.02] text-brand-forest-deep">
            The <span className="text-brand-gold-deep">36</span>-step journey from crop to craft.
          </h1>
          <p className="steps-rise mt-4 max-w-4xl text-lg leading-relaxed text-brand-forest" style={delay(80)}>
            Six phases, thirty-six steps. Follow a lot from the grower to your kitchen and see who does each one.
          </p>
        </div>
      </section>

      <div className={`pb-12 md:pb-20 ${PAGE_X}`}>
        <div className="mx-auto max-w-6xl">
          {PHASES.map((phase) => (
            <section key={phase.id} id={phase.id} className="scroll-mt-24 pt-12 first:pt-0 md:pt-16 md:first:pt-12">
              {/* A phase opens on the dark ground, edge to edge on a phone, so it cannot be read as one more step (Rohan, 23 Dec 2026). Its steps follow on white. */}
              <header className="-mx-5 grid gap-5 bg-brand-forest px-5 py-6 md:mx-0 md:grid-cols-[minmax(0,1fr)_18rem] md:items-center md:gap-10 md:rounded-2xl md:p-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:px-10">
                <div className="min-w-0">
                  <h2 className="text-[1.75rem] leading-[1.1] text-white md:text-4xl">
                    <span className="mb-2 block font-display text-sm font-bold uppercase tracking-[0.1em] text-brand-lime">
                      Phase <span>{phase.number}</span>
                    </span>
                    <span className="sr-only">: </span>
                    {phase.title}
                  </h2>
                  <p className="mt-2 font-mono text-sm text-brand-band">{phase.subtitle}</p>
                </div>
                <PhaseScene id={phase.id} className="w-full" />
              </header>
              <ol role="list" start={phase.steps[0].number} className="mt-4 grid gap-x-12 md:mt-6 lg:grid-cols-2">
                {phase.steps.map((step) => <StepRow key={step.number} step={step} />)}
              </ol>
            </section>
          ))}
        </div>
      </div>

      <section className={`border-t border-brand-ink/10 bg-brand-surface py-16 md:py-24 ${PAGE_X}`}>
        <div className="mx-auto max-w-4xl text-center">
          <div className="mb-8 flex justify-center text-brand-forest">
            <Coco36Seal size={104} />
          </div>
          <h2 className="mb-6 text-4xl md:text-5xl">One standard, every lot.</h2>
          <p className="mx-auto mb-8 max-w-2xl text-lg leading-relaxed text-brand-ink/75">
            From the grower who raised it to the kitchen where you finish it, this is the framework every COCO36 ingredient is held to, whichever category it belongs to.
          </p>
          <div className="flex flex-col justify-center gap-4 sm:flex-row">
            <Link to="/shop" className="btn-primary !px-8 !py-4">
              Shop ingredients <ArrowRight size={14} aria-hidden="true" />
            </Link>
            <Link to="/impact" className="btn-ghost !px-8 !py-4">
              Our commitments
            </Link>
          </div>
        </div>
      </section>
    </div>
);
