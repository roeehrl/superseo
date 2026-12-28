/** What the tests of the pieces share. */
import { render } from '@testing-library/react';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { expect } from 'vitest';
import {
  AnchorProvider,
  type AnchorRegistry,
  createAnchorRegistry,
  type Reading,
  ThemeProvider,
  type ThemeProviderProps,
} from '../src/index.ts';

export type Around = Omit<ThemeProviderProps, 'children'>;

export function draw(piece: ReactNode, around: Around = {}) {
  const registry = createAnchorRegistry();
  const wrapped = (inside: ReactNode) => (
    <ThemeProvider scheme="day" width="wide" still {...around}>
      <AnchorProvider registry={registry}>{inside}</AnchorProvider>
    </ThemeProvider>
  );
  const drawn = render(wrapped(piece));
  return { ...drawn, registry, again: (inside: ReactNode) => drawn.rerender(wrapped(inside)) };
}

/** Everything that axe knows and that a page without a layout can answer. Colours are measured in the gallery. */
export async function expectClean(container: Element) {
  const { violations } = await axe.run(container, { rules: { region: { enabled: false } } });
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((node) => node.html) }))).toEqual([]);
}

export const readings = (registry: AnchorRegistry, kind: Reading['kind']) =>
  registry.read().filter((reading) => reading.kind === kind);
