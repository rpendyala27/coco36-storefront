/**
 * The one look of /trade, /partnerships and /impact, so the three cannot
 * drift apart again. It is the look of the shop's own pages (Home, Info):
 * forest titles in the display face, upright DM Sans body text at 16px with
 * an 18px line under a title, 12px labels, white rounded cards, and one
 * container, so one left edge, down the whole page.
 */
export const look = {
  /** A band of the page. Add the background, and `border-b border-brand-line` between two white bands. */
  section: 'px-6 md:px-12 lg:px-20 py-16 md:py-20',
  /** The same band under the fixed header. */
  hero: 'px-6 md:px-12 lg:px-20 pt-32 md:pt-36 pb-16 md:pb-20 border-b border-brand-line',
  container: 'max-w-7xl mx-auto',
  /** Small label. Leaf is about 2.3:1 on forest, so a forest band uses `eyebrowOnForest`. */
  eyebrow: 'eyebrow text-brand-leaf',
  eyebrowOnForest: 'eyebrow text-brand-lime',
  h1: 'font-display text-4xl md:text-6xl leading-[1.05] text-brand-forest',
  h2: 'font-display text-3xl md:text-4xl leading-tight text-brand-forest',
  h2OnForest: 'font-display text-3xl md:text-4xl leading-tight text-brand-paper',
  h3: 'font-display text-xl md:text-2xl leading-snug text-brand-forest',
  /** The line under a title. */
  lede: 'text-lg leading-relaxed text-brand-ink/80',
  ledeOnForest: 'text-lg leading-relaxed text-brand-paper/80',
  body: 'text-base leading-relaxed text-brand-ink/80',
  /** Not `.card`: that one lifts under the mouse, and these cards are not links. */
  card: 'bg-white border border-brand-line rounded-2xl p-6 md:p-8',
  /** The square behind a card's icon. */
  icon: 'size-12 rounded-xl bg-brand-band text-brand-forest flex items-center justify-center mb-5',
  /** The tick above a thank-you on a forest band. */
  sentMark: 'size-14 rounded-full bg-brand-lime text-brand-forest flex items-center justify-center mb-6',
  /** A text link in a sentence or on its own line: underlined at rest, 44px tall to tap. */
  link: 'inline-flex items-center min-h-11 text-brand-leaf underline underline-offset-4 hover:text-brand-forest transition-colors',
} as const;
