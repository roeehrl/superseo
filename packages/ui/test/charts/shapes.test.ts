import { expect, it } from 'vitest';
import {
  fitText,
  type HorizonLine,
  horizonShapes,
  isNear,
  linearScale,
  logTicks,
  mirror,
  niceTicks,
  pictureOf,
  type Shape,
  type Shapes,
  spacedOut,
  textWidth,
  wrapText,
} from '../../src/charts/index.ts';
import { bearing, bearingText, roseShapes } from '../../src/charts/Rose.tsx';
import { themeOf } from '../../src/theme/index.ts';

const day = 86_400_000;
const flat = (shapes: Shapes): Shape[] =>
  shapes.flatMap((shape) => (shape.kind === 'group' ? flat(shape.shapes) : [shape]));
/** The level runs of a line in the sea colour: where from, where to, how thick, how dashed. */
const runs = (shapes: Shapes) =>
  shapes.flatMap((shape) => {
    if (shape.kind !== 'path' || shape.stroke !== 'sea') return [];
    const [from, to] = shape.steps;
    if (from?.[0] !== 'M' || to?.[0] !== 'L' || from[2] !== to[2]) return [];
    return [{ from: from[1], to: to[1], width: shape.width, dash: shape.dash }];
  });

it('has round ticks from zero, whole ones for counts, and powers with their thirds on a log scale', () => {
  expect(niceTicks(940, 4)).toEqual([0, 250, 500, 750, 1000]);
  expect(niceTicks(2, 4, { whole: true }).every(Number.isInteger)).toBe(true);
  expect(logTicks(940, 10)).toEqual([10, 30, 100, 300, 1000]);
  const scale = linearScale([0, 10], [100, 200]);
  expect(scale.back(scale.at(3))).toBeCloseTo(3);
});

it('measures, cuts and wraps text without a page', () => {
  const style = { size: 12 };
  expect(textWidth('wide words', style)).toBeGreaterThan(textWidth('wide', style));
  expect(textWidth(fitText('a very long name of a place', 60, style), style)).toBeLessThanOrEqual(60);
  expect(wrapText('one two three four five six', 50, style, 2)).toHaveLength(2);
});

it('mirrors places and not words', () => {
  const [text, box] = mirror(
    [
      { kind: 'text', x: 10, y: 0, text: 'abc', size: 11, anchor: 'start' },
      { kind: 'rect', x: 0, y: 0, w: 30, h: 5 },
    ],
    100,
  );
  expect(text).toMatchObject({ x: 90, text: 'abc', anchor: 'end' });
  expect(box).toMatchObject({ x: 70, w: 30 });
});

it('ends the line of a product at its mark, and takes that of the organization on, thinner', () => {
  const span = { now: 0, end: 20 * day };
  const product: HorizonLine = { id: 'a', label: '', until: { at: 5 * day } };
  const [only, ...others] = runs(horizonShapes(product, span, 416).shapes);
  expect(others).toEqual([]);
  expect(only).toMatchObject({ from: 8, to: 108 });
  const both = runs(
    horizonShapes({ ...product, firstStop: { at: 5 * day }, until: { at: 15 * day } }, span, 416).shapes,
  );
  const [on, first] = both;
  expect(on).toMatchObject({ from: 108, to: 308 });
  expect(first).toMatchObject({ from: 8, to: 108 });
  expect(on?.width).toBeLessThan(first?.width ?? 0);
});

it('draws what more a yes would give dashed, and the next one dotted', () => {
  const line: HorizonLine = {
    id: 'a',
    label: '',
    until: { at: 5 * day },
    wouldRun: [{ at: 8 * day }, { at: 12 * day }],
  };
  const dashes = runs(horizonShapes(line, { now: 0, end: 20 * day }, 416).shapes).map(({ dash }) => dash);
  expect(dashes.filter(Boolean)).toEqual([
    [6, 4],
    [2, 3],
  ]);
});

it('turns the mark magenta under two days, and not at two', () => {
  expect(isNear(2 * day, 0)).toBe(false);
  expect(isNear(2 * day - 1, 0)).toBe(true);
  const mark = (at: number) =>
    flat(horizonShapes({ id: 'a', label: '', until: { at } }, { now: 0, end: 20 * day }, 416).shapes)
      .filter((shape) => shape.kind === 'circle')
      .at(-1)?.fill;
  expect(mark(day)).toBe('magenta');
  expect(mark(3 * day)).toBe('sea');
});

it('spreads the petals over the compass, and gives an empty one its reason', () => {
  expect([0, 1, 2, 3].map((index) => bearingText(bearing(index, 6)))).toEqual([
    '000°',
    '060°',
    '120°',
    '180°',
  ]);
  const petals = [
    { id: 'search', name: 'Search', value: 1000, says: '1,000', before: 10 },
    { id: 'social', name: 'Social', value: null, gap: 'Not connected yet' },
  ];
  const { shapes, called } = roseShapes({ petals, format: String }, 780);
  expect(called).toBe(true);
  const texts = flat(shapes).flatMap((shape) => (shape.kind === 'text' ? [shape.text] : []));
  expect(texts).toContain('Not connected yet');
  const empty = shapes.find((shape) => shape.kind === 'group' && shape.id === 'petal-social');
  expect(flat(empty ? [empty] : []).every((shape) => shape.kind === 'path' && shape.dash !== undefined)).toBe(
    true,
  );
  expect(roseShapes({ petals, format: String }, 360).called).toBe(false);
});

it('keeps the last tick label separated from the preceding tick after right-edge clamping', () => {
  // Without bounds the raw positions look far enough apart, but clamping the last tick left shrinks the gap.
  const places = [20, 100, 180, 260, 340, 400];
  const widths = places.map(() => 66);
  const chosen = spacedOut(places, widths, 14, [0, 404]);
  for (let i = 0; i < chosen.length - 1; i += 1) {
    const a = chosen[i] as number;
    const b = chosen[i + 1] as number;
    const ca = Math.min(Math.max(places[a] as number, 33), 404 - 33);
    const cb = Math.min(Math.max(places[b] as number, 33), 404 - 33);
    expect(cb - 33 - (ca + 33)).toBeGreaterThanOrEqual(14);
  }
});

it('expands rose canvas height so tall upright callouts never clip at top or bottom', () => {
  const petals = [
    {
      id: 'search',
      name: 'Search',
      value: 900,
      says: '900',
      unit: 'clicks',
      detail: 'Impressions: 28,921 across branded and unbranded queries',
      survey: { source: 'Search Console', date: 'to Sat 9 Jan' },
    },
    { id: 'east', name: 'AI answers', value: 120, says: '120' },
    {
      id: 'south',
      name: 'Email outreach',
      value: 40,
      says: '40',
      detail: 'Replies across active Nordic sequences and trade press',
      survey: { source: 'Mailboxes', date: 'to Tue 12 Jan' },
    },
    { id: 'west', name: 'Site', value: 1200, says: '1,200' },
  ];
  const { height, boxes } = roseShapes({ petals, format: String }, 780);
  for (const box of boxes) {
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.h).toBeLessThanOrEqual(height);
  }
});

it('writes a drawing as a file whose text cannot become markup', () => {
  const picture = pictureOf(
    [{ kind: 'group', id: 'node-a', shapes: [{ kind: 'text', x: 0, y: 10, text: '<script>"&', size: 12 }] }],
    { width: 100, height: 40, theme: themeOf('day', 'wide'), label: 'A < B', caption: 'Our own records' },
  );
  const parsed = new DOMParser().parseFromString(picture, 'image/svg+xml');
  expect(parsed.querySelector('script')).toBeNull();
  expect(parsed.querySelector('title')?.textContent).toBe('A < B');
  expect(picture).toContain('&lt;script&gt;&quot;&amp;');
  expect(picture).toContain('Our own records');
});
