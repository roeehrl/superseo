// Generated from the registry. Do not edit it by hand:
//   pnpm --filter @superseo/api generate
import type { GroupLoaders } from '../../pipeline/routes.ts';

export const adminRouteLoaders: GroupLoaders = {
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
