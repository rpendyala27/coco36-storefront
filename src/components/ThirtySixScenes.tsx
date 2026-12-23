import React, { useLayoutEffect, useRef, useState } from 'react';

/**
 * The drawings on /36-steps: the five hands in the hero (HandScene) and one
 * scene per phase (PhaseScene). They share one small kit of objects, so the
 * field, the maker's sack, our pack and your bowl look the same wherever they
 * turn up. The leaf-green dot (`data-lot`) in every drawing is the lot, the
 * same dot as the nodes on the page's thread.
 *
 * Drawn here (not stock photos) so nothing implies a place, lab or person that
 * is not ours. Decorative: the words beside each drawing say what it shows.
 * COCO36's mark is the file from /public, placed as an image: never redrawn.
 *
 * Motion is the `sc …` classes from pages/ThirtySixSteps.css: each piece moves
 * once, when the drawing comes into view. `d` is its delay in ms.
 */

const W = 'fill-white';
const G = 'fill-brand-gold-pale';
const L = 'fill-brand-leaf';
const D = 'fill-brand-forest-deep';
const LEAF = 'stroke-brand-leaf';
// Strokes keep their width however a piece is scaled or the drawing is sized.
const DRAWN = 'block fill-none stroke-brand-forest-deep stroke-[1.5] md:stroke-2 [stroke-linecap:round] [stroke-linejoin:round] [&_*]:[vector-effect:non-scaling-stroke]';

type Kids = { children?: React.ReactNode };

/** Places a piece with its base at (x, y). */
const At: React.FC<{ x: number; y: number; s?: number; r?: number } & Kids> = ({ x, y, s = 1, r = 0, children }: { x: number; y: number; s?: number; r?: number } & Kids) => (
  <g transform={`translate(${x} ${y})${r ? ` rotate(${r})` : ''}${s === 1 ? '' : ` scale(${s})`}`}>{children}</g>
);

/** One move, once. Wraps a piece rather than sitting on it: a CSS transform would replace the piece's own placement. */
const Move: React.FC<{ k: 'draw' | 'grow' | 'rise' | 'drop' | 'slide' | 'turn' | 'tilt' | 'pop'; d?: number; className?: string } & Kids> = ({ k, d = 0, className = '', children }: { k: string; d?: number; className?: string } & Kids) => (
  <g className={`sc sc-${k} ${className}`} style={{ '--d': `${d}ms` } as React.CSSProperties}>{children}</g>
);

const Lot: React.FC<{ cx?: number; cy?: number; r?: number }> = ({ cx = 0, cy = 0, r = 6 }: { cx?: number; cy?: number; r?: number }) => (
  <circle data-lot="" cx={cx} cy={cy} r={r} className={L} />
);

/* The kit. Each piece is drawn around (0, 0) at the middle of its base. */

const sun = (
  <>
    <circle r="13" className={G} />
    <path d="M0 -19 V-24 M0 19 V24 M-19 0 H-24 M19 0 H24 M-13.5 -13.5 L-17 -17 M13.5 -13.5 L17 -17 M-13.5 13.5 L-17 17 M13.5 13.5 L17 17" />
  </>
);
const plant = (
  <>
    <path d="M0 0 V-78" />
    <path d="M0 -20 C-18 -22 -28 -36 -28 -50 C-12 -50 0 -38 0 -20Z M0 -36 C18 -38 28 -52 28 -66 C12 -66 0 -54 0 -36Z M0 -56 C-8 -66 -8 -78 0 -88 C8 -78 8 -66 0 -56Z" className={L} />
  </>
);
const sprout = (
  <>
    <path d="M0 0 V-12" />
    <path d="M0 -7 C-7 -8 -11 -13 -11 -18 C-4 -18 0 -13 0 -7Z M0 -9 C7 -10 11 -15 11 -20 C4 -20 0 -15 0 -9Z" className={L} />
  </>
);
/** The harvest: the lot on top. */
const basket = (
  <>
    <circle cx="-10" cy="-33" r="7" className={G} />
    <Lot cx={8} cy={-35} r={8} />
    <path d="M-24 -30 H24 L19 0 H-19Z" className={G} />
    <path d="M-22.5 -20 H22.5 M-20.8 -10 H20.8" />
  </>
);
const signpost = (
  <>
    <path d="M0 0 V-44" />
    <rect x="-3" y="-46" width="36" height="19" rx="3" className={W} />
    <path d="M4 -40 H26 M4 -33 H19" />
  </>
);
const factory = (
  <>
    <rect x="-62" y="-104" width="14" height="104" className={G} />
    <path d="M-48 0 V-60 L-16 -82 V-60 L16 -82 V-60 L48 -82 V0Z" className={W} />
    <rect x="-38" y="-46" width="16" height="14" className={G} />
    <rect x="-8" y="-46" width="16" height="14" className={G} />
    <rect x="22" y="-46" width="16" height="14" className={G} />
    <path d="M-10 0 V-20 H10 V0" />
  </>
);
const sackBody = (
  <>
    <path d="M-18 0 C-26 0 -28 -10 -24 -24 C-22 -32 -14 -36 -14 -42 H14 C14 -36 22 -32 24 -24 C28 -10 26 0 18 0Z" className={G} />
    <path d="M-14 -42 C-19 -48 -15 -53 -10 -50 M14 -42 C19 -48 15 -53 10 -50" />
  </>
);
const sheetBlank = <rect x="-28" y="-74" width="56" height="74" rx="5" className={W} />;
const sheetLines = <path d="M-6 -58 H18 M-6 -42 H18 M-6 -26 H18 M-18 -12 H18" />;
const sheetChecks = <path d="M-19 -58 l4 4 l7 -8 M-19 -42 l4 4 l7 -8 M-19 -26 l4 4 l7 -8" />;
/** The maker's own pack: its lot number on a plain label. */
const makerPack = (
  <>
    <path d="M-26 -84 H26 L30 0 H-30Z" className={G} />
    <path d="M-26 -84 H26 L26.6 -72 H-26.6Z" className={W} />
    <rect x="-17" y="-58" width="34" height="40" rx="3" className={W} />
    <path d="M-9 -27 H9" />
  </>
);
/** A COCO36 pack: our mark, and the lot under it. */
const pack = (
  <>
    <path d="M-24 -78 H24 L28 0 H-28Z" className={W} />
    <path d="M-24 -78 H24 L24.6 -66 H-24.6Z" className={G} />
    <rect x="-16" y="-54" width="32" height="40" rx="3" className={G} />
    <image href="/coco36-floral-48.png" x="-9" y="-51" width="18" height="18" />
    <Lot cy={-24} r={4.5} />
  </>
);
const miniPack = (
  <>
    <rect x="-9" y="-28" width="18" height="28" rx="3" className={W} />
    <Lot cy={-12} r={3.2} />
  </>
);
const shelf = <path d="M-48 0 V-100 M48 0 V-100 M-48 -52 H48 M-48 -100 H48" />;
const cartonBody = (
  <>
    <rect x="-35" y="-50" width="70" height="50" rx="3" className={G} />
    <path d="M-7 -50 V-36 H7 V-50" className={W} />
  </>
);
const cartonLabel = (
  <>
    <rect x="-27" y="-28" width="28" height="19" rx="2" className={W} />
    <Lot cx={-19} cy={-18.5} r={4} />
    <path d="M-12 -22 H-4 M-12 -15 H-4" />
  </>
);
const openBox = (
  <>
    <rect x="-35" y="-44" width="70" height="44" rx="3" className={G} />
    <path d="M-35 -44 L-48 -58 M35 -44 L48 -58" />
    <rect x="-12" y="-30" width="24" height="16" rx="2" className={W} />
    <path d="M-6 -22 H6" />
  </>
);
const pallet = (
  <>
    <path d="M-52 -10 H52 V-4 H-52Z" className={W} />
    <path d="M-42 -4 V0 M0 -4 V0 M42 -4 V0" />
  </>
);
const clipboard = (
  <>
    <rect x="-20" y="-54" width="40" height="54" rx="4" className={W} />
    <path d="M-8 -54 V-60 H8 V-54" className={G} />
    <path d="M-2 -40 H12 M-2 -28 H12 M-2 -16 H8" />
  </>
);
const clipboardChecks = <path d="M-13 -40 l3 3 l5 -6 M-13 -28 l3 3 l5 -6 M-13 -16 l3 3 l5 -6" />;
const magnifier = (
  <>
    <circle r="20" className="fill-white/30" />
    <path d="M14.5 14.5 L32 32" className="stroke-[3] md:stroke-[4]" />
  </>
);
const stamp = (
  <>
    <circle r="14" className={L} />
    <path d="M-6 0 l4 5 l8 -10" className="stroke-white" />
  </>
);
const van = (
  <>
    <rect x="-72" y="-64" width="92" height="50" rx="4" className={W} />
    <path d="M20 -48 H44 L64 -30 V-14 H20Z" className={G} />
    <path d="M26 -43 H42 L55 -30 H26Z" className={W} />
    <rect x="-52" y="-55" width="32" height="26" rx="2" className={G} />
    <Lot cx={-42} cy={-42} r={5} />
    <path d="M-33 -47 H-25 M-33 -38 H-25" />
    <circle cx="-44" cy="-12" r="12" className={D} />
    <circle cx="-44" cy="-12" r="4" className={W} />
    <circle cx="38" cy="-12" r="12" className={D} />
    <circle cx="38" cy="-12" r="4" className={W} />
  </>
);
const pin = (
  <>
    <path d="M0 0 C-11 -13 -11 -26 0 -26 C11 -26 11 -13 0 0Z" className={W} />
    <circle cy="-16" r="3.5" className={L} />
  </>
);
/** Drawn around the point where the wires meet the handle. */
const whisk = (
  <>
    <path d="M30 -52 L0 0" className="stroke-[3] md:stroke-[4]" />
    <path d="M0 0 C-16 6 -26 20 -24 30 C-12 28 -2 18 0 0Z M0 0 C-4 16 -12 24 -24 30" />
  </>
);
const batter = <path d="M-32 -40 Q0 -64 32 -40Z" className={G} />;
const bowl = <path d="M-44 -40 H44 C44 -16 26 0 0 0 C-26 0 -44 -16 -44 -40Z" className={W} />;
const cupcake = (
  <>
    <path d="M-16 -18 C-16 -34 -8 -38 0 -38 C8 -38 16 -34 16 -18Z" className={G} />
    <path d="M-18 -18 H18 L14 0 H-14Z" className={W} />
    <path d="M-6 -18 L-5 0 M6 -18 L5 0" />
  </>
);
const cake = (
  <>
    <path d="M0 -24 V-4 M-15 0 H15" />
    <path d="M-32 -28 H32 V-24 H-32Z" className={W} />
    <rect x="-24" y="-58" width="48" height="30" rx="4" className={G} />
    <path d="M-24 -54 C-24 -58 -22 -60 -18 -60 H18 C22 -60 24 -58 24 -54 V-47 C19 -41 14 -49 8 -45 C2 -41 -4 -49 -10 -45 C-16 -41 -20 -48 -24 -46Z" className={W} />
  </>
);
const steam = <path d="M-6 0 q-4 -6 0 -12 M6 0 q-4 -6 0 -12" />;

/**
 * The hero: the lot in each of its five hands. Each drawing stands on the
 * bottom edge of a 200 by 150 box, so the five line up on the hero's thread.
 */
const HANDS: Record<string, React.ReactNode> = {
  // A harvest basket under the plant it came from.
  grower: (
    <>
      <Move k="rise"><At x={162} y={30}>{sun}</At></Move>
      <path d="M6 148 C46 96 150 92 194 148Z" className={W} />
      <At x={30} y={130}>{sprout}</At>
      <At x={56} y={117}>{sprout}</At>
      <Move k="grow" d={120}><At x={98} y={110}>{plant}</At></Move>
      <Move k="pop" d={360}><At x={154} y={148}>{basket}</At></Move>
    </>
  ),
  // The maker's works, and the sack that leaves it.
  maker: (
    <>
      <At x={88} y={148}>{factory}</At>
      <Move k="pop" d={360}>
        <At x={166} y={148}>{sackBody}<Lot cy={-19} r={7} /></At>
      </Move>
    </>
  ),
  // Our shelves, and a COCO36 pack.
  coco36: (
    <>
      <At x={58} y={148} s={0.9}>{shelf}</At>
      {[[36, 101], [58, 101], [80, 101], [36, 148], [58, 148]].map(([x, y]) => <At key={`${x}-${y}`} x={x} y={y} s={0.9}>{miniPack}</At>)}
      <Move k="pop" d={360}><At x={150} y={148} s={1.15}>{pack}</At></Move>
    </>
  ),
  // The parcel on the road to a door.
  courier: (
    <>
      <Move k="draw" d={420} className={LEAF}><path d="M34 62 Q104 14 166 50" strokeDasharray="3 6" /></Move>
      <Move k="pop" d={620}><At x={170} y={56}>{pin}</At></Move>
      <path d="M4 96 H18 M0 111 H14 M6 126 H18" />
      <Move k="slide"><At x={104} y={148} s={1.12}>{van}</At></Move>
    </>
  ),
  // Your bowl, and what comes out of the oven.
  you: (
    <>
      <At x={48} y={148}>{cake}</At>
      <Move k="rise" d={480}><At x={48} y={80}>{steam}</At></Move>
      <At x={142} y={148}>{batter}</At>
      <Move k="tilt" d={120}><At x={158} y={80}>{whisk}</At></Move>
      <Move k="pop" d={360}><At x={142} y={148}><Lot cx={-14} cy={-47} r={6.5} /></At></Move>
      <At x={142} y={148}>{bowl}</At>
    </>
  ),
};

const floor = (
  <>
    <path d="M0 130 H240 V150 H0Z" className="fill-white stroke-none" />
    <path d="M0 130 H240" className="stroke-brand-forest-deep/25" />
  </>
);

/** One scene per phase, keyed by the phase id: where the lot is by then. */
const SCENES: Record<string, React.ReactNode> = {
  // I: a named source, the plant, and the harvest collected.
  origin: (
    <>
      {floor}
      <Move k="rise"><At x={206} y={28} s={0.9}>{sun}</At></Move>
      <path d="M-4 130 C50 78 170 74 244 130Z" className="fill-white stroke-none" />
      <path d="M-4 130 C50 78 170 74 244 130" />
      <At x={24} y={113}>{sprout}</At>
      <At x={48} y={102}>{sprout}</At>
      <Move k="grow" d={120}><At x={106} y={92} s={0.85}>{plant}</At></Move>
      <At x={152} y={97}>{signpost}</At>
      <Move k="pop" d={420}><At x={204} y={130} s={0.9}>{basket}</At></Move>
    </>
  ),
  // II: dried on the tray, through the maker's mill, into the sack.
  processing: (
    <>
      {floor}
      <path d="M24 106 V130 M68 106 V130" />
      <path d="M14 98 H78 V106 H14Z" className={W} />
      {[26, 39, 53, 66].map((x) => <circle key={x} cx={x} cy="92" r="5.5" className={G} />)}
      <path d="M110 108 L102 130 M146 108 L154 130 M156 98 L176 114" />
      <path d="M112 24 H144 L136 48 H120Z" className={G} />
      <circle cx="128" cy="82" r="32" className={W} />
      <Move k="turn"><path d="M128 54 V110 M100 82 H156 M108 62 L148 102 M148 62 L108 102" /></Move>
      <circle cx="128" cy="82" r="6" className={D} />
      <Move k="drop" d={120}><Lot cx={128} cy={13} r={5.5} /></Move>
      <Move k="pop" d={420}><At x={204} y={130} s={0.95}>{sackBody}</At></Move>
    </>
  ),
  // III: the maker's checks and papers, its lot number on the pack, and the release.
  quality: (
    <>
      {floor}
      <At x={92} y={124} r={8}>{sheetBlank}</At>
      <At x={66} y={126}>{sheetBlank}{sheetLines}</At>
      <Move k="draw" d={120} className={LEAF}><At x={66} y={126}>{sheetChecks}</At></Move>
      <At x={178} y={130}>{makerPack}</At>
      <Move k="pop" d={320}><At x={178} y={130}><Lot cy={-43} r={6.5} /></At></Move>
      <Move k="pop" d={560}><At x={112} y={104}>{stamp}</At></Move>
    </>
  ),
  // IV: the lot arrives, and is checked against our order and its papers.
  craft: (
    <>
      {floor}
      <Move k="slide">
        <At x={86} y={130}>{pallet}</At>
        <At x={58} y={120} s={0.8}>{cartonBody}</At>
        <At x={114} y={120} s={0.8}>{cartonBody}</At>
        <At x={86} y={80} s={0.8}>{cartonBody}{cartonLabel}</At>
      </Move>
      <At x={204} y={130} s={1.1}>{clipboard}</At>
      <Move k="draw" d={320} className={LEAF}><At x={204} y={130} s={1.1}>{clipboardChecks}</At></Move>
      <Move k="rise" d={420}><At x={74} y={64}>{magnifier}</At></Move>
    </>
  ),
  // V: stored, packed into our packs, and sent.
  logistics: (
    <>
      {floor}
      <At x={62} y={130} s={0.95}>{shelf}</At>
      <At x={38} y={80.6} s={1.25}>{miniPack}</At>
      <At x={66} y={80.6}>{miniPack}</At>
      <At x={88} y={80.6} s={0.8}>{miniPack}</At>
      <At x={38} y={130} s={1.25}>{miniPack}</At>
      <At x={68} y={130} s={1.25}>{miniPack}</At>
      <Move k="drop" d={120}><At x={178} y={106} s={0.62}>{pack}</At></Move>
      <At x={178} y={130}>{openBox}</At>
      <Move k="draw" d={520} className={LEAF}><path d="M150 141 H206 M198 135 L206 141 L198 147" /></Move>
    </>
  ),
  // VI: delivered, into your bowl, and what we learn going back to the start.
  kitchen: (
    <>
      {floor}
      <Move k="draw" d={620} className={LEAF}>
        <path d="M50 76 C20 68 20 34 54 24" strokeDasharray="3 5" />
        <path d="M46 18 L55 24 L48 32" />
      </Move>
      <At x={40} y={130} s={0.72}>{openBox}</At>
      <At x={130} y={130}>{batter}</At>
      <Move k="tilt" d={120}><At x={146} y={62}>{whisk}</At></Move>
      <Move k="pop" d={360}><At x={130} y={130}><Lot cx={-14} cy={-47} r={6.5} /></At></Move>
      <At x={130} y={130}>{bowl}</At>
      <At x={206} y={130}>{cupcake}</At>
      <Move k="rise" d={480}><At x={206} y={86}>{steam}</At></Move>
    </>
  ),
};

/** One hand's drawing, for the hero. It plays with the hero, on load. */
export const HandScene: React.FC<{ id: string; className?: string }> = ({ id, className = '' }: { id: string; className?: string }) => (
  <svg viewBox="0 0 200 150" preserveAspectRatio="xMidYMax meet" className={`${DRAWN} overflow-visible ${className}`}>
    {HANDS[id]}
  </svg>
);

export const PhaseScene: React.FC<{ id: string; className?: string }> = ({ id, className = '' }: { id: string; className?: string }) => {
  const ref = useRef<HTMLDivElement>(null);
  // 'wait' holds the scene at its first frame until half of it is in view, then
  // 'play' lets it run, once. With no script or no observer it is neither, and
  // the CSS simply plays on load: the drawing is never left unfinished.
  const [scene, setScene] = useState<'wait' | 'play' | undefined>(undefined);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    setScene('wait');
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setScene('play');
      io.disconnect();
    }, { threshold: 0.5 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} data-scene={scene} className={`overflow-hidden rounded-2xl bg-brand-band ${className}`} aria-hidden="true">
      <svg viewBox="0 0 240 150" className={`${DRAWN} h-auto w-full`}>
        {SCENES[id]}
      </svg>
    </div>
  );
};
