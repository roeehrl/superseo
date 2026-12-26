import { describe, expect, test } from 'vitest';
import { chosenAtFirst, lasts, levelAsked, levelsFor, scopeOf } from '../levels.ts';

const hour = 3_600_000;

describe('levels', () => {
  test('none above the role is offered', () => {
    expect(levelsFor('main', 'viewer')).toEqual(['read_only']);
    expect(levelsFor('main', 'member')).toEqual(['read_only', 'operate']);
    expect(levelsFor('main', 'admin')).toEqual(['read_only', 'operate', 'administer']);
    expect(levelsFor('main', 'owner')).toEqual(['read_only', 'operate', 'administer']);
    expect(levelsFor('main', null)).toEqual([]);
    expect(levelsFor('admin', 'support')).toEqual(['read_only']);
    expect(levelsFor('admin', 'scoped')).toEqual(['read_only', 'administer']);
    expect(levelsFor('admin', 'owner')).toEqual(['read_only', 'administer']);
  });

  test('the highest offered is never chosen beforehand', () => {
    const all = ['read_only', 'operate', 'administer'] as const;
    expect(chosenAtFirst(all, null)).toBe('read_only');
    expect(chosenAtFirst(all, 'operate')).toBe('operate');
    expect(chosenAtFirst(all, 'administer')).toBe('read_only');
    expect(chosenAtFirst(['read_only', 'operate'], 'operate')).toBe('read_only');
    expect(chosenAtFirst(['read_only'], 'read_only')).toBeNull();
    expect(chosenAtFirst([], null)).toBeNull();
  });

  test('how long each lasts', () => {
    expect(lasts('main', 'read_only')).toEqual({ ms: 720 * hour, renews: true });
    expect(lasts('main', 'operate')).toEqual({ ms: 720 * hour, renews: true });
    expect(lasts('main', 'administer')).toEqual({ ms: 8 * hour, renews: false });
    expect(lasts('admin', 'read_only')).toEqual({ ms: 8 * hour, renews: false });
    expect(lasts('admin', 'administer')).toEqual({ ms: 8 * hour, renews: false });
  });

  test('scopes', () => {
    expect(levelAsked('superseo.read superseo.operate offline_access')).toBe('operate');
    expect(levelAsked('openid')).toBeNull();
    expect(levelAsked(undefined)).toBeNull();
    expect(scopeOf('main', 'operate')).toBe('superseo.read superseo.operate');
    expect(scopeOf('admin', 'administer')).toBe('superseo.read superseo.administer');
  });
});
