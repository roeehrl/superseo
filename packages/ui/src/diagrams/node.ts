/** The card of a node in a drawing of nodes and links: its name, one line under it, and its marks. */
import type { Paint } from '../charts/paint.ts';
import { diamond, line, type Shape, type Shapes } from '../charts/shapes.ts';
import { fitText, textWidth, wrapText } from '../charts/text.ts';
import type { Route } from '../state/index.ts';
import { type DiagramNode, nodeLooks } from './model.ts';

export const nodeText = { title: 13, detail: 11, line: 17, inset: 12 } as const;

const titleStyle = (node: DiagramNode) =>
  node.outside
    ? ({ size: nodeText.title, face: 'voice' } as const)
    : ({ size: nodeText.title, strong: true } as const);
const detailStyle = { size: nodeText.detail, face: 'mono' } as const;

/** What stands before the words of a node: the dot of its state, or the line of its route. */
const markRoom = ({ route, state }: DiagramNode) =>
  route !== undefined && route !== 'none' ? 24 : route === undefined && state !== undefined ? 14 : 0;

/** The width a node asks for, between the narrowest and the widest that its drawing allows. */
export function nodeWidth(node: DiagramNode, narrowest: number, widest: number): number {
  const words = Math.max(
    textWidth(node.title, titleStyle(node)),
    textWidth(node.detail ?? '', detailStyle) + markRoom(node),
  );
  return Math.round(Math.min(widest, Math.max(narrowest, words + nodeText.inset * 2 + 2)));
}

export function nodeHeight(node: DiagramNode, width: number): number {
  const title = wrapText(node.title, width - nodeText.inset * 2, titleStyle(node), 2).length;
  return title * nodeText.line + (node.detail === undefined ? 0 : 15) + 14;
}

/** The line of a route, as its chip draws it: whole, dashed, dotted in magenta, or double. */
function routeShapes(route: Route, x: number, y: number, chosen: boolean): Shapes {
  if (route === 'none') return [];
  const stroke: Paint = chosen ? 'paper' : route === 'by_hand' ? 'magenta' : 'ink';
  const dash = route === 'browser' ? [4, 2] : route === 'by_hand' ? [2, 2] : undefined;
  return (route === 'pull_request' ? [y - 1.5, y + 1.5] : [y]).map((at) =>
    line(
      [
        [x, at],
        [x + 18, at],
      ],
      { stroke, width: route === 'pull_request' ? 1.25 : 2, ...(dash ? { dash } : {}) },
    ),
  );
}

function stateShape(state: NonNullable<DiagramNode['state']>, x: number, y: number): Shape {
  const dot = (look: { fill: Paint; stroke?: Paint; width?: number }): Shape => ({
    kind: 'circle',
    x,
    y,
    r: 4,
    ...look,
  });
  switch (state) {
    case 'waits_for_person':
      return dot({ fill: 'magenta' });
    case 'agent_works':
      return dot({ fill: 'sea' });
    case 'held':
      return dot({ fill: 'card', stroke: 'watchFill', width: 2 });
    case 'planned':
      return dot({ fill: 'card', stroke: 'ink3', width: 1.5 });
    case 'done':
      return diamond(x, y, 4, { fill: 'fair' });
  }
}

export interface NodePlace {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function nodeShapes(node: DiagramNode, { x, y, w, h }: NodePlace, chosen: boolean): Shapes {
  const { text, ...look } = nodeLooks[node.kind];
  const ink: Paint = chosen ? 'paper' : text;
  const room = w - nodeText.inset * 2;
  const title = wrapText(node.title, room, titleStyle(node), 2);
  const used = title.length * nodeText.line + (node.detail === undefined ? 0 : 15);
  const first = y + (h - used) / 2 + 13;
  const under = first + title.length * nodeText.line - 1;
  const from = x + nodeText.inset;
  const box: Shape = {
    kind: 'rect',
    x: x + 0.5,
    y: y + 0.5,
    w: w - 1,
    h: h - 1,
    r: 6,
    ...(chosen
      ? { fill: 'ink' as const }
      : node.hollow
        ? { fill: 'chart' as const, stroke: 'ink3' as const, width: 1, dash: [2, 3] }
        : look),
  };
  return [
    // A node that stands for several has the edge of another behind it.
    ...(node.holds === undefined
      ? []
      : [{ ...box, x: x + 4.5, y: y + 4.5, fill: 'wash2', stroke: 'line2', width: 1 } as Shape]),
    box,
    ...title.map(
      (words, index): Shape => ({
        kind: 'text',
        x: from,
        y: first + index * nodeText.line,
        text: words,
        ...titleStyle(node),
        fill: ink,
      }),
    ),
    ...(node.detail === undefined
      ? []
      : [
          ...(node.route === undefined ? [] : routeShapes(node.route, from, under - 4, chosen)),
          ...(node.route === undefined && node.state !== undefined
            ? [stateShape(node.state, from + 4, under - 4)]
            : []),
          {
            kind: 'text',
            x: from + markRoom(node),
            y: under,
            text: fitText(node.detail, room - markRoom(node), detailStyle),
            ...detailStyle,
            fill: chosen ? 'paper' : 'ink2',
          } as const,
        ]),
  ];
}
