/** The observability ceiling of one organization. Chapter 16 section 13 and chapter 23 section 20. */
import { observabilitySubjects } from '@superseo/api-contract/manifest/guardrails';
import { ceilingOf, type LevelSettings, levelOf } from '@superseo/api-contract/ops';
import type { ceilingSchema, levelChangeSchema } from '@superseo/api-contract/ops/admin/level';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { startingLevels } from './plans.ts';

type LevelChange = Omit<z.infer<typeof levelChangeSchema>, 'at'> & { at: Date };
export type Ceiling = Omit<z.output<typeof ceilingSchema>, 'set' | 'subjects'> & {
  set: LevelChange | null;
  subjects: (Omit<z.output<typeof ceilingSchema>['subjects'][number], 'set'> & { set: LevelChange | null })[];
};

/**
 * The last change of the ceiling, under '', and of each subject under its key. The audit log is where a level
 * keeps who, when and why. Its details are `{ before, after }`, and `subject` for an override.
 */
async function lastChanges(ctx: ReadContext): Promise<ReadonlyMap<string, LevelChange>> {
  const rows = await ctx.trx
    .selectFrom('audit_log')
    .select(['at', 'person_name', 'reason', 'details'])
    .where('org_id', '=', ctx.orgId)
    .where('operation', 'in', ['level.set', 'level.override_set'])
    .where('outcome', '=', 'ok')
    .orderBy('at')
    .orderBy('id')
    .execute();
  const last = new Map<string, LevelChange>();
  for (const { at, person_name, reason, details } of rows) {
    const { before, after, subject } = details as { before?: unknown; after?: unknown; subject?: unknown };
    // A level that was set to what it was already is no change.
    if (before === after) continue;
    last.set(typeof subject === 'string' ? subject : '', { by: person_name, at, reason: reason ?? '' });
  }
  return last;
}

export async function readLevelSettings(ctx: ReadContext) {
  return ctx.trx
    .selectFrom('org_settings')
    .innerJoin('organizations', 'organizations.id', 'org_settings.org_id')
    .select(['level_ceiling', 'level_ceiling_overrides', 'level_own', 'level_own_overrides', 'name', 'plan'])
    .where('org_settings.org_id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
}

export async function readCeiling(ctx: ReadContext): Promise<Ceiling> {
  const { name, plan, ...row } = await readLevelSettings(ctx);
  const settings = row as LevelSettings;
  const changes = await lastChanges(ctx);
  return {
    org_id: ctx.orgId,
    org_name: name,
    plan,
    level: settings.level_ceiling,
    set: changes.get('') ?? null,
    starting_level: (await startingLevels(ctx))(plan),
    own_level: settings.level_own,
    subjects: observabilitySubjects.map(({ key, covers, shows }) => {
      // The locked layers are in full at every level (16 section 13.2).
      const fixed = key === 'safety_layers';
      const overridden = !fixed && settings.level_ceiling_overrides[key] !== undefined;
      const level = fixed ? 'full' : ceilingOf(settings, key);
      return {
        key,
        covers,
        level,
        comes_from: fixed ? 'fixed' : overridden ? 'override' : 'ceiling',
        shows: shows[level],
        in_force: fixed ? 'full' : levelOf(settings, key),
        set: overridden ? (changes.get(key) ?? null) : null,
      };
    }),
  };
}
