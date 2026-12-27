/** A version of the prompt set, what it changes, and a prompt, as every answer shows them. */
import type { MainData, Wire } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { canUndo } from '../machines/index.ts';
import { type Prices, readPrices, roundCost } from './cost.ts';
import { inOrder } from './engines.ts';
import {
  askedBy,
  type OpenVersion,
  type PromptRow,
  pacingOf,
  promptRunsOf,
  readPrompts,
  readVersions,
  type SetRow,
  settingOf,
  type Versions,
} from './set.ts';

export type ShownSet = NonNullable<Wire<MainData<'sample.set_get'>>['current']>;
export type Changes = NonNullable<Wire<MainData<'sample.set_get'>>['next']>['changes'];
export type ShownPrompt = MainData<'sample.prompt_get'>['prompt'];
export type ChangedVersion = Wire<MainData<'sample.prompt_add'>>['next'];

/** The words of the person who sent the last request back. */
async function returnNote(ctx: ReadContext, set: SetRow): Promise<string | null> {
  if (set.return_note !== null) return set.return_note;
  if (set.state !== 'draft') return null;
  const last = await ctx.trx
    .selectFrom('approvals')
    .select(['state', 'decision_note'])
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', 'prompt_set')
    .where('record_id', '=', set.id)
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return last?.state === 'sent_back' ? last.decision_note : null;
}

/** The request that waits, or the yes that the version runs under. */
async function approvalOf(ctx: ReadContext, set: SetRow): Promise<string | null> {
  if (set.state !== 'waiting_release') return set.approval_id;
  const open = await ctx.trx
    .selectFrom('approvals')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', 'prompt_set')
    .where('record_id', '=', set.id)
    .where('state', '=', 'pending')
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return open?.id ?? null;
}

export async function showSet(ctx: ReadContext, set: SetRow, prices?: Prices): Promise<ShownSet> {
  const who = { by: set.created_by, via: set.created_via_login_id };
  const waits = set.state === 'waiting_release';
  const cost = roundCost(set, askedBy(set), prices ?? (await readPrices(ctx)));
  return {
    id: set.id,
    version: set.version,
    state: set.state as ShownSet['state'],
    engines: inOrder(set.engines),
    api_engines: inOrder(set.api_engines),
    runs_per_round: set.runs_per_round,
    prompt_runs: promptRunsOf(set),
    pacing: pacingOf(set),
    prompt_count: set.prompt_ids.length,
    ends_on: set.ends_on,
    created_by: (await actorsOf(ctx, [who]))(who),
    created_at: set.created_at.toISOString(),
    release: {
      approval_id: await approvalOf(ctx, set),
      requested_at: set.release_requested_at?.toISOString() ?? null,
      answer_by: waits ? (set.answer_by?.toISOString() ?? null) : null,
      default_action: set.default_action as ShownSet['release']['default_action'],
      released_at: set.released_at?.toISOString() ?? null,
      defaulted_at: set.defaulted_at?.toISOString() ?? null,
      can_undo: await canUndo(ctx.trx, 'prompt_set', set),
      return_note: await returnNote(ctx, set),
    },
    round_cost_micros: cost.micros,
    cost_is_whole: cost.whole,
  };
}

const without = (some: readonly string[], others: readonly string[]) =>
  some.filter((one) => !others.includes(one));
const sameList = (a: readonly string[], b: readonly string[]) =>
  without(a, b).length === 0 && without(b, a).length === 0;

/** Whether two versions are read in one way: the runs, the pacing and by which interface. */
export function sameReading(a: SetRow, b: SetRow): boolean {
  const pacing = [pacingOf(a), pacingOf(b)] as const;
  const kept = a.prompt_ids.filter((id) => b.prompt_ids.includes(id));
  const runs = (set: SetRow) =>
    JSON.stringify(promptRunsOf(set).filter(({ prompt_id }) => kept.includes(prompt_id)));
  return (
    a.runs_per_round === b.runs_per_round &&
    runs(a) === runs(b) &&
    pacing[0].conversations_per_account_per_hour === pacing[1].conversations_per_account_per_hour &&
    pacing[0].hours_between_runs_of_a_prompt === pacing[1].hours_between_runs_of_a_prompt &&
    sameList(a.api_engines, b.api_engines)
  );
}

/** What a version changes in the one before it. Without one before, everything in it is new. */
export async function changesOf(
  ctx: ReadContext,
  set: SetRow,
  before: SetRow | null,
  prices: Prices,
): Promise<Changes> {
  const old = before?.prompt_ids ?? [];
  const added = without(set.prompt_ids, old);
  const retired = without(old, set.prompt_ids);
  const prompts = await readPrompts(ctx, [...added, ...retired]);
  const named = (ids: readonly string[]) =>
    ids.flatMap((id) => {
      const prompt = prompts.get(id);
      return prompt === undefined ? [] : [{ id, text: prompt.text }];
    });
  return {
    added: named(added),
    retired: named(retired),
    engines_added: inOrder(without(set.engines, before?.engines ?? [])),
    engines_removed: inOrder(without(before?.engines ?? [], set.engines)),
    reading_changed: before !== null && !sameReading(set, before),
    cost_change_micros:
      roundCost(set, askedBy(set), prices).micros -
      (before === null ? 0 : roundCost(before, askedBy(before), prices).micros),
  };
}

/** The version that a next one is compared with: what runs, or else the one before it. */
export const versionBefore = ({ released, all }: Versions, set: SetRow): SetRow | null =>
  released !== null && released.version < set.version
    ? released
    : (all.find(({ version, state }) => version < set.version && state === 'retired') ?? null);

/** The version that a change went into. */
export async function showChanged(ctx: ReadContext, open: OpenVersion): Promise<ChangedVersion> {
  const { set } = open;
  const prices = await readPrices(ctx);
  const versions = await readVersions(ctx, set.product_id, settingOf(set));
  const cost = roundCost(set, askedBy(set), prices);
  return {
    prompt_set_id: set.id,
    version: set.version,
    prompt_count: set.prompt_ids.length,
    round_cost_micros: cost.micros,
    cost_is_whole: cost.whole,
    changes: await changesOf(ctx, set, versionBefore(versions, set), prices),
    withdrew_request: open.withdrew_request,
  };
}

/**
 * Of the prompts that were retired in the next version while the released one still asks them, those whose answers
 * count. A retired prompt does not say whether it was a pilot, and what it was asked for does.
 */
async function stillCounted(
  ctx: ReadContext,
  prompts: readonly PromptRow[],
  released: SetRow | null,
): Promise<ReadonlySet<string>> {
  const asked = prompts.filter(
    (row) =>
      row.state === 'retired' && row.kind !== 'brand' && released?.prompt_ids.includes(row.id) === true,
  );
  if (asked.length === 0) return new Set();
  const { rows } = await sql<{ id: string }>`
    select p.id from prompts p where p.org_id = ${ctx.orgId} and p.id = any(${asked.map(({ id }) => id)}::uuid[])
      and exists (select from samples s where s.org_id = p.org_id and s.prompt_id = p.id and s.in_headline)`.execute(
    ctx.trx,
  );
  return new Set(rows.map(({ id }) => id));
}

export async function showPrompts(
  ctx: ReadContext,
  prompts: readonly PromptRow[],
  { released, next }: Pick<Versions, 'released' | 'next'>,
): Promise<ShownPrompt[]> {
  const named = await actorsOf(
    ctx,
    prompts.map((row) => ({ by: row.added_by, via: row.added_via_login_id })),
  );
  const counted = await stillCounted(ctx, prompts, released);
  return prompts.map((row) => {
    const in_released = released?.prompt_ids.includes(row.id) ?? false;
    return {
      id: row.id,
      product_id: row.product_id,
      text: row.text,
      need: row.need,
      kind: row.kind as ShownPrompt['kind'],
      origin: row.origin,
      origin_ref: row.origin_ref,
      state: row.state as ShownPrompt['state'],
      in_headline: (row.state === 'active' && row.kind !== 'brand') || counted.has(row.id),
      added_by: named({ by: row.added_by, via: row.added_via_login_id }),
      added_at: row.created_at.toISOString(),
      retired_at: row.retired_at?.toISOString() ?? null,
      in_released,
      in_next: next === null ? in_released && row.state !== 'retired' : next.prompt_ids.includes(row.id),
    };
  });
}
