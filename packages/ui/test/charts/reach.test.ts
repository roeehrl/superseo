import { expect, it } from 'vitest';
import { grown } from '../../src/charts/reach.ts';

const dot = (x: number, y: number) => ({ x: x - 6, y: y - 6, w: 12, h: 12 });
const inside = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }, px: number, py: number) =>
  px >= x && px <= x + w && py >= y && py <= y + h;

it('grows a small thing to what a finger needs, around its middle, and leaves a large one', () => {
  expect(grown([dot(100, 100), { x: 300, y: 0, w: 80, h: 50 }], 44)).toEqual([
    { x: 78, y: 78, w: 44, h: 44 },
    { x: 300, y: 0, w: 80, h: 50 },
  ]);
});

it('gives a press between two near things to the nearer one', () => {
  const [left, right] = grown([dot(100, 100), dot(120, 104)], 44);
  if (left === undefined || right === undefined) throw new Error('Two boxes');
  expect(inside(left, 109, 100)).toBe(true);
  expect(inside(right, 109, 100)).toBe(false);
  expect(inside(right, 111, 100)).toBe(true);
  expect(inside(left, 111, 100)).toBe(false);
  const [over, under] = grown([dot(100, 100), dot(100, 130)], 44);
  expect(over).toMatchObject({ y: 78, h: 37 });
  expect(under).toMatchObject({ y: 115, h: 37 });
});

it('makes nothing smaller than it is drawn', () => {
  const two = grown([dot(100, 100), dot(106, 100)], 24);
  for (const box of two) {
    expect(box.w).toBeGreaterThanOrEqual(12);
    expect(box.h).toBe(24);
  }
});

it('grows inwards at the edge of a drawing, so that nothing sticks out of it', () => {
  const size = { w: 200, h: 90 };
  expect(grown([dot(194, 84), dot(6, 6)], 44, size)).toEqual([
    { x: 156, y: 46, w: 44, h: 44 },
    { x: 0, y: 0, w: 44, h: 44 },
  ]);
  // Two at the edge still part between them.
  const [over, under] = grown([dot(194, 30), dot(194, 60)], 44, size);
  expect(over).toMatchObject({ x: 156, y: 8, h: 37 });
  expect(under).toMatchObject({ x: 156, y: 45, h: 37 });
});
