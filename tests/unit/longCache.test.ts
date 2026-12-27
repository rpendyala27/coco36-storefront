import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** Files under these folders are cached for a year, so a changed file needs a new name. */

const PUBLIC = path.resolve(__dirname, '../../public');
const YEAR = 'public, max-age=31536000, immutable';

const SHA256: Record<string, string> = {
  'fonts/archivo-italic-400-700-latin-ext.woff2': 'cbaf874ff231b0aba7c129e385be1f9949d63f9b51d8290898cbb3ce143dec3d',
  'fonts/archivo-italic-400-700-latin.woff2': '3d109f97a71d3d3d04d16e5c4b95be8f89146a55ebbed239b90f5a8c5d4f437a',
  'fonts/archivo-normal-400-900-latin-ext.woff2': 'ff4f17d21930e36d6d93baba663e624cb767afc3feebf7adaebd82242638de05',
  'fonts/archivo-normal-400-900-latin.woff2': '8f704806dbedeaaeca334b11ec348bc3ac3a439d6431544b3afb54f534ee4967',
  'fonts/dm-sans-normal-300-700-latin-ext.woff2': '5d18d31d23ada61ebee1d589b11d5da30db9e158f589d5e35221ba2b1a45de54',
  'fonts/dm-sans-normal-300-700-latin.woff2': 'ca72d2bcea8f4daa783dbdfa2d9b46068c3ce38168e05918fb867aa453b4f890',
  'fonts/jetbrains-mono-normal-400-latin-ext.woff2': 'db5ff4db83e580426280e9337a58dc57d3a83784a1b03ad80914651594441d52',
  'fonts/jetbrains-mono-normal-400-latin.woff2': '83c005d49d8a6a50474c73a5a36ac0468076e9c4a29da7bdb14995d80560a5be',
  'fonts/jetbrains-mono-normal-500-latin-ext.woff2': 'db5ff4db83e580426280e9337a58dc57d3a83784a1b03ad80914651594441d52',
  'fonts/jetbrains-mono-normal-500-latin.woff2': '83c005d49d8a6a50474c73a5a36ac0468076e9c4a29da7bdb14995d80560a5be',
  'hero/source-to-bakery.jpg': 'f61d1bf4cbe9aabf230d2d1a550c8c1745cd917f60ce9fefb9ee24c6e84d3e70',
  'hero/source-to-bakery.mp4': '752fb3d2d9daffe4d9410bc4da774fef8133bd03ad6fa4edc969cd0e11a9d5a3',
};

function wrongFiles(root: string): string[] {
  const found = ['fonts', 'hero'].flatMap((dir) => readdirSync(path.join(root, dir)).map((name) => `${dir}/${name}`));
  return found
    .filter((file) => createHash('sha256').update(readFileSync(path.join(root, file))).digest('hex') !== SHA256[file])
    .map((file) => (file in SHA256
      ? `${file} changed: give it a new name, browsers keep the old one for a year`
      : `${file} is new: add its SHA-256 to this list`));
}

describe('long caching', () => {
  const vercel = JSON.parse(readFileSync(path.resolve(__dirname, '../../vercel.json'), 'utf8')) as {
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  const cacheOf = (address: string) => vercel.headers
    .filter((rule) => new RegExp(`^${rule.source}$`).test(address))
    .flatMap((rule) => rule.headers.filter((h) => h.key === 'Cache-Control').map((h) => h.value));

  it('keeps fonts, film and bundles for a year and the logo for a week', () => {
    expect(cacheOf('/fonts/dm-sans-normal-300-700-latin.woff2')).toEqual([YEAR]);
    expect(cacheOf('/hero/source-to-bakery.mp4')).toEqual([YEAR]);
    expect(cacheOf('/assets/index-abc.js')).toEqual([YEAR]);
    expect(cacheOf('/coco36-floral.png')).toEqual(['public, max-age=604800']);
    expect(cacheOf('/coco36-floral-48.png')).toEqual(['public, max-age=604800']);
  });

  it('sets none of them on a page or another file', () => {
    for (const address of ['/', '/shop', '/shop/some-product', '/og.png', '/robots.txt', '/api/csp-report']) {
      expect(cacheOf(address), address).toEqual([]);
    }
  });
});

describe('files cached for a year', () => {
  it('are the files we know, unchanged', () => {
    expect(wrongFiles(PUBLIC)).toEqual([]);
  });

  it('one changed byte fails and names the file', () => {
    const copy = mkdtempSync(path.join(tmpdir(), 'long-cache-'));
    try {
      for (const dir of ['fonts', 'hero']) cpSync(path.join(PUBLIC, dir), path.join(copy, dir), { recursive: true });
      const film = path.join(copy, 'hero/source-to-bakery.mp4');
      const bytes = readFileSync(film);
      bytes[1000] ^= 1;
      writeFileSync(film, bytes);
      expect(wrongFiles(copy)).toEqual([
        'hero/source-to-bakery.mp4 changed: give it a new name, browsers keep the old one for a year',
      ]);
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  });
});
