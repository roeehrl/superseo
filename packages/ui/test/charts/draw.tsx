import { render } from '@testing-library/react';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { expect } from 'vitest';
import { ThemeProvider, type ThemeProviderProps } from '../../src/theme/index.ts';

export const draw = (piece: ReactNode, theme: Omit<ThemeProviderProps, 'children'> = {}) =>
  render(
    <ThemeProvider still {...theme}>
      {piece}
    </ThemeProvider>,
  );

export async function expectNoViolations(container: Element) {
  const { violations } = await axe.run(container, { rules: { region: { enabled: false } } });
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`)).toEqual([]);
}

/** The rows of the first table, as their cells. */
export const rowsOf = (container: Element) =>
  [...container.querySelectorAll('[role=row]')].map((row) =>
    [...row.children].map((cell) => cell.textContent ?? ''),
  );
