/** The geometry of an agent's marks. Physical points, because the page under them has them. */
import type { Box } from '../anchor/registry.ts';

export interface Point {
  readonly x: number;
  readonly y: number;
}

export const middleOf = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

const grown = (box: Box, by: number): Box => ({
  x: box.x - by,
  y: box.y - by,
  width: box.width + 2 * by,
  height: box.height + 2 * by,
});

/** Where the line from the middle of a box to a place leaves the box. */
export function edgeToward(box: Box, to: Point): Point {
  const from = middleOf(box);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return from;
  const scale = Math.min(
    dx === 0 ? Number.POSITIVE_INFINITY : box.width / 2 / Math.abs(dx),
    dy === 0 ? Number.POSITIVE_INFINITY : box.height / 2 / Math.abs(dy),
    1,
  );
  return { x: from.x + dx * scale, y: from.y + dy * scale };
}

/** A line and how long it is, so that it can be drawn from its beginning. */
export interface Drawn {
  readonly path: string;
  readonly length: number;
}

const round = (value: number) => Math.round(value * 10) / 10;
const at = ({ x, y }: Point) => `${round(x)} ${round(y)}`;

export function outlineOf(anchored: Box): Drawn {
  const { x, y, width, height } = grown(anchored, 4);
  const r = Math.min(6, width / 2, height / 2);
  const path = [
    `M${at({ x: x + r, y })}`,
    `H${round(x + width - r)}`,
    `A${r} ${r} 0 0 1 ${at({ x: x + width, y: y + r })}`,
    `V${round(y + height - r)}`,
    `A${r} ${r} 0 0 1 ${at({ x: x + width - r, y: y + height })}`,
    `H${round(x + r)}`,
    `A${r} ${r} 0 0 1 ${at({ x, y: y + height - r })}`,
    `V${round(y + r)}`,
    `A${r} ${r} 0 0 1 ${at({ x: x + r, y })}`,
    'Z',
  ].join('');
  return { path, length: 2 * (width + height) - (8 - 2 * Math.PI) * r };
}

/** Round a thing, so its corners are inside too. */
export function circleOf(anchored: Box): Drawn {
  const { x, y } = middleOf(anchored);
  const a = (anchored.width / 2) * Math.SQRT2 + 4;
  const b = (anchored.height / 2) * Math.SQRT2 + 4;
  const path = `M${at({ x, y: y - b })}A${round(a)} ${round(b)} 0 1 1 ${at({ x, y: y + b })}A${round(a)} ${round(b)} 0 1 1 ${at({ x, y: y - b })}`;
  const h = ((a - b) / (a + b)) ** 2;
  return { path, length: Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h))) };
}

export function underlineOf({ x, y, width, height }: Box): Drawn {
  const under = y + height + 3;
  return { path: `M${at({ x, y: under })}H${round(x + width)}`, length: width };
}

export function strokeOf(points: readonly Point[]): Drawn {
  const [first, ...rest] = points;
  if (first === undefined) return { path: '', length: 0 };
  let length = 0;
  let before = first;
  for (const point of rest) {
    length += Math.hypot(point.x - before.x, point.y - before.y);
    before = point;
  }
  return { path: `M${at(first)}${rest.map((point) => `L${at(point)}`).join('')}`, length };
}

export interface DrawnArrow extends Drawn {
  readonly head: string;
}

/** From the edge of one thing to the edge of another. */
export function arrowOf(from: Box, to: Box): DrawnArrow {
  const start = edgeToward(grown(from, 3), middleOf(to));
  const end = edgeToward(grown(to, 5), middleOf(from));
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const wing = (turn: number): Point => ({
    x: end.x - 11 * Math.cos(angle + turn),
    y: end.y - 11 * Math.sin(angle + turn),
  });
  return {
    path: `M${at(start)}L${at(end)}`,
    length: Math.hypot(end.x - start.x, end.y - start.y),
    head: `M${at(wing(0.45))}L${at(end)}L${at(wing(-0.45))}`,
  };
}

/** How large the point of a pointer is, without the ring round it. */
export const pointRadius = 6;

/** How wide the words of a mark may be. */
export const noteWidth = 260;

export interface NotePlace {
  /** Measured from the left, or from the right for words that end beside the thing. */
  readonly x?: number;
  readonly right?: number;
  /** Measured from the top, or from the bottom for words that stand over the thing. */
  readonly top?: number;
  readonly bottom?: number;
}

/** The words of a mark stand under what they are about, or over it at the end of the page, and always on it. */
export function noteBeside(box: Box, page: { width: number; height: number }): NotePlace {
  const wide = Math.min(noteWidth, page.width - 16);
  const x = Math.max(8, Math.min(box.x, page.width - wide - 8));
  const under = box.y + box.height + 10;
  if (under + 64 <= page.height || box.y < 74)
    return { x, top: Math.max(8, Math.min(under, page.height - 64)) };
  return { x, bottom: page.height - box.y + 10 };
}

/** The words of a pointer stand beside its point, on the side where there is more room. */
export function noteAside({ x, y }: Point, page: { width: number; height: number }): NotePlace {
  const away = pointRadius + 8;
  const top = Math.max(8, Math.min(y - 16, page.height - 64));
  return x + away + noteWidth <= page.width - 8 || x < page.width / 2
    ? { x: Math.max(8, x + away), top }
    : { right: Math.max(8, page.width - x + away), top };
}
