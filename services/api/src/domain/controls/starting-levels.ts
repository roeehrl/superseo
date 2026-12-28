/** The ceiling a new organization starts with, by its plan. Chapter 16 section 13, D48. */
import type { ObservabilityLevel } from '@superseo/api-contract/manifest/guardrails';
import { refuse } from '@superseo/api-contract/ops';
import type { ReadContext, WriteContext } from '../../context.ts';
import { staffNames } from '../fleet/names.ts';
import { readPlans, readStartingLevels, startingLevelsKey } from './plans.ts';
import { lockSetting, saveSetting } from './setting.ts';

export interface StartingChange {
  /** Null: every plan that has no level of its own. */
  readonly plan: string | null;
  /** Null: the plan follows the level for all. */
  readonly level: ObservabilityLevel | null;
}

export async function showStartingLevels(ctx: ReadContext) {
  const { levels, changed_by, changed_at } = await readStartingLevels(ctx);
  const own: Readonly<Record<string, ObservabilityLevel>> = levels;
  return {
    level: levels.default,
    plans: (await readPlans(ctx)).map(({ key, name }) => ({
      key,
      name,
      level: own[key] ?? levels.default,
      comes_from: own[key] === undefined ? ('default' as const) : ('plan' as const),
    })),
    changed_by: changed_by === null ? null : ((await staffNames(ctx, [changed_by])).get(changed_by) ?? null),
    changed_at,
  };
}

/** The level that is set now for what the change names, and the name to say. */
export async function startingBefore(ctx: ReadContext, { plan, level }: StartingChange) {
  const { levels } = await readStartingLevels(ctx);
  if (plan === null) {
    if (level === null) throw refuse.invalid('level', 'The level for all plans has no other to follow.');
    return { before: levels.default, name: 'every plan with no level of its own', levels };
  }
  // The level for all is kept under this word, and no plan can have it.
  const found = plan === 'default' ? undefined : (await readPlans(ctx)).find(({ key }) => key === plan);
  if (found === undefined) throw refuse.invalid('plan', 'There is no such plan.');
  const own: Readonly<Record<string, ObservabilityLevel>> = levels;
  return { before: own[plan] ?? null, name: `the plan ${found.name}`, levels };
}

export async function setStartingLevel(ctx: WriteContext, change: StartingChange & { reason: string }) {
  await lockSetting(ctx, startingLevelsKey);
  const { before, levels } = await startingBefore(ctx, change);
  const { plan, level, reason } = change;
  if (before === level) ctx.unchanged();
  else {
    const key = plan ?? 'default';
    const next = Object.entries({ ...levels, [key]: level }).filter(([, held]) => held !== null);
    const id = await saveSetting(ctx, startingLevelsKey, Object.fromEntries(next));
    ctx.record({ kind: 'platform_setting', id, name: startingLevelsKey });
  }
  ctx.audit({ reason, details: { plan, before, after: level } });
  return showStartingLevels(ctx);
}
