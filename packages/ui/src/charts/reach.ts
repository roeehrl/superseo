/** How large the button over a small thing in a drawing is, where its neighbours are near. */

export interface Placed {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface Sides {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const meet = (a: Sides, b: Sides) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Where two things part that lie one after the other: in the middle of the gap between them. */
const parting = (end: number, start: number) => (end + start) / 2;

/**
 * Each box grown around its middle to the least size. Where two of them would lie over one another, each gives way
 * up to the middle between the two things, so that a press always reaches the nearer one. None becomes smaller
 * than the thing itself.
 */
export function grown(boxes: readonly Placed[], least: number): Placed[] {
  const own = boxes.map(({ x, y, w, h }): Sides => ({ left: x, right: x + w, top: y, bottom: y + h }));
  const wide = own.map(({ left, right, top, bottom }): Sides => {
    const [x, y] = [Math.max(0, least - (right - left)) / 2, Math.max(0, least - (bottom - top)) / 2];
    return { left: left - x, right: right + x, top: top - y, bottom: bottom + y };
  });
  const fair = wide.map((sides) => ({ ...sides }));
  for (const [i, a] of own.entries()) {
    for (const [j, b] of own.entries()) {
      const [at, beside] = [wide[i], wide[j]];
      const cut = fair[i];
      if (i === j || at === undefined || beside === undefined || cut === undefined || !meet(at, beside))
        continue;
      const dx = b.left + b.right - a.left - a.right;
      const dy = b.top + b.bottom - a.top - a.bottom;
      if (Math.abs(dx) >= Math.abs(dy)) {
        if (dx > 0) cut.right = Math.min(cut.right, Math.max(a.right, parting(a.right, b.left)));
        if (dx < 0) cut.left = Math.max(cut.left, Math.min(a.left, parting(b.right, a.left)));
      } else if (dy > 0) cut.bottom = Math.min(cut.bottom, Math.max(a.bottom, parting(a.bottom, b.top)));
      else cut.top = Math.max(cut.top, Math.min(a.top, parting(b.bottom, a.top)));
    }
  }
  return fair.map(({ left, right, top, bottom }) => ({ x: left, y: top, w: right - left, h: bottom - top }));
}
