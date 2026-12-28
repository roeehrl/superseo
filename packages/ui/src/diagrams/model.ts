/** What a diagram is made of: boxes by who acts, and the lines between them (mockups/kit/DIAGRAMS.md). */
import type { Paint } from '../charts/paint.ts';
import type { Look } from '../charts/shapes.ts';
import type { Route } from '../state/index.ts';

/** Who acts in a box. Every diagram uses the same looks, so all of them read the same way. */
export type NodeKind =
  /** The platform, or a plain step. */
  | 'platform'
  | 'agent'
  | 'person'
  /** A network, a store, an engine. */
  | 'outside'
  /** A record, a table. */
  | 'stored'
  /** Stopped or refused. */
  | 'refused'
  | 'decision';

export const nodeLooks: Readonly<Record<NodeKind, Look & { text: Paint }>> = {
  platform: { fill: 'card', stroke: 'line2', width: 1, text: 'ink' },
  agent: { fill: 'seaWash', stroke: 'sea', width: 1, text: 'ink' },
  person: { fill: 'magentaWash', stroke: 'magenta', width: 1, text: 'ink' },
  outside: { fill: 'chart', stroke: 'ink3', width: 1, dash: [4, 3], text: 'ink' },
  stored: { fill: 'land', stroke: 'line2', width: 1, text: 'ink' },
  refused: { fill: 'foulWash', stroke: 'foul', width: 1, text: 'ink' },
  decision: { fill: 'ink', text: 'paper' },
};

export const nodeKinds = Object.keys(nodeLooks) as NodeKind[];

/** Whose way a line is. */
export type LinkTone = 'plain' | 'person' | 'agent' | 'refused';
export const linkPaints: Readonly<Record<LinkTone, Paint>> = {
  plain: 'ink2',
  person: 'magenta',
  agent: 'sea',
  refused: 'foul',
};

export interface DiagramNode {
  id: string;
  title: string;
  detail?: string | undefined;
  kind: NodeKind;
  /** The column it stands in, where the drawing has columns with names. */
  column?: string | undefined;
  /** How a place is posted to. Its line is drawn before the detail, which has the route's name (17 section 2). */
  route?: Route | undefined;
  /** What it does now. The dot always has its word in `detail` or in the legend. */
  state?: 'waits_for_person' | 'agent_works' | 'held' | 'planned' | 'done' | undefined;
  /** A number too small to read is drawn hollow, and its detail says that it is too small. */
  hollow?: boolean | undefined;
  /** Other words are written outside the platform, and are set in the voice. */
  outside?: boolean | undefined;
  /** How many are inside, when it stands for several. */
  holds?: number | undefined;
}

export interface DiagramLink {
  id: string;
  from: string;
  to: string;
  label?: string | undefined;
  tone?: LinkTone | undefined;
  dashed?: boolean | undefined;
}

/** All that a node is connected to, up and down its lines, with the lines between. */
export function connectedTo(
  id: string,
  links: readonly DiagramLink[],
): { nodes: Set<string>; links: Set<string> } {
  const nodes = new Set([id]);
  const found = new Set<string>();
  const follow = (from: 'from' | 'to', to: 'from' | 'to') => {
    const open = [id];
    const seen = new Set(open);
    for (let at = open.pop(); at !== undefined; at = open.pop()) {
      for (const link of links) {
        if (link[from] !== at) continue;
        found.add(link.id);
        nodes.add(link[to]);
        if (seen.has(link[to])) continue;
        seen.add(link[to]);
        open.push(link[to]);
      }
    }
  };
  follow('from', 'to');
  follow('to', 'from');
  return { nodes, links: found };
}

export interface Grouping {
  /** The most nodes that one column shows. */
  most: number;
  /** Columns that a person opened: they show all they have. */
  open?: readonly string[];
  /** The node that is chosen is never put inside a group. */
  keep?: string | undefined;
  /** The words of a group: "14 more places". */
  title(column: string, count: number): string;
}

/** The id of the group of a column. */
export const groupId = (column: string): string => `group-${column}`;

/** A drawing too large for the window groups its nodes, and says how many are inside each group. */
export function grouped(
  nodes: readonly DiagramNode[],
  links: readonly DiagramLink[],
  { most, open = [], keep, title }: Grouping,
): { nodes: DiagramNode[]; links: DiagramLink[] } {
  const into = new Map<string, string>();
  const shown: DiagramNode[] = [];
  const columns = new Map<string, DiagramNode[]>();
  for (const node of nodes) {
    const column = node.column ?? node.kind;
    columns.set(column, [...(columns.get(column) ?? []), node]);
  }
  for (const [column, all] of columns) {
    if (all.length <= most || open.includes(column)) {
      shown.push(...all);
      continue;
    }
    const kept = all.slice(0, most - 1);
    const chosen = all.find(({ id }) => id === keep);
    if (chosen !== undefined && !kept.includes(chosen)) kept.splice(-1, 1, chosen);
    const inside = all.filter((node) => !kept.includes(node));
    for (const { id } of inside) into.set(id, groupId(column));
    shown.push(...kept, {
      id: groupId(column),
      title: title(column, inside.length),
      kind: all[0]?.kind ?? 'platform',
      column,
      holds: inside.length,
    });
  }
  const seen = new Set<string>();
  const lines = links.flatMap((link): DiagramLink[] => {
    const from = into.get(link.from) ?? link.from;
    const to = into.get(link.to) ?? link.to;
    const key = `${from} ${to}`;
    if (from === link.from && to === link.to) return [link];
    if (from === to || seen.has(key)) return [];
    seen.add(key);
    return [{ ...link, id: `${from}-${to}`, from, to, label: undefined }];
  });
  return { nodes: shown, links: lines };
}
