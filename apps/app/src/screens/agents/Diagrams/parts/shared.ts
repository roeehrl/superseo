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

export const planStateWords = {
  proposed: 'diagrams.chosen.plan_state.proposed',
  accepted: 'diagrams.chosen.plan_state.accepted',
  running: 'diagrams.chosen.plan_state.running',
  done: 'diagrams.chosen.plan_state.done',
  disputed: 'diagrams.chosen.plan_state.disputed',
  withdrawn: 'diagrams.chosen.plan_state.withdrawn',
} as const;

export const sourceKindWords = {
  site: 'diagrams.chosen.source_kind.site',
  source: 'diagrams.chosen.source_kind.source',
  sources: 'diagrams.chosen.source_kind.sources',
  plan_item: 'diagrams.chosen.source_kind.plan_item',
  plan_items: 'diagrams.chosen.source_kind.plan_items',
  campaign: 'diagrams.chosen.source_kind.campaign',
  campaigns: 'diagrams.chosen.source_kind.campaigns',
  insight: 'diagrams.chosen.source_kind.insight',
  insights: 'diagrams.chosen.source_kind.insights',
  venue: 'diagrams.chosen.source_kind.venue',
  venues: 'diagrams.chosen.source_kind.venues',
  placement: 'diagrams.chosen.source_kind.placement',
  placements: 'diagrams.chosen.source_kind.placements',
  fact: 'diagrams.chosen.source_kind.fact',
  facts: 'diagrams.chosen.source_kind.facts',
  audience: 'diagrams.chosen.source_kind.audience',
  audiences: 'diagrams.chosen.source_kind.audiences',
  connection: 'diagrams.chosen.source_kind.connection',
  connections: 'diagrams.chosen.source_kind.connections',
  run: 'diagrams.chosen.source_kind.run',
  runs: 'diagrams.chosen.source_kind.runs',
  draft: 'diagrams.chosen.source_kind.draft',
  drafts: 'diagrams.chosen.source_kind.drafts',
  product: 'diagrams.chosen.source_kind.product',
  products: 'diagrams.chosen.source_kind.products',
  task: 'diagrams.chosen.source_kind.task',
  tasks: 'diagrams.chosen.source_kind.tasks',
  metric: 'diagrams.chosen.source_kind.metric',
  metrics: 'diagrams.chosen.source_kind.metrics',
  keyword: 'diagrams.chosen.source_kind.keyword',
  keywords: 'diagrams.chosen.source_kind.keywords',
  community: 'diagrams.chosen.source_kind.community',
  communities: 'diagrams.chosen.source_kind.communities',
} as const;

export const clusterTones: readonly Tone[] = ['ink', 'watch', 'ours', 'agent', 'fair', 'quiet'];

export const clusterToneOf = (index: number): Tone =>
  clusterTones[((index % clusterTones.length) + clusterTones.length) % clusterTones.length] ?? 'ink';
