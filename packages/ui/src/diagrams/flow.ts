/**
 * A flow by the rules of mockups/kit/DIAGRAMS.md: cards by who acts, decisions, and straight or bent arrows that
 * leave the middle of one card's side and stop short of another's. The places are given, and `problemsOf` says
 * where they break a rule. `arrange` works out places for nodes that have none.
 */
import { label as small } from '../charts/layers.ts';
import { line, type Point, type Shape, type Shapes } from '../charts/shapes.ts';
import { textWidth, wrapText } from '../charts/text.ts';
import { type LinkTone, linkPaints, type NodeKind, nodeLooks } from './model.ts';

export type Side = 'start' | 'end' | 'top' | 'bottom';

export interface FlowCard {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: NodeKind;
  /** In bold, above the text. */
  title: string;
  text?: string | undefined;
  /** For a card that lists numbered lines. */
  align?: 'middle' | 'start';
}

export interface FlowEdge {
  id: string;
  from: string;
  to: string;
  leaves?: Side;
  enters?: Side;
  /** The place along the side, from 0 to 1. Two arrows between the same cards sit a third and two thirds along. */
  leavesAt?: number;
  entersAt?: number;
  /** The x or the y of the middle run of a bent arrow. For a loop, where it goes round the outside. */
  middle?: number;
  tone?: LinkTone | undefined;
  dashed?: boolean | undefined;
  /** A plain line has none. */
  head?: boolean;
  label?: string | undefined;
}

export interface FlowLane {
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
}

export interface Flow {
  width: number;
  height: number;
  cards: readonly FlowCard[];
  edges: readonly FlowEdge[];
  lanes?: readonly FlowLane[];
}

const text = { size: 14, line: 20, inset: 12 } as const;
const labelText = { size: 13, face: 'text' } as const;

const across = (side: Side) => side === 'start' || side === 'end';

function port(card: FlowCard, side: Side, along: number): Point {
  // A decision's points are the middles of its edges.
  const part = card.kind === 'decision' ? 0.5 : along;
  if (across(side)) return [side === 'start' ? card.x : card.x + card.w, Math.round(card.y + card.h * part)];
  return [Math.round(card.x + card.w * part), side === 'top' ? card.y : card.y + card.h];
}

/** The corners of an arrow, from the port it leaves to the port it enters. */
export function routeOf(edge: FlowEdge, cards: ReadonlyMap<string, FlowCard>): Point[] {
  const from = cards.get(edge.from);
  const to = cards.get(edge.to);
  if (from === undefined || to === undefined) return [];
  const { leaves = 'end', enters = 'start', middle } = edge;
  const a = port(from, leaves, edge.leavesAt ?? 0.5);
  const b = port(to, enters, edge.entersAt ?? 0.5);
  let bends: Point[];
  if (across(leaves) && across(enters)) {
    const x = middle ?? Math.round((a[0] + b[0]) / 2);
    bends =
      a[1] === b[1] && leaves !== enters && middle === undefined
        ? []
        : [
            [x, a[1]],
            [x, b[1]],
          ];
  } else if (!across(leaves) && !across(enters)) {
    const y = middle ?? Math.round((a[1] + b[1]) / 2);
    bends =
      a[0] === b[0] && leaves !== enters && middle === undefined
        ? []
        : [
            [a[0], y],
            [b[0], y],
          ];
  } else {
    bends = across(leaves) ? [[b[0], a[1]]] : [[a[0], b[1]]];
  }
  return tidy([a, ...bends, b]);
}

/** Without the points that lie on the way anyway. */
export function tidy(points: readonly Point[]): Point[] {
  return points.filter((point, index) => {
    const before = points[index - 1];
    const after = points[index + 1];
    if (before === undefined) return true;
    if (point[0] === before[0] && point[1] === before[1]) return false;
    if (after === undefined) return true;
    const level = before[1] === point[1] && point[1] === after[1];
    const upright = before[0] === point[0] && point[0] === after[0];
    return !level && !upright;
  });
}

const headLength = 8;

/** A line of straight runs. Its head ends 1 point short of what it points at. */
export function arrowShapes(
  points: readonly Point[],
  {
    tone = 'plain',
    dashed = false,
    head = true,
    thick = 2,
  }: { tone?: LinkTone; dashed?: boolean; head?: boolean; thick?: number },
): Shape[] {
  const last = points.at(-1);
  const before = points.at(-2);
  if (last === undefined || before === undefined) return [];
  const paint = linkPaints[tone];
  const look = { stroke: paint, width: thick, round: true, ...(dashed ? { dash: [6, 6] } : {}) } as const;
  if (!head) return [line(points, look)];
  const far = Math.hypot(last[0] - before[0], last[1] - before[1]) || 1;
  const [dx, dy] = [(last[0] - before[0]) / far, (last[1] - before[1]) / far];
  const back = (by: number, aside: number): Point => [
    last[0] - dx * by - dy * aside,
    last[1] - dy * by + dx * aside,
  ];
  const tip = back(1, 0);
  const foot = back(1 + headLength, 0);
  return [
    line([...points.slice(0, -1), foot], look),
    {
      kind: 'path',
      steps: [['M', ...tip], ['L', ...back(1 + headLength, 4)], ['L', ...back(1 + headLength, -4)], ['Z']],
      fill: paint,
    },
  ];
}

const roomIn = (card: FlowCard) => (card.kind === 'decision' ? card.w * 0.56 : card.w - text.inset * 2);

function linesOf(card: FlowCard): { title: string[]; text: string[] } {
  const room = roomIn(card);
  const strong = card.kind !== 'decision';
  return {
    title: wrapText(card.title, room, { size: text.size, strong }),
    text: card.text === undefined ? [] : wrapText(card.text, room, { size: text.size }),
  };
}

/** How tall a card has to be for its words. */
export function heightOf(card: Omit<FlowCard, 'h'>): number {
  const { title, text: body } = linesOf({ ...card, h: 0 });
  const lines = (title.length + body.length) * text.line;
  const tall = card.kind === 'decision' ? lines * 2 : lines + 18;
  return tall + (tall % 2);
}

export function cardShapes(card: FlowCard): Shapes {
  const { x, y, w, h, kind, align = 'middle' } = card;
  const { text: ink, ...look } = nodeLooks[kind];
  const lines = linesOf(card);
  const all = [...lines.title, ...lines.text];
  const first = y + (h - all.length * text.line) / 2 + 15;
  const box: Shape =
    kind === 'decision'
      ? {
          kind: 'path',
          steps: [
            ['M', x + w / 2, y],
            ['L', x + w, y + h / 2],
            ['L', x + w / 2, y + h],
            ['L', x, y + h / 2],
            ['Z'],
          ],
          ...look,
        }
      : { kind: 'rect', x: x + 0.5, y: y + 0.5, w: w - 1, h: h - 1, r: 6, ...look };
  return [
    box,
    ...all.map(
      (words, index): Shape => ({
        kind: 'text',
        x: align === 'middle' ? x + w / 2 : x + text.inset,
        y: first + index * text.line,
        text: words,
        size: text.size,
        strong: index < lines.title.length && kind !== 'decision',
        fill: ink,
        anchor: align,
      }),
    ),
  ];
}

interface Labelled {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  anchor: 'start' | 'middle';
}

/** Above a level run, or beside an upright one: on the longest run of the arrow, at least 8 clear of it. */
export function labelOf(points: readonly Point[], words: string): Labelled | undefined {
  const runs = points.slice(1).map((to, index) => ({ from: points[index] ?? to, to }));
  const length = ({ from, to }: { from: Point; to: Point }) =>
    Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]);
  const run = runs.reduce<(typeof runs)[number] | undefined>(
    (best, each) => (best === undefined || length(each) > length(best) ? each : best),
    undefined,
  );
  if (run === undefined) return undefined;
  const w = textWidth(words, labelText) + 4;
  const x = (run.from[0] + run.to[0]) / 2;
  const y = (run.from[1] + run.to[1]) / 2;
  return run.from[1] === run.to[1]
    ? { text: words, x: x - w / 2, y: run.from[1] - 28, w, h: 16, anchor: 'middle' }
    : { text: words, x: run.from[0] + 12, y: y - 8, w, h: 16, anchor: 'start' };
}

export const labelShape = ({ text: words, x, y, w, anchor }: Labelled): Shape => ({
  kind: 'text',
  text: words,
  x: anchor === 'middle' ? x + w / 2 : x,
  y: y + 12,
  size: labelText.size,
  fill: 'ink2',
  anchor,
});

const cardsOf = ({ cards }: Flow) => new Map(cards.map((card) => [card.id, card]));

/** Bands first, then arrows, then cards, then labels: the order of painting. */
export function flowShapes(flow: Flow): Shapes {
  const cards = cardsOf(flow);
  const routes = flow.edges.map((edge) => ({ edge, points: routeOf(edge, cards) }));
  return [
    ...(flow.lanes ?? []).flatMap(
      ({ x, y, w, h, name }): Shapes => [
        { kind: 'rect', x, y, w, h, r: 10, fill: 'wash' },
        small(name.toUpperCase(), x + 16, y + 23, { spacing: 0.9, fill: 'ink3' }),
      ],
    ),
    ...routes.map(
      ({ edge, points }): Shape => ({
        kind: 'group',
        id: `link-${edge.id}`,
        shapes: arrowShapes(points, {
          ...(edge.tone ? { tone: edge.tone } : {}),
          ...(edge.dashed ? { dashed: true } : {}),
          head: edge.head ?? true,
        }),
      }),
    ),
    ...flow.cards.map((card): Shape => ({ kind: 'group', id: `node-${card.id}`, shapes: cardShapes(card) })),
    ...routes.flatMap(({ edge, points }) => {
      const place = edge.label === undefined ? undefined : labelOf(points, edge.label);
      return place === undefined ? [] : [labelShape(place)];
    }),
  ];
}

type Rect = readonly [x0: number, y0: number, x1: number, y1: number];
const touch = (a: Rect, b: Rect, clear = 0) =>
  a[0] < b[2] + clear && b[0] < a[2] + clear && a[1] < b[3] + clear && b[1] < a[3] + clear;

/** Where a flow breaks a rule: a card over a card, an arrow through a card, a label on a line, words cut off. */
export function problemsOf(flow: Flow, margin = 0): string[] {
  const problems: string[] = [];
  const cards = cardsOf(flow);
  const rect = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }): Rect => [x, y, x + w, y + h];
  const inside = ([x0, y0, x1, y1]: Rect, what: string) => {
    if (x0 < margin || y0 < margin || x1 > flow.width - margin || y1 > flow.height - margin) {
      problems.push(`${what} leaves the drawing`);
    }
  };
  flow.cards.forEach((card, index) => {
    inside(rect(card), `card ${card.id}`);
    if (heightOf(card) > card.h) problems.push(`card ${card.id} is too low for its words`);
    for (const other of flow.cards.slice(index + 1)) {
      if (touch(rect(card), rect(other))) problems.push(`cards ${card.id} and ${other.id} overlap`);
    }
  });
  const labels: { id: string; at: Rect }[] = [];
  const runs: { id: string; at: Rect }[] = [];
  for (const edge of flow.edges) {
    const points = routeOf(edge, cards);
    if (points.length === 0) {
      problems.push(`arrow ${edge.id} joins a card that is not there`);
      continue;
    }
    points.slice(1).forEach((to, index) => {
      const from = points[index] ?? to;
      const at: Rect = [
        Math.min(from[0], to[0]),
        Math.min(from[1], to[1]),
        Math.max(from[0], to[0]),
        Math.max(from[1], to[1]),
      ];
      inside(at, `arrow ${edge.id}`);
      runs.push({ id: edge.id, at });
    });
    const place = edge.label === undefined ? undefined : labelOf(points, edge.label);
    if (place !== undefined) labels.push({ id: edge.id, at: rect(place) });
  }
  for (const run of runs) {
    for (const card of flow.cards) {
      if (touch(run.at, rect(card))) problems.push(`arrow ${run.id} crosses card ${card.id}`);
    }
    for (const label of labels) {
      if (touch(run.at, label.at)) problems.push(`arrow ${run.id} crosses the label of ${label.id}`);
    }
  }
  labels.forEach((label, index) => {
    inside(label.at, `the label of ${label.id}`);
    for (const card of flow.cards) {
      if (touch(label.at, rect(card))) problems.push(`the label of ${label.id} lies on card ${card.id}`);
    }
    for (const other of labels.slice(index + 1)) {
      if (touch(label.at, other.at)) problems.push(`the labels of ${label.id} and ${other.id} overlap`);
    }
  });
  return [...new Set(problems)];
}
