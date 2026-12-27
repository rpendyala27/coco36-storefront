import { isValidElement, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Pressing Retry takes the button off the page. Focus goes to the part of the
 * page the button was in, and a screen reader hears "Loading…".
 *
 * The suite has no DOM: these stand-ins have only what the block uses.
 */

vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useEffect: (fn: () => void) => { fn(); },
}));

class Node {
  id = ''; className = ''; textContent = ''; parent: Node | null = null;
  attrs: Record<string, string> = {};
  onBlur: ((() => void) & { fn?: () => void })[] = [];
  constructor(public tag: string) {}
  append(child: Node) { child.parent = this; page.nodes.push(child); }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  removeAttribute(k: string) { delete this.attrs[k]; }
  hasAttribute(k: string) { return k in this.attrs; }
  addEventListener(_: 'blur', fn: () => void, opts?: { once: boolean }) {
    const run = () => { if (opts?.once) this.removeEventListener('blur', run); fn(); };
    run.fn = fn;
    this.onBlur.push(run);
  }
  removeEventListener(_: 'blur', fn: () => void) { this.onBlur = this.onBlur.filter((run) => run !== fn && run.fn !== fn); }
  closest(selector: string): Node | null {
    return selector.split(', ').includes(this.tag) ? this : this.parent?.closest(selector) ?? null;
  }
  blurred() { [...this.onBlur].forEach((fn) => fn()); }
  focus() {
    if (!['button', 'input'].includes(this.tag) && this.attrs.tabindex === undefined) return;
    const last = page.activeElement;
    page.activeElement = this;
    if (last !== this) last.blurred();
  }
}

const page = {
  nodes: [] as Node[],
  body: null as unknown as Node,
  activeElement: null as unknown as Node,
  createElement: (tag: string) => new Node(tag),
  getElementById: (id: string) => page.nodes.find((n) => n.id === id) ?? null,
};

const { LoadFailed } = await import('../../src/components/LoadFailed');

function elements(node: unknown): ReactElement[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement(node)) return [];
  return [node as ReactElement, ...elements((node as ReactElement<{ children?: unknown }>).props.children)];
}
const inside = (parent: Node, tag: string) => { const n = new Node(tag); parent.append(n); return n; };
const status = () => page.nodes.filter((n) => n.attrs.role === 'status');

/** Show the block in this part of the page, then press its Retry. `from`: what has focus then, when not the button. */
function show(place: Node, onRetry = () => {}, from?: Node) {
  const button = elements(LoadFailed({ onRetry })).find((el) => el.type === 'button')!;
  const node = inside(inside(place, 'div'), 'button');
  return () => {
    (from ?? node).focus();
    (button.props as { onClick: (e: unknown) => void }).onClick({ currentTarget: node });
  };
}

let main: Node;
beforeEach(() => {
  vi.useFakeTimers();
  page.nodes = [];
  page.body = new Node('body');
  page.activeElement = page.body;
  vi.stubGlobal('document', page);
  main = inside(page.body, 'main');
});

describe('Retry', () => {
  it('moves focus to the section the block is in', () => {
    const section = inside(main, 'section');
    show(section)();
    expect(page.activeElement).toBe(section);
  });

  it('moves focus to the page when the block is in no section', () => {
    show(main)();
    expect(page.activeElement).toBe(main);
  });

  it('leaves no tabindex behind once focus moves on', () => {
    show(main)();
    inside(main, 'button').focus();
    expect(main.attrs).toEqual({});
  });

  it('keeps its focus when the shopper goes to another window and back', () => {
    show(main)();
    main.blurred(); // the window lost focus; the page's own focus did not move
    expect(main.attrs).toEqual({ tabindex: '-1' });
    inside(main, 'button').focus();
    expect(main.attrs).toEqual({});
  });

  it('keeps a tabindex the section already had', () => {
    main.attrs.tabindex = '0';
    show(main)();
    expect(page.activeElement).toBe(main);
    inside(main, 'button').focus();
    expect(main.attrs).toEqual({ tabindex: '0' });
  });

  it('says loading, in a status that was on the page before the press', () => {
    const press = show(main);
    expect(status().map((n) => n.textContent)).toEqual(['']);
    press();
    expect(status().map((n) => n.textContent)).toEqual(['Loading…']);
    expect(status()[0].className).toBe('sr-only');
  });

  it('clears the words, and says them again on the next press', () => {
    const press = show(main);
    press();
    vi.runAllTimers();
    expect(status()[0].textContent).toBe('');
    press();
    expect(status()[0].textContent).toBe('Loading…');
  });

  it('a second quick press gets its own full second', () => {
    const press = show(main);
    press();
    vi.advanceTimersByTime(900);
    press();
    vi.advanceTimersByTime(900);
    expect(status()[0].textContent).toBe('Loading…');
    vi.advanceTimersByTime(100);
    expect(status()[0].textContent).toBe('');
  });

  it('two blocks share one status', () => {
    show(main);
    show(main);
    expect(status()).toHaveLength(1);
  });

  it('leaves focus and the words alone when the caller moved focus itself, as search does', () => {
    const box = inside(main, 'input');
    show(main, () => box.focus())();
    expect(page.activeElement).toBe(box);
    expect(status()[0].textContent).toBe('');
  });

  it('leaves a field its focus, and still says loading, when the press never took focus from it', () => {
    const field = inside(main, 'input'); // a screen reader's own cursor, or voice control
    show(main, () => {}, field)();
    expect(page.activeElement).toBe(field);
    expect(status()[0].textContent).toBe('Loading…');
  });

  it('says loading again when focus is still on the section from the last press', () => {
    const section = inside(main, 'section');
    show(section)();
    vi.runAllTimers();
    show(section, () => {}, section)(); // Safari: the click does not focus the button
    expect(page.activeElement).toBe(section);
    expect(status()[0].textContent).toBe('Loading…');
  });

  it('works when the click gave the button no focus, as in Safari', () => {
    page.body.attrs.tabindex = ''; // body can always hold focus
    show(main, () => {}, page.body)();
    expect(page.activeElement).toBe(main);
    expect(status()[0].textContent).toBe('Loading…');
  });
});
