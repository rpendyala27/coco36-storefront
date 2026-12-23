import React, { useLayoutEffect, useRef, useState } from 'react';

/**
 * The drawings on /36-steps: one picture per step for the hero's player
 * (StepScene) and one scene per phase for the list under it (PhaseScene). They
 * share one small kit of objects, so the field, the maker's sack, our pack and
 * your bowl look the same wherever they turn up. The leaf-green dot
 * (`data-lot`) in every drawing is the lot.
 *
 * Drawn here (not stock photos) so nothing implies a place, lab or person that
 * is not ours. Decorative: the words beside each drawing say what it shows.
 * COCO36's mark is the file from /public, placed as an image: never redrawn.
 *
 * Motion is the `sc …` classes from pages/ThirtySixSteps.css: each piece moves
 * once, when its drawing is played. `d` is its delay in ms.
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


/* Pieces for the step pictures. */

const hill = (
  <>
    <path d="M-2 78 C24 50 86 46 122 78Z" className="fill-white stroke-none" />
    <path d="M-2 78 C24 50 86 46 122 78" />
  </>
);
const pot = <path d="M-10 -16 H10 L7 0 H-7Z" className={G} />;
const tree = (
  <>
    <path d="M0 0 V-24 M0 -12 L-8 -20 M0 -16 L8 -24" />
    <circle cx="-10" cy="-30" r="10" className={L} />
    <circle cx="10" cy="-32" r="10" className={L} />
    <circle cx="0" cy="-40" r="12" className={L} />
  </>
);
const cart = (
  <>
    <path d="M-28 -14 H28 V-9 H-28Z" className={W} />
    <path d="M28 -12 L40 -26" />
    <circle cx="-16" cy="-6" r="6" className={D} />
    <circle cx="-16" cy="-6" r="2" className={W} />
    <circle cx="16" cy="-6" r="6" className={D} />
    <circle cx="16" cy="-6" r="2" className={W} />
  </>
);
const flame = <path d="M0 0 C-10 0 -12 -10 -6 -17 C-5 -11 -2 -12 0 -22 C7 -15 11 -8 8 -3 C6 0 3 0 0 0Z" className={G} />;
const ship = (
  <>
    <path d="M-36 -16 H36 L28 0 H-28Z" className={W} />
    <rect x="-26" y="-28" width="16" height="12" className={G} />
    <rect x="-8" y="-28" width="16" height="12" className={G} />
    <rect x="10" y="-28" width="16" height="12" className={G} />
    <rect x="-17" y="-40" width="16" height="12" className={G} />
    <rect x="1" y="-40" width="16" height="12" className={W} />
    <Lot cx={9} cy={-34} r={3.4} />
  </>
);
const house = (
  <>
    <path d="M-20 0 V-28 H20 V0Z" className={W} />
    <path d="M-25 -26 L0 -46 L25 -26Z" className={G} />
    <path d="M-6 0 V-17 H6 V0" />
  </>
);
const doc = <>{sheetBlank}{sheetLines}</>;
/** The whisk with a shorter handle, to fit a step picture. */
const whiskShort = (
  <>
    <path d="M22 -30 L0 0" className="stroke-[3] md:stroke-[4]" />
    <path d="M0 0 C-16 6 -26 20 -24 30 C-12 28 -2 18 0 0Z M0 0 C-4 16 -12 24 -24 30" />
  </>
);

/**
 * One picture per step, in a 120 by 100 box. Things stand on the ground line
 * at y 78; the thread and the lot run under it (StepScene adds them). Each
 * picture has one move that says what the step does.
 */
const STEP_SCENES: Record<number, React.ReactNode> = {
  // 01 Origin selection: a region is chosen.
  1: (
    <>
      {hill}
      <At x={96} y={20} s={0.55}>{sun}</At>
      <At x={24} y={62} s={0.9}>{sprout}</At>
      <At x={92} y={61} s={0.9}>{sprout}</At>
      <Move k="drop" d={250}><At x={58} y={56} s={1.5}>{pin}</At></Move>
    </>
  ),
  // 02 Named source: the grower's name goes up.
  2: (
    <>
      <At x={22} y={78} s={0.5}>{plant}</At>
      <At x={42} y={78} s={0.9}>{sprout}</At>
      <Move k="rise" d={200}>
        <path d="M62 78 V30" />
        <rect x="56" y="22" width="50" height="26" rx="4" className={W} />
      </Move>
      <Move k="draw" d={550}><path d="M64 31 H98 M64 39 H86" /></Move>
    </>
  ),
  // 03 Variety: one of several is picked.
  3: (
    <>
      <At x={24} y={62} s={1.1}>{sprout}</At>
      <At x={24} y={78}>{pot}</At>
      <Move k="grow" d={150}><At x={60} y={62} s={0.5}>{plant}</At></Move>
      <At x={60} y={78}>{pot}</At>
      <At x={96} y={62} s={0.8}>{sprout}</At>
      <At x={96} y={78}>{pot}</At>
      <Move k="pop" d={550}><At x={82} y={26} s={0.6}>{stamp}</At></Move>
    </>
  ),
  // 04 Land & ethical standards: trees standing, soil kept.
  4: (
    <>
      {hill}
      <path d="M30 72 h8 M56 68 h8 M82 72 h8" className="stroke-brand-forest-deep/40" />
      <Move k="grow" d={150}><At x={42} y={57} s={0.9}>{tree}</At></Move>
      <Move k="grow" d={350}><At x={86} y={61} s={0.6}>{tree}</At></Move>
      <At x={66} y={56} s={0.8}>{sprout}</At>
    </>
  ),
  // 05 Harvest timing: ripe, and the clock comes round.
  5: (
    <>
      <At x={36} y={78} s={0.72}>{plant}</At>
      <Move k="pop" d={450}>
        <circle cx="50" cy="40" r="4.5" className={G} />
        <circle cx="24" cy="52" r="4.5" className={G} />
      </Move>
      <circle cx="88" cy="38" r="18" className={W} />
      <path d="M88 23 v3 M88 50 v3 M73 38 h3 M100 38 h3 M88 38 H96" />
      {/* The unseen point keeps the hand turning about the clock's centre. */}
      <Move k="turn" d={100}><path d="M88 38 V26" /><path d="M88 50 h0.01" className="stroke-none" /></Move>
      <circle cx="88" cy="38" r="2" className={D} />
    </>
  ),
  // 06 First-mile collection: the harvest leaves for processing.
  6: (
    <>
      <At x={102} y={78} s={0.3}>{factory}</At>
      <Move k="slide" d={200}>
        <path d="M2 48 h10 M0 58 h8" />
        <At x={42} y={78}>{cart}</At>
        <At x={42} y={64} s={0.8}>{basket}</At>
      </Move>
    </>
  ),
  // 07 Cleaning & sorting: debris out.
  7: (
    <>
      <path d="M22 54 V78 M66 54 V78" />
      <path d="M14 46 H74 V54 H14Z" className={W} />
      {[26, 44, 62].map((x) => <circle key={x} cx={x} cy="39" r="6.5" className={G} />)}
      <path d="M84 56 H110 L106 78 H88Z" className={W} />
      <Move k="drop" d={250}>
        <circle cx="92" cy="42" r="2.4" className={D} />
        <circle cx="100" cy="32" r="2.4" className={D} />
        <circle cx="103" cy="47" r="2.4" className={D} />
        <path d="M93 24 l4 4" />
      </Move>
    </>
  ),
  // 08 Primary processing: the press comes down.
  8: (
    <>
      <path d="M34 78 V16 M86 78 V16" />
      <rect x="28" y="10" width="64" height="8" rx="2" className={W} />
      {[48, 60, 72].map((x) => <circle key={x} cx={x} cy="56" r="5" className={G} />)}
      <path d="M38 60 H82 V78 H38Z" className={W} />
      <Move k="drop" d={250}>
        <path d="M60 18 V40" />
        <rect x="40" y="40" width="40" height="7" rx="2" className={G} />
      </Move>
      <Move k="pop" d={800}><path d="M100 58 C105 64 105 71 100 71 C95 71 95 64 100 58Z" className={G} /></Move>
    </>
  ),
  // 09 Drying & curing: sun out, moisture off.
  9: (
    <>
      <Move k="rise" d={100}><At x={94} y={22} s={0.6}>{sun}</At></Move>
      <path d="M24 62 V78 M76 62 V78" />
      <path d="M14 56 H86 V62 H14Z" className={W} />
      {[26, 42, 58, 74].map((x) => <circle key={x} cx={x} cy="50" r="6" className={G} />)}
      <Move k="rise" d={500}><At x={36} y={38}>{steam}</At><At x={62} y={38}>{steam}</At></Move>
    </>
  ),
  // 10 Making: the drum turns over the flame.
  10: (
    <>
      <path d="M46 58 L38 78 M74 58 L82 78" />
      <path d="M48 6 H72 L66 18 H54Z" className={G} />
      <circle cx="60" cy="42" r="24" className={W} />
      <Move k="turn"><path d="M60 22 V62 M40 42 H80 M46 28 L74 56 M74 28 L46 56" /></Move>
      <circle cx="60" cy="42" r="4.5" className={D} />
      <Move k="pop" d={500}><At x={60} y={78} s={0.6}>{flame}</At></Move>
    </>
  ),
  // 11 Standardising: through the sieve.
  11: (
    <>
      <path d="M26 28 H94 L86 40 H34Z" className="fill-white stroke-none" />
      <path d="M34 40 L26 28 H94 L86 40" />
      <path d="M36 40 H84" strokeDasharray="2 3.5" />
      <path d="M94 31 H110" className="stroke-[3] md:stroke-[4]" />
      {[44, 60, 76].map((x) => <circle key={x} cx={x} cy="24" r="4" className={G} />)}
      <Move k="drop" d={250}>
        {[[46, 50], [60, 55], [74, 50], [53, 61], [67, 62]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" className={D} />)}
      </Move>
      <path d="M40 78 Q60 64 80 78Z" className={G} />
    </>
  ),
  // 12 Grading: sorted by size.
  12: (
    <>
      {[26, 60, 94].map((x) => <path key={x} d={`M${x - 14} 66 H${x + 14} L${x + 11} 78 H${x - 11}Z`} className={W} />)}
      <Move k="pop" d={150}>{[19, 26, 33].map((x) => <circle key={x} cx={x} cy="62.8" r="3.2" className={G} />)}</Move>
      <Move k="pop" d={350}><circle cx="54.4" cy="60.8" r="5.2" className={G} /><circle cx="65.6" cy="60.8" r="5.2" className={G} /></Move>
      <Move k="pop" d={550}><circle cx="94" cy="58" r="8" className={G} /></Move>
    </>
  ),
  // 13 Maker's QC: the sample against the spec.
  13: (
    <>
      <At x={36} y={78} s={0.78}>{doc}</At>
      <Move k="draw" d={550} className={LEAF}><At x={36} y={78} s={0.78}>{sheetChecks}</At></Move>
      <rect x="70" y="68" width="36" height="10" rx="2" className={W} />
      <circle cx="88" cy="61" r="6" className={G} />
      <Move k="rise" d={150}><At x={88} y={56} s={0.72}>{magnifier}</At></Move>
    </>
  ),
  // 14 Maker's packing: sealed.
  14: (
    <>
      <At x={60} y={78} s={0.7}>{makerPack}</At>
      <Move k="drop" d={250}>
        <path d="M60 12 V4" />
        <rect x="32" y="12" width="56" height="8" rx="2" className={D} />
      </Move>
      <Move k="pop" d={750} className={LEAF}><path d="M26 26 l-7 -4 M94 26 l7 -4 M24 36 h-8 M96 36 h8" /></Move>
    </>
  ),
  // 15 Maker's lot number: on every pack.
  15: (
    <>
      <rect x="12" y="10" width="96" height="9" rx="2" className={W} />
      <path d="M28 19 v5 M60 19 v5 M92 19 v5" />
      {[28, 60, 92].map((x, i) => (
        <React.Fragment key={x}>
          <At x={x} y={78} s={0.52}>{makerPack}</At>
          <Move k="pop" d={200 + i * 180}><Lot cx={x} cy={55} r={3.6} /></Move>
        </React.Fragment>
      ))}
    </>
  ),
  // 16 Origin record: written against the lot.
  16: (
    <>
      <path d="M20 28 H58 V74 H20Z" className={W} />
      <path d="M62 28 H100 V74 H62Z" className={W} />
      <path d="M60 24 V78" />
      <Move k="pop" d={150}><Lot cx={70} cy={38} r={3.6} /></Move>
      <Move k="draw" d={300}><path d="M27 38 H51 M27 48 H51 M27 58 H44 M78 38 H93 M69 48 H93 M69 58 H93 M69 66 H84" /></Move>
      <Move k="tilt" d={300}>
        <path d="M106 8 L93 32" className="stroke-[3] md:stroke-[4]" />
        <path d="M93 32 l-2 7 l6 -4" />
      </Move>
    </>
  ),
  // 17 Lot documentation: the papers for the lot.
  17: (
    <>
      <Move k="rise" d={100}><At x={40} y={76} s={0.6} r={-14}>{doc}</At></Move>
      <Move k="rise" d={260}><At x={80} y={76} s={0.6} r={14}>{doc}</At></Move>
      <Move k="rise" d={420}><At x={60} y={78} s={0.66}>{doc}</At></Move>
      <Move k="pop" d={750}><Lot cx={51} cy={39.7} r={3.4} /></Move>
    </>
  ),
  // 18 QA release: cleared to ship.
  18: (
    <>
      <At x={44} y={78} s={0.9}>{cartonBody}{cartonLabel}</At>
      <Move k="pop" d={300}><At x={72} y={30} s={0.85}>{stamp}</At></Move>
      <Move k="draw" d={650} className={LEAF}><path d="M84 62 H110 M102 55 L110 62 L102 69" /></Move>
    </>
  ),
  // 19 Purchase order: written, and sent to the maker.
  19: (
    <>
      <rect x="18" y="24" width="40" height="54" rx="4" className={W} />
      <path d="M30 24 V18 H46 V24" className={G} />
      <Move k="draw" d={200}><path d="M26 36 H50 M26 46 H50 M26 56 H50 M26 66 H42" /></Move>
      <Move k="draw" d={650} className={LEAF}><path d="M66 54 H82 M76 48 L82 54 L76 60" /></Move>
      <At x={102} y={78} s={0.26}>{factory}</At>
    </>
  ),
  // 20 Freight & import: the lot crosses.
  20: (
    <>
      <Move k="slide" d={150}><At x={56} y={72}>{ship}</At></Move>
      <path d="M0 73 q7.5 -5 15 0 t15 0 t15 0 t15 0 t15 0 t15 0 t15 0 t15 0" />
      <Move k="pop" d={750}><At x={106} y={40} s={0.8}>{pin}</At></Move>
    </>
  ),
  // 21 Order check: the delivery against our order.
  21: (
    <>
      <At x={42} y={78} s={0.6}>{pallet}</At>
      <At x={29} y={72} s={0.55}>{cartonBody}</At>
      <At x={55} y={72} s={0.55}>{cartonBody}</At>
      <At x={42} y={44.5} s={0.55}>{cartonBody}{cartonLabel}</At>
      <At x={98} y={78} s={0.8}>{clipboard}</At>
      <Move k="draw" d={350} className={LEAF}><At x={98} y={78} s={0.8}>{clipboardChecks}</At></Move>
    </>
  ),
  // 22 Incoming inspection: held apart, and looked at.
  22: (
    <>
      <path d="M10 78 V24 a6 6 0 0 1 6 -6 H82 a6 6 0 0 1 6 6 V78" strokeDasharray="4 5" className="stroke-brand-forest-deep/50" />
      <At x={49} y={78} s={0.9}>{cartonBody}{cartonLabel}</At>
      <Move k="rise" d={250}><At x={38} y={59} s={0.65}>{magnifier}</At></Move>
      <Move k="draw" d={700} className={LEAF}><path d="M96 44 l5 6 l10 -13" /></Move>
    </>
  ),
  // 23 Document match: the number on the pack is the number on the papers.
  23: (
    <>
      <At x={26} y={78} s={0.6}>{makerPack}</At>
      <Lot cx={26} cy={54} r={4} />
      <At x={94} y={78} s={0.66}>{doc}</At>
      <Lot cx={85} cy={39.7} r={3.6} />
      <Move k="draw" d={300} className={LEAF}><path d="M31 51 C46 32 66 28 81 37" /></Move>
    </>
  ),
  // 24 Lot approval: approved, and into stock.
  24: (
    <>
      <Move k="pop" d={150}><At x={20} y={36} s={0.7}>{stamp}</At></Move>
      <At x={74} y={78} s={0.64}>{shelf}</At>
      <At x={60} y={44.7} s={0.8}>{miniPack}</At>
      <At x={78} y={44.7} s={0.8}>{miniPack}</At>
      <Move k="slide" d={450}><At x={74} y={78} s={0.52}>{cartonBody}{cartonLabel}</At></Move>
    </>
  ),
  // 25 COCO36 lot code & record: our code, tied to the maker's number.
  25: (
    <>
      <At x={14} y={78} s={0.3}>{makerPack}</At>
      <Move k="pop" d={150}>
        <rect x="30" y="20" width="64" height="46" rx="5" className={W} />
        <image href="/coco36-floral-48.png" x="38" y="27" width="18" height="18" />
        <Lot cx={76} cy={36} r={5.5} />
      </Move>
      <Move k="draw" d={450}><path d="M38 52 H86 M38 59 H70" /></Move>
      <Move k="draw" d={750} className={LEAF}><path d="M15 50 Q17 40 29 38" strokeDasharray="2 4" /></Move>
    </>
  ),
  // 26 Correct storage: kept dry or cool.
  26: (
    <>
      <At x={44} y={78} s={0.62}>{shelf}</At>
      {[[28, 45.8], [44, 45.8], [60, 45.8], [28, 78], [44, 78]].map(([x, y]) => <At key={`${x}-${y}`} x={x} y={y} s={0.8}>{miniPack}</At>)}
      <rect x="94" y="20" width="9" height="46" rx="4.5" className={W} />
      <path d="M106 30 h4 M106 40 h4 M106 50 h4" />
      <Move k="grow" d={300} className={LEAF}><path d="M98.5 64 V44" className="stroke-[3] md:stroke-[4]" /></Move>
      <circle cx="98.5" cy="68" r="7.5" className={L} />
    </>
  ),
  // 27 Pack sizes: bulk into our packs.
  27: (
    <>
      <At x={22} y={78} s={0.75}>{sackBody}</At>
      {[[60, 0.28], [80, 0.38], [104, 0.48]].map(([x, s], i) => <Move key={x} k="pop" d={200 + i * 180}><At x={x} y={78} s={s}>{pack}</At></Move>)}
    </>
  ),
  // 28 Earliest expiry first: the oldest date is picked.
  28: (
    <>
      <path d="M14 64 V78 M80 64 V78 M8 64 H86" />
      <At x={50} y={64} s={1.15}>{miniPack}</At>
      <At x={74} y={64} s={1.15}>{miniPack}</At>
      <rect x="16" y="3" width="16" height="12" rx="2" className={W} />
      <path d="M16 7 H32 M20 1.5 v3 M28 1.5 v3" />
      <Move k="rise" d={250}><At x={24} y={50} s={1.15}>{miniPack}</At></Move>
      <At x={104} y={78} s={0.5}>{sheetBlank}</At>
      <path d="M98 56 H110 M98 63 H110 M98 70 H106" />
      <Move k="pop" d={700}><Lot cx={97} cy={48} r={3.2} /></Move>
    </>
  ),
  // 29 Transit packing: packed, and the code checked again.
  29: (
    <>
      <Move k="drop" d={200}><At x={56} y={60} s={0.5}>{pack}</At></Move>
      <At x={56} y={78} s={0.95}>{openBox}</At>
      <Move k="draw" d={750} className={LEAF}><path d="M100 42 l4 5 l8 -11" /></Move>
    </>
  ),
  // 30 Dispatch: handed over, with tracking.
  30: (
    <>
      <Move k="draw" d={550} className={LEAF}><path d="M64 34 Q84 12 102 24" strokeDasharray="3 5" /></Move>
      <Move k="pop" d={850}><At x={104} y={30} s={0.7}>{pin}</At></Move>
      <At x={78} y={78} s={0.58}>{van}</At>
      <Move k="slide" d={200}><At x={17} y={78} s={0.42}>{cartonBody}{cartonLabel}</At></Move>
    </>
  ),
  // 31 Last-mile delivery: to your door.
  31: (
    <>
      <At x={94} y={78}>{house}</At>
      <Move k="pop" d={700}><At x={94} y={28} s={0.7}>{pin}</At></Move>
      <Move k="slide" d={150}>
        <path d="M0 52 h8 M2 62 h8" />
        <At x={40} y={78} s={0.46}>{van}</At>
      </Move>
    </>
  ),
  // 32 Arrival check: opened, and looked over.
  32: (
    <>
      <Move k="rise" d={200}><At x={46} y={56} s={0.45}>{pack}</At></Move>
      <At x={46} y={78} s={0.85}>{openBox}</At>
      <At x={102} y={78} s={0.62}>{clipboard}</At>
      <Move k="draw" d={600} className={LEAF}><At x={102} y={78} s={0.62}>{clipboardChecks}</At></Move>
    </>
  ),
  // 33 Storage & handling: the guidance that comes with it.
  33: (
    <>
      <At x={30} y={78} s={0.6}>{pack}</At>
      <Move k="pop" d={150}>
        <rect x="60" y="22" width="50" height="56" rx="4" className={W} />
        <path d="M70 31 C74 36 74 41 70 41 C66 41 66 36 70 31Z" className={G} />
        <circle cx="70" cy="52" r="3.5" className={G} />
        <path d="M70 62 v6" />
        <circle cx="70" cy="70" r="2.4" className={D} />
      </Move>
      <Move k="draw" d={450}><path d="M80 37 H102 M80 52 H102 M80 67 H96" /></Move>
    </>
  ),
  // 34 Your craft: into your bowl.
  34: (
    <>
      <At x={50} y={78} s={0.85}>{batter}</At>
      <Move k="tilt" d={150}><At x={62} y={30} s={0.8}>{whiskShort}</At></Move>
      <Move k="pop" d={400}><Lot cx={38} cy={38} r={5} /></Move>
      <At x={50} y={78} s={0.85}>{bowl}</At>
      <At x={104} y={78} s={0.8}>{cupcake}</At>
      <Move k="rise" d={550}><At x={104} y={44}>{steam}</At></Move>
    </>
  ),
  // 35 Feedback: what you tell us, reviewed.
  35: (
    <>
      <At x={28} y={78} s={0.78}>{cake}</At>
      <Move k="pop" d={200}><path d="M56 10 H102 a6 6 0 0 1 6 6 V36 a6 6 0 0 1 -6 6 H74 L62 53 L65 42 H56 a6 6 0 0 1 -6 -6 V16 a6 6 0 0 1 6 -6Z" className={W} /></Move>
      <Move k="draw" d={500}><path d="M60 21 H98 M60 31 H86" /></Move>
      <At x={98} y={78} s={0.5}>{clipboard}</At>
      <Move k="draw" d={800} className={LEAF}><At x={98} y={78} s={0.5}>{clipboardChecks}</At></Move>
    </>
  ),
  // 36 Back to origin: what we learn goes back to the field.
  36: (
    <>
      <path d="M4 78 C16 62 48 62 60 78Z" className="fill-white stroke-none" />
      <path d="M4 78 C16 62 48 62 60 78" />
      <At x={98} y={78} s={0.5}>{doc}</At>
      <Move k="draw" d={150} className={LEAF}>
        <path d="M98 36 C98 12 68 6 52 22" />
        <path d="M63 14 L51 23 L65 27" />
      </Move>
      <Move k="grow" d={650}><At x={32} y={66} s={0.5}>{plant}</At></Move>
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
      <Move k="pop" d={600}><At x={128} y={130} s={0.7}>{flame}</At></Move>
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
      <Move k="draw" d={520} className={LEAF}><path d="M178 44 Q206 16 226 32" strokeDasharray="3 6" /></Move>
      <Move k="pop" d={760}><At x={228} y={40}>{pin}</At></Move>
    </>
  ),
  // VI: delivered, into your bowl, and what we learn going back to the start.
  kitchen: (
    <>
      {floor}
      <Move k="pop" d={620}><path d="M16 26 H62 a6 6 0 0 1 6 6 V52 a6 6 0 0 1 -6 6 H40 L28 70 L31 58 H16 a6 6 0 0 1 -6 -6 V32 a6 6 0 0 1 6 -6Z" className={W} /></Move>
      <Move k="draw" d={860}><path d="M20 37 H58 M20 47 H46" /></Move>
      <At x={40} y={130} s={0.6}>{openBox}</At>
      <At x={130} y={130}>{batter}</At>
      <Move k="tilt" d={120}><At x={146} y={62}>{whisk}</At></Move>
      <Move k="pop" d={360}><At x={130} y={130}><Lot cx={-14} cy={-47} r={6.5} /></At></Move>
      <At x={130} y={130}>{bowl}</At>
      <At x={206} y={130}>{cupcake}</At>
      <Move k="rise" d={480}><At x={206} y={86}>{steam}</At></Move>
    </>
  ),
};

/**
 * One step's picture, for the player. The thread runs edge to edge under it, so
 * the pictures join into one line; the ink and the lot arrive as it is played.
 */
export const StepScene: React.FC<{ n: number; onWheel?: boolean }> = ({ n, onWheel = false }: { n: number; onWheel?: boolean }) => (
  <svg viewBox="0 0 120 100" className={`${DRAWN} h-auto w-full`}>
    <path d="M0 78 H120" className="stroke-brand-forest-deep/25" />
    {STEP_SCENES[n]}
    {/* The lot's line. On the wheel it is the wheel's own ring, so the picture leaves it out. */}
    {onWheel ? null : (
      <>
        <path d="M0 91 H120" className="stroke-brand-leaf/30" />
        <Move k="draw" className={LEAF}><path d="M0 91 H120" /></Move>
      </>
    )}
    <Move k="pop" d={200}><Lot cx={60} cy={91} r={4.5} /></Move>
  </svg>
);

/**
 * The wheel the step pictures ride, in a picture's own units: a picture is 120
 * wide and so is the wheel's radius. A picture's ground (y 78) touches the rim,
 * and its lot (y 91) sits on the ring 13 inside it.
 */
export const WheelFace: React.FC = () => (
  <svg viewBox="-120 -120 240 240" className={`${DRAWN} steps-face`}>
    <circle r="120" className="fill-white/60 stroke-brand-forest-deep/25" />
    {/* A spoke to each of the six places. */}
    {[0, 60, 120].map((a) => (
      <path key={a} d="M0 -107 V107" transform={`rotate(${a})`} className="stroke-brand-forest-deep/15" />
    ))}
    <circle r="107" className="stroke-brand-leaf/40" />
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
