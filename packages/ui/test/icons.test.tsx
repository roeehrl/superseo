import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Icon, iconPaths, NavItem, ThemeProvider } from '../src/index.ts';

const build = readFileSync(join(import.meta.dirname, '../../../mockups/build.py'), 'utf8');
const dictionary = build.slice(build.indexOf('\nI = {'), build.indexOf('\n}', build.indexOf('\nI = {')));

it('has every icon of the mockups', () => {
  const names = [...dictionary.matchAll(/"([a-z0-9-]+)":/g)].map(([, name]) => name);
  expect(names.length).toBeGreaterThan(60);
  expect(Object.keys(iconPaths).sort()).toEqual(names.sort());
});

it('turns an icon that points along the line where the text runs the other way', () => {
  const draw = (direction: 'ltr' | 'rtl', name: 'right' | 'check') => {
    const { container, unmount } = render(
      <ThemeProvider direction={direction}>
        <Icon name={name} />
      </ThemeProvider>,
    );
    const turned = container.querySelector('svg')?.getAttribute('style')?.includes('scaleX(-1)') === true;
    unmount();
    return turned;
  };
  expect(draw('ltr', 'right')).toBe(false);
  expect(draw('rtl', 'right')).toBe(true);
  expect(draw('rtl', 'check')).toBe(false);
});

it('begins at the other side where the text runs the other way, whatever the language tag', () => {
  const { container } = render(
    <ThemeProvider direction="rtl" language="en" width="wide" still>
      <NavItem label="Today" icon="calendar" current />
    </ThemeProvider>,
  );
  expect(container.querySelector('[lang="en"] [dir="rtl"]')).not.toBeNull();
  const word = screen.getByText('Today');
  expect(word.style.textAlign).toBe('right');
  // The bar of the current item stands at the start.
  const bar = [...container.querySelectorAll<HTMLElement>('div')].find((one) => one.style.width === '3px');
  expect(bar?.style.right).toBe('-8px');
});
