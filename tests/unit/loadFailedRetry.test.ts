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
  onBlur: (() => void)[] = [];
  constructor(public tag: string) {}
  append(child: Node) { child.parent = this; page.nodes.push(child); }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  removeAttribute(k: string) { delete this.attrs[k]; }
  addEventListener(_: 'blur', fn: () => void) { this.onBlur.push(fn); }
  closest(selector: string): Node | null {
    return selector.split(', ').includes(this.tag) ? this : this.parent?.closest(selector) ?? null;
  }
  focus() {
    if (!['button', 'input'].includes(this.tag) && this.attrs.tabindex === undefined) return;
    const last = page.activeElement;
    page.activeElement = this;
    if (last !== this) last.onBlur.splice(0).forEach((fn) => fn());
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

/** Show the block in this part of the page, then press its Retry. */
function show(place: Node, onRetry = () => {}) {
  const button = elements(LoadFailed({ onRetry })).find((el) => el.type === 'button')!;
  const node = inside(inside(place, 'div'), 'button');
  return () => {
    node.focus();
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
});
