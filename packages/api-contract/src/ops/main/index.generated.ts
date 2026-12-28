// Generated from the registry. Do not edit it by hand:
//   pnpm --filter @superseo/api-contract generate:ops

/** The contracts of every group, as types. */
export interface MainContracts {
  org: typeof import('./org.ts')['default'];
  member: typeof import('./member.ts')['default'];
  billing: typeof import('./billing.ts')['default'];
  settings: typeof import('./settings.ts')['default'];
  product: typeof import('./product.ts')['default'];
  source: typeof import('./source.ts')['default'];
  fact: typeof import('./fact.ts')['default'];
  audience: typeof import('./audience.ts')['default'];
  plan: typeof import('./plan.ts')['default'];
  campaign: typeof import('./campaign.ts')['default'];
  task: typeof import('./task.ts')['default'];
  queue: typeof import('./queue.ts')['default'];
  draft: typeof import('./draft.ts')['default'];
  approval: typeof import('./approval.ts')['default'];
  placement: typeof import('./placement.ts')['default'];
  link: typeof import('./link.ts')['default'];
  standing: typeof import('./standing.ts')['default'];
  decision: typeof import('./decision.ts')['default'];
  weekly: typeof import('./weekly.ts')['default'];
  venue: typeof import('./venue.ts')['default'];
  account: typeof import('./account.ts')['default'];
  store: typeof import('./store.ts')['default'];
  asset: typeof import('./asset.ts')['default'];
  lead: typeof import('./lead.ts')['default'];
  thread: typeof import('./thread.ts')['default'];
  outreach: typeof import('./outreach.ts')['default'];
  suppression: typeof import('./suppression.ts')['default'];
  metric: typeof import('./metric.ts')['default'];
  sample: typeof import('./sample.ts')['default'];
  insight: typeof import('./insight.ts')['default'];
  revision: typeof import('./revision.ts')['default'];
  connection: typeof import('./connection.ts')['default'];
  browser: typeof import('./browser.ts')['default'];
  runner: typeof import('./runner.ts')['default'];
  agent: typeof import('./agent.ts')['default'];
  run: typeof import('./run.ts')['default'];
  instruction: typeof import('./instruction.ts')['default'];
  knowledge: typeof import('./knowledge.ts')['default'];
  lesson: typeof import('./lesson.ts')['default'];
  budget: typeof import('./budget.ts')['default'];
  chat: typeof import('./chat.ts')['default'];
  notification: typeof import('./notification.ts')['default'];
  event: typeof import('./event.ts')['default'];
  file: typeof import('./file.ts')['default'];
  mcp: typeof import('./mcp.ts')['default'];
  gui: typeof import('./gui.ts')['default'];
}

/** Loads the contract file of one group, so that nothing else is read with it. */
export const mainContractLoaders: {
  readonly [Group in keyof MainContracts]: () => Promise<{ default: MainContracts[Group] }>;
} = {
  org: () => import('./org.ts'),
  member: () => import('./member.ts'),
  billing: () => import('./billing.ts'),
  settings: () => import('./settings.ts'),
  product: () => import('./product.ts'),
  source: () => import('./source.ts'),
  fact: () => import('./fact.ts'),
  audience: () => import('./audience.ts'),
  plan: () => import('./plan.ts'),
  campaign: () => import('./campaign.ts'),
  task: () => import('./task.ts'),
  queue: () => import('./queue.ts'),
  draft: () => import('./draft.ts'),
  approval: () => import('./approval.ts'),
  placement: () => import('./placement.ts'),
  link: () => import('./link.ts'),
  standing: () => import('./standing.ts'),
  decision: () => import('./decision.ts'),
  weekly: () => import('./weekly.ts'),
  venue: () => import('./venue.ts'),
  account: () => import('./account.ts'),
  store: () => import('./store.ts'),
  asset: () => import('./asset.ts'),
  lead: () => import('./lead.ts'),
  thread: () => import('./thread.ts'),
  outreach: () => import('./outreach.ts'),
  suppression: () => import('./suppression.ts'),
  metric: () => import('./metric.ts'),
  sample: () => import('./sample.ts'),
  insight: () => import('./insight.ts'),
  revision: () => import('./revision.ts'),
  connection: () => import('./connection.ts'),
  browser: () => import('./browser.ts'),
  runner: () => import('./runner.ts'),
  agent: () => import('./agent.ts'),
  run: () => import('./run.ts'),
  instruction: () => import('./instruction.ts'),
  knowledge: () => import('./knowledge.ts'),
  lesson: () => import('./lesson.ts'),
  budget: () => import('./budget.ts'),
  chat: () => import('./chat.ts'),
  notification: () => import('./notification.ts'),
  event: () => import('./event.ts'),
  file: () => import('./file.ts'),
  mcp: () => import('./mcp.ts'),
  gui: () => import('./gui.ts'),
};
