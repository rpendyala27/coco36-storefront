import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

/* ─────────────────────────────────────────────────────────────────────────
   Homepage hero: a full-bleed background film. Headline and button never move.
   The film is public/hero/source-to-bakery.mp4 (17 s, 10 shots, poster
   source-to-bakery.jpg), cut from AI-made clips: it illustrates the route,
   it is not footage of COCO36's own sites or people.
   Order and stage names are Rohan's (24 Dec 2026): bakery, origin, making,
   transport, warehouse, last mile, feedback. `at` is the second each stage starts at in the
   film; change it together with the cut.
   Headline and subline: Rohan's pick, 24 Dec 2026.
   ───────────────────────────────────────────────────────────────────────── */
const FILM_SRC = '/hero/source-to-bakery.mp4';
const FILM_POSTER = '/hero/source-to-bakery.jpg';
const FILM_LENGTH = 17.125; // 411 frames at 24 fps
const FILM_STAGES = [
  { key: 'bakery', name: 'Bakery', at: 0 },
  { key: 'origin', name: 'Origin', at: 1.792 },
  { key: 'making', name: 'Making', at: 5.125 },
  { key: 'transport', name: 'Transport', at: 8.458 },
  { key: 'warehouse', name: 'Warehouse', at: 10.125 },
  { key: 'last-mile', name: 'Last mile', at: 13.458 },
  { key: 'feedback', name: 'Feedback', at: 15.125 },
];
const stageEnd = (i: number) => FILM_STAGES[i + 1]?.at ?? FILM_LENGTH;

const FILM_CSS = `
.film-cap{animation:film-cap 420ms var(--ease-out-strong) both}
@keyframes film-cap{from{opacity:0;transform:translateY(8px)}}
.film-press{transition:transform 160ms var(--ease-out-strong),background-color 200ms ease}
.film-press:active{transform:scale(.96)}
/* Unlayered, so it beats the global leaf-green focus ring, which is too dark over the film. */
.film-hero a:focus-visible,.film-hero button:focus-visible{outline:2px solid #fff;outline-offset:3px}`;

// Reduced motion or Save-Data: the poster only, and the film is never fetched.
const wantsStill = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(prefers-reduced-motion: reduce)').matches
  || !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData);

export function HeroFilm() {
  const [playing, setPlaying] = useState(true);
  const [active, setActive] = useState(0);
  const [armed, setArmed] = useState(false); // the film downloads only after window load
  const [still, setStill] = useState(wantsStill); // read before the first paint, so the src is never set
  const vid = useRef<HTMLVideoElement | null>(null);
  const fills = useRef<(HTMLSpanElement | null)[]>([]);
  const at = useRef(0);

  useEffect(() => {
    const m = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setStill(wantsStill());
    m.addEventListener('change', apply);
    return () => m.removeEventListener('change', apply);
  }, []);

  useEffect(() => {
    if (still) {
      // Taking the src away does not stop a film that is already playing.
      const v = vid.current;
      if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
      setArmed(false); at.current = 0; setActive(0);
      return;
    }
    const arm = () => setArmed(true);
    if (document.readyState === 'complete') arm();
    else window.addEventListener('load', arm, { once: true });
    return () => window.removeEventListener('load', arm);
  }, [still]);

  useEffect(() => {
    const v = vid.current;
    if (!v || !armed) return;
    if (playing) { v.muted = true; v.play().catch(() => setPlaying(false)); } else v.pause(); // autoplay refused: show Play
  }, [playing, armed]);

  useEffect(() => {
    if (!armed || !playing) return;
    let id = 0;
    const tick = () => {
      const v = vid.current;
      if (v) {
        const t = v.currentTime % FILM_LENGTH;
        let idx = FILM_STAGES.length - 1;
        while (idx > 0 && FILM_STAGES[idx].at > t) idx -= 1;
        if (idx !== at.current) { at.current = idx; setActive(idx); }
        fills.current.forEach((el, i) => {
          if (!el) return;
          const from = FILM_STAGES[i].at;
          el.style.transform = `scaleX(${i < idx ? 1 : i > idx ? 0 : (t - from) / (stageEnd(i) - from)})`;
        });
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [armed, playing]);

  const seek = (i: number) => {
    at.current = i; setActive(i);
    if (vid.current && armed) vid.current.currentTime = FILM_STAGES[i].at + 0.05;
    // The frame loop stops while paused, so set the bars here too.
    fills.current.forEach((el, j) => { if (el) el.style.transform = `scaleX(${j < i ? 1 : 0})`; });
  };

  const stage = FILM_STAGES[active];

  return (
    <section className="film-hero relative isolate overflow-hidden bg-brand-forest-deep text-white">
      <style>{FILM_CSS}</style>
      <video
        ref={vid} src={armed && !still ? FILM_SRC : undefined} poster={FILM_POSTER}
        muted playsInline loop preload="auto" aria-hidden="true" tabIndex={-1}
        className="absolute inset-0 -z-10 size-full object-cover object-[68%_50%]"
      />
      {/* Scrims keep white text at 4.5:1 over the brightest frames (white coats, marble):
          phones darken the top, where the headline sits; wider screens darken the left.
          From md the text column is about three quarters of the width, so the scrim
          holds that far; from lg it is half to three fifths, and the right side is left clear.
          1024 is the tightest width: measure there again if the film is recut.
          The bottom one carries the stage name and the 36 Steps link. */}
      <div className="absolute inset-0 -z-10 bg-linear-to-b from-black/80 via-black/65 via-45% to-black/15 to-80% md:bg-linear-to-r md:from-black/70 md:via-black/60 md:via-70% md:to-black/10 md:to-100% lg:from-black/65 lg:via-black/55 lg:via-50% lg:to-black/0 lg:to-90%" aria-hidden="true" />
      <div className="absolute inset-x-0 bottom-0 -z-10 h-48 bg-linear-to-t from-black/85 via-black/65 via-55% to-transparent" aria-hidden="true" />

      <div className="max-w-7xl mx-auto px-5 md:px-12 lg:px-20 min-h-[560px] md:min-h-[620px] lg:min-h-[min(80vh,740px)] flex flex-col justify-between pt-9 md:pt-20 pb-3 md:pb-5">
        <div className="max-w-[34rem]">
          <h1 className="font-bold !text-white text-[clamp(2.1rem,8.4vw,4rem)] leading-[1.06] tracking-[-0.025em] text-balance">
            Baking ingredients from select origins.
          </h1>
          <p className="mt-4 md:mt-5 text-[17px] md:text-xl leading-[1.5] text-white/85 max-w-[36ch] text-pretty">Vanilla, cocoa, cane sugars, flours and sea salt for bakers, cafés and pâtissiers across India.</p>
          <div className="mt-6 md:mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link to="/shop" className="btn-primary">Shop ingredients</Link>
            <Link to="/trade" className="text-[15px] font-semibold text-white underline underline-offset-4 decoration-white/40 hover:decoration-white">Trade &amp; bulk</Link>
          </div>
        </div>

        <div className="mt-10">
          <div className="flex items-center gap-4">
            {!still && (
              <button
                type="button" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause the film' : 'Play the film'}
                className="film-press grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-white/15 text-white backdrop-blur-sm hover:bg-white/25"
              >
                <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
                  {playing ? <path d="M4 2.5h3v11H4zM9 2.5h3v11H9z" /> : <path d="M4.5 2.2v11.6L13.5 8z" />}
                </svg>
              </button>
            )}
            <div className="ml-auto flex items-baseline gap-x-4 md:gap-x-5">
              {!still && <p key={stage.key} className="film-cap font-display text-[22px] md:text-[28px] font-bold leading-none tracking-[-0.02em]">{stage.name}</p>}
              <Link to="/36-steps" className="inline-block py-2 text-[14px] md:text-[15px] font-semibold text-white/80 underline underline-offset-4 decoration-white/35 hover:text-white hover:decoration-white">36 Steps</Link>
            </div>
          </div>
          {!still && (
            <div className="mt-1 flex gap-1.5">
              {FILM_STAGES.map((s, i) => (
                <button
                  key={s.key} type="button" onClick={() => seek(i)}
                  aria-label={`${s.name}, part ${i + 1} of ${FILM_STAGES.length}`} aria-current={i === active ? 'true' : undefined}
                  className="group relative h-8 min-w-6 basis-0 cursor-pointer" style={{ flexGrow: stageEnd(i) - s.at }}
                >
                  <span className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 overflow-hidden rounded-full bg-white/35 group-hover:bg-white/55 transition-colors duration-200">
                    <span ref={(el) => { fills.current[i] = el; }} className="block h-full origin-left bg-white" style={{ transform: `scaleX(${i < active ? 1 : 0})` }} />
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
