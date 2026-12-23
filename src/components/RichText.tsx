import { textRuns } from '../content/linkify';

/** Copy with its links: support email and phone, and `{label|url}` (src/content/linkify.ts). */
export function RichText({ text }: { text: string }) {
  return (
    <>
      {textRuns(text).map((run, i) => run.href ? (
        <a
          key={i}
          href={run.href}
          className="text-brand-leaf hover:underline"
          {...(/^https?:/i.test(run.href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        >{run.text}</a>
      ) : (
        <span key={i}>{run.text}</span>
      ))}
    </>
  );
}
