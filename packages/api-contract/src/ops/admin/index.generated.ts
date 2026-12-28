// Generated from the registry. Do not edit it by hand:
//   pnpm --filter @superseo/api-contract generate:ops

/** The contracts of every group, as types. */
export interface AdminContracts {
  customer: typeof import('./customer.ts')['default'];
  approval: typeof import('./approval.ts')['default'];
  plan: typeof import('./plan.ts')['default'];
  switch: typeof import('./switch.ts')['default'];
  level: typeof import('./level.ts')['default'];
  provider: typeof import('./provider.ts')['default'];
  model: typeof import('./model.ts')['default'];
  price: typeof import('./price.ts')['default'];
  evaluation: typeof import('./evaluation.ts')['default'];
  instruction: typeof import('./instruction.ts')['default'];
  playbook: typeof import('./playbook.ts')['default'];
  knowledge: typeof import('./knowledge.ts')['default'];
  review: typeof import('./review.ts')['default'];
  research: typeof import('./research.ts')['default'];
  venue: typeof import('./venue.ts')['default'];
  connector: typeof import('./connector.ts')['default'];
  job: typeof import('./job.ts')['default'];
  worker: typeof import('./worker.ts')['default'];
  kill: typeof import('./kill.ts')['default'];
  runner: typeof import('./runner.ts')['default'];
  abuse: typeof import('./abuse.ts')['default'];
  support: typeof import('./support.ts')['default'];
  staff: typeof import('./staff.ts')['default'];
  audit: typeof import('./audit.ts')['default'];
  release: typeof import('./release.ts')['default'];
  mcp: typeof import('./mcp.ts')['default'];
  gui: typeof import('./gui.ts')['default'];
}

/** Loads the contract file of one group, so that nothing else is read with it. */
export const adminContractLoaders: {
  readonly [Group in keyof AdminContracts]: () => Promise<{ default: AdminContracts[Group] }>;
} = {
  customer: () => import('./customer.ts'),
  approval: () => import('./approval.ts'),
  plan: () => import('./plan.ts'),
  switch: () => import('./switch.ts'),
  level: () => import('./level.ts'),
  provider: () => import('./provider.ts'),
  model: () => import('./model.ts'),
  price: () => import('./price.ts'),
  evaluation: () => import('./evaluation.ts'),
  instruction: () => import('./instruction.ts'),
  playbook: () => import('./playbook.ts'),
  knowledge: () => import('./knowledge.ts'),
  review: () => import('./review.ts'),
  research: () => import('./research.ts'),
  venue: () => import('./venue.ts'),
  connector: () => import('./connector.ts'),
  job: () => import('./job.ts'),
  worker: () => import('./worker.ts'),
  kill: () => import('./kill.ts'),
  runner: () => import('./runner.ts'),
  abuse: () => import('./abuse.ts'),
  support: () => import('./support.ts'),
  staff: () => import('./staff.ts'),
  audit: () => import('./audit.ts'),
  release: () => import('./release.ts'),
  mcp: () => import('./mcp.ts'),
  gui: () => import('./gui.ts'),
};
