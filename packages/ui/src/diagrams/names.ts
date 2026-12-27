/** Names beside marks that are strewn over a field: each takes the first side where nothing stands yet. */
import type { Shape } from '../charts/shapes.ts';
import { fitText, type TextStyle, textWidth } from '../charts/text.ts';

export interface Named {
  id: string;
  name: string;
  x: number;
  y: number;
  r: number;
}

export interface Field {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Room {
  x: number;
  y: number;
  w: number;
  h: number;
}

const hits = (a: Room, b: Room) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The names in the order of their marks: the first ones find their place first. One without a place is left out. */
export function namesOf(
  marks: readonly Named[],
  field: Field,
  style: TextStyle,
  widest = 220,
): Map<string, Shape> {
  const { size } = style;
  const taken: Room[] = marks.map(({ x, y, r }) => ({ x: x - r, y: y - r, w: r * 2, h: r * 2 }));
  const names = new Map<string, Shape>();
  for (const { id, name, x, y, r } of marks) {
    const text = fitText(name, widest, style);
    const w = textWidth(text, style);
    const h = size + 4;
    const sides = [
      { anchor: 'start', at: x + r + 6, x: x + r + 6, y: y - h / 2 },
      { anchor: 'end', at: x - r - 6, x: x - r - 6 - w, y: y - h / 2 },
      { anchor: 'middle', at: x, x: x - w / 2, y: y + r + 3 },
      { anchor: 'middle', at: x, x: x - w / 2, y: y - r - 3 - h },
    ] as const;
    const free = sides.find((side) => {
      const room = { x: side.x, y: side.y, w, h };
      const inside =
        room.x >= field.left &&
        room.x + w <= field.right &&
        room.y >= field.top &&
        room.y + h <= field.bottom;
      return inside && !taken.some((other) => hits(room, other));
    });
    if (free === undefined) continue;
    taken.push({ x: free.x, y: free.y, w, h });
    names.set(id, {
      kind: 'text',
      x: free.at,
      y: free.y + size,
      text,
      size,
      ...(style.face ? { face: style.face } : {}),
      ...(style.strong ? { strong: true } : {}),
      anchor: free.anchor,
      fill: 'ink',
    });
  }
  return names;
}
