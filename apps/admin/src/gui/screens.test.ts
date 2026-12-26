import { adminOperations } from '@superseo/api-contract/registry';
import { describe, expect, it } from 'vitest';
import {
  type AdminScreenEntry,
  adminMenuGroups,
  adminOperationsWithoutScreen,
  adminScreens,
  adminScreensCalling,
  adminShellOperations,
  isAdminScreen,
} from './screens.ts';

const all: readonly AdminScreenEntry[] = adminScreens;

describe('the screen list', () => {
  it('has every screen an agent can show in the menu, and leads only to its own screens', () => {
    expect(all.filter(({ nav, registersView }) => registersView !== (nav !== null))).toEqual([]);
    expect(all.flatMap(({ opens }) => opens.filter((name) => !isAdminScreen(name)))).toEqual([]);
    for (const { key } of adminMenuGroups) expect(all.some(({ nav }) => nav?.group === key)).toBe(true);
  });
});

it('every line of the admin registry is called on a screen, or is one that no screen is drawn for', () => {
  const elsewhere = new Set<string>([...adminShellOperations, ...adminOperationsWithoutScreen]);
  const missing = adminOperations.filter(
    ({ name }) => !elsewhere.has(name) && adminScreensCalling(name).length === 0,
  );
  expect(missing.map(({ name, screen }) => `${name} on ${screen}`)).toEqual([]);
});
