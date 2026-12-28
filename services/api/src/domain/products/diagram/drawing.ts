/** What a drawing is put together from. Chapter 18b section 2.6. */
import { createHash } from 'node:crypto';
import type { DiagramKind, DiagramLinkRow, DiagramNodeRow } from '@superseo/api-contract/ops/main/product';
import type { Product } from '../find.ts';
import type { AskedWindow, SurfaceReading } from '../surfaces.ts';

export interface Days {
  readonly from: string;
  readonly to: string;
}

export interface DiagramNumber {
  readonly name: string;
  readonly value: number | null;
  readonly unit: string;
  readonly metric: string | null;
  readonly source: string;
  readonly as_of: string | null;
  readonly why: string | null;
}
export interface DiagramSource {
  readonly kind: string;
  readonly id: string;
  readonly name: string;
  readonly url: string | null;
}
/** What is behind a node, for the one that is chosen. */
export interface Behind {
  readonly what?: string | null;
  readonly numbers?: readonly DiagramNumber[];
  readonly plan_items?: readonly { id: string; title: string; state: string }[];
  readonly sources?: readonly DiagramSource[];
}

/** What every drawing is asked for. */
export interface Asked {
  readonly product: Product;
  readonly window: AskedWindow;
  /** The Monday to the Sunday whose tasks are drawn. */
  readonly week: Days;
  readonly today: string;
  /** The readings of the product's surfaces, read when a drawing needs them. */
  readonly readings: () => Promise<readonly SurfaceReading[]>;
}

type NodeGiven = Pick<DiagramNodeRow, 'id' | 'title' | 'kind'> & Partial<DiagramNodeRow>;

export interface Drawing {
  window: Days | null;
  week: Days | null;
  columns: { id: string; name: string }[];
  clusters: { id: string; name: string }[];
  missing: { part: string; why: string }[];
  node(given: NodeGiven, behind?: Behind): void;
  /** A second line between the same two is the first one. One to a node that is not there is left out. */
  link(from: string, to: string, more?: Partial<Pick<DiagramLinkRow, 'label' | 'tone' | 'dashed'>>): void;
  has(id: string): boolean;
  behind(id: string): Behind | undefined;
  nodes(): DiagramNodeRow[];
  links(): DiagramLinkRow[];
}

/**
 * The id of a node that is no record, such as a surface or a step: the same one in every call, in the form that
 * the address of the screen takes.
 */
export function madeId(productId: string, diagram: DiagramKind, key: string): string {
  const hash = createHash('sha256').update(`${productId} ${diagram} ${key}`).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `8${hash.slice(13, 16)}`,
    `8${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-');
}

export function createDrawing(): Drawing {
  const nodes = new Map<string, DiagramNodeRow>();
  const links = new Map<string, DiagramLinkRow>();
  const behind = new Map<string, Behind>();
  return {
    window: null,
    week: null,
    columns: [],
    clusters: [],
    missing: [],
    node(given, more) {
      if (nodes.has(given.id)) return;
      nodes.set(given.id, {
        detail: null,
        column: null,
        route: null,
        text_tier: null,
        state: null,
        holds: null,
        too_small: false,
        not_connected: false,
        record: null,
        keyword: null,
        community: null,
        ...given,
      });
      if (more !== undefined) behind.set(given.id, more);
    },
    link(from, to, { label = null, tone = 'plain', dashed = false } = {}) {
      const id = `${from}.${to}`;
      if (!links.has(id)) links.set(id, { id, from, to, label, tone, dashed });
    },
    has: (id) => nodes.has(id),
    behind: (id) => behind.get(id),
    nodes: () => [...nodes.values()],
    links: () => [...links.values()].filter(({ from, to }) => nodes.has(from) && nodes.has(to)),
  };
}

/** "1 lead", "3 leads". */
export const count = (n: number, one: string, many = `${one}s`): string =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
