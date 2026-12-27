import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** POST /api/csp-report. No network: the Sentry SDK is a stand-in. */

type SentEvent = { message: string; level: string; fingerprint: string[]; tags: Record<string, string>; request?: unknown };
const sent: SentEvent[] = [];

vi.mock('@sentry/node', () => {
  const scoped = (event: SentEvent) => {
    let processed: SentEvent = event;
    return {
      setLevel: (level: string) => { event.level = level; },
      setFingerprint: (value: string[]) => { event.fingerprint = value; },
      setTags: (tags: Record<string, string>) => { event.tags = tags; },
      addEventProcessor: (fn: (e: SentEvent) => SentEvent) => { processed = fn(event); },
      result: () => processed,
    };
  };
  let current: ReturnType<typeof scoped>;
  let event: SentEvent;
  return {
    init: vi.fn(),
    flush: vi.fn(async () => true),
    captureException: vi.fn(),
    withScope: (run: (scope: unknown) => void) => {
      // The SDK attaches the incoming request, with its Referer header.
      event = { message: '', level: '', fingerprint: [], tags: {}, request: { headers: { referer: 'https://coco36.com/?code=made-up-code' } } };
      current = scoped(event);
      run(current);
    },
    captureMessage: (message: string) => { event.message = message; sent.push(current.result()); },
    httpIntegration: vi.fn(),
    nativeNodeFetchIntegration: vi.fn(),
  };
});

const HOST = 'coco36.com';
const report = (over: Record<string, unknown> = {}) => ({
  'csp-report': {
    'document-uri': `https://${HOST}/shop`,
    referrer: 'https://coco36.com/?code=made-up-referrer',
    'effective-directive': 'img-src',
    'violated-directive': 'img-src',
    'original-policy': 'made-up-policy',
    'blocked-uri': 'https://images.example.test/a/private.png?x=1',
    'source-file': `https://${HOST}/assets/made-up-source.js`,
    'script-sample': 'made-up-sample',
    ...over,
  },
});

let log: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetModules();
  sent.length = 0;
  vi.stubEnv('SENTRY_DSN', 'https://public@o0.ingest.example.test/0');
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function route() {
  const { default: handler } = await import('../../api/csp-report');
  return async (body: unknown, method = 'POST') => {
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    const req = Object.assign(Readable.from([Buffer.from(raw)]), { method, headers: { host: HOST } });
    const headers = new Map<string, string>();
    const res = { statusCode: 0, setHeader: (k: string, v: string) => headers.set(k.toLowerCase(), v), end: vi.fn() };
    await handler(req as never, res as never);
    expect(res.end).toHaveBeenCalledTimes(1);
    expect(headers.get('cache-control')).toBe('no-store');
    return res.statusCode;
  };
}

const lines = () => log.mock.calls.map((call: unknown[]) => call.join(' '));

describe('POST /api/csp-report', () => {
  it('keeps the directive, the blocked origin and the page path, and nothing else', async () => {
    const post = await route();
    expect(await post(report())).toBe(204);
    expect(lines()).toEqual(['[csp] img-src blocked https://images.example.test on /shop']);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      message: 'CSP: img-src blocked https://images.example.test',
      level: 'warning',
      fingerprint: ['csp', 'img-src', 'https://images.example.test'],
      tags: { directive: 'img-src', blocked: 'https://images.example.test', page: '/shop' },
    });
    expect(sent[0].request).toBeUndefined();
    expect(JSON.stringify([lines(), sent])).not.toMatch(/made-up|private/);
  });

  it('cleans the page address', async () => {
    const post = await route();
    await post(report({ 'document-uri': `https://${HOST}/account/orders/6f1b6c1e-0c55-4c7e-9a43-8f3f6f1c0a01?code=made-up#made-up` }));
    await post(report({ 'document-uri': `https://${HOST}/login?code=made-up&q=typed-words`, 'effective-directive': 'font-src' }));
    expect(lines()).toEqual([
      '[csp] img-src blocked https://images.example.test on /account/orders/:id',
      '[csp] font-src blocked https://images.example.test on /login',
    ]);
    expect(JSON.stringify([lines(), sent])).not.toMatch(/made-up|6f1b6c1e|typed-words/);
  });

  it.each([
    ['inline', 'inline'], ['eval', 'eval'], ['data', 'data'], ['data:text/html,made-up', 'data'],
    ['', 'other'], ['made-up words', 'other'], ['https://user:made-up@cdn.example.test/x', 'https://cdn.example.test'],
  ])('blocked %j is recorded as %s', async (blocked, expected) => {
    const post = await route();
    await post(report({ 'blocked-uri': blocked }));
    expect(lines()).toEqual([`[csp] img-src blocked ${expected} on /shop`]);
  });

  it('reads the directive of a browser that sends only violated-directive', async () => {
    const post = await route();
    await post(report({ 'effective-directive': undefined, 'violated-directive': "script-src-elem 'self' https://x.example.test" }));
    expect(lines()).toEqual(['[csp] script-src-elem blocked https://images.example.test on /shop']);
  });

  it.each([
    ['a blocked extension', report({ 'blocked-uri': 'chrome-extension://abc/x.js' })],
    ['an extension without its address', report({ 'blocked-uri': 'moz-extension' })],
    ['an extension script', report({ 'source-file': 'safari-web-extension://abc/x.js' })],
    ['a foreign host', report({ 'document-uri': 'https://evil.example.test/shop' })],
    ['no page address', report({ 'document-uri': 'about' })],
    ['a 17 KB body', report({ 'script-sample': 'x'.repeat(17 * 1024) })],
    ['broken JSON', '{"csp-report":'],
    ['an empty body', ''],
    ['null', 'null'],
    ['another JSON body', { hello: 'there' }],
    ['a directive that does not exist', report({ 'effective-directive': 'made up\nline' })],
  ])('%s is answered and sends nothing', async (_name, body) => {
    const post = await route();
    expect(await post(body)).toBe(204);
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it('the 31st report in a minute sends nothing', async () => {
    const post = await route();
    for (let i = 1; i <= 31; i += 1) {
      expect(await post(report({ 'blocked-uri': `https://h${i}.example.test/` }))).toBe(204);
    }
    expect(lines()).toHaveLength(30);
    expect(sent).toHaveLength(30);
  });

  it('sends one warning per directive and origin, and a log line each time', async () => {
    const post = await route();
    await post(report());
    await post(report({ 'document-uri': `https://${HOST}/about` }));
    expect(lines()).toHaveLength(2);
    expect(sent).toHaveLength(1);
  });

  it('made-up origins cannot fill Sentry: 50 warnings per instance, the log goes on', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const post = await route();
      for (let i = 1; i <= 60; i += 1) {
        vi.setSystemTime(i * 60_000);
        await post(report({ 'blocked-uri': `https://h${i}.example.test/` }));
      }
      expect(lines()).toHaveLength(60);
      expect(sent).toHaveLength(50);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is never sampled as a transaction, which would carry the Referer header', async () => {
    await route();
    const Sentry = await import('@sentry/node');
    const { ignoreTransactions } = vi.mocked(Sentry.init).mock.lastCall![0] as { ignoreTransactions: string[] };
    const ignored = (name: string) => ignoreTransactions.some((part) => name.includes(part));
    expect(ignored('POST /api/csp-report')).toBe(true);
    expect(ignored('POST /api/notify')).toBe(false);
  });

  it('without SENTRY_DSN: a log line, no error', async () => {
    vi.stubEnv('SENTRY_DSN', '');
    const post = await route();
    expect(await post(report())).toBe(204);
    expect(lines()).toHaveLength(1);
    expect(sent).toEqual([]);
    expect(error).not.toHaveBeenCalled();
  });

  it('answers 405 to anything but POST', async () => {
    const post = await route();
    expect(await post('', 'GET')).toBe(405);
    expect(log).not.toHaveBeenCalled();
  });
});

describe('the policy', () => {
  const vercel = JSON.parse(readFileSync(path.resolve(__dirname, '../../vercel.json'), 'utf8'));
  const policy: string = vercel.headers.flatMap((h: { headers: { key: string; value: string }[] }) => h.headers)
    .find((h: { key: string }) => h.key === 'Content-Security-Policy-Report-Only').value;

  it('reports to our own route', () => {
    expect(policy.split('; ')).toContain('report-uri /api/csp-report');
    expect(vercel.functions['api/csp-report.ts']).toEqual({ maxDuration: 10 });
  });

  it('holds no stray words and no host we do not use', () => {
    expect(policy).not.toMatch(/pragma|pexels|coco36-next/);
    for (const part of policy.split('; ')) expect(part).toMatch(/^(?:[a-z]+-src|base-uri|frame-ancestors|form-action|report-uri) \S/);
  });
});
