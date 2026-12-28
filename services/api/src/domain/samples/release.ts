/**
 * The release of a version: what a person says yes to, and what the yes does. Chapter 10 section 5.1, chapter 21
 * sections 18 and 26, chapter 28 section 4.
 */
import { answerSampling } from '@superseo/api-contract/manifest/metrics';
import { type MainData, type MainInput, refuse, type Wire } from '@superseo/api-contract/ops';
import type { PromptSetPayload } from '@superseo/api-contract/ops/main/sample';
import type { ApprovedItem, ReleaseItem } from '@superseo/api-contract/ports';
import type { ReadContext, WriteContext } from '../../context.ts';
import { canonicalJson } from '../../pipeline/canonical.ts';
import { waits } from '../machines/index.ts';
import { deskOf, follow } from '../release/desk.ts';
import { payloadHash } from '../release/payload.ts';
import { runwayJob } from '../runway/index.ts';
import { inOrder, isSignedIn, type SamplingAccount, samplingAccounts } from './engines.ts';
import { nextOpening } from './rounds.ts';
import {
  askedBy,
  changed,
  findProduct,
  findSet,
  lockSets,
  openNext,
  pacingOf,
  productToChange,
  readPrompts,
  readVersions,
  type SetChange,
  type SetRow,
  settingOf,
  writeSet,
} from './set.ts';
import { sameReading, showSet, versionBefore } from './show.ts';

type Input = MainInput<'sample.set_release'>;
type Released = Wire<MainData<'sample.set_release'>>;

const dayMs = 86_400_000;
const windowDays = answerSampling.rounds_per_block * 7;
const dayAfter = (at: Date, days: number): string =>
  new Date(at.getTime() + days * dayMs).toISOString().slice(0, 10);

/** Which product and setting a call is about, and that its version may still be released. */
async function wanted(ctx: ReadContext, input: Input) {
  const product = await productToChange(ctx, input.product_id);
  if (input.prompt_set_id === undefined) return { product, setting: input.setting };
  const set = await findSet(ctx, input.prompt_set_id);
  if (set.product_id !== product.id) throw refuse.notFound('prompt set');
  const setting = settingOf(set);
  const versions = await readVersions(ctx, product.id, setting);
  // The last version whose release ended is asked for again. Its prompts go into a new version.
  if (set.state === 'retired' && versions.latest?.id !== set.id) {
    throw refuse.state('retired', 'A newer version took its place. Release the next one.', 'sample.set_get');
  }
  if (set.state === 'released' && versions.next !== null) {
    throw refuse.state('released', 'A next version is there already. Release that one.', 'sample.set_get');
  }
  if (set.state === 'released' && set.id !== versions.released?.id) {
    throw refuse.state('released', 'A newer version runs in its place.', 'sample.set_get');
  }
  return { product, setting };
}

/**
 * The version to be released: the one that waits, the one that is written, or a renewal of the one that runs or was
 * the last to run.
 */
async function versionToRelease(ctx: WriteContext, input: Input): Promise<SetRow> {
  const { product, setting } = await wanted(ctx, input);
  await lockSets(ctx.trx, product.id);
  const versions = await readVersions(ctx, product.id, setting);
  const { released, all } = versions;
  const waiting = all.find(({ state }) => state === 'waiting_release');
  // With a draft beside it, the two become one version first.
  if (waiting !== undefined && versions.next?.id === waiting.id) return waiting;
  if (versions.next === null && released !== null) {
    const changes = [input.engines, input.runs_per_round, input.pacing, input.ends_on];
    const soon = dayAfter(ctx.now, windowDays);
    if (changes.every((one) => one === undefined) && (released.ends_on === null || released.ends_on > soon)) {
      throw refuse.state(
        'released',
        `Version ${released.version} runs${released.ends_on === null ? '' : ` until ${released.ends_on}`}, and nothing in it was changed.`,
        'sample.prompt_add',
      );
    }
  }
  if (versions.latest === null) {
    throw refuse.state('empty', 'The product has no prompts yet. Add the first ones.', 'sample.prompt_add');
  }
  return (await openNext(ctx, product.id, setting, { wrote: false })).set;
}

/**
 * The day on which it ends, when nobody said one: that of the version it follows, or six windows from now. `set` has
 * in it what the call changes.
 */
function endOf(ctx: ReadContext, set: SetRow, before: SetRow | null, opens: Date): string {
  const held = set.ends_on ?? before?.ends_on ?? null;
  const samePrompts =
    before !== null &&
    before.prompt_ids.length === set.prompt_ids.length &&
    before.prompt_ids.every((id) => set.prompt_ids.includes(id));
  const sameEngines =
    before !== null && canonicalJson(inOrder(before.engines)) === canonicalJson(inOrder(set.engines));
  // The renewal of the same set is asked for a new end. What changes the runs or the engines is no renewal, and a
  // longer time would be a second thing to say yes to.
  const renews = samePrompts && sameEngines && sameReading(set, before) && held === (before.ends_on ?? null);
  if (held !== null && !renews && new Date(held) > opens) return held;
  return dayAfter(ctx.now, answerSampling.release_windows * windowDays);
}

export async function payloadFor(
  ctx: ReadContext,
  set: SetRow,
  before: SetRow | null,
  accounts: readonly SamplingAccount[],
): Promise<PromptSetPayload> {
  const old = before?.prompt_ids ?? [];
  const prompts = await readPrompts(ctx, [...set.prompt_ids, ...old]);
  const text = (id: string) => prompts.get(id)?.text ?? '';
  return {
    prompt_set_id: set.id,
    product_id: set.product_id,
    version: set.version,
    setting: settingOf(set),
    prompts: askedBy(set).map(({ id, runs }) => ({ id, text: text(id), runs })),
    engines: inOrder(set.engines).map((engine) => {
      const byApi = set.api_engines.includes(engine);
      return {
        engine,
        interface: byApi ? 'api' : 'consumer',
        accounts:
          byApi || !isSignedIn(engine)
            ? []
            : accounts.filter((one) => one.engine === engine).map(({ id, handle }) => ({ id, handle })),
      };
    }),
    runs_per_round: set.runs_per_round,
    pacing: pacingOf(set),
    ends_on: set.ends_on ?? '',
    changes_from:
      before === null
        ? null
        : {
            version: before.version,
            added: set.prompt_ids.filter((id) => !old.includes(id)).map(text),
            retired: old.filter((id) => !set.prompt_ids.includes(id)).map(text),
            ends_on: before.ends_on,
          },
  };
}

/** What the call changes in how the version is asked, before its release is. Nothing: it stays as it is. */
function changeOf(input: Input, set: SetRow): SetChange {
  const pacing = pacingOf(set);
  const samePacing =
    input.pacing === undefined ||
    (input.pacing.conversations_per_account_per_hour === pacing.conversations_per_account_per_hour &&
      input.pacing.hours_between_runs_of_a_prompt === pacing.hours_between_runs_of_a_prompt);
  const engines = input.engines === undefined ? undefined : inOrder(input.engines);
  const sameEngines = engines === undefined || canonicalJson(engines) === canonicalJson(inOrder(set.engines));
  return {
    ...(sameEngines || engines === undefined
      ? {}
      : { engines, api_engines: set.api_engines.filter((one) => engines.some((key) => key === one)) }),
    ...(input.runs_per_round === undefined || input.runs_per_round === set.runs_per_round
      ? {}
      : { runs_per_round: input.runs_per_round }),
    ...(samePacing || input.pacing === undefined ? {} : { pacing: { ...input.pacing } }),
  };
}

/** The open task that asks a person for this release. */
async function taskOf(ctx: ReadContext, setId: string): Promise<string | null> {
  const task = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'answers.prompt_set_release')
    .where('record_kind', '=', 'prompt_set')
    .where('record_id', '=', setId)
    .where('state', 'in', ['preparing', 'needs_person'])
    .orderBy('created_at')
    .limit(1)
    .executeTakeFirst();
  return task?.id ?? null;
}

/** `sample.set_release`, asked for. */
export async function askRelease(ctx: WriteContext, input: Input): Promise<ReleaseItem<PromptSetPayload>> {
  const open = await versionToRelease(ctx, input);
  const product = await findProduct(ctx, open.product_id);
  if (open.prompt_ids.length === 0) {
    throw refuse.state('empty', 'It has no prompts yet. Add the first ones.', 'sample.prompt_add');
  }
  const versions = await readVersions(ctx, product.id, settingOf(open));
  const before = versionBefore(versions, open);
  const running = before?.state === 'released' ? before : null;
  const opens = nextOpening(product.sample_day, ctx.now);
  const own = changeOf(input, open);
  const ends_on = input.ends_on ?? endOf(ctx, changed(open, own), running, opens);
  if (new Date(ends_on) <= opens) {
    throw refuse.invalid(
      'ends_on',
      `The next round opens on ${opens.toISOString().slice(0, 10)}. Give a later day.`,
    );
  }
  const change = { ...own, ...(ends_on === open.ends_on ? {} : { ends_on }) };
  const wrote = Object.keys(own).length > 0 || (input.ends_on !== undefined && ends_on !== open.ends_on);
  const set = Object.keys(change).length === 0 ? open : await writeSet(ctx, open, change, {}, { wrote });
  if (set.engines.length === 0) {
    throw refuse.invalid('engines', 'Name the engines that are to be asked.');
  }
  const payload = await payloadFor(ctx, set, before, await samplingAccounts(ctx));
  await setWait(ctx, set, running, payload);
  return {
    payload,
    product_id: product.id,
    task_id: await taskOf(ctx, set.id),
    record: { kind: 'prompt_set', id: set.id },
    // No kind of standing approval covers a prompt set (chapter 28 section 2.2).
    standing_kind: null,
    note: input.note ?? null,
  };
}

/** Whether somebody undid the release of this version by default. It keeps its id when it is written on. */
async function wasUndone(ctx: ReadContext, setId: string): Promise<boolean> {
  const undone = await ctx.trx
    .selectFrom('events')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('name', '=', 'decision.undone')
    .where('record_kind', '=', 'prompt_set')
    .where('record_id', '=', setId)
    .limit(1)
    .executeTakeFirst();
  return undone !== undefined;
}

/** Until when it waits, and what happens then. Asking again for the same does not give it more time. */
async function setWait(
  ctx: WriteContext,
  set: SetRow,
  running: SetRow | null,
  payload: PromptSetPayload,
): Promise<void> {
  const same = await ctx.trx
    .selectFrom('approvals')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('payload_hash', '=', payloadHash(payload))
    .where('state', '=', 'pending')
    .executeTakeFirst();
  if (same !== undefined && set.answer_by !== null) return;
  const { answer_by, default_action } = await waits.promptSet(ctx.port, set);
  // The yes before it covers other prompts until the same day, or the same prompts until another.
  const { changes_from } = payload;
  const oneThing =
    running !== null &&
    changes_from !== null &&
    sameReading(set, running) &&
    (changes_from.ends_on === payload.ends_on ||
      (changes_from.added.length === 0 && changes_from.retired.length === 0));
  // What a person took back once is not taken a second time without one (chapter 21 section 26).
  const defaults = oneThing && !(await wasUndone(ctx, set.id));
  await ctx.trx
    .updateTable('prompt_sets')
    .set({
      answer_by,
      default_action: defaults ? default_action : 'wait',
      ...(set.state === 'waiting_release' ? { release_requested_at: ctx.now } : {}),
      return_note: null,
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', set.id)
    .execute();
}

/** `sample.set_release`, approved: the version is asked from the next round on. */
export async function releaseSet(ctx: WriteContext, item: ApprovedItem<PromptSetPayload>): Promise<Released> {
  const { payload } = item;
  await lockSets(ctx.trx, payload.product_id);
  const set = await findSet(ctx, payload.prompt_set_id);
  if (set.state !== 'waiting_release') {
    throw refuse.state(set.state.replaceAll('_', ' '), 'It waits for no release.', 'sample.set_get');
  }
  const product = await productToChange(ctx, set.product_id);
  // The yes is for these words, these engines and accounts, these runs, this pacing and this end, and for no other.
  const now = await payloadFor(ctx, set, null, await samplingAccounts(ctx));
  const words = ({ prompts, engines, runs_per_round, pacing, ends_on }: PromptSetPayload) =>
    canonicalJson({
      prompts,
      engines: engines.map(({ engine, interface: by, accounts }) => ({
        engine,
        by,
        accounts: accounts.map(({ id }) => id).sort(),
      })),
      runs_per_round,
      pacing,
      ends_on,
    });
  if (words(now) !== words(payload)) {
    throw refuse.state(
      'changed',
      'The version or the accounts that ask it are others by now. Ask for its release again.',
      'sample.set_release',
    );
  }
  const desk = deskOf(ctx);
  const released = await follow(desk, 'prompt_sets', set.id, {
    from: ['waiting_release'],
    to: 'released',
    set: { approval_id: item.approval_id },
  });
  if (released === null) throw refuse.state('changed', 'Look at it again.', 'sample.set_get');
  const tasks = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'answers.prompt_set_release')
    .where('record_kind', '=', 'prompt_set')
    .where('record_id', '=', set.id)
    .where('state', 'in', ['needs_person', 'sending'])
    .execute();
  for (const { id } of tasks) {
    await follow(desk, 'tasks', id, { from: ['needs_person', 'sending'], to: 'done', event: 'task.done' });
  }
  ctx.record({
    kind: 'prompt_set',
    id: set.id,
    name: `Version ${set.version} of ${product.name}`,
    product_id: product.id,
  });
  await ctx.enqueue(runwayJob(ctx.orgId));
  return {
    set: await showSet(ctx, await findSet(ctx, set.id)),
    first_round_at: nextOpening(product.sample_day, ctx.now).toISOString(),
  };
}
