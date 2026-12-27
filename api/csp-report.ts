import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseCspReport, readReportBody, recordCspViolation, type CspReportState } from '../server/cspReport.js';

const state: CspReportState = { rate: new Map(), sent: new Set() };

/**
 * POST /api/csp-report — the policy's report-uri (vercel.json).
 * Always 204: the browser does nothing with the answer, and a sender learns
 * nothing about what was kept.
 */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.end();
    return;
  }
  try {
    const body = await readReportBody(req);
    const violation = body === null ? null : parseCspReport(body, req.headers.host);
    if (violation) await recordCspViolation(violation, state, Date.now());
  } catch (err) {
    console.error('[csp] report failed', err instanceof Error ? err.name : 'error');
  }
  res.statusCode = 204;
  res.end();
}
