import type { IncomingMessage } from 'node:http';
import { cleanAddress } from '../src/lib/cleanAddress.js';
import { allowRate } from './notify.js';
import { reportServerMessage } from './sentry.js';

/**
 * Reports a browser sends when a page breaks the content security policy.
 * They come here, not straight to Sentry, because a report carries the full
 * page address. Three things are kept: the directive, the blocked origin or
 * keyword, and the cleaned page path. Anyone can post here, so every value is
 * read from a fixed shape and the rest is dropped.
 */

const MAX_BODY_BYTES = 16 * 1024;
const LIMIT = 30;
const WINDOW_MS = 60 * 1000;
const MAX_VALUE = 200;
/** Anyone can invent origins, and each one is a new Sentry issue. */
const MAX_SENT = 50;

const DIRECTIVE = /^(?:[a-z]+-src(?:-elem|-attr)?|base-uri|form-action|frame-ancestors)$/;
const KEYWORDS = new Set(['inline', 'eval', 'wasm-eval', 'data', 'blob', 'self']);
/** Browsers may send the full address or only its scheme. */
const EXTENSION = /^(?:[a-z-]+-extension|webkit-masked-url)(?::|$)/i;

export interface CspViolation {
  directive: string;
  /** An origin, a keyword, or `other`. */
  blocked: string;
  page: string;
}

/** The request body, or null when it is over the limit. */
export async function readReportBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes = Buffer.from(chunk as Buffer | string);
    size += bytes.length;
    // Keep reading without storing, so the answer can still be sent.
    if (size <= MAX_BODY_BYTES) chunks.push(bytes);
  }
  return size <= MAX_BODY_BYTES ? Buffer.concat(chunks).toString('utf8') : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function blockedSource(value: string): string {
  if (KEYWORDS.has(value)) return value;
  const url = readUrl(value);
  if (!url) return 'other';
  if (/^(?:https?|wss?):$/.test(url.protocol)) return `${url.protocol}//${url.host}`.slice(0, MAX_VALUE);
  const scheme = url.protocol.slice(0, -1);
  return KEYWORDS.has(scheme) ? scheme : 'other';
}

/** Null when the body is not a report about a page of this host. */
export function parseCspReport(body: string, host: string | undefined): CspViolation | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  const report = (parsed as { 'csp-report'?: Record<string, unknown> } | null)?.['csp-report'];
  if (!report || typeof report !== 'object') return null;

  const directive = (text(report['effective-directive']) || text(report['violated-directive'])).split(/\s/)[0];
  if (!DIRECTIVE.test(directive)) return null;

  const address = text(report['document-uri']);
  const page = readUrl(address);
  if (!host || !page || page.host !== host.toLowerCase()) return null;

  const blocked = text(report['blocked-uri']);
  if (EXTENSION.test(blocked) || EXTENSION.test(text(report['source-file']))) return null;

  return {
    directive,
    blocked: blockedSource(blocked),
    page: cleanAddress(address).path.split('?')[0].slice(0, MAX_VALUE),
  };
}

/** Memory of one server instance. */
export interface CspReportState {
  rate: Map<string, number[]>;
  /** Directive and origin pairs already sent to Sentry. */
  sent: Set<string>;
}

export async function recordCspViolation(violation: CspViolation, state: CspReportState, now: number): Promise<void> {
  if (!allowRate(state.rate, 'csp', now, LIMIT, WINDOW_MS)) return;
  const { directive, blocked, page } = violation;
  console.log(`[csp] ${directive} blocked ${blocked} on ${page}`);
  const pair = `${directive} ${blocked}`;
  if (state.sent.has(pair) || state.sent.size >= MAX_SENT) return;
  state.sent.add(pair);
  await reportServerMessage(`CSP: ${directive} blocked ${blocked}`, ['csp', directive, blocked], { directive, blocked, page });
}
