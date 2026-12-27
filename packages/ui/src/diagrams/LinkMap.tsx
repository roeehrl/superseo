/**
 * A drawing of nodes and links in columns: the strategy map, the flow of one product, and the agents with their
 * hand-offs. The places follow from the links. Choosing a node lights all that it is connected to.
 */
import { useMemo } from 'react';
import { label as small } from '../charts/layers.ts';
import type { Shape, Shapes } from '../charts/shapes.ts';
import { textWidth } from '../charts/text.ts';
import { type Arranged, arrange } from './arrange.ts';
import { arrowShapes, labelShape } from './flow.ts';
import {
  connectedTo,
  type DiagramLink,
  type DiagramNode,
  type Grouping,
  grouped,
  linkPaints,
} from './model.ts';
import { nodeHeight, nodeShapes, nodeWidth } from './node.ts';
import { type Choosing, Stage, type StageProps, useChoice } from './Stage.tsx';

export interface MapColumn {
  id: string;
  /** Over the column: "Audiences · 3". */
  title: string;
}

export interface LinkMapProps extends StageProps, Choosing {
  nodes: readonly DiagramNode[];
  links: readonly DiagramLink[];
  /** The columns in their order. Left out, a node stands one column after what leads to it. */
  columns?: readonly MapColumn[] | undefined;
  /** `curved` for a map of what belongs to what, `bent` for the steps of a flow and for hand-offs. */
  lines?: 'curved' | 'bent' | undefined;
  /** How nodes are grouped when there are more than the window holds. */
  grouping?: Omit<Grouping, 'keep'> | undefined;
  /** The heads of the table: "Step", "What it is", "Leads to". */
  heads: { node: string; what: string; leads: string };
}

interface Built {
  shapes: Shapes;
  width: number;
  height: number;
  arranged: Arranged;
}

const margin = 8;
const faint = 0.28;

/** The words of a line and the room they take. */
const linkText = { size: 12 } as const;

export function linkMapShapes(
  nodes: readonly DiagramNode[],
  links: readonly DiagramLink[],
  { columns, lines = 'bent', chosen = null }: Pick<LinkMapProps, 'columns' | 'lines' | 'chosen'> = {},
): Built {
  const order = new Map(columns?.map(({ id }, index) => [id, index]));
  const labelled = links.some(({ label }) => label !== undefined);
  const lined = (id: string, end: 'from' | 'to') =>
    links.filter((link) => link[end] === id && link.label !== undefined).length;
  const arranged = arrange(
    nodes.map((node) => {
      const w = nodeWidth(node, 120, 210);
      // The words of a line stand over its beginning, so lines with words leave a node 30 apart.
      const h = Math.max(nodeHeight(node, w), labelled ? 30 * (lined(node.id, 'from') + 1) : 0);
      return { id: node.id, w, h, column: node.column === undefined ? undefined : order.get(node.column) };
    }),
    links,
    {
      top: columns === undefined ? 0 : 32,
      between: 14,
      apart: lines === 'curved' ? 72 : 64,
      extra: ({ label }) => (label === undefined ? 0 : textWidth(label, linkText) + 8),
    },
  );
  const lit = chosen === null ? null : connectedTo(chosen, links);
  const lineOf = (link: DiagramLink): Shape => {
    const on = lit?.links.has(link.id) ?? false;
    const steps = arranged.steps.get(link.id);
    const tone = link.tone ?? 'plain';
    const shapes: Shape[] =
      lines === 'curved' && steps !== undefined
        ? [
            {
              kind: 'path',
              steps: steps.flatMap(([a, b], index) => {
                const half = (a[0] + b[0]) / 2;
                return [
                  index === 0 ? (['M', a[0], a[1]] as const) : (['L', a[0], a[1]] as const),
                  ['C', half, a[1], half, b[1], b[0], b[1]] as const,
                ];
              }),
              stroke: on ? 'ink' : tone === 'plain' ? 'line2' : linkPaints[tone],
              width: on ? 2.25 : 1.25,
              ...(link.dashed ? { dash: [6, 4] } : {}),
            },
          ]
        : arrowShapes(arranged.links.get(link.id) ?? [], {
            tone,
            dashed: link.dashed ?? false,
            thick: on ? 2.5 : 1.5,
          });
    return {
      kind: 'group',
      id: `link-${link.id}`,
      ...(lit !== null && !on ? { opacity: faint } : {}),
      shapes,
    };
  };
  const inOrder =
    lit === null ? links : [...links].sort((a, b) => +lit.links.has(a.id) - +lit.links.has(b.id));
  const shapes: Shape[] = [
    ...(columns ?? []).flatMap(({ title }, index): Shapes => {
      const place = arranged.columns[index];
      return place === undefined ? [] : [small(title.toUpperCase(), place.x, 14, { spacing: 0.9 })];
    }),
    ...inOrder.map(lineOf),
    ...nodes.flatMap((node): Shapes => {
      const place = arranged.nodes.get(node.id);
      if (place === undefined) return [];
      const off = lit !== null && !lit.nodes.has(node.id);
      return [
        {
          kind: 'group',
          id: `node-${node.id}`,
          ...(off ? { opacity: faint } : {}),
          shapes: nodeShapes(node, place, node.id === chosen),
        },
      ];
    }),
    ...links.flatMap(({ id, label }): Shapes => {
      const at = arranged.words.get(id);
      if (label === undefined || at === undefined) return [];
      const off = lit !== null && !lit.links.has(id);
      const words = labelShape({ text: label, x: at[0], y: at[1] - 12, w: 0, h: 16, anchor: 'start' });
      return [
        {
          kind: 'group',
          ...(off ? { opacity: faint } : {}),
          shapes: [{ ...words, size: linkText.size } as Shape],
        },
      ];
    }),
  ];
  return {
    arranged,
    width: arranged.width + margin * 2,
    height: arranged.height + margin * 2,
    // One group moves all of it in from the edge, so that a thick line is not cut.
    shapes: moved(shapes, margin, margin),
  };
}

/** The same shapes in another place. */
export function moved(shapes: Shapes, dx: number, dy: number): Shapes {
  return shapes.map((shape): Shape => {
    switch (shape.kind) {
      case 'path':
        return {
          ...shape,
          steps: shape.steps.map((step) => {
            switch (step[0]) {
              case 'C':
                return [
                  'C',
                  step[1] + dx,
                  step[2] + dy,
                  step[3] + dx,
                  step[4] + dy,
                  step[5] + dx,
                  step[6] + dy,
                ];
              case 'A':
                return ['A', step[1], step[2], step[3], step[4] + dx, step[5] + dy];
              case 'Z':
                return step;
              default:
                return [step[0], step[1] + dx, step[2] + dy];
            }
          }),
        };
      case 'group':
        return { ...shape, shapes: moved(shape.shapes, dx, dy) };
      default:
        return { ...shape, x: shape.x + dx, y: shape.y + dy };
    }
  });
}

/** What a screen reader hears of a node. */
export const nodeWords = ({ title, detail }: DiagramNode): string =>
  detail === undefined ? title : `${title}, ${detail}`;

export function LinkMap(props: LinkMapProps) {
  const { nodes, links, columns, lines, grouping, heads, chosen: given, onChoose, ...stage } = props;
  const [chosen, choose] = useChoice(given, onChoose);
  const shown = useMemo(
    () =>
      grouping === undefined
        ? { nodes, links }
        : grouped(nodes, links, { ...grouping, keep: chosen ?? undefined }),
    [nodes, links, grouping, chosen],
  );
  const drawn = useMemo(
    () => linkMapShapes(shown.nodes, shown.links, { columns, lines, chosen }),
    [shown, columns, lines, chosen],
  );
  const names = new Map(nodes.map(({ id, title }) => [id, title]));
  return (
    <Stage
      {...stage}
      shapes={drawn.shapes}
      width={drawn.width}
      height={drawn.height}
      targets={shown.nodes.flatMap((node) => {
        const place = drawn.arranged.nodes.get(node.id);
        if (place === undefined) return [];
        const { w, h } = place;
        return [
          {
            anchor: `node-${node.id}`,
            label: nodeWords(node),
            x: place.x + margin,
            y: place.y + margin,
            w,
            h,
            chosen: node.id === chosen,
            onPress: () => choose(node.id),
          },
        ];
      })}
      // The table has every node, also those that the drawing put into a group.
      table={{
        columns: [{ head: heads.node }, { head: heads.what }, { head: heads.leads }],
        rows: nodes.map(({ id, title, detail }) => ({
          id,
          cells: [
            title,
            detail ?? '',
            links
              .filter(({ from }) => from === id)
              .map(({ to, label }) => [names.get(to) ?? '', label].filter(Boolean).join(': '))
              .join(', '),
          ],
        })),
        outside: nodes.some(({ outside }) => outside),
      }}
    />
  );
}
