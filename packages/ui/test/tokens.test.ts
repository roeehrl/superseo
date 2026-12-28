/** The tokens against the tables of chapter 17, and the contrast that chapter 18a section 5 asks for. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { type Colors, day, night, onProduct, productColor, productColors } from '../src/tokens/colors.ts';
import { radius, space, touchTarget, widthOf } from '../src/tokens/space.ts';
import { steps } from '../src/tokens/type.ts';

const chapter = readFileSync(join(import.meta.dirname, '../../../docs/design/17-design-language.md'), 'utf8');

/** The colour roles of each line of the table of section 3, in the order in which the line names them. */
const lines: Readonly<Record<string, readonly (keyof Colors)[]>> = {
  Paper: ['paper'],
  Chart: ['chart'],
  Card: ['card'],
  'Wash, Wash 2': ['wash', 'wash2'],
  'Line, Line 2': ['line', 'line2'],
  'Ink, Ink 2, Ink 3': ['ink', 'ink2', 'ink3'],
  'Magenta, its ink, its wash': ['magenta', 'magentaInk', 'magentaWash'],
  'Deep water, its ink, its wash': ['sea', 'seaInk', 'seaWash'],
  Fair: ['fair', 'fairWash'],
  Watch: ['watch', 'watchWash', 'watchFill'],
  Foul: ['foul', 'foulWash'],
  'Land, Shallows': ['land', 'shallows'],
};
const table = chapter.split('\n').flatMap((line) => {
  const [, role, byDay, byNight] = line.split('|').map((cell) => cell.trim());
  const colors = (cell: string | undefined) => cell?.match(/#[0-9A-F]{6}/gi) ?? [];
  return role && colors(byDay).length > 0 ? [{ role, byDay: colors(byDay), byNight: colors(byNight) }] : [];
});

it('has every colour of the chapter, by day and by night', () => {
  expect(table.map(({ role }) => role)).toEqual([...Object.keys(lines), 'Products']);
  for (const { role, byDay, byNight } of table) {
    const names = lines[role];
    if (names === undefined) expect(byDay).toEqual(productColors.slice(0, byDay.length));
    else {
      expect(names.slice(0, byDay.length).map((name) => day[name])).toEqual(byDay);
      expect(names.slice(0, byNight.length).map((name) => night[name])).toEqual(byNight);
    }
  }
  // The chapter gives the fill of Watch by day alone.
  expect(night.watchFill).toBe(night.watch);
});

function light(color: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const part = Number.parseInt(color.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [low = 0, high = 0] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const grounds = ['paper', 'chart', 'card', 'wash'] as const;
const onGround = ['ink', 'ink2', 'ink3', 'magentaInk', 'sea', 'seaInk', 'fair', 'watch', 'foul'] as const;
const pairs: readonly (readonly [keyof Colors, keyof Colors])[] = [
  ...grounds.flatMap((ground) => onGround.map((ink) => [ink, ground] as const)),
  ['magentaInk', 'magentaWash'],
  ['seaInk', 'seaWash'],
  ['fair', 'fairWash'],
  ['watch', 'watchWash'],
  ['foul', 'foulWash'],
  ['ink', 'land'],
  ['ink', 'shallows'],
  ['ink2', 'wash2'],
  ['onMagenta', 'magenta'],
  ['onSea', 'sea'],
  ['onAdministering', 'administering'],
  ['paper', 'ink'],
  ['onMark', 'markBlue'],
  ['onMark', 'markGreen'],
  ['onMark', 'markPurple'],
  ['onMark', 'markGrey'],
];
it.each([
  ['day', day],
  ['night', night],
] as const)('can be read by %s: 4.5 to 1 for every ink on its ground', (_, colors) => {
  const weak = pairs
    .map(([ink, ground]) => ({ ink, ground, contrast: contrast(colors[ink], colors[ground]) }))
    .filter((pair) => pair.contrast < 4.5);
  expect(weak).toEqual([]);
});

it('gives each product a colour by its place, and ten of them one each', () => {
  expect(productColor(0)).toBe(productColors[0]);
  expect(productColor(productColors.length)).toBe(productColors[0]);
  expect(new Set(productColors.map((_, place) => productColor(place))).size).toBe(10);
  // The letter on a small mark is 11 points: small text.
  for (const color of productColors) expect(contrast(onProduct(color), color)).toBeGreaterThan(4.5);
});

it('shows the colour of a product on every ground, by day by itself and by night by its edge', () => {
  for (const ground of grounds) {
    for (const color of productColors) expect(contrast(color, day[ground])).toBeGreaterThan(3);
    expect(contrast(night.productEdge, night[ground])).toBeGreaterThan(3);
  }
});

it('gives no mark of an agent the colour of a state or of a person', () => {
  for (const colors of [day, night]) {
    const states = [colors.fair, colors.watch, colors.watchFill, colors.foul, colors.magenta, colors.ink3];
    for (const mark of [colors.markBlue, colors.markGreen, colors.markPurple, colors.markGrey]) {
      expect(states).not.toContain(mark);
      expect(contrast(mark, colors.paper)).toBeGreaterThan(3);
    }
  }
});

it('has the sizes of the chapter', () => {
  expect(steps.title).toMatchObject({ fontSize: 30, lineHeight: 36 });
  expect(steps.hero).toMatchObject({ fontSize: 88, lineHeight: 84 });
  expect(steps.body).toMatchObject({ fontSize: 14, lineHeight: 20 });
  expect([steps.small, steps.control, steps.large].map((step) => step.fontSize)).toEqual([12, 13, 16]);
  expect(steps.label).toMatchObject({ fontSize: 11, lineHeight: 16 });
  expect(steps.voice).toMatchObject({ fontSize: 16, lineHeight: 24 });
  expect(radius).toMatchObject({ control: 6, tag: 3 });
  expect(touchTarget).toBe(44);
  expect(space[16]).toBe(16);
});

it('knows the three widths', () => {
  expect([1200, 1199, 720, 719].map(widthOf)).toEqual(['wide', 'medium', 'medium', 'phone']);
});
