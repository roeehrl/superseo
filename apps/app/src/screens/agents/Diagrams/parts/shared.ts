/** Shared types and lookup word maps for Diagrams. Chapter 18b section 2.6. */
import type { DataOf } from '@superseo/screens/define';
import type { Tone } from '@superseo/ui/charts';

export type ProductRow = DataOf<'main', 'product.list'>['items'][number];
export type DiagramData = DataOf<'main', 'product.diagram_get'>;
export type DiagramKind = DiagramData['diagram'];
export type DiagramNodeRow = DiagramData['nodes'][number];
export type InsightRow = DataOf<'main', 'insight.list'>['items'][number];
export type AgentMapData = DataOf<'main', 'agent.map'>;
export type OperationData = DataOf<'main', 'mcp.operation_get'>;

export const diagramKinds = [
  'strategy',
  'flow',
  'relationships',
  'keywords',
  'communities',
] as const satisfies readonly DiagramKind[];

export const diagramWords = {
  strategy: 'diagrams.diagram.strategy',
  flow: 'diagrams.diagram.flow',
  relationships: 'diagrams.diagram.relationships',
  keywords: 'diagrams.diagram.keywords',
  communities: 'diagrams.diagram.communities',
} as const satisfies Record<DiagramKind, string>;

export const routeWords = {
  api: 'diagrams.route.api',
  browser: 'diagrams.route.browser',
  by_hand: 'diagrams.route.by_hand',
  pull_request: 'diagrams.route.pull_request',
} as const;

export const tierWords = {
  brief_only: 'diagrams.tier.brief_only',
  assisted_draft: 'diagrams.tier.assisted_draft',
  draft_ok: 'diagrams.tier.draft_ok',
} as const;

export const takingWords = {
  part: 'diagrams.communities.taking.part',
  none: 'diagrams.communities.taking.none',
  ours: 'diagrams.communities.taking.ours',
} as const;

export const rungWords = {
  Counted: 'diagrams.reading.confidence.counted',
  Direction: 'diagrams.reading.confidence.direction',
  Holds: 'diagrams.reading.confidence.holds',
} as const;

export const clusterTones: readonly Tone[] = ['ink', 'watch', 'ours', 'agent', 'fair', 'quiet'];

export const clusterToneOf = (index: number): Tone =>
  clusterTones[((index % clusterTones.length) + clusterTones.length) % clusterTones.length] ?? 'ink';
