/**
 * Places for nodes and links that come without any, as `product.diagram_get` and `agent.map` answer them. Nodes
 * stand in columns, each to the right of what leads to it, in an order that keeps lines from crossing. A line
 * over more than one column has a place of its own in each column between, so no line runs through a node. A line
 * back goes round the outside, under the drawing.
 */
import type { Point } from '../charts/shapes.ts';
import { tidy } from './flow.ts';
import type { DiagramLink } from './model.ts';

export interface Box {
  id: string;
  w: number;
  h: number;
  /** The column it must stand in, from 0. Left out, it follows from the links. */
  column?: number | undefined;
}

export interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
  column: number;
}

export interface Arranged {
  width: number;
  height: number;
  nodes: ReadonlyMap<string, Placed>;
  /** The corners of each line, in straight runs. */
  links: ReadonlyMap<string, readonly Point[]>;
  /** The same lines as one step for each gap they go through, for a drawing that bends them. */
  steps: ReadonlyMap<string, readonly (readonly [Point, Point])[]>;
  /** Where the words of a line may begin, over its first run. */
  words: ReadonlyMap<string, Point>;
  /** The start of each column and its width. */
  columns: readonly { x: number; w: number }[];
}

export interface ArrangeOptions {
  /** Between two nodes of a column. */
  between?: number;
  /** Between two columns, at least. */
  apart?: number;
  /** Over the first row, for the names of columns. */
  top?: number;
  /** Extra room in the gap after a column, such as for a label on a line. */
  extra?: (link: DiagramLink) => number;
}

/** Between two upright runs in one gap. */
const track = 12;
/** What a line that passes a column takes of it. */
const passing = 10;

/** The column of each node: one after the last of what leads to it. A line that closes a circle is left out. */
function columnsOf(boxes: readonly Box[], links: readonly DiagramLink[]): Map<string, number> {
  const out = new Map<string, string[]>(boxes.map(({ id }) => [id, []]));
  for (const { from, to } of links) if (from !== to && out.has(to)) out.get(from)?.push(to);
  const state = new Map<string, 'open' | 'done'>();
  const forward: [string, string][] = [];
  const order: string[] = [];
  const visit = (id: string) => {
    state.set(id, 'open');
    for (const next of out.get(id) ?? []) {
      if (state.get(next) === 'open') continue;
      forward.push([id, next]);
      if (!state.has(next)) visit(next);
    }
    state.set(id, 'done');
    order.unshift(id);
  };
  for (const { id } of boxes) if (!state.has(id)) visit(id);
  const column = new Map(boxes.map(({ id, column: given }) => [id, given ?? 0]));
  const fixed = new Set(boxes.filter(({ column: given }) => given !== undefined).map(({ id }) => id));
  for (const id of order) {
    for (const [from, to] of forward) {
      if (from !== id || fixed.has(to)) continue;
      column.set(to, Math.max(column.get(to) ?? 0, (column.get(id) ?? 0) + 1));
    }
  }
  return column;
}

interface Slot {
  id: string;
  h: number;
  /** A place for a line that passes, and no node. */
  passes: boolean;
}

export function arrange(
  boxes: readonly Box[],
  given: readonly DiagramLink[],
  options: ArrangeOptions = {},
): Arranged {
  const { between = 16, apart = 64, top = 0, extra = () => 0 } = options;
  const known = new Set(boxes.map(({ id }) => id));
  const links = given.filter(({ from, to }) => from !== to && known.has(from) && known.has(to));
  const column = columnsOf(boxes, links);
  const at = (id: string) => column.get(id) ?? 0;
  const count = Math.max(0, ...column.values()) + 1;
  const rows: Slot[][] = Array.from({ length: count }, () => []);
  for (const { id, h } of boxes) rows[at(id)]?.push({ id, h, passes: false });

  // Each line forward as a chain of slots, one in each column.
  const chains = new Map<string, string[]>();
  const back: DiagramLink[] = [];
  for (const link of links) {
    if (at(link.to) <= at(link.from)) {
      back.push(link);
      continue;
    }
    const chain = [link.from];
    for (let index = at(link.from) + 1; index < at(link.to); index += 1) {
      const id = `${link.id}@${index}`;
      rows[index]?.push({ id, h: passing, passes: true });
      chain.push(id);
    }
    chains.set(link.id, [...chain, link.to]);
  }
  const hops = [...chains.values()].flatMap((chain) =>
    chain.slice(1).map((to, index) => [chain[index] ?? to, to] as const),
  );

  // Each column in the order of the middles of what it is joined to, a few times to and fro.
  const sweep = (from: number, by: 1 | -1) => {
    for (let index = from; index >= 0 && index < count; index += by) {
      const beside = new Map(
        (rows[index - by] ?? []).map(({ id }, place, all) => [id, (place + 0.5) / all.length]),
      );
      const row = rows[index] ?? [];
      const wanted = new Map(
        row.map(({ id }, place) => {
          const near = hops.flatMap(([a, b]) => {
            const other = a === id ? beside.get(b) : b === id ? beside.get(a) : undefined;
            return other === undefined ? [] : [other];
          });
          const own = (place + 0.5) / row.length;
          return [id, near.length === 0 ? own : near.reduce((sum, each) => sum + each, 0) / near.length];
        }),
      );
      row.sort((a, b) => (wanted.get(a.id) ?? 0) - (wanted.get(b.id) ?? 0));
    }
  };
  for (let round = 0; round < 4; round += 1) {
    sweep(1, 1);
    sweep(count - 2, -1);
  }
  sweep(1, 1);

  // The tallest column sets the height, and the others are spread over it.
  const tall = (row: readonly Slot[]) =>
    row.reduce((sum, { h }) => sum + h, 0) + Math.max(0, row.length - 1) * between;
  const inner = Math.max(0, ...rows.map(tall));
  const ys = new Map<string, number>();
  for (const row of rows) {
    const spare = inner - tall(row);
    const each = spare / (row.length + 1);
    let y = top + each;
    for (const { id, h } of row) {
      ys.set(id, Math.round(y));
      y += h + between + each;
    }
  }
  const slotOf = new Map(rows.flat().map((slot) => [slot.id, slot]));

  // The places along a side where lines leave and enter, in the order of where they go.
  const middleOf = (id: string) => (ys.get(id) ?? 0) + (slotOf.get(id)?.h ?? 0) / 2;
  const returns = (id: string, side: 'in' | 'out') =>
    back.filter(({ from, to }) => (side === 'out' ? from : to) === id);
  /** One of the evenly spread places of a side. The lines back take the last ones. */
  const along = (id: string, index: number, all: number) => {
    const slot = slotOf.get(id);
    return Math.round((ys.get(id) ?? 0) + ((slot?.h ?? 0) * (index + 1)) / (all + 1));
  };
  const port = (id: string, other: string, side: 'in' | 'out') => {
    if (slotOf.get(id)?.passes !== false) return Math.round(middleOf(id));
    const others = hops
      .flatMap(([a, b]) => (side === 'out' ? (a === id ? [b] : []) : b === id ? [a] : []))
      .sort((a, b) => middleOf(a) - middleOf(b));
    return along(id, others.indexOf(other), others.length + returns(id, side).length);
  };
  const backPort = (link: DiagramLink, side: 'in' | 'out') => {
    const id = side === 'out' ? link.from : link.to;
    const forward = hops.filter(([a, b]) => (side === 'out' ? a : b) === id).length;
    const own = returns(id, side);
    return along(id, forward + own.indexOf(link), forward + own.length);
  };

  // One upright run for each line that changes its height in a gap. Runs that would cross do so once.
  const legs = [...chains].flatMap(([id, chain]) =>
    chain.slice(1).map((to, index) => {
      const from = chain[index] ?? to;
      const y0 = port(from, to, 'out');
      const y1 = port(to, from, 'in');
      // A step of a few points is no bend but a flaw, so the line stays level and enters a little beside.
      const level = Math.abs(y1 - y0) < 8 && slotOf.get(to)?.passes === false;
      return { id, from, to, gap: at(chain[0] ?? '') + index, y0, y1: level ? y0 : y1 };
    }),
  );
  const tracks = new Map<(typeof legs)[number], number>();
  const wide = Array.from({ length: Math.max(0, count - 1) }, (_, index) => {
    const bent = legs.filter((leg) => leg.gap === index && leg.y0 !== leg.y1);
    const falling = bent.filter(({ y0, y1 }) => y1 > y0).sort((a, b) => b.y0 - a.y0);
    const rising = bent.filter(({ y0, y1 }) => y1 < y0).sort((a, b) => a.y0 - b.y0);
    [...falling, ...rising].forEach((leg, place) => {
      tracks.set(leg, place);
    });
    const words = Math.max(
      0,
      ...links.filter((link) => chains.has(link.id) && at(link.from) === index).map(extra),
    );
    return { size: apart + Math.max(0, bent.length - 1) * track + words, bent: bent.length, words };
  });
  const columns: { x: number; w: number }[] = [];
  let x = 0;
  rows.forEach((row, index) => {
    const w = Math.max(0, ...row.map(({ id }) => boxes.find((box) => box.id === id)?.w ?? 0));
    columns.push({ x, w });
    x += w + (wide[index]?.size ?? 0);
  });

  const nodes = new Map(
    boxes.map(({ id, w, h }): [string, Placed] => [
      id,
      { x: columns[at(id)]?.x ?? 0, y: ys.get(id) ?? 0, w, h, column: at(id) },
    ]),
  );
  const end = (id: string, index: number) => {
    const node = nodes.get(id);
    const place = columns[index];
    return node === undefined ? (place?.x ?? 0) + (place?.w ?? 0) : node.x + node.w;
  };
  const lines = new Map<string, Point[]>();
  const steps = new Map<string, [Point, Point][]>();
  const words = new Map<string, Point>();
  for (const [id, chain] of chains) {
    const points: Point[] = [];
    const parts: [Point, Point][] = [];
    chain.slice(1).forEach((to, index) => {
      const leg = legs.find((each) => each.id === id && each.to === to);
      if (leg === undefined) return;
      const hole = wide[leg.gap];
      const next = columns[leg.gap + 1]?.x ?? 0;
      const first = next - apart / 2 - Math.max(0, (hole?.bent ?? 1) - 1) * track;
      const turn = Math.round(first + (tracks.get(leg) ?? 0) * track);
      const start: Point = [end(leg.from, leg.gap), leg.y0];
      if (index === 0) {
        points.push(start);
        words.set(id, [(columns[leg.gap]?.x ?? 0) + (columns[leg.gap]?.w ?? 0) + 8, leg.y0 - 9]);
      }
      parts.push([start, [next, leg.y1]]);
      points.push([turn, leg.y0], [turn, leg.y1], [next, leg.y1]);
    });
    lines.set(id, tidy(points));
    steps.set(id, parts);
  }

  // Lines back run in strips under everything, 48 clear of the nodes.
  const floor = top + inner;
  const strip = back.some(({ label }) => label !== undefined) ? 36 : 20;
  back.forEach((link, index) => {
    const from = nodes.get(link.from);
    const to = nodes.get(link.to);
    if (from === undefined || to === undefined) return;
    const y = floor + 36 + index * strip;
    const [y0, y1] = [backPort(link, 'out'), backPort(link, 'in')];
    // Out into the gap after its column and back in from the gap before, where no node stands.
    const out = from.x + (columns[from.column]?.w ?? from.w) + 14 + (index % 3) * 5;
    const into = to.x - 14 - (index % 3) * 5;
    words.set(link.id, [into + 12, y - 9]);
    lines.set(
      link.id,
      tidy([
        [from.x + from.w, y0],
        [out, y0],
        [out, y],
        [into, y],
        [into, y1],
        [to.x, y1],
      ]),
    );
  });
  const strips = back.length === 0 ? 0 : 36 + back.length * strip;
  const before = back.some(({ to }) => at(to) === 0) ? 32 : 0;
  const after = back.some(({ from }) => at(from) === count - 1) ? 32 : 0;
  const shift = ([px, py]: Point): Point => [px + before, py];
  return {
    width: x + before + after,
    height: floor + strips,
    nodes: new Map([...nodes].map(([id, node]) => [id, { ...node, x: node.x + before }])),
    links: new Map([...lines].map(([id, points]) => [id, points.map(shift)])),
    steps: new Map(
      [...steps].map(([id, parts]) => [id, parts.map(([a, b]) => [shift(a), shift(b)] as const)]),
    ),
    words: new Map([...words].map(([id, point]) => [id, shift(point)])),
    columns: columns.map((each) => ({ ...each, x: each.x + before })),
  };
}
