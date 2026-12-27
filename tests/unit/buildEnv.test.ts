import { afterEach, describe, expect, it, vi } from 'vitest';
import { missingBuildEnv } from '../../scripts/buildEnv';
import viteConfig from '../../vite.config';

/** Made-up values: a production build stops when one of these is missing. */
const FULL = {
  VITE_API_URL: 'https://admin.example.test',
  VITE_SUPABASE_URL: 'https://db.example.test',
  VITE_SUPABASE_ANON_KEY: 'made-up-anon',
  VITE_RAZORPAY_KEY_ID: 'made-up-key-id',
};

afterEach(() => vi.unstubAllEnvs());

describe('missingBuildEnv', () => {
  it('names what is missing or blank', () => {
    expect(missingBuildEnv(FULL)).toEqual([]);
    expect(missingBuildEnv({ ...FULL, VITE_API_URL: '  ' })).toEqual(['VITE_API_URL']);
    expect(missingBuildEnv({})).toEqual(Object.keys(FULL));
  });
});

describe('vite.config', () => {
  function load(command: 'build' | 'serve', vercelEnv: string, over: Partial<typeof FULL> = {}) {
    for (const [name, value] of Object.entries({ ...FULL, ...over, VERCEL_ENV: vercelEnv, SENTRY_AUTH_TOKEN: '' })) vi.stubEnv(name, value);
    return () => (viteConfig as (env: { command: string; mode: string }) => unknown)({ command, mode: 'production' });
  }

  it('stops a production build and prints the missing name only', () => {
    let message = '';
    try {
      load('build', 'production', { VITE_SUPABASE_URL: '' })();
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('VITE_SUPABASE_URL');
    for (const [name, value] of Object.entries(FULL)) {
      expect(message).not.toContain(value);
      if (name !== 'VITE_SUPABASE_URL') expect(message).not.toContain(name);
    }
  });

  it('lets every other build through', () => {
    expect(load('build', 'production')).not.toThrow();
    expect(load('build', '', { VITE_API_URL: '' })).not.toThrow();
    expect(load('build', 'preview', { VITE_API_URL: '' })).not.toThrow();
    expect(load('serve', 'production', { VITE_API_URL: '' })).not.toThrow();
  });
});
