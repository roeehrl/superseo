import { mainOperations } from '@superseo/api-contract/registry';
import { describe, expect, it } from 'vitest';
import {
  isScreenName,
  pagesOutsideTheList,
  phoneTabs,
  productHeaderOperations,
  productTabs,
  type ScreenShape,
  screenAt,
  screenStates,
  screens,
  screensCalling,
  shellOperations,
  sideMenu,
  tabRows,
} from './screens.ts';

const all: readonly ScreenShape[] = screens;

describe('the screen list', () => {
  it('is reached: every screen is in the menu, a row of tabs or the phone’s tabs, or has a parent', () => {
    const placed = new Set<string>([
      ...sideMenu.flatMap(({ items }) => items.map(({ screen }) => screen)),
      ...productTabs.map(({ screen }) => screen),
      ...Object.values(tabRows).flat(),
      ...phoneTabs.map(({ screen }) => screen),
    ]);
    const lost = all.filter(
      ({ name, parent, frame, shell }) =>
        !placed.has(name) && parent === undefined && frame !== 'bare' && shell !== 'phone',
    );
    expect(lost.map(({ name }) => name)).toEqual([]);
    expect(all.flatMap(({ parent }) => (parent && !isScreenName(parent) ? [parent] : []))).toEqual([]);
  });

  it('opens a screen by its address, in the shell that has it', () => {
    for (const entry of screens) expect(screenAt(entry.address, entry.shell)?.name).toBe(entry.name);
  });

  it('gives every parameter of its addresses, and no other', () => {
    for (const { name, address, otherAddresses, params } of all) {
      const inAddress = [...[address, ...otherAddresses].join(' ').matchAll(/:(\w+)|\[(\w+)\]/g)].map(
        ([, colon, square]) => colon ?? square,
      );
      const inPath = params.filter((param) => param.in === 'path').map((param) => param.name);
      expect(inPath.sort(), name).toEqual([...new Set(inAddress)].sort());
    }
  });
});

it('every line of the main registry with a screen is called on it, or by the frame around it', () => {
  const states = new Map<string, readonly string[]>(
    [...screenStates, ...pagesOutsideTheList].map(({ name, operations }) => [name, operations]),
  );
  const everywhere = new Set<string>([...shellOperations, ...productHeaderOperations]);
  const missing = mainOperations.flatMap(({ name, screen }) => {
    if (everywhere.has(name)) return [];
    const called =
      states.get(screen)?.includes(name) || screensCalling(name).some((one) => one.name === screen);
    return called ? [] : [`${name} on ${screen}`];
  });
  expect(missing).toEqual([]);
});
