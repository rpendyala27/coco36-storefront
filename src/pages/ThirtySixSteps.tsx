import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUp, ChefHat, Factory, Sprout, Truck } from 'lucide-react';
import { ACTORS, PHASES, type Step, type StepActor } from '../data/thirtySixSteps';
import { Coco36Seal } from '../components/Coco36Seal';
import { HandScene, PhaseScene } from '../components/ThirtySixScenes';
import './ThirtySixSteps.css';

/**
 * The 36 Steps page: one ingredient's story, told as a lot changing hands.
 * Five lanes (grower, maker, COCO36, courier, you) run down the page and a
 * single thread passes through the lane of whoever does each step, so the page
 * shows who is responsible as well as what happens. The hero draws the five
 * hands on one thread, in lane order; the list below is the same thread, one
 * step per row, and each phase opens with a scene of where the lot is by then.
 *
 * Every step is in the markup and visible without hover, tap or script. The
 * section ids (#origin … #kitchen) are deep-link targets from the homepage
 * hero tiles: do not rename them.
 *
 * Spacing is one scale, in px: 4, 8, 12 inside a step or a control; 24 above
 * and below each step (so 48 from one step to the next); 32 between the hero's
 * blocks and inside its band on a phone, 64 from md; 96 from the last step of a
 * phase to the next phase's scene (24 + 72); 64 or 96 around page sections.
 */

const STEPS = PHASES.flatMap((p) => p.steps);
const LANE = Object.fromEntries(ACTORS.map((a, i) => [a.id, i])) as Record<StepActor, number>;
const pad = (n: number) => String(n).padStart(2, '0');

// The rail is five lanes wide. --pitch is the lane width; everything in a rail
// is placed by lane, so the thread lines up from row to row at every width.
const RAIL = 'relative w-[calc(var(--pitch)*5)] [--pitch:12px] md:[--pitch:32px] lg:[--pitch:40px]';
const laneX = (lane: number) => ({ left: `calc(${lane + 0.5} * var(--pitch))` });
// Node centre, measured from the top of a step's row: the row's 24px padding
// plus half of the title's first line, so each node sits beside its title.
const NODE_Y = 'top-9';
const NODE = 'size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 md:size-3.5';
const GRID = 'grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 md:gap-x-8 lg:grid-cols-[17rem_auto_minmax(0,1fr)]';
const PAGE_X = 'px-5 md:px-12 lg:px-20';
// How far down the viewport (%) a step counts as reached. The thread's ink
// (.steps-ink in ThirtySixSteps.css) is drawn up to the same line.
const READING_LINE = 45;

// The thread is drawn twice: a pale track that is always there, and the ink
// over it, which follows the reader down the page where the browser can.
const TONE = {
  track: { line: 'bg-brand-leaf/25', stroke: 'stroke-brand-leaf/25', dash: 'border-brand-leaf/25', node: 'border-brand-leaf/30 bg-white', node2: 'border-brand-leaf/30 bg-white' },
  ink: { line: 'bg-brand-leaf', stroke: 'stroke-brand-leaf', dash: 'border-brand-leaf', node: 'border-brand-leaf bg-brand-leaf', node2: 'border-brand-leaf bg-white' },
};
type Tone = (typeof TONE)[keyof typeof TONE];

const ICONS = { grower: Sprout, maker: Factory, courier: Truck, you: ChefHat };

/** A lane's picture. COCO36's is its own mark, from the file: never redrawn. */
function ActorIcon({ id, size = 16 }: { id: StepActor; size?: number }) {
  if (id === 'coco36') {
    return <img src="/coco36-floral-48.png" alt="" width={size} height={size} loading="lazy" className="shrink-0" style={{ width: size, height: size }} />;
  }
  const Icon = ICONS[id];
  return <Icon size={size} strokeWidth={2} aria-hidden="true" className="shrink-0" />;
}

function LaneGuides({ follow }: { follow: StepActor | null }) {
  return ACTORS.map((a, lane) => (
    <span
      key={a.id}
      style={laneX(lane)}
      className={`absolute inset-y-0 w-px -translate-x-1/2 transition-colors duration-150 ${follow === a.id ? 'bg-brand-forest/60' : 'bg-brand-ink/10'}`}
    />
  ));
}

const delay = (ms: number) => ({ '--d': `${ms}ms` }) as React.CSSProperties;

/**
 * The hero: the five hands the lot passes through, drawn left to right in lane
 * order on one thread. Each is also the switch that picks out its steps down
 * the page. On a phone they wrap, three then two, like a line of text.
 */
function Hands({ follow, onFollow }: { follow: StepActor | null; onFollow: (actor: StepActor | null) => void }) {
  return (
    <div role="group" aria-labelledby="follow-label" className="mt-3 grid grid-cols-6 gap-y-2 md:grid-cols-5">
      {ACTORS.map((a, i) => {
        const on = follow === a.id;
        const count = STEPS.filter((s) => s.by.includes(a.id)).length;
        // The thread starts at the first hand and stops at the last.
        const run = i === 0 ? 'left-1/2 right-0' : i === ACTORS.length - 1 ? 'left-0 right-1/2' : 'inset-x-0';
        return (
          <button
            key={a.id}
            type="button"
            aria-pressed={on}
            onClick={() => onFollow(on ? null : a.id)}
            className={`steps-rise rounded-xl pb-3 pt-3 transition-colors duration-150 md:col-span-1 ${i < 3 ? 'col-span-2' : 'col-span-3'} ${on ? 'bg-white' : 'hover:bg-white/60'}`}
            style={delay(160 + i * 70)}
          >
            <span className="block" aria-hidden="true">
              <HandScene id={a.id} className="mx-auto h-20 w-auto max-w-full md:h-24 lg:h-32 xl:h-42" />
              <span className="relative mt-3 block h-3.5">
                <span className={`steps-run absolute top-1/2 h-0.5 -translate-y-1/2 bg-brand-leaf ${run}`} style={delay(600 + i * 200)} />
                <span
                  className={`sc sc-pop absolute left-1/2 top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-brand-leaf transition-colors duration-150 ${on ? 'bg-white' : 'bg-brand-leaf'}`}
                  style={delay(700 + i * 200)}
                />
              </span>
            </span>
            <span className="mt-3 flex flex-col items-center gap-1">
              {/* The same pill as each step's "Done by" tag, so a hand and its steps read as one thing. */}
              <span className={`eyebrow inline-flex items-center gap-2 rounded-sm px-2 py-0.5 transition-colors duration-150 ${on ? 'bg-brand-forest text-white' : 'text-brand-forest'}`}>
                <ActorIcon id={a.id} size={14} />
                {a.label}
              </span>
              <span className="font-mono text-xs text-brand-forest">{count} {count === 1 ? 'step' : 'steps'}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Sticky phase links with a tick per step: filled once you have read past it. */
function PhaseNav() {
  const [step, setStep] = useState(0);        // last step whose top has passed the reading line
  const [phaseId, setPhaseId] = useState(''); // last phase whose top has passed it

  useEffect(() => {
    const rows = [...document.querySelectorAll<HTMLElement>('[data-step]')];
    const sections = PHASES.map((p) => document.getElementById(p.id)).filter((el): el is HTMLElement => el !== null);
    const sync = () => {
      const line = (window.innerHeight * READING_LINE) / 100;
      let s = 0;
      for (const row of rows) {
        if (row.getBoundingClientRect().top > line) break;
        s = Number(row.dataset.step);
      }
      let id = '';
      for (const section of sections) {
        if (section.getBoundingClientRect().top > line) break;
        id = section.id;
      }
      setStep(s);
      setPhaseId(id);
    };
    // Fires only when a row or phase crosses the reading line, not on every scroll frame.
    const io = new IntersectionObserver(sync, { rootMargin: `0px 0px -${100 - READING_LINE}% 0px` });
    for (const el of [...rows, ...sections]) io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    // Not pinned on a short screen (a phone on its side), where it and the site header would take a third of the view.
    <nav aria-label="Phases" className={`sticky top-20 z-20 border-b border-brand-line bg-white [@media(max-height:480px)]:static ${PAGE_X}`}>
      <ul className="mx-auto grid max-w-6xl grid-cols-6">
        {PHASES.map((p) => {
          const here = p.id === phaseId;
          return (
            <li key={p.id}>
              <a
                href={`#${p.id}`}
                aria-current={here ? 'location' : undefined}
                className={`flex h-full min-h-12 flex-col justify-between gap-2 py-2 pr-2 transition-colors duration-150 ${here ? 'text-brand-leaf' : 'text-brand-forest'}`}
              >
                <span className="leading-tight">
                  <span className="font-display text-sm font-extrabold">
                    <span className="sr-only">Phase </span>{p.number}
                  </span>
                  <span className="sr-only">:</span>
                  <span className="sr-only text-xs font-semibold lg:not-sr-only"> {p.title}</span>
                </span>
                <span className="flex gap-0.5" aria-hidden="true">
                  {p.steps.map((s) => (
                    <span
                      key={s.number}
                      className={`h-1 max-w-4 flex-1 rounded-full transition-colors duration-150 ${s.number <= step ? 'bg-brand-leaf' : 'bg-brand-ink/15'}`}
                    />
                  ))}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** One step's piece of the thread: the stub into its node, the node(s), and the curve on to the next step's lane. */
function RowThread({ step, next, tone }: { step: Step; next: Step | undefined; tone: Tone }) {
  const lanes = step.by.map((a) => LANE[a]);
  const x = lanes[0] + 0.5;
  const nextX = next ? LANE[next.by[0]] + 0.5 : 0.5;
  return (
    <>
      {step.number > 1 ? <span style={laneX(lanes[0])} className={`absolute top-0 h-9 w-0.5 -translate-x-1/2 ${tone.line}`} /> : null}
      {/* Stretched to the row: the thread leaves this step's lane and arrives in the next step's. */}
      <svg viewBox="0 0 5 100" preserveAspectRatio="none" className={`absolute inset-x-0 top-9 h-[calc(100%-2.25rem)] w-full overflow-visible fill-none stroke-2 ${tone.stroke}`}>
        {next
          ? <path d={`M ${x} 0 C ${x} 55, ${nextX} 45, ${nextX} 100`} vectorEffect="non-scaling-stroke" />
          // After step 36 the thread turns back toward the grower: the next harvest.
          : <path d={`M ${x} 0 C ${x} 70, ${nextX} 40, ${nextX} 100`} strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />}
      </svg>
      {lanes.length > 1 ? (
        <span
          style={{ left: `calc(${Math.min(...lanes) + 0.5} * var(--pitch))`, width: `calc(${Math.abs(lanes[0] - lanes[1])} * var(--pitch))` }}
          className={`absolute ${NODE_Y} h-0.5 -translate-y-1/2 ${tone.line}`}
        />
      ) : null}
      {lanes.map((lane, k) => (
        <span key={lane} style={laneX(lane)} className={`absolute ${NODE_Y} ${NODE} ${k === 0 ? tone.node : tone.node2}`} />
      ))}
    </>
  );
}

type StepRowProps = { step: Step; next: Step | undefined; follow: StepActor | null };
// React.FC, as elsewhere in src/: the repo has no React types, so only an FC takes `key`.
const StepRow: React.FC<StepRowProps> = ({ step, next, follow }: StepRowProps) => {
  const lit = follow !== null && step.by.includes(follow);
  const actors = ACTORS.filter((a) => step.by.includes(a.id)); // lane order

  return (
    <li
      data-step={step.number}
      className={`-mx-5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 px-5 transition-colors duration-150 md:-mx-6 md:gap-x-8 md:px-6 ${lit ? 'bg-brand-band' : ''}`}
    >
      <div className={RAIL} aria-hidden="true">
        <LaneGuides follow={follow} />
        <RowThread step={step} next={next} tone={TONE.track} />
        <div className="steps-ink absolute inset-0">
          <RowThread step={step} next={next} tone={TONE.ink} />
        </div>
      </div>
      <div className="py-6">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span className={`font-mono text-sm font-medium tabular-nums transition-colors duration-150 ${lit ? 'text-brand-forest' : 'text-brand-leaf'}`}>{pad(step.number)}</span>
          <h3 className="text-lg leading-snug md:text-xl md:leading-tight">{step.title}</h3>
        </div>
        <p className="mt-2 max-w-[60ch] text-base leading-relaxed text-brand-ink/80">{step.description}</p>
        <p className="mt-3">
          {/* The pill's box is always there, so picking an actor never moves the text. */}
          <span className={`eyebrow -ml-2 inline-flex flex-wrap items-center gap-x-2 rounded-sm px-2 py-0.5 transition-colors duration-150 ${lit ? 'bg-brand-forest text-white' : 'text-brand-forest'}`}>
            <span className="sr-only">Done by </span>
            {actors.map((a, i) => (
              <React.Fragment key={a.id}>
                {i > 0 ? ' / ' : null}
                <ActorIcon id={a.id} size={14} />
                {a.label}
              </React.Fragment>
            ))}
          </span>
        </p>
      </div>
    </li>
  );
};

export const ThirtySixSteps = () => {
  // Which actor's steps are picked out. Highlighting adds emphasis; nothing is dimmed or hidden.
  const [follow, setFollow] = useState<StepActor | null>(null);

  return (
    <div className="bg-brand-paper">
      <section className={`bg-brand-band pb-8 pt-28 md:pb-16 md:pt-36 ${PAGE_X}`}>
        <div className="mx-auto max-w-6xl">
          <h1 className="steps-rise max-w-4xl text-[clamp(2.25rem,7vw,5rem)] leading-[1.02] text-brand-forest-deep">
            The <span className="text-brand-gold-deep">36</span>-step journey from crop to craft.
          </h1>
          <p className="steps-rise mt-6 max-w-2xl text-lg leading-relaxed text-brand-forest md:text-xl" style={delay(80)}>
            Six phases, thirty-six steps. Follow a lot from the grower to your kitchen and see who does each one.
          </p>
          <p id="follow-label" className="steps-rise mt-12 font-display text-sm font-bold text-brand-forest md:mt-16" style={delay(160)}>
            Highlight steps by
          </p>
          <Hands follow={follow} onFollow={setFollow} />
          <p className="steps-rise mt-6 text-sm text-brand-forest" style={delay(510)}>
            Down the page, the thread keeps these five lanes in the same order, left to right.
          </p>
        </div>
      </section>

      <PhaseNav />

      <div className={PAGE_X}>
        <div className="mx-auto max-w-6xl">
          {PHASES.map((phase, i) => {
            const firstLane = LANE[phase.steps[0].by[0]];
            return (
              <section key={phase.id} id={phase.id} className={`${GRID} scroll-mt-36`}>
                <header className="col-start-2 row-start-1 pb-6 pt-18 lg:col-start-1 lg:row-span-2">
                  <div className="lg:sticky lg:top-40">
                    <PhaseScene id={phase.id} className="mb-6 max-w-[17rem]" />
                    <h2 className="text-3xl leading-[1.1] md:text-4xl">
                      <span className="mb-1 flex items-baseline gap-2 font-display text-brand-leaf">
                        <span className="text-sm font-bold uppercase tracking-[0.1em]">Phase </span>
                        <span className="text-5xl font-extrabold md:text-6xl">{phase.number}</span>
                      </span>
                      <span className="sr-only">: </span>
                      {phase.title}
                    </h2>
                    <p className="mt-2 font-mono text-sm text-brand-muted">{phase.subtitle}</p>
                  </div>
                </header>
                {/* Carries the thread past the phase heading, in the lane of the phase's first step. */}
                <div className={`${RAIL} col-start-1 row-start-1 lg:col-start-2 lg:h-18`} aria-hidden="true">
                  <LaneGuides follow={follow} />
                  {i > 0 ? (
                    <>
                      <span style={laneX(firstLane)} className={`absolute inset-y-0 w-0.5 -translate-x-1/2 ${TONE.track.line}`} />
                      <span style={laneX(firstLane)} className={`steps-ink absolute inset-y-0 w-0.5 -translate-x-1/2 ${TONE.ink.line}`} />
                    </>
                  ) : null}
                  {/* Lane headers, where the lanes are wide enough to hold them. */}
                  {ACTORS.map((a, lane) => (
                    <span
                      key={a.id}
                      style={laneX(lane)}
                      className={`absolute top-6 hidden size-6 -translate-x-1/2 items-center justify-center rounded-full transition-colors duration-150 md:flex ${follow === a.id ? 'bg-brand-forest text-white' : 'bg-white text-brand-forest'}`}
                    >
                      <ActorIcon id={a.id} size={14} />
                    </span>
                  ))}
                </div>
                <ol role="list" start={phase.steps[0].number} className="col-span-2 row-start-2 lg:col-start-2">
                  {phase.steps.map((step) => (
                    <StepRow key={step.number} step={step} next={STEPS[step.number]} follow={follow} />
                  ))}
                </ol>
              </section>
            );
          })}

          <div className={`${GRID} pb-16 md:pb-24`}>
            <div className={`${RAIL} lg:col-start-2`} aria-hidden="true">
              <span style={laneX(0)} className={`absolute top-0 h-9 -translate-x-1/2 border-l-2 border-dashed ${TONE.track.dash}`} />
              <span style={laneX(0)} className={`absolute ${NODE_Y} ${NODE} ${TONE.track.node2}`} />
              <div className="steps-ink absolute inset-0">
                <span style={laneX(0)} className={`absolute top-0 h-9 -translate-x-1/2 border-l-2 border-dashed ${TONE.ink.dash}`} />
                <span style={laneX(0)} className={`absolute ${NODE_Y} ${NODE} ${TONE.ink.node2}`} />
              </div>
            </div>
            {/* 14px: the node's 36px less half of the 44px link, so the link sits beside the node. */}
            <p className="pt-3.5">
              <a href="#origin" className="inline-flex min-h-11 items-center gap-2 font-display font-bold text-brand-leaf underline underline-offset-4">
                Back to step 01 <ArrowUp size={16} aria-hidden="true" />
              </a>
            </p>
          </div>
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
};
