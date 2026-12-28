/** The platform's levels for warnings and pauses of sending. Chapter 23 section 18, the mockup AdminAbuse. */
import { pauseCounts } from '@superseo/api-contract/manifest/guardrails';
import { refuse } from '@superseo/api-contract/ops';
import { sendingLevelsSchema } from '@superseo/api-contract/ops/admin/abuse';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { staffNames } from '../fleet/names.ts';
import { lockSetting, saveSetting } from './setting.ts';

export type SendingLevels = z.infer<typeof sendingLevelsSchema>;

/** The setting that holds the parts of the levels that differ from the first ones, by their names. */
export const sendingLevelsKey = 'abuse.levels';

const { source: _chapter, ...counts } = pauseCounts;
export const firstLevels: SendingLevels = { ...counts, self_pauses: { count: 3, days: 28 } };

async function readSetting(ctx: Pick<ReadContext, 'trx'>) {
  const row = await ctx.trx
    .selectFrom('platform_settings')
    .select(['value', 'changed_by', 'changed_at'])
    .where('key', '=', sendingLevelsKey)
    .executeTakeFirst();
  const kept = (row?.value ?? {}) as Partial<SendingLevels>;
  return {
    kept,
    levels: sendingLevelsSchema.parse({ ...firstLevels, ...kept }),
    changed_by: row?.changed_by ?? null,
    changed_at: row?.changed_at ?? null,
  };
}

export const readSendingLevels = async (ctx: Pick<ReadContext, 'trx'>): Promise<SendingLevels> =>
  (await readSetting(ctx)).levels;

async function showSendingLevels(ctx: ReadContext) {
  const { levels, changed_by, changed_at } = await readSetting(ctx);
  return {
    levels,
    changed_by: changed_by === null ? null : ((await staffNames(ctx, [changed_by])).get(changed_by) ?? null),
    changed_at,
  };
}

/** The parts that change, each given whole. */
export type NewLevels = { readonly [Part in keyof SendingLevels]?: SendingLevels[Part] | undefined };

/** Every number by its path: `hard_bounce.pause_in_day`. */
const numbersOf = (value: unknown, path = ''): [string, number][] =>
  typeof value === 'number'
    ? [[path, value]]
    : Object.entries(value as object).flatMap(([key, held]) =>
        numbersOf(held, path === '' ? key : `${path}.${key}`),
      );

/** A warning that comes after the pause would never be seen. */
function checkOrder({ hard_bounce, google_spam_rate_percent: google, unsubscribes }: NewLevels): void {
  const wrong = (field: string) =>
    refuse.invalid(`levels.${field}`, 'The level of the warning cannot be above that of the pause.');
  if (hard_bounce !== undefined && hard_bounce.warn_in_day > hard_bounce.pause_in_day) {
    throw wrong('hard_bounce.warn_in_day');
  }
  if (google !== undefined && google.warn > google.pause) throw wrong('google_spam_rate_percent.warn');
  if (unsubscribes !== undefined && unsubscribes.warn > unsubscribes.pause_sequence) {
    throw wrong('unsubscribes.warn');
  }
}

/** The numbers that differ, with what they are now. */
async function changesOf(ctx: ReadContext, given: NewLevels) {
  checkOrder(given);
  const parts = Object.fromEntries(Object.entries(given).filter(([, part]) => part !== undefined));
  if (Object.keys(parts).length === 0) throw refuse.invalid('levels', 'Give at least one part to change.');
  const { levels, kept } = await readSetting(ctx);
  const now = new Map(numbersOf(levels));
  const changes = numbersOf(parts)
    .map(([key, after]) => ({ key, before: now.get(key) ?? null, after }))
    .filter(({ before, after }) => before !== after);
  return { changes, next: { ...kept, ...parts } };
}

export async function sayLevels(ctx: ReadContext, given: NewLevels): Promise<{ what: string }> {
  const { changes } = await changesOf(ctx, given);
  if (changes.length === 0) return { what: 'The levels are so already.' };
  const list = changes.map(({ key, before, after }) => `${key} from ${before} to ${after}`).join(', ');
  return { what: `For every organization, from the next count: ${list}.` };
}

export async function setLevels(ctx: WriteContext, given: NewLevels, reason: string) {
  await lockSetting(ctx, sendingLevelsKey);
  const { changes, next } = await changesOf(ctx, given);
  if (changes.length === 0) ctx.unchanged();
  else {
    const id = await saveSetting(ctx, sendingLevelsKey, next);
    ctx.record({ kind: 'platform_setting', id, name: sendingLevelsKey });
  }
  ctx.audit({ reason, details: { changes } });
  return showSendingLevels(ctx);
}
