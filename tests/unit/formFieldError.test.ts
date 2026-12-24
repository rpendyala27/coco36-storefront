import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FormField } from '../../src/components/FormField';

/** SF-S3 · the message a shared form field shows under its own input. */

const MESSAGE = 'Enter a valid 15-character GSTIN';
const markup = (extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(FormField, { label: 'GSTIN', value: 'ABC', onChange: () => {}, ...extra }));
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
const input = (html: string) => html.match(/<input\b[^>]*>/)![0];
/** The text of each element the input is described by, in reading order. */
const described = (html: string) =>
  (attr(input(html), 'aria-describedby') ?? '').split(' ').filter(Boolean)
    .map((id) => html.match(new RegExp(`id="${id}"[^>]*>([^<]*)<`))?.[1]);

describe('FormField error', () => {
  it('shows the message after the input, marks the input invalid and reads the message out with it', () => {
    const html = markup({ error: MESSAGE });
    expect(html.indexOf(MESSAGE)).toBeGreaterThan(html.indexOf('<input'));
    expect(attr(input(html), 'aria-invalid')).toBe('true');
    expect(described(html)).toEqual([MESSAGE]);
  });

  it('announces it, in the error colour, at 12px or more', () => {
    const p = markup({ error: MESSAGE }).match(/<p\b[^>]*>/)![0];
    expect(attr(p, 'role')).toBe('alert');
    const cls = attr(p, 'class')!.split(/\s+/);
    expect(cls).toContain('text-red-700');
    expect(cls.some((c) => ['text-xs', 'text-[13px]', 'text-sm'].includes(c))).toBe(true);
  });

  it('keeps the prefix in the description, before the message', () => {
    expect(described(markup({ prefix: '+91', error: MESSAGE }))).toEqual(['+91', MESSAGE]);
  });

  it.each([undefined, null, ''])('with error=%j it renders as a field that was given none', (error) => {
    const html = markup({ error });
    expect(html).toBe(markup());
    expect(html).not.toMatch(/aria-invalid|aria-describedby|<p\b/);
    expect(described(markup({ error, prefix: '+91' }))).toEqual(['+91']);
  });
});
