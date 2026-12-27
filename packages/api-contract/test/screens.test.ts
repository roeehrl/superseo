import { describe, expect, it } from 'vitest';
import { appNames, buildScreens, readCommittedScreens, renderScreens } from '../scripts/generate-screens.ts';
import {
  adminScreenManifest,
  isAdminOperation,
  isAdminScreen,
  isMainOperation,
  isMainScreen,
  mainScreen,
  mainScreenManifest,
} from '../src/index.ts';
import { screenPath } from '../src/ops/index.ts';

describe('the screen lists', () => {
  it.each(appNames)('the committed list of the %s app is made from its screens.ts', (app) => {
    expect(readCommittedScreens(app)).toBe(renderScreens(app));
  });

  it('a change to a screen changes the hash', () => {
    expect(mainScreenManifest.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(mainScreenManifest.hash).toBe(buildScreens('main').hash);
    expect(mainScreenManifest.hash).not.toBe(adminScreenManifest.hash);
  });

  it('every name and every address stands once in its app', () => {
    for (const { screens } of [mainScreenManifest, adminScreenManifest]) {
      expect(new Set(screens.map(({ name }) => name)).size).toBe(screens.length);
      const addresses = screens.map(({ shell, address }) => `${shell} ${address}`);
      expect(new Set(addresses).size).toBe(addresses.length);
    }
  });

  it('every operation of a screen is in the registry of its app', () => {
    expect(mainScreenManifest.shell_operations.filter((name) => !isMainOperation(name))).toEqual([]);
    expect(adminScreenManifest.shell_operations.filter((name) => !isAdminOperation(name))).toEqual([]);
    for (const { name, operations } of mainScreenManifest.screens) {
      expect(
        operations.filter((operation) => !isMainOperation(operation)),
        name,
      ).toEqual([]);
    }
    for (const { name, operations } of adminScreenManifest.screens) {
      expect(
        operations.filter((operation) => !isAdminOperation(operation)),
        name,
      ).toEqual([]);
    }
  });

  it('an agent can show no phone screen (D36), except the list of notices, which is also a page at wide width', () => {
    const shown = mainScreenManifest.screens.filter(
      ({ shell, can_be_shown }) => shell === 'phone' && can_be_shown,
    );
    expect(shown.map(({ name }) => name)).toEqual(['PhoneNotifications']);
  });

  it('a page outside the list is not a screen', () => {
    expect(mainScreenManifest.pages_outside.filter(isMainScreen)).toEqual([]);
    expect(adminScreenManifest.pages_outside.filter(isAdminScreen)).toEqual([]);
    expect(isMainScreen('AdminRecords')).toBe(false);
    expect(mainScreen('Approvals').name).toBe('Approvals');
  });

  it('screenPath picks a matching record path over the base list address', () => {
    expect(screenPath('admin', 'AdminCustomers', { org: 'abc' })).toBe('/customers/abc');
    expect(screenPath('admin', 'AdminCustomers', {})).toBe('/customers');
    expect(screenPath('main', 'Lessons', { lesson: '123' })).toBe('/lessons/123');
    expect(screenPath('main', 'Lessons', {})).toBe('/lessons');
    expect(screenPath('main', 'PhonePostByHand', { draft: 'd1' })).toBe('/briefs/d1');
  });
});
