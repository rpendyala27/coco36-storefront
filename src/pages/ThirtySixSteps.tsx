import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowDown, ArrowRight, ChefHat, ChevronDown, Factory, Pause, Play, Sprout, Truck } from 'lucide-react';
import { ACTORS, PHASES, type Step, type StepActor } from '../data/thirtySixSteps';
import { Coco36Seal } from '../components/Coco36Seal';
import { PhaseScene, StepScene, WheelFace } from '../components/ThirtySixScenes';
import './ThirtySixSteps.css';

/**
 * The 36 Steps page. The hero is a player: one picture per step, riding a
 * wheel that turns at one slow speed, with the words of the step at the top
 * beside it like a slide. It never stops by itself (Rohan, 23 Dec 2026:
 * "continuous flow … like a closed loop", "a circular motion like wheel"): it
 * has a pause button and a slider, holds while it is off screen, and starts
 * paused for a reader who has asked for less motion.
 *
 * The pictures tell it; the words are the "know more". Every step is still in
 * the markup, word for word, in a block per phase under the player that opens
 * with a tap or the keyboard, without script. The block ids (#origin …
 * #kitchen) are deep-link targets from the homepage hero tiles: do not rename
 * them.
 *
 * Spacing is one scale, in px: 4, 8, 12 inside a control or a step; 24 between
 * the player's parts; 32 between the hero's blocks on a phone, 48 from md; 64
 * or 96 around page sections.
 */

const STEPS = PHASES.flatMap((p) => p.steps);
const PHASE_OF = PHASES.flatMap((p) => p.steps.map(() => p)); // by step index
const pad = (n: number) => String(n).padStart(2, '0');
const PAGE_X = 'px-5 md:px-12 lg:px-20';
/** How long a step's turn at the middle lasts, in ms (--step in the CSS). A lap is 36 of them. */
const STEP_MS = 5000;
const LAP_MS = STEPS.length * STEP_MS;
/** How long the wheel takes to bring a step up when a key asks for it. */
const SEEK_MS = 500;
/** Places round the wheel's rim. Six, so the six steps of a phase are one turn and a lap of 36 steps ends where it began. */
const PLACES = 6;
/** How far round a step is from the one at the top: under 0 it is behind, over 0 ahead. */
const ahead = (step: Step, index: number) => ((step.number - 1 - index + 54) % 36) - 18;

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
        <React.Fragment key={a.id}>
          {i > 0 ? ' / ' : null}
          <ActorIcon id={a.id} size={14} />
          {a.label}
        </React.Fragment>
      ))}
    </span>
  );
}

/** Opens a phase's block in the list. A link to its id only scrolls to it. */
function openPhase(id: string) {
  const el = document.getElementById(id);
  if (el instanceof HTMLDetailsElement) el.open = true;
}

const delay = (ms: number) => ({ '--d': `${ms}ms` }) as React.CSSProperties;

/**
 * The player. The wheel of pictures is decoration (the slide says each step in
 * words), so it is kept from assistive tech; the slide is announced only while
 * the player is paused, so a screen reader is not talked over every few seconds.
 *
 * The wheel's turning is one CSS animation, a lap long, and the slider's bar
 * and knob are two more of the same length: together they are the player's
 * clock. React holds only which step is at the top, read from that clock when
 * a step's turn ends; nothing is set from script frame by frame while it plays.
 */
function Player() {
  const [index, setIndex] = useState(0);       // the step at the top
  const [wanted, setWanted] = useState(false); // the reader's choice: play or pause
  const [seen, setSeen] = useState(true);      // on screen, in a tab that is showing
  const [held, setHeld] = useState(false);     // a finger or the mouse is on the slider
  const player = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const seeking = useRef(0);                   // the frame request of a move in flight, or 0
  const playing = wanted && seen && !held;

  // It starts by itself, unless the reader has asked for less motion.
  useEffect(() => {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) setWanted(true);
    return () => cancelAnimationFrame(seeking.current);
  }, []);

  useEffect(() => {
    const el = stage.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    let inView = true;
    const sync = () => setSeen(inView && !document.hidden);
    const io = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; sync(); }, { threshold: 0.25 });
    io.observe(el);
    document.addEventListener('visibilitychange', sync);
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', sync); };
  }, []);

  /** The clock's three animations. None when the reader has asked for less motion. */
  const clocks = () => (player.current?.getAnimations({ subtree: true }) ?? [])
    .filter((a) => /^steps-(wheel|lap)/.test((a as CSSAnimation).animationName ?? ''));
  const setTime = (time: number) => {
    for (const a of clocks()) a.currentTime = ((time % LAP_MS) + LAP_MS) % LAP_MS;
  };

  // Keeps the words in step with the wheel: reads the clock now, and again just after each step's turn ends.
  useEffect(() => {
    const clock = clocks()[0];
    if (!clock) {
      // No motion: the steps change in place, one every STEP_MS, and only while playing.
      if (!playing) return undefined;
      const wait = window.setTimeout(() => setIndex((index + 1) % STEPS.length), STEP_MS);
      return () => window.clearTimeout(wait);
    }
    let wait = 0;
    const read = () => {
      if (seeking.current) { wait = window.setTimeout(read, 100); return; }
      const time = Number(clock.currentTime ?? 0) % LAP_MS;
      setIndex(Math.floor(time / STEP_MS));
      if (playing) wait = window.setTimeout(read, STEP_MS - (time % STEP_MS) + 20);
    };
    read();
    return () => window.clearTimeout(wait);
  }, [index, playing]);

  // The slider's own value is only where a key or a finger starts from: keep it on the step.
  useEffect(() => {
    if (!held && slider.current) slider.current.value = String(index);
  }, [index, held]);

  /** Brings a step to the start of its turn: the wheel turns there if it is close, and cuts to it if not. */
  const go = (to: number) => {
    const target = (to + STEPS.length) % STEPS.length; // after step 36 comes step 01 again
    setIndex(target);
    const clock = clocks()[0];
    if (!clock) return;
    cancelAnimationFrame(seeking.current);
    seeking.current = 0;
    const from = Number(clock.currentTime ?? 0) % LAP_MS;
    // Just inside the step's turn, by the short way round.
    let by = (target * STEP_MS + 30 - from + LAP_MS) % LAP_MS;
    if (by > LAP_MS / 2) by -= LAP_MS;
    if (Math.abs(by) > 2 * STEP_MS) {
      setTime(from + by);
      stage.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: 'ease-out' });
      return;
    }
    // While it plays, the clock runs on during the move: land where it would be by then.
    if (playing) by += SEEK_MS;
    const began = performance.now();
    const frame = (now: number) => {
      const k = Math.min(1, (now - began) / SEEK_MS);
      setTime(from + by * (1 - (1 - k) ** 3));
      seeking.current = k < 1 ? requestAnimationFrame(frame) : 0;
    };
    seeking.current = requestAnimationFrame(frame);
  };

  // A drag turns the wheel with the finger; the wheel waits until it lets go.
  const hold = () => {
    setHeld(true);
    const release = () => {
      setHeld(false);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
  };
  const scrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const at = Number(e.target.value); // steps round the lap, 0 to just under 36
    cancelAnimationFrame(seeking.current);
    seeking.current = 0;
    setTime(at * STEP_MS);
    setIndex(Math.min(STEPS.length - 1, Math.floor(at)));
  };
  // A key moves by whole steps (arrows), by phases (Page Up, Page Down) or to either end.
  const keys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const phaseStart = Math.floor(index / 6) * 6;
    const moves: Record<string, number> = {
      ArrowRight: index + 1, ArrowUp: index + 1, ArrowLeft: index - 1, ArrowDown: index - 1,
      PageUp: phaseStart + 6, PageDown: index === phaseStart ? phaseStart - 6 : phaseStart,
      Home: 0, End: STEPS.length - 1,
    };
    if (!(e.key in moves)) return;
    e.preventDefault();
    go(moves[e.key]);
  };

  const step = STEPS[index];
  const phase = PHASE_OF[index];
  const at = { '--at': index / STEPS.length } as React.CSSProperties;

  return (
    <div
      ref={player}
      role="group"
      aria-labelledby="steps-title"
      data-playing={playing}
      className="steps-rise mt-8 grid gap-y-6 md:mt-12 lg:grid-cols-12 lg:gap-x-12"
      style={{ '--d': '160ms', '--step': `${STEP_MS}ms` } as React.CSSProperties}
    >
      {/* The picture with its slider under it, like a video; the words beside it, or under it on a narrow screen. */}
      <div className="lg:col-span-7">
        <div ref={stage} aria-hidden="true" className="steps-stage relative overflow-hidden">
          <div className="steps-wheel" style={{ '--p': index } as React.CSSProperties}>
            <WheelFace />
            {STEPS.map((s) => {
              const off = ahead(s, index);
              return (
                // --a is the step's place on the rim. Six steps share each place, so only the five nearest the top are painted (no two of them share one); the rest have nothing waiting to move.
                <div
                  key={s.number}
                  data-near={Math.abs(off) <= 2}
                  className={`steps-tile transition-opacity duration-700 ${off === 0 ? '' : 'opacity-40'}`}
                  style={{ '--a': (s.number - 1) % PLACES } as React.CSSProperties}
                >
                  {/* Keyed by its turn, so a picture starts afresh each time it comes to the top. */}
                  <div key={off === 0 ? 'on' : 'off'} data-scene={off === 0 ? 'play' : off < 0 ? 'done' : 'wait'}>
                    <StepScene n={s.number} onWheel />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-3 flex items-center gap-3">
          {/* A small icon (Rohan, 23 Dec 2026); the button round it is 44px, for a thumb. */}
          <button type="button" aria-label={wanted ? 'Pause' : 'Play'} onClick={() => setWanted(!wanted)} className="group -ml-1.5 grid size-11 shrink-0 place-items-center !rounded-full">
            <span className="grid size-8 place-items-center rounded-full border border-brand-forest bg-white text-brand-forest transition-[background-color,transform] duration-150 ease-out group-hover:bg-brand-band group-active:scale-95">
              {wanted ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            </span>
          </button>
          <div className="relative min-w-0 flex-1">
            {/* What the slider looks like: the six phases marked along a bar, filled up to the knob. */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-2.5 inset-y-0">
              <div className="grid grid-cols-6 pt-1 font-display text-xs font-extrabold leading-none">
                {PHASES.map((p) => (
                  <span key={p.id} className={p === phase ? 'text-brand-forest-deep' : 'text-brand-forest'}>{p.number}</span>
                ))}
              </div>
              <div className="absolute inset-x-0 bottom-3 h-1.5 overflow-hidden rounded-full bg-white">
                <div className="steps-lap-fill size-full bg-brand-leaf" style={at} />
                {[1, 2, 3, 4, 5].map((k) => (
                  <span key={k} className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-brand-band" style={{ left: `${(k * 100) / 6}%` }} />
                ))}
              </div>
              <div className="steps-lap-knob absolute inset-x-0 bottom-3 h-1.5" style={at}>
                <span className="absolute left-0 top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-brand-leaf" />
              </div>
            </div>
            <input
              ref={slider}
              type="range"
              min={0}
              max={STEPS.length - 0.01}
              step={0.01}
              defaultValue={0}
              aria-label="Step"
              aria-valuetext={`${step.number} of ${STEPS.length}: ${step.title}`}
              onPointerDown={hold}
              onChange={scrub}
              onKeyDown={keys}
              className="steps-seek relative block h-11 w-full"
            />
          </div>
          <p className="font-mono text-sm tabular-nums text-brand-forest" aria-hidden="true">
            {pad(step.number)} / {STEPS.length}
          </p>
        </div>
      </div>

      {/* Where it sits above other things (under lg), it is as tall as the longest step (255px at 320 wide, 204px at 768), so nothing under it moves when the words change. */}
      <div aria-live={playing ? 'off' : 'polite'} aria-atomic="true" className="steps-words min-h-64 md:min-h-52 lg:col-span-5 lg:min-h-0 lg:pt-8">
        <div key={step.number} className="steps-slide">
          <p className="eyebrow text-brand-forest">Phase {phase.number} · {phase.title}</p>
          <p className="mt-3 flex items-baseline gap-x-3">
            <span className="font-display text-4xl font-extrabold leading-none tabular-nums text-brand-leaf md:text-5xl">{pad(step.number)}</span>
            <span className="font-display text-xl font-bold leading-snug text-brand-forest-deep md:text-2xl">{step.title}</span>
          </p>
          <p className="mt-3 max-w-[52ch] text-base leading-relaxed text-brand-forest md:text-lg">{step.description}</p>
          <p className="mt-3 flex flex-wrap items-center gap-x-6">
            <DoneBy step={step} />
            <a
              href={`#${phase.id}`}
              onClick={() => openPhase(phase.id)}
              className="inline-flex min-h-11 items-center gap-1.5 font-display text-sm font-bold text-brand-forest underline underline-offset-4"
            >
              Know more <ArrowDown size={14} aria-hidden="true" />
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}

// React.FC, as elsewhere in src/: the repo has no React types, so only an FC takes `key`.
const StepRow: React.FC<{ step: Step }> = ({ step }: { step: Step }) => (
  <li data-step={step.number} className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-4 py-4 md:grid-cols-[8rem_minmax(0,1fr)] md:gap-x-6">
    {/* The step's picture from the player, finished. */}
    <div data-scene="done" aria-hidden="true" className="overflow-hidden rounded-xl bg-brand-band">
      <StepScene n={step.number} />
    </div>
    <div>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className="font-mono text-sm font-medium tabular-nums text-brand-leaf">{pad(step.number)}</span>
        <h3 className="text-lg leading-snug">{step.title}</h3>
      </div>
      <p className="mt-1 max-w-[60ch] text-base leading-relaxed text-brand-ink/80">{step.description}</p>
      <p className="mt-2"><DoneBy step={step} /></p>
    </div>
  </li>
);

export const ThirtySixSteps = () => {
  // A link to a phase (the homepage tiles, the player's "Know more") opens that phase's block.
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) openPhase(hash.slice(1));
  }, [hash]);

  return (
    <div className="bg-brand-paper">
      <section className={`bg-brand-band pb-8 pt-28 md:pb-12 ${PAGE_X}`}>
        <div className="mx-auto max-w-6xl">
          <h1 id="steps-title" className="steps-rise text-[clamp(2.25rem,6vw,4rem)] leading-[1.02] text-brand-forest-deep">
            The <span className="text-brand-gold-deep">36</span>-step journey from crop to craft.
          </h1>
          {/* Under the headline, not beside it: beside it, it sat on top of the slide and read as part of it. */}
          <p className="steps-rise mt-4 max-w-4xl text-lg leading-relaxed text-brand-forest" style={delay(80)}>
            Six phases, thirty-six steps. Follow a lot from the grower to your kitchen and see who does each one.
          </p>
          <Player />
        </div>
      </section>

      <section id="know-more" className={`scroll-mt-20 py-16 md:py-24 ${PAGE_X}`}>
        <div className="mx-auto max-w-6xl">
          <h2 className="text-3xl md:text-4xl">Know more</h2>
          <p className="mt-2 text-lg leading-relaxed text-brand-ink/75">All 36 steps in words, phase by phase.</p>
          <div className="mt-8 border-t border-brand-line">
            {PHASES.map((phase) => (
              <details key={phase.id} id={phase.id} className="group scroll-mt-24 border-b border-brand-line">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-4 py-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-leaf md:gap-8 md:py-6 [&::-webkit-details-marker]:hidden">
                  <PhaseScene id={phase.id} className="w-24 shrink-0 md:w-44" />
                  <span className="min-w-0 flex-1">
                    <h2 className="text-xl leading-tight md:text-3xl">
                      <span className="mb-1 block font-display text-sm font-bold uppercase tracking-[0.1em] text-brand-leaf">
                        Phase <span>{phase.number}</span>
                      </span>
                      <span className="sr-only">: </span>
                      {phase.title}
                    </h2>
                    <span className="mt-1 block font-mono text-sm text-brand-muted">{phase.subtitle}</span>
                  </span>
                  <ChevronDown size={24} aria-hidden="true" className="shrink-0 text-brand-forest transition-transform duration-200 ease-out group-open:rotate-180" />
                </summary>
                <ol role="list" start={phase.steps[0].number} className="grid gap-x-12 pb-8 lg:grid-cols-2">
                  {phase.steps.map((step) => <StepRow key={step.number} step={step} />)}
                </ol>
              </details>
            ))}
          </div>
        </div>
      </section>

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
