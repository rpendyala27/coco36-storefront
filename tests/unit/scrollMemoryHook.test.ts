import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * SA-07 · the hook that keeps the places. The suite has no DOM: effects run in
 * React's order, and window listeners in the order they were added, as in Chrome
 * (where popstate gives capture listeners no head start).
 */
type Slot = { value?: unknown; deps?: unknown[]; stop?: unknown };
type Phase = 'insertion' | 'layout' | 'passive';
const rt = vi.hoisted(() => ({ slots: [] as Slot[], at: 0, due: [] as { phase: string; run: () => void }[] }));

vi.mock('react', async (original) => {
  const next = () => (rt.slots[rt.at++] ??= {});
  const effect = (phase: Phase) => (fn: () => unknown, deps: unknown[]) => {
    const s = next();
    if (s.deps && s.deps.every((d, i) => Object.is(d, deps[i]))) return;
    s.deps = deps;
    rt.due.push({ phase, run: () => { if (typeof s.stop === 'function') s.stop(); s.stop = fn(); } });
  };
  return {
    ...(await original<typeof import('react')>()),
    useRef: (init: unknown) => (next().value ??= { current: init }),
    useInsertionEffect: effect('insertion'),
    useLayoutEffect: effect('layout'),
    useEffect: effect('passive'),
  };
});

type Listener = { type: string; run: () => void };
let page: { y: number; listeners: Listener[]; address: { pathname: string; key: string; hash: string } };
let useScrollMemory: typeof import('../../src/lib/scrollMemory').useScrollMemory;

/** What the router does on popstate. It starts listening in a layout effect. */
let draw: () => void;
let routed: boolean;

/** Render the visit; true when it went back to a place. */
function visit(pathname: string, key: string, type: string, hash = '') {
  rt.at = 0;
  page.address = { pathname, key, hash };
  const wentBack = useScrollMemory({ pathname, key, hash }, type);
  const due = rt.due.splice(0);
  const run = (phase: Phase) => due.filter((e) => e.phase === phase).forEach((e) => e.run());
  run('insertion');
  run('layout');
  if (!routed) { routed = true; window.addEventListener('popstate', () => draw()); }
  run('passive');
  return wentBack.current;
}
function fire(type: string) {
  for (const l of page.listeners.filter((x) => x.type === type)) l.run();
}
const scrollTo = (y: number) => { page.y = y; fire('scroll'); };

beforeEach(async () => {
  Object.assign(rt, { slots: [], at: 0, due: [] });
  draw = () => {};
  routed = false;
  page = { y: 0, listeners: [], address: { pathname: '/', key: 'default', hash: '' } };
  vi.stubGlobal('window', {
    innerHeight: 800,
    history: { get state() { return page.address.key === 'default' ? { idx: 0 } : { key: page.address.key, idx: 1 }; } },
    get location() { return page.address; },
    get scrollY() { return page.y; },
    scrollTo: ({ top }: { top: number }) => { page.y = top; },
    addEventListener: (type: string, run: () => void) => { page.listeners.push({ type, run }); },
    removeEventListener: (type: string, run: () => void) => { page.listeners = page.listeners.filter((l) => l.type !== type || l.run !== run); },
  });
  vi.stubGlobal('document', { documentElement: { scrollHeight: 6000 }, querySelector: () => null });
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {} });
  vi.stubGlobal('performance', { getEntriesByType: () => [{ type: 'navigate' }] });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.resetModules();
  ({ useScrollMemory } = await import('../../src/lib/scrollMemory'));
});

describe('keeping the place of every history entry', () => {
  it('Back takes the place of the page being left, though the router draws the new page first', () => {
    visit('/shop', 'default', 'POP');
    scrollTo(900);
    visit('/shop/beans', 'k1', 'PUSH');
    scrollTo(0);
    page.y = 500; // no scroll event yet: the browser sends it a frame later
    draw = () => { visit('/shop', 'default', 'POP'); };
    fire('popstate');
    expect(page.y).toBe(900);
    draw = () => { visit('/shop/beans', 'k1', 'POP'); };
    fire('popstate');
    expect(page.y).toBe(500);
  });

  it('a page being left keeps its place when the footer scrolls it up while the next one loads', () => {
    visit('/shop', 'default', 'POP');
    scrollTo(3400);
    page.address = { pathname: '/impact', key: 'k1', hash: '' }; // tapped; the shop is still up
    scrollTo(0);
    visit('/impact', 'k1', 'PUSH');
    expect(visit('/shop', 'default', 'POP')).toBe(true);
    expect(page.y).toBe(3400);
  });

  it('sixty filter changes do not cost the page before the shop its place', () => {
    visit('/', 'default', 'POP');
    scrollTo(700);
    visit('/shop', 'k0', 'PUSH');
    scrollTo(0);
    for (let i = 1; i <= 60; i++) visit('/shop', `k${i}`, 'REPLACE');
    visit('/', 'default', 'POP');
    expect(page.y).toBe(700);
  });

  it('Back from a # link on the first page of a visit returns to where it was tapped', () => {
    visit('/trade', 'default', 'POP');
    scrollTo(300);
    expect(visit('/trade', 'default', 'POP', '#enquire')).toBe(false);
    scrollTo(2000);
    expect(visit('/trade', 'default', 'POP')).toBe(true);
    expect(page.y).toBe(300);
  });
});
