import React from 'react';

/**
 * One small scene per phase of /36-steps: the ingredient's story from the
 * field to the kitchen. The leaf-green dot in every scene is the lot, the same
 * dot as the nodes on the page's thread: a seed, then into the mill, onto the
 * maker's pack, under our inspection, into our packs and finally your bowl.
 *
 * Drawn here (not stock photos) so nothing implies a place, lab or person that
 * is not ours. Decorative: each phase heading says what the scene shows. The
 * `sc …` classes are scroll-linked motion from pages/ThirtySixSteps.css; with
 * no support for it the scenes are simply still.
 */
const SCENES: Record<string, React.ReactNode> = {
  // I: a seed in a named field.
  origin: (
    <>
      <circle cx="188" cy="40" r="15" className="sc sc-rise fill-brand-gold-pale" />
      <path d="M-10 118 Q60 100 120 110 T250 105 V160 H-10Z" className="fill-white" />
      <path d="M18 132 Q120 120 222 128 M44 144 Q120 134 196 140" />
      <path d="M62 108 V94 M62 100 C55 99 51 94 51 89 C58 89 62 94 62 100Z M178 108 V96 M178 101 C185 100 189 95 189 90 C182 90 178 95 178 101Z" className="fill-brand-leaf" />
      <g className="sc sc-late sc-grow">
        <path d="M120 110 V58" />
        <path d="M120 92 C103 90 94 78 94 66 C109 66 120 77 120 92Z M120 80 C137 78 146 66 146 54 C131 54 120 65 120 80Z M120 60 C113 51 113 40 120 31 C127 40 127 51 120 60Z" className="fill-brand-leaf" />
      </g>
      <circle cx="120" cy="124" r="5" className="fill-brand-leaf" />
    </>
  ),
  // II: dried on the tray, then through the maker's mill.
  processing: (
    <>
      <path d="M30 100 V128 M80 100 V128 M18 128 H92" />
      <path d="M24 92 H86 V100 H24Z" className="fill-white" />
      {[34, 46, 58, 70].map((x) => <circle key={x} cx={x} cy="86" r="4.5" className="fill-brand-gold-pale" />)}
      <path d="M128 104 L118 128 M172 104 L182 128 M104 128 H222" />
      <path d="M132 22 H168 L158 42 H142Z" className="fill-brand-gold-pale" />
      <circle cx="150" cy="76" r="34" className="fill-white" />
      <g className="sc sc-turn">
        <path d="M150 46 V106 M120 76 H180 M129 55 L171 97 M171 55 L129 97" />
      </g>
      <circle cx="150" cy="76" r="7" className="fill-brand-forest-deep" />
      <circle cx="150" cy="12" r="5" className="sc sc-drop fill-brand-leaf" />
      <path d="M181 92 L197 110" />
      <path d="M188 128 Q204 104 220 128Z" className="fill-brand-gold-pale" />
    </>
  ),
  // III: the maker's checks and papers, and its lot number on the pack.
  quality: (
    <>
      <rect x="34" y="22" width="78" height="106" rx="6" className="fill-white" />
      <path d="M68 46 H100 M68 68 H100 M68 90 H100 M46 110 H100" />
      <g className="sc sc-draw stroke-brand-leaf">
        <path d="M46 46 l5 5 l9 -10 M46 68 l5 5 l9 -10 M46 90 l5 5 l9 -10" />
      </g>
      <path d="M136 40 H202 L208 128 H130Z" className="fill-brand-gold-pale" />
      <path d="M136 40 H202 L203 52 H135Z" className="fill-white" />
      <rect x="148" y="68" width="42" height="38" rx="3" className="fill-white" />
      <path d="M156 97 H182" />
      <circle cx="169" cy="82" r="7" className="sc sc-late sc-pop fill-brand-leaf" />
    </>
  ),
  // IV: the lot arrives and is checked against our order.
  craft: (
    <>
      <g className="sc sc-slide">
        <path d="M40 120 H164 V128 H40Z" className="fill-white" />
        <path d="M52 128 V136 M102 128 V136 M152 128 V136" />
        <rect x="54" y="58" width="96" height="62" rx="3" className="fill-brand-gold-pale" />
        <path d="M94 58 V74 H110 V58" className="fill-white" />
        <rect x="64" y="84" width="34" height="24" rx="2" className="fill-white" />
        <circle cx="75" cy="96" r="5" className="fill-brand-leaf" />
        <path d="M84 92 H92 M84 100 H92" />
      </g>
      <rect x="182" y="82" width="38" height="52" rx="4" className="fill-white" />
      <path d="M194 82 V76 H208 V82 M190 98 H212 M190 108 H212 M190 118 H204" />
      <g className="sc sc-late sc-rise">
        <circle cx="80" cy="96" r="21" className="fill-white/60" />
        <path d="M95 111 L113 129" className="stroke-[4]" />
      </g>
    </>
  ),
  // V: stored, packed into our packs, and sent.
  logistics: (
    <>
      <path d="M22 28 V128 M118 28 V128 M22 78 H118 M14 128 H126" />
      {[[34, 46], [60, 46], [86, 46], [34, 96], [60, 96]].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <rect x={x} y={y} width="20" height="32" rx="3" className="fill-white" />
          <circle cx={x + 10} cy={y + 18} r="3.5" className="fill-brand-leaf" />
        </g>
      ))}
      <g className="sc sc-drop">
        <rect x="168" y="40" width="20" height="32" rx="3" className="fill-white" />
        <circle cx="178" cy="58" r="3.5" className="fill-brand-leaf" />
      </g>
      <path d="M146 88 H210 V128 H146Z" className="fill-brand-gold-pale" />
      <path d="M146 88 L134 74 M210 88 L222 74 M172 88 V104 H184 V88" />
      <g className="sc sc-late sc-draw stroke-brand-leaf">
        <path d="M150 142 H206 M198 136 L206 142 L198 148" />
      </g>
    </>
  ),
  // VI: your kitchen, and what we learn going back to the start.
  kitchen: (
    <>
      <g className="sc sc-late sc-draw stroke-brand-leaf">
        <path d="M60 98 C26 90 24 42 62 30" strokeDasharray="3 5" />
        <path d="M54 24 L63 30 L56 38" />
      </g>
      <g className="sc sc-tilt">
        <path d="M168 24 L138 76" className="stroke-[4]" />
        <path d="M138 76 C122 82 112 96 114 106 C126 104 136 94 138 76Z M138 76 C134 92 126 100 114 106" />
      </g>
      <path d="M84 86 Q122 64 160 86Z" className="fill-brand-gold-pale" />
      <path d="M70 86 H174 C174 114 152 130 122 130 C92 130 70 114 70 86Z" className="fill-white" />
      <circle cx="122" cy="79" r="5" className="fill-brand-leaf" />
      <path d="M188 112 C188 96 196 92 204 92 C212 92 220 96 220 112Z" className="fill-brand-gold-pale" />
      <path d="M186 112 H222 L218 130 H190Z" className="fill-white" />
      <g className="sc sc-late sc-rise">
        <path d="M198 82 q-4 -6 0 -12 M210 82 q-4 -6 0 -12" />
      </g>
    </>
  ),
};

export const PhaseScene: React.FC<{ id: string; className?: string }> = ({ id, className = '' }: { id: string; className?: string }) => (
  <div className={`overflow-hidden rounded-2xl bg-brand-band ${className}`} aria-hidden="true">
    <svg
      viewBox="0 0 240 150"
      className="block h-auto w-full fill-none stroke-brand-forest-deep stroke-2 [stroke-linecap:round] [stroke-linejoin:round]"
    >
      {SCENES[id]}
    </svg>
  </div>
);
