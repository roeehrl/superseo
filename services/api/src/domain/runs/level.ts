/** The observability level where the pipeline does not hold it: `outside`, and what a stored answer has in it. */
import type { ObservabilityLevel, ObservabilitySubject } from '@superseo/api-contract/manifest/guardrails';
import { levelOf } from '@superseo/api-contract/ops';
import type { ReadContext } from '../../context.ts';

export type Levels = (subject: ObservabilitySubject) => ObservabilityLevel;

/** The level in force for the caller. It holds for people and their agents, and not for the platform's own. */
export async function levelsOf(ctx: ReadContext): Promise<Levels> {
  if (ctx.caller.kind !== 'person' && ctx.caller.kind !== 'person_agent') return () => 'full';
  const settings = await ctx.trx
    .selectFrom('org_settings')
    .select(['level_ceiling', 'level_ceiling_overrides', 'level_own', 'level_own_overrides'])
    .where('org_id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  return (subject) => levelOf(settings as Parameters<typeof levelOf>[0], subject);
}
