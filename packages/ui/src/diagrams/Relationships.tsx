/**
 * The relationship graph: one thing in the middle, what it is joined to around it, and what those are joined to
 * outside. Each ring outside takes the angle of what holds it, so no line crosses another.
 */
import { useMemo } from 'react';
import { line, type Point, type Shape, type Shapes } from '../charts/shapes.ts';
import { fitText, textWidth } from '../charts/text.ts';
import { moved, nodeWords } from './LinkMap.tsx';
import { connectedTo, type DiagramLink, type DiagramNode, linkPaints, nodeLooks } from './model.ts';
import { type Choosing, Stage, type StageProps, useChoice } from './Stage.tsx';

export interface RelationshipsProps extends StageProps, Choosing {
  /** The id of the node in the middle. */
  centre: string;
  nodes: readonly DiagramNode[];
  links: readonly DiagramLink[];
  heads: { node: string; what: string; joined: string };
}

interface Spot {
  x: number;
  y: number;
  ring: number;
  angle: number;
  parent?: string;
  room: { x: number; y: number; w: number; h: number };
}

const title = { size: 12, strong: true } as const;
const small = { size: 12 } as const;
const widest = 150;
const rowHeight = 22;

/** Which ring each node stands on, and what holds it there. */
function ringsOf(centre: string, nodes: readonly DiagramNode[], links: readonly DiagramLink[]) {
  const known = new Set(nodes.map(({ id }) => id));
  const beside = new Map<string, string[]>();
  const join = (from: string, to: string) => beside.set(from, [...(beside.get(from) ?? []), to]);
  for (const { from, to } of links) {
    if (!known.has(from) || !known.has(to)) continue;
    join(from, to);
    join(to, from);
  }
  const held = new Map<string, { ring: number; parent?: string }>([[centre, { ring: 0 }]]);
  const children = new Map<string, string[]>();
  const queue = [centre];
  for (const id of queue) {
    for (const next of beside.get(id) ?? []) {
      if (held.has(next)) continue;
      held.set(next, { ring: (held.get(id)?.ring ?? 0) + 1, parent: id });
      children.set(id, [...(children.get(id) ?? []), next]);
      queue.push(next);
    }
  }
  // What nothing joins still belongs to the drawing: it stands on the first ring with no line.
  for (const { id } of nodes) {
    if (held.has(id)) continue;
    held.set(id, { ring: 1, parent: centre });
    children.set(centre, [...(children.get(centre) ?? []), id]);
  }
  return { held, children };
}

export function relationshipShapes(
  centre: string,
  nodes: readonly DiagramNode[],
  links: readonly DiagramLink[],
  chosen: string | null = null,
) {
  const { held, children } = ringsOf(centre, nodes, links);
  const named = new Map(nodes.map((node) => [node.id, node]));
  const leaves = (id: string): number => {
    const own = children.get(id) ?? [];
    return own.length === 0 ? 1 : own.reduce((sum, each) => sum + leaves(each), 0);
  };
  const total = leaves(centre);
  const rings = Math.max(1, ...[...held.values()].map(({ ring }) => ring));
  // The outer names stand beside their dots, one over the other, so the circle grows with their number.
  const outer = Math.max(130 * rings, (total * rowHeight) / 4.2 + 60);
  const spots = new Map<string, Spot>();
  const place = (id: string, from: number, to: number) => {
    const { ring = 0, parent } = held.get(id) ?? {};
    const angle = (from + to) / 2;
    const r = (outer * ring) / rings;
    // Wider than high, because names are.
    const x = Math.cos(angle) * r * 1.35;
    const y = Math.sin(angle) * r;
    const node = named.get(id);
    const words = Math.min(widest, textWidth(node?.title ?? '', ring < 2 ? title : small) + 4);
    const inside = ring < rings || ring === 0;
    const boxed = ring === 0 || (inside && (children.get(id)?.length ?? 0) > 0) || rings === 1;
    const w = boxed ? words + 24 : words + 14;
    const h = boxed ? 32 : 18;
    const room = boxed
      ? { x: x - w / 2, y: y - h / 2, w, h }
      : { x: x >= 0 ? x - 6 : x + 6 - w, y: y - h / 2, w, h };
    spots.set(id, { x, y, ring, angle, room, ...(parent === undefined ? {} : { parent }) });
    let at = from;
    for (const child of children.get(id) ?? []) {
      const part = ((to - from) * leaves(child)) / Math.max(1, leaves(id));
      place(child, at, at + part);
      at += part;
    }
  };
  place(centre, -Math.PI / 2, Math.PI * 1.5);
  apart(spots);

  const lit = chosen === null ? null : connectedTo(chosen, links);
  const near = lit === null ? null : new Set([...lit.nodes]);
  const off = (on: boolean) => (lit !== null && !on ? { opacity: 0.28 } : {});
  const shapes: Shape[] = [
    ...links.flatMap((link): Shapes => {
      const [a, b] = [spots.get(link.from), spots.get(link.to)];
      if (a === undefined || b === undefined) return [];
      const on = lit?.links.has(link.id) ?? false;
      const points: Point[] = [
        [a.x, a.y],
        [b.x, b.y],
      ];
      return [
        {
          kind: 'group',
          id: `link-${link.id}`,
          ...off(on),
          shapes: [
            line(points, {
              stroke: on
                ? 'ink'
                : link.tone === undefined || link.tone === 'plain'
                  ? 'line2'
                  : linkPaints[link.tone],
              width: on ? 2.25 : 1.25,
              ...(link.dashed ? { dash: [6, 4] } : {}),
            }),
          ],
        },
      ];
    }),
    ...nodes.flatMap((node): Shapes => {
      const spot = spots.get(node.id);
      if (spot === undefined) return [];
      const { x, y, room } = spot;
      const { text, ...look } = nodeLooks[node.kind];
      const boxed = room.h === 32;
      const dark = node.id === centre || node.id === chosen;
      const shape: Shape[] = boxed
        ? [
            {
              kind: 'rect',
              x: room.x,
              y: room.y,
              w: room.w,
              h: room.h,
              r: 16,
              ...(dark ? { fill: 'ink' } : look),
            },
            {
              kind: 'text',
              x,
              y: y + 4,
              text: fitText(node.title, room.w - 20, title),
              ...title,
              ...(node.outside ? { face: 'voice' as const, strong: false } : {}),
              anchor: 'middle',
              fill: dark ? 'paper' : text,
            },
          ]
        : [
            {
              kind: 'circle',
              x,
              y,
              r: node.id === chosen ? 6 : 5,
              ...(node.hollow
                ? { fill: 'chart' as const, stroke: 'ink3' as const, width: 1.5, dash: [2, 2] }
                : // A pale edge is not seen around something so small.
                  {
                    ...look,
                    dash: [],
                    stroke: look.stroke === 'line2' ? ('ink3' as const) : (look.stroke ?? 'ink'),
                    width: 1.5,
                  }),
            },
            {
              kind: 'text',
              x: x >= 0 ? x + 10 : x - 10,
              y: y + 4,
              text: fitText(node.title, widest, small),
              ...small,
              ...(node.outside ? { face: 'voice' as const } : {}),
              anchor: x >= 0 ? 'start' : 'end',
              fill: 'ink',
              halo: 'chart',
            },
          ];
      return [{ kind: 'group', id: `node-${node.id}`, ...off(near?.has(node.id) ?? false), shapes: shape }];
    }),
  ];
  const rooms = [...spots.values()].map(({ room }) => room);
  const start = Math.min(...rooms.map(({ x }) => x)) - 8;
  const top = Math.min(...rooms.map(({ y }) => y)) - 8;
  const end = Math.max(...rooms.map(({ x, w }) => x + w)) + 8;
  const bottom = Math.max(...rooms.map(({ y, h }) => y + h)) + 8;
  return {
    shapes: moved(shapes, -start, -top),
    width: Math.ceil(end - start),
    height: Math.ceil(bottom - top),
    rooms: new Map([...spots].map(([id, { room }]) => [id, { ...room, x: room.x - start, y: room.y - top }])),
  };
}

/** Names at the top and the bottom of a circle come closer than a line of text. They are moved apart downwards. */
function apart(spots: Map<string, Spot>): void {
  for (let round = 0; round < 40; round += 1) {
    let still = true;
    const all = [...spots.entries()].sort(([, a], [, b]) => a.room.y - b.room.y);
    all.forEach(([, upper], index) => {
      for (const [, lower] of all.slice(index + 1)) {
        const [a, b] = [upper.room, lower.room];
        const over = a.y + a.h + 4 - b.y;
        if (over <= 0.5 || a.x >= b.x + b.w + 6 || b.x >= a.x + a.w + 6) continue;
        still = false;
        // The middle stays where it is.
        const [up, down] = upper.ring === 0 ? [0, over] : lower.ring === 0 ? [over, 0] : [over / 2, over / 2];
        upper.y -= up;
        a.y -= up;
        lower.y += down;
        b.y += down;
      }
    });
    if (still) return;
  }
}

export function Relationships({
  centre,
  nodes,
  links,
  heads,
  chosen: given,
  onChoose,
  ...stage
}: RelationshipsProps) {
  const [chosen, choose] = useChoice(given, onChoose);
  const drawn = useMemo(
    () => relationshipShapes(centre, nodes, links, chosen),
    [centre, nodes, links, chosen],
  );
  const names = new Map(nodes.map(({ id, title: name }) => [id, name]));
  return (
    <Stage
      {...stage}
      shapes={drawn.shapes}
      width={drawn.width}
      height={drawn.height}
      targets={nodes.flatMap((node) => {
        const room = drawn.rooms.get(node.id);
        return room === undefined
          ? []
          : [
              {
                anchor: `node-${node.id}`,
                label: nodeWords(node),
                ...room,
                chosen: node.id === chosen,
                onPress: () => choose(node.id),
              },
            ];
      })}
      table={{
        columns: [{ head: heads.node }, { head: heads.what }, { head: heads.joined }],
        rows: nodes.map(({ id, title: name, detail }) => ({
          id,
          cells: [
            name,
            detail ?? '',
            links
              .flatMap(({ from, to }) => (from === id ? [to] : to === id ? [from] : []))
              .map((other) => names.get(other) ?? '')
              .join(', '),
          ],
        })),
        outside: nodes.some(({ outside }) => outside),
      }}
    />
  );
}
