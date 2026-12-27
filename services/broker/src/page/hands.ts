/**
 * Mouse and keyboard, as the browser gets them from a person: real events at a place of the page. Between two of
 * them the gate is asked, so that a person who takes the keyboard finds nobody typing.
 */
import type { LiveInput } from '@superseo/browser-protocol';
import type { Cdp } from '../chrome/cdp.ts';
import { type Key, keyOf } from '../chrome/keys.ts';
import type { Tab } from './tabs.ts';
import type { NodeRef } from './world.ts';

/** The element is not there, or nothing of it can be reached. */
export class OutOfReachError extends Error {
  constructor(what: string) {
    super(what);
    this.name = 'OutOfReachError';
  }
}

const bits = { alt: 1, control: 2, meta: 4, shift: 8 } as const;
type Held = readonly (keyof typeof bits)[];
const bitsOf = (held: Held) => held.reduce((sum, one) => sum | bits[one], 0);

/** What a person's browser window would do with these is no part of a page. */
const comboLetters = new Set(['a', 'c', 'v', 'x', 'z', 'y']);

export function createHands(options: {
  readonly cdp: Cdp;
  readonly front: () => Tab;
  /** Throws when the hands on the keyboard are not the agent's any more. */
  readonly gate: () => void;
}) {
  const { cdp, front, gate } = options;

  const middleOf = (quad: readonly number[]): [number, number] => {
    const at = (offset: number) => quad.filter((_, index) => index % 2 === offset);
    const mean = (all: number[]) => all.reduce((sum, one) => sum + one, 0) / all.length;
    return [mean(at(0)), mean(at(1))];
  };

  /** Where the frame of another process stands in the window. */
  async function offsetOf(tab: Tab, session: string): Promise<[number, number]> {
    if (session === tab.session) return [0, 0];
    const frame = [...tab.frames].find(([, its]) => its === session)?.[0];
    if (frame === undefined) throw new OutOfReachError('The frame is gone');
    for (const parent of [tab.session, ...tab.frames.values()]) {
      if (parent === session) continue;
      try {
        const owner = await cdp.send('DOM.getFrameOwner', { frameId: frame }, parent);
        const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: owner.backendNodeId }, parent);
        const [x, y] = await offsetOf(tab, parent);
        return [(model.content[0] ?? 0) + x, (model.content[1] ?? 0) + y];
      } catch (error) {
        if (error instanceof OutOfReachError) throw error;
        // Another process holds the element of this frame.
      }
    }
    throw new OutOfReachError('The frame is gone');
  }

  async function placeOf({ session, node }: NodeRef): Promise<[number, number]> {
    try {
      await cdp.send('DOM.scrollIntoViewIfNeeded', { backendNodeId: node }, session);
      const { quads } = await cdp.send('DOM.getContentQuads', { backendNodeId: node }, session);
      const quad = quads[0];
      if (quad === undefined) throw new Error('no box');
      const [x, y] = middleOf(quad);
      const [left, top] = await offsetOf(front(), session);
      return [x + left, y + top];
    } catch (error) {
      if (error instanceof OutOfReachError) throw error;
      if (error instanceof Error && error.name !== 'CdpError' && error.message !== 'no box') throw error;
      throw new OutOfReachError('The element cannot be reached on the page');
    }
  }

  const mouse = (
    type: 'mouseMoved' | 'mousePressed' | 'mouseReleased',
    [x, y]: readonly [number, number],
    button: 'left' | 'middle' | 'right' | 'none',
    clickCount = 0,
    modifiers = 0,
  ) =>
    cdp.send(
      'Input.dispatchMouseEvent',
      { type, x, y, button, clickCount, modifiers, ...(type === 'mousePressed' ? { buttons: 1 } : {}) },
      front().session,
    );

  /** Without `text` a key that writes is only pressed: a shortcut writes nothing. */
  const key = (is_down: boolean, one: Key, modifiers: number, writes: boolean) => {
    const { text, shift: _, ...same } = one;
    const type = is_down ? (writes && text !== undefined ? 'keyDown' : 'rawKeyDown') : 'keyUp';
    return cdp.send(
      'Input.dispatchKeyEvent',
      { type, ...same, modifiers, ...(type === 'keyDown' ? { text, unmodifiedText: text } : {}) },
      front().session,
    );
  };

  async function press(name: string, held: Held = []): Promise<void> {
    const one = keyOf(name);
    if (one === null) throw new Error('There is no such key');
    const modifiers = bitsOf(held) | (one.shift ? bits.shift : 0);
    await key(true, one, modifiers, held.length === 0);
    await key(false, one, modifiers, false);
  }
  /** One character: as a key press, or as a phone's keyboard gives it where no key has it. */
  async function strike(character: string): Promise<void> {
    if (character === '\n') return press('Enter');
    if (keyOf(character) !== null) return press(character);
    await cdp.send('Input.insertText', { text: character }, front().session);
  }

  return {
    async click(ref: NodeRef): Promise<void> {
      const at = await placeOf(ref);
      gate();
      await mouse('mouseMoved', at, 'none');
      await mouse('mousePressed', at, 'left', 1);
      await mouse('mouseReleased', at, 'left', 1);
    },
    /** At once, as a paste does it. */
    async paste(text: string): Promise<void> {
      gate();
      await cdp.send('Input.insertText', { text }, front().session);
    },
    async press(name: string): Promise<void> {
      gate();
      await press(name);
    },
    /** Key by key. This is how a secret is typed: there is no message with the whole of it. */
    async type(text: string): Promise<void> {
      for (const character of text) {
        gate();
        await strike(character);
      }
    },

    /** The person's own hands. Nothing of it is kept, counted or logged. */
    async person(input: LiveInput, size: { width: number; height: number }): Promise<void> {
      const { session } = front();
      switch (input.kind) {
        case 'move':
          await mouse('mouseMoved', [input.x * size.width, input.y * size.height], 'none');
          return;
        case 'button': {
          const at = [input.x * size.width, input.y * size.height] as const;
          const type = input.is_down ? 'mousePressed' : 'mouseReleased';
          await mouse(type, at, input.button, input.clicks, bitsOf(input.held));
          return;
        }
        case 'wheel':
          await cdp.send(
            'Input.dispatchMouseEvent',
            {
              type: 'mouseWheel',
              x: input.x * size.width,
              y: input.y * size.height,
              deltaX: input.dx,
              deltaY: input.dy,
            },
            session,
          );
          return;
        case 'key': {
          const one = keyOf(input.key);
          const combo = input.held.some((held) => held !== 'shift');
          // Shortcuts of the window, such as a new tab or the address bar, belong to nobody here.
          if (one === null || (combo && !comboLetters.has(input.key.toLowerCase()))) return;
          await key(input.is_down, one, bitsOf(input.held) | (one.shift ? bits.shift : 0), !combo);
          return;
        }
        case 'text':
          for (const character of input.text) await strike(character);
          return;
        case 'go': {
          if (input.to === 'reload') {
            await cdp.send('Page.reload', {}, session);
            return;
          }
          const { currentIndex, entries } = await cdp.send('Page.getNavigationHistory', undefined, session);
          const entry = entries[currentIndex + (input.to === 'back' ? -1 : 1)];
          if (entry === undefined || !/^https?:/.test(entry.url)) return;
          await cdp.send('Page.navigateToHistoryEntry', { entryId: entry.id }, session);
          return;
        }
        case 'tab':
          // The session changes the tab: it has the list.
          return;
      }
    },
  };
}
export type HandsOnPage = ReturnType<typeof createHands>;
