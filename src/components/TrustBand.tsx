import { CertStamp } from './CertStamp';
import { useClaimMarks } from '../hooks/useClaimMarks';
import { isFssaiClaim } from '../lib/fssai';
import type { ClaimMark } from '../lib/claimMarks';
import { trustLinesFromConfig } from '../lib/trustLines';
import { useStoreConfig } from '../lib/storeConfig';

// 12px, and free to wrap at every width: a long line breaks instead of being clipped or scrolled.
const LINE = 'font-display font-bold text-xs uppercase tracking-[0.07em] leading-[1.35] text-center text-brand-forest/70';

/**
 * Up to four plain lines, then certification marks only for claim types
 * product_claims() returned. No placeholder logos. Pass `marks` to render a
 * known list, including [] when the read failed.
 *
 * Three of the lines carry a number from the store settings, which answer
 * after the page is up, so the band keeps the room of all four from the start
 * (SA-11). Each line is one 24px row: a phone stacks the four (four rows and
 * three 8px gaps, 7.5rem), from 640px they sit two to a row (3.5rem), and from
 * 1280px the four fit on one. The room is a floor on the list, not filler: a
 * line the settings did not return is not there, and no number is guessed.
 */
export function TrustBand({ marks, lines }: { marks?: readonly ClaimMark[]; lines?: readonly string[] }) {
  const fetched = useClaimMarks(marks === undefined);
  const cfg = useStoreConfig();
  const certs = (marks ?? fetched).filter((m) => !isFssaiClaim(m.slug, m.label));
  const text = lines ?? trustLinesFromConfig(cfg);

  return (
    <section aria-label={certs.length ? 'Trust marks' : 'How we sell'} className="max-w-7xl mx-auto px-4 md:px-12 lg:px-20 mt-4 md:mt-5 mb-3">
      <ul className="box-content min-h-[7.5rem] sm:min-h-14 xl:min-h-6 rounded-2xl bg-brand-surface border border-brand-line text-brand-forest flex flex-wrap justify-center items-center content-center gap-x-5 gap-y-2 md:gap-x-8 lg:gap-x-10 px-4 md:px-6 py-3.5 md:py-4">
        {text.map((line) => (
          <li key={line} className="basis-full sm:basis-[calc(50%-1.25rem)] xl:basis-auto max-w-full min-w-0 text-center">
            <span className={LINE}>{line}</span>
          </li>
        ))}
        {certs.length > 0 && <li aria-hidden="true" className="shrink-0 self-center w-px h-10 bg-brand-line" />}
        {certs.map((m) => (
          <li key={m.slug} className="flex flex-col items-center gap-1.5 shrink-0 w-[76px]">
            <CertStamp slug={m.slug} label={m.label} size={34} title={false} />
            <span className={LINE}>{m.label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
