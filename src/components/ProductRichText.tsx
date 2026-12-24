import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { parseRich, type RichNode } from '../content/richText';

// Underlined always, not only on hover: leaf on muted text is 1.09:1, so
// colour alone does not mark a link (WCAG 1.4.1).
const LINK = 'text-brand-leaf underline underline-offset-2';

/** Product page copy: **bold** and [label](url) from the shared markdown subset. */
export function ProductRichText({ text }: { text: string }) {
  return (
    <>
      {parseRich(text).map((node, i) => (
        <Fragment key={i}><RichView node={node} /></Fragment>
      ))}
    </>
  );
}

function RichView({ node }: { node: RichNode }) {
  if (node.type === 'text') return <>{node.text}</>;
  if (node.type === 'bold') {
    return <strong className="font-semibold text-brand-ink">{node.children.map((child, i) => <Fragment key={i}><RichView node={child} /></Fragment>)}</strong>;
  }
  if (/^https?:/i.test(node.href)) {
    return <a href={node.href} className={LINK} target="_blank" rel="noopener noreferrer">{node.text}</a>;
  }
  return <Link to={node.href} className={LINK}>{node.text}</Link>;
}
