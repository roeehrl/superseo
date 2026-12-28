/**
 * What an organization may see of the platform's own material, for what is written to a file or to its trace
 * store. Chapter 16 section 13: an export gives the same answer as a page.
 */
import {
  type ObservabilityLevel,
  type ObservabilitySubject,
  observabilityLevel,
} from '@superseo/api-contract/manifest/guardrails';
import { type LevelSettings, levelOf } from '@superseo/api-contract/ops';
import type { Trx } from '@superseo/db';

/** The lowest preset that shows a subject whole. Chapter 16 section 13.2. */
const shownFrom: Readonly<Record<ObservabilitySubject, ObservabilityLevel>> = {
  safety_layers: 'outcomes',
  run_trace: 'summaries',
  base_instructions: 'read',
  playbooks: 'read',
  shared_knowledge: 'read',
  platform_learning: 'full',
  evaluations: 'full',
  model_routes: 'full',
};

export type Shows = (subject: ObservabilitySubject) => boolean;

export async function readLevel(trx: Trx, orgId: string): Promise<Shows> {
  const settings = await trx
    .selectFrom('org_settings')
    .select(['level_ceiling', 'level_ceiling_overrides', 'level_own', 'level_own_overrides'])
    .where('org_id', '=', orgId)
    .executeTakeFirst();
  if (settings === undefined) return () => false;
  return (subject) => {
    const inForce = levelOf(settings as unknown as LevelSettings, subject);
    return observabilityLevel(inForce).rank >= observabilityLevel(shownFrom[subject]).rank;
  };
}
