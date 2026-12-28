/** From an address to the parameters of a screen, and back. Chapter 18a section 4. */
import { describe, expect, it } from 'vitest';
import { addressOf, daysOfWindow, matchAddress, readParams, screensAt } from '../src/define/address.ts';
import type { ScreenInfo } from '../src/define/app.ts';

const id = '5f1d9d5e-1c1a-4c5e-8d8e-0a1b2c3d4e5f';
const screen = (name: string, addresses: string[], more: Partial<ScreenInfo> = {}) =>
  ({ name, addresses, shell: 'desktop', params: [], ...more }) as unknown as ScreenInfo;

const lessons = screen('Lessons', ['/lessons', '/lessons/[lesson]'], {
  params: [
    { name: 'lesson', in: 'path', type: 'id' },
    { name: 'state', in: 'query', type: 'enum', values: ['proposed', 'applied'], default: 'proposed' },
    { name: 'n', in: 'query', type: 'number' },
    { name: 'open', in: 'query', type: 'boolean' },
    { name: 'day', in: 'query', type: 'date' },
    { name: 'window', in: 'query', type: 'enum', values: ['7d', '28d'], default: '28d', two_dates: true },
  ],
});
const all = [
  lessons,
  screen('New', ['/lessons/new']),
  screen('Wide', ['/today']),
  screen('Phone', ['/today'], { shell: 'phone' }),
];

describe('reading an address', () => {
  it('gives each type, and the defaults', () => {
    const { params, wrong } = readParams(lessons, {
      state: 'applied',
      n: '4',
      open: '1',
      day: '2027-02-28',
      window: '2027-01-01..2027-01-12',
      other: 'x',
    });
    expect(params).toEqual({
      lesson: null,
      state: 'applied',
      n: 4,
      open: true,
      day: '2027-02-28',
      window: '2027-01-01..2027-01-12',
    });
    expect(wrong).toEqual([]);
  });

  it('takes the number of a step in a recording, as the server does, and no number for another record', () => {
    const run = screen('RunDetail', ['/runs/[run]'], {
      params: [
        { name: 'run', in: 'path', type: 'id' },
        { name: 'step', in: 'query', type: 'id' },
      ],
    });
    expect(readParams(run, { run: id, step: '4' })).toEqual({ params: { run: id, step: '4' }, wrong: [] });
    expect(readParams(run, { run: id, step: id }).wrong).toEqual([]);
    expect(readParams(run, { run: id, step: '-4' }).wrong).toEqual(['step']);
    expect(
      readParams(screen('Runs', ['/runs'], { params: [{ name: 'run', in: 'query', type: 'id' }] }), {
        run: '4',
      }).wrong,
    ).toEqual(['run']);
  });

  it('puts the default for a wrong value, and names it', () => {
    const { params, wrong } = readParams(lessons, {
      state: 'gone',
      n: 'x',
      open: 'perhaps',
      day: '2027-02-30',
      window: '2027-02-01..2027-01-01',
    });
    expect(params).toMatchObject({ state: 'proposed', n: null, open: null, day: null, window: '28d' });
    expect(wrong).toEqual(['state', 'n', 'open', 'day', 'window']);
  });

  it('leaves a record that cannot be for the server to refuse', () => {
    expect(readParams(lessons, { lesson: 'no-id' })).toMatchObject({
      params: { lesson: 'no-id' },
      wrong: [],
    });
  });

  it('reads two days', () => {
    expect(daysOfWindow('2027-01-01..2027-01-12')).toEqual({ from: '2027-01-01', to: '2027-01-12' });
    expect(daysOfWindow('28d')).toBeNull();
  });
});

describe('making an address', () => {
  it('names the record in the path, and leaves out what is the default', () => {
    expect(addressOf(lessons)).toBe('/lessons');
    expect(addressOf(lessons, { lesson: id, state: 'proposed', n: 0, open: false })).toBe(
      `/lessons/${id}?n=0&open=false`,
    );
    expect(
      addressOf(screen('One', ['/a/[b]'], { params: [{ name: 'b', in: 'path', type: 'key' }] }), {
        b: 'a/b c',
      }),
    ).toBe('/a/a%2Fb%20c');
  });
  it('refuses to make one without its record', () => {
    expect(() => addressOf(screen('One', ['/a/[b]']))).toThrow('One');
  });
});

describe('finding a screen', () => {
  it('takes a word before a record, and the path before the query', () => {
    expect(matchAddress(all, '/lessons/new')?.pattern).toBe('/lessons/new');
    expect(matchAddress(all, `/lessons/${id}?lesson=other&state=applied`)).toEqual({
      pattern: '/lessons/[lesson]',
      raw: { lesson: id, state: 'applied' },
    });
    expect(matchAddress(all, '/nowhere')).toBeNull();
  });
  it('gives the wide one and the one of a phone', () => {
    const { wide, phone } = screensAt(all, '/today');
    expect([wide?.name, phone?.name]).toEqual(['Wide', 'Phone']);
    expect(screensAt(all, '/lessons').phone).toBeUndefined();
  });
});
