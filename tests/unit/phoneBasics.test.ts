import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** Phone basics: what a touch screen needs from the page itself. These read
 *  the files as text; how a real phone behaves is checked on a phone. */

const read = (rel: string) => readFileSync(path.resolve(__dirname, '../..', rel), 'utf8');

const css = read('src/index.css');
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const baseLayer = noComments.slice(noComments.indexOf('@layer base'), noComments.indexOf('@layer components'));

/** Every `selectors { … }` block that sets `property`, as [selectors, value]. */
function rulesSetting(source: string, property: string): [string, string][] {
  const found: [string, string][] = [];
  const rule = /([^{}]+)\{([^{}]*)\}/g;
  for (let m = rule.exec(source); m; m = rule.exec(source)) {
    const value = m[2].match(new RegExp(`(?:^|[;\\s])${property}\\s*:\\s*([^;]+);`));
    if (value) found.push([m[1].trim().replace(/\s+/g, ' '), value[1].trim()]);
  }
  return found;
}

describe('phone basics', () => {
  it('the page follows the width of the screen and can always be zoomed', () => {
    const viewport = read('index.html').match(/<meta name="viewport" content="([^"]*)"/)![1];
    expect(viewport).toContain('width=device-width');
    expect(viewport).toContain('initial-scale=1');
    expect(viewport).not.toMatch(/user-scalable|maximum-scale|minimum-scale/);
  });

  it("the grey flash on a tap is off: Tailwind's reset does it, so index.css does not repeat it", () => {
    expect(css).toContain('@import "tailwindcss"');
    expect(read('node_modules/tailwindcss/preflight.css')).toMatch(/-webkit-tap-highlight-color:\s*transparent/);
    expect(noComments).not.toContain('tap-highlight');
  });

  it('with the flash off, the shared buttons have their own pressed look', () => {
    expect(noComments).toMatch(/\.btn-primary:active,\s*\.btn-ghost:active\s*\{\s*transform: scale\(0\.97\);/);
  });

  it('a tap on a control is not held back for a double-tap zoom', () => {
    expect(rulesSetting(baseLayer, 'touch-action')).toEqual([['a, button, label, [role="button"]', 'manipulation']]);
    // Nowhere else, and never `none`: the page must scroll and pinch under a finger.
    expect(rulesSetting(noComments, 'touch-action')).toHaveLength(1);
  });

  it('a long press does not select the words of a button, and only of a button', () => {
    const rules = rulesSetting(noComments, 'user-select');
    expect(rules).toEqual([['button, [role="button"]', 'none']]);
    expect(rulesSetting(noComments, '-webkit-user-select')).toEqual(rules);
    // In the base layer and only where a finger can press.
    expect(baseLayer).toMatch(/@media \(any-pointer: coarse\) \{\s*button, \[role="button"\] \{\s*-webkit-user-select: none;\s*user-select: none;\s*\}\s*\}/);
  });

  it('both rules are in the base layer, so a touch-* or select-* class still wins', () => {
    const outside = noComments.replace(baseLayer, '');
    expect(outside).not.toMatch(/touch-action|user-select/);
  });

  it('nothing guesses the device', () => {
    expect(noComments).not.toMatch(/overscroll-behavior:\s*none/); // a shop page may be pulled to refresh
    for (const file of ['src/index.css', 'index.html', 'src/main.tsx', 'src/App.tsx']) {
      expect(read(file)).not.toMatch(/navigator\.userAgent|ontouchstart|maxTouchPoints/);
    }
  });
});
