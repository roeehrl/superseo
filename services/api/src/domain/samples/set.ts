/**
 * The versions of a prompt set. Chapter 10 section 5.1, chapter 21 section 18.
 *
 * A change goes into the next version: the one that is being written, the one that waits for its release, which is
 * then asked for again, or a copy of the newest one. What runs is never edited.
 */
import { answerSampling } from '@superseo/api-contract/manifest/metrics';
import type { MainData, Wire } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import { type JsonObject, json, type PromptSets, type Prompts, type Trx } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { deskOf, follow } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import { firstEngines } from './engines.ts';

export type SetRow = Selectable<PromptSets>;
export type PromptRow = Selectable<Prompts>;
export type Pacing = Wire<MainData<'sample.schedule_get'>>['pacing'];

export interface ShownSetting {
  readonly country: string | null;
  readonly language: string | null;
  readonly place?: string | null;
}

export interface Product {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly state: string;
  readonly paused: boolean;
  readonly sample_day: string;
}

/** The product of a call. Its key is in the address of the screens. */
export async function findProduct(ctx: ReadContext, id: string): Promise<Product> {
  const product = await ctx.trx
    .selectFrom('products')
    .select(['id', 'key', 'name', 'state', 'paused', 'sample_day'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');
  ctx.inScope(product.id);
  ctx.show({ product: product.key });
  return product;
}

export async function productToChange(ctx: ReadContext, id: string): Promise<Product> {
  const product = await findProduct(ctx, id);
  if (product.state === 'archived') {
    throw refuse.state('archived', 'Restore the product first.', 'product.restore');
  }
  return product;
}

export const settingOf = (set: Pick<SetRow, 'setting'>): ShownSetting => {
  const { country, language } = set.setting as { country?: string; language?: string };
  return { country: country ?? null, language: language ?? null };
};
const sameSetting = (a: ShownSetting, b: ShownSetting): boolean =>
  a.country === b.country && a.language === b.language;

const numberIn = (value: unknown, name: string, otherwise: number): number => {
  const held = (value as Record<string, unknown> | null)?.[name];
  return typeof held === 'number' ? held : otherwise;
};

/** The pacing of a version. What it does not say is the value that the design starts with. */
export const pacingOf = ({ pacing }: Pick<SetRow, 'pacing'>): Pacing => ({
  conversations_per_account_per_hour: numberIn(
    pacing,
    'conversations_per_account_per_hour',
    answerSampling.conversations_per_account_per_hour,
  ),
  hours_between_runs_of_a_prompt: numberIn(
    pacing,
    'hours_between_runs_of_a_prompt',
    answerSampling.hours_between_runs_of_a_prompt,
  ),
});

export const promptRunsOf = (set: Pick<SetRow, 'prompt_runs' | 'prompt_ids'>) =>
  Object.entries(set.prompt_runs as Record<string, number>)
    .filter(([id]) => set.prompt_ids.includes(id))
    .map(([prompt_id, runs]) => ({ prompt_id, runs }))
    .sort((a, b) => a.prompt_id.localeCompare(b.prompt_id));

/** One prompt with how often a round asks it on each engine. */
export interface Asked {
  readonly id: string;
  readonly runs: number;
}
export const askedBy = (set: SetRow): Asked[] => {
  const own = new Map(promptRunsOf(set).map(({ prompt_id, runs }) => [prompt_id, runs]));
  return set.prompt_ids.map((id) => ({ id, runs: own.get(id) ?? set.runs_per_round }));
};

export interface Versions {
  /** Null: the product has no set, and nobody said for whom one would be. */
  readonly setting: ShownSetting | null;
  readonly settings: readonly ShownSetting[];
  /** Of this setting, the newest first. */
  readonly all: readonly SetRow[];
  /** The version that is asked now. */
  readonly released: SetRow | null;
  /** The version that is being written, or else the one that waits. */
  readonly next: SetRow | null;
  /** What runs, or else what would run next, or else the last one that did. Null: there is no version at all. */
  readonly latest: SetRow | null;
}

/** The versions of one setting. Left out, it is the setting of the newest version of any. */
export async function readVersions(
  ctx: ReadContext,
  productId: string,
  setting?: ShownSetting,
): Promise<Versions> {
  const rows = await ctx.trx
    .selectFrom('prompt_sets')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .orderBy('created_at', 'desc')
    .orderBy('version', 'desc')
    .execute();
  const settings: ShownSetting[] = [];
  for (const row of rows) {
    const own = settingOf(row);
    if (!settings.some((one) => sameSetting(one, own))) settings.push(own);
  }
  const live = rows.find(({ state }) => state === 'released') ?? rows[0];
  const wanted = setting ?? (live === undefined ? null : settingOf(live));
  const all = rows
    .filter((row) => wanted !== null && sameSetting(settingOf(row), wanted))
    .sort((a, b) => b.version - a.version);
  const inState = (state: string) => all.find((row) => row.state === state) ?? null;
  const released = inState('released');
  const next = inState('draft') ?? inState('waiting_release');
  return { setting: wanted, settings, all, released, next, latest: released ?? next ?? all[0] ?? null };
}

/** A version by its id, for a caller who may see its product. */
export async function findSet(ctx: ReadContext, id: string): Promise<SetRow> {
  const set = await ctx.trx
    .selectFrom('prompt_sets')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (set === undefined) throw refuse.notFound('prompt set');
  ctx.inScope(set.product_id);
  return set;
}

export async function readPrompts(
  ctx: Pick<ReadContext, 'trx' | 'orgId'>,
  ids: readonly string[],
): Promise<Map<string, PromptRow>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('prompts')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', [...new Set(ids)])
    .execute();
  return new Map(rows.map((row) => [row.id, row]));
}

/** What a version may hold beside its prompts. */
export interface SetChange {
  readonly prompt_ids?: readonly string[];
  readonly engines?: readonly string[];
  readonly api_engines?: readonly string[];
  readonly runs_per_round?: number;
  readonly prompt_runs?: Readonly<Record<string, number>>;
  readonly pacing?: JsonObject;
  readonly ends_on?: string | null;
}

/** The version as it would be with the change. */
export const changed = (set: SetRow, change: SetChange): SetRow => ({
  ...set,
  ...(change.prompt_ids === undefined ? {} : { prompt_ids: [...change.prompt_ids] }),
  ...(change.runs_per_round === undefined ? {} : { runs_per_round: change.runs_per_round }),
  ...(change.prompt_runs === undefined ? {} : { prompt_runs: { ...change.prompt_runs } }),
  ...(change.engines === undefined ? {} : { engines: [...change.engines] }),
  ...(change.api_engines === undefined ? {} : { api_engines: [...change.api_engines] }),
  ...(change.pacing === undefined ? {} : { pacing: change.pacing }),
  ...(change.ends_on === undefined ? {} : { ends_on: change.ends_on }),
});

/** Two changes of one set take turns. */
export const lockSets = (trx: Trx, productId: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`prompt sets ${productId}`}, 0))`.execute(trx);

const unasked = { answer_by: null, default_action: 'wait', release_requested_at: null } as const;

/** Its release was asked for. The request ends, and it is written on. */
async function takeBack(ctx: WriteContext, set: SetRow): Promise<void> {
  const desk = deskOf(ctx);
  await cancelAbout(
    desk,
    { record: { kind: 'prompt_set', id: set.id } },
    { reason: 'The version was changed after its release was asked for' },
  );
  await follow(desk, 'prompt_sets', set.id, { from: ['waiting_release'], to: 'draft' });
}

export interface OpenVersion {
  readonly set: SetRow;
  readonly withdrew_request: boolean;
}

/** Whether the caller changes what is asked. To ask for the release of what others wrote is no change of it. */
interface Hand {
  readonly wrote: boolean;
}
const writes: Hand = { wrote: true };

/** The version that a change goes into, as a draft. It is made when there is none. */
export async function openNext(
  ctx: WriteContext,
  productId: string,
  setting: ShownSetting | undefined,
  hand: Hand = writes,
): Promise<OpenVersion> {
  await lockSets(ctx.trx, productId);
  const { all, released, setting: known } = await readVersions(ctx, productId, setting);
  if (known === null) {
    throw refuse.invalid(
      'setting',
      'This is the first prompt set of the product. Say for which country and language it is.',
    );
  }
  const waiting = all.find(({ state }) => state === 'waiting_release');
  const draft = all.find(({ state }) => state === 'draft');
  if (waiting !== undefined) {
    // After an undo a later draft can stand beside the version that waits again. It holds that one's changes and
    // its own, so they become one version. A product has one draft.
    if (draft !== undefined) {
      await ctx.trx
        .deleteFrom('prompt_sets')
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', draft.id)
        .execute();
    }
    await takeBack(ctx, waiting);
    const from = draft ?? waiting;
    const set = await writeSet(
      ctx,
      waiting,
      {
        prompt_ids: from.prompt_ids,
        engines: from.engines,
        api_engines: from.api_engines,
        runs_per_round: from.runs_per_round,
        prompt_runs: from.prompt_runs as Record<string, number>,
        pacing: from.pacing as JsonObject,
        ends_on: from.ends_on,
      },
      {
        ...unasked,
        created_via_login_id: waiting.created_via_login_id ?? from.created_via_login_id,
        created_by_agent: waiting.created_by_agent || from.created_by_agent,
      },
      hand,
    );
    return { set, withdrew_request: true };
  }
  if (draft !== undefined) return { set: draft, withdrew_request: false };
  const before = released ?? all[0];
  const set = await ctx.trx
    .insertInto('prompt_sets')
    .values({
      org_id: ctx.orgId,
      product_id: productId,
      version: (all[0]?.version ?? 0) + 1,
      setting: json({ ...known }),
      engines: before?.engines ?? [...firstEngines],
      api_engines: before?.api_engines ?? [],
      runs_per_round: before?.runs_per_round ?? answerSampling.runs_per_round_default,
      prompt_runs: json((before?.prompt_runs ?? {}) as JsonObject),
      pacing:
        before === undefined ? json({ ...pacingOf({ pacing: {} }) }) : json(before.pacing as JsonObject),
      prompt_ids: await stillAsked(ctx, before?.prompt_ids ?? []),
      created_by: ctx.who.membership_id,
      created_via_login_id: hand.wrote ? ctx.who.login_id : null,
      created_by_agent: hand.wrote && ctx.caller.kind === 'person_agent',
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  return { set, withdrew_request: false };
}

/** A retired prompt is in no new version. */
async function stillAsked(ctx: ReadContext, ids: readonly string[]): Promise<string[]> {
  const prompts = await readPrompts(ctx, ids);
  return ids.filter((id) => prompts.get(id)?.state !== 'retired');
}

/**
 * Writes a version that nobody released. A version that a person's coding agent had a hand in says so from then
 * on, because it is never released by default (chapter 28 section 4).
 */
export async function writeSet(
  ctx: WriteContext,
  set: SetRow,
  change: SetChange,
  more: Partial<
    Pick<
      SetRow,
      'answer_by' | 'default_action' | 'release_requested_at' | 'created_via_login_id' | 'created_by_agent'
    >
  > = {},
  { wrote }: Hand = writes,
): Promise<SetRow> {
  const flagged = more.created_via_login_id ?? set.created_via_login_id ?? (wrote ? ctx.who.login_id : null);
  const byAgent =
    Boolean(more.created_by_agent) || set.created_by_agent || (wrote && ctx.caller.kind === 'person_agent');
  return ctx.trx
    .updateTable('prompt_sets')
    .set({
      ...more,
      ...(change.prompt_ids === undefined ? {} : { prompt_ids: [...change.prompt_ids] }),
      // The runs of a prompt that was retired stay in the row. They are asked of nobody, and without them the
      // version would seem to change the runs, which a person has to release.
      ...(change.prompt_runs === undefined ? {} : { prompt_runs: json({ ...change.prompt_runs }) }),
      ...(change.engines === undefined ? {} : { engines: [...change.engines] }),
      ...(change.api_engines === undefined ? {} : { api_engines: [...change.api_engines] }),
      ...(change.runs_per_round === undefined ? {} : { runs_per_round: change.runs_per_round }),
      ...(change.pacing === undefined ? {} : { pacing: json(change.pacing) }),
      ...(change.ends_on === undefined ? {} : { ends_on: change.ends_on }),
      created_via_login_id: flagged,
      created_by_agent: byAgent,
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', set.id)
    .returningAll()
    .executeTakeFirstOrThrow();
}
