/** Pure text helpers for meta strings. Shared by server + client. */

/** Markdown → plain text, roughly — good enough for meta/JSON-LD strings. */
export function stripMarkdown(md: string): string {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')      // images
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')   // links → label
    .replace(/[#>*_`~]/g, '')                  // md punctuation
    .replace(/\s+/g, ' ')
    .trim();
}

/** Sentences, terminator included. A trailing fragment with no terminator is kept. The dot in ₹99.50 does not end one. */
export function sentences(text: string): string[] {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return [];
  return (t.match(/(?:₹[\d,]+\.\d|[^.!?…])+(?:[.!?…]+(?:\s|$)|$)/g) ?? []).map((s) => s.trim()).filter(Boolean);
}

/**
 * Longest prefix of complete sentences that fits in `max`.
 * An ellipsis is used only when one sentence is itself longer than `max`.
 */
export function fitWithin(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  let acc = '';
  for (const part of sentences(t)) {
    const next = acc ? `${acc} ${part}` : part;
    if (next.length > max) break;
    acc = next;
  }
  if (acc) return acc;
  const cut = t.slice(0, Math.max(0, max - 1));
  const sp = cut.lastIndexOf(' ');
  const body = (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:·—–-]+$/, '');
  return body ? `${body}…` : t.slice(0, max);
}

/**
 * Cut to at most `max` chars. Keeps a complete sentence when one fits,
 * and only then falls back to a word-boundary ellipsis.
 */
export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const fitted = fitWithin(t, max);
  if (fitted.length <= max && /[.!?…]$/.test(fitted)) return fitted;
  return fitWithin(t, max);
}

/**
 * Product meta: body, then an optional "Origin: …" sentence, then the
 * price suffix. Drops trailing sentences until the result fits. Never cuts
 * a sentence in half to make room for the suffix.
 */
export function composeProductDescription(base: string, origin: string, from: string, max = DESCRIPTION_MAX): string {
  const parts = sentences(sentence(base));
  const originBit = origin.replace(/\s+/g, ' ').trim();
  const suffix = from.replace(/\s+/g, ' ').trim();
  const candidates: string[] = [];
  const push = (body: string, withOrigin: boolean) => {
    const core = body.trim();
    if (!core) return;
    const o = withOrigin && originBit ? ` ${originBit}` : '';
    candidates.push(`${core}${o} ${suffix}`.replace(/\s+/g, ' ').trim());
  };
  for (let n = parts.length; n >= 1; n--) {
    const body = parts.slice(0, n).join(' ');
    push(body, true);
    push(body, false);
  }
  for (const c of candidates) if (c.length <= max) return c;
  if (suffix.length <= max) return suffix;
  return fitWithin(suffix, max);
}

/** Ensure a sentence ends with terminal punctuation. */
export function sentence(text: string): string {
  const t = text.trim();
  return !t || /[.!?…]$/.test(t) ? t : `${t}.`;
}

/** First option that fits within `max` chars, else the last one clipped. */
export function firstThatFits(options: string[], max: number): string {
  for (const o of options) if (o.length <= max) return o;
  return clip(options[options.length - 1] ?? '', max);
}

/** First option that fits whole. If none do, keep complete sentences of the first. */
export function firstComplete(options: string[], max: number): string {
  for (const o of options) if (o.length <= max) return o;
  return fitWithin(options[0] ?? '', max);
}

/** Limits the whole site is held to: titles UNDER 60 chars, descriptions UNDER 155. */
export const TITLE_MAX = 59;
export const DESCRIPTION_MAX = 154;
