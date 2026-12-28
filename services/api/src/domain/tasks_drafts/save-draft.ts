/** Saves a version of a text or a brief, and has it checked. Chapter 21 section 6, chapter 23 section 2. */
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/draft';
import { type JsonObject, json } from '@superseo/db';
import type { ReadContext, WriteContext } from '../../context.ts';
import { readPlace } from '../release/place.ts';
import { checkLeftAlone } from '../sources/pull-requests.ts';
import { assertAccount, assertCampaign, isPromotional } from './create.ts';
import { type DraftView, findDraft, type VersionRow } from './drafts.ts';
import { assertWorkedOn, type Target, targetOf } from './save-target.ts';
import { findTask, type TaskView } from './tasks.ts';
import { authorOf } from './version-author.ts';
import { factsOf, leftOutOf, linkOf } from './version-claims.ts';

export type SaveInput = InputOf<(typeof contracts)['operations']['draft.save']>;

interface Content {
  readonly kind: 'text' | 'brief';
  readonly body: string | null;
  readonly fields: JsonObject | null;
  readonly change_set: SaveInput['change_set'] & {};
  readonly brief: JsonObject | null;
}

const isEmpty = (value: object | null): boolean => value === null || Object.keys(value).length === 0;

/** What was given, over what the version before it held. A brief and a text are never in one version. */
function contentOf(input: SaveInput, draft: DraftView | null, before: VersionRow | null) {
  const givesProse = [input.body, input.fields, input.change_set].some((value) =>
    typeof value === 'string' ? value.trim() !== '' : value != null && !isEmpty(value),
  );
  if (input.brief !== undefined && givesProse)
    throw refuse.invalid('brief', 'A brief holds no prose. Save the text as a draft of its own.');
  const kind =
    input.kind ?? (input.brief === undefined ? ((draft?.kind as Content['kind']) ?? 'text') : 'brief');
  if (draft !== null && kind !== draft.kind)
    throw refuse.invalid('kind', `This draft is a ${draft.kind}. Save the ${kind} as a draft of its own.`);
  if (kind === 'brief') {
    if (givesProse) throw refuse.invalid('body', 'A brief holds no prose.');
    const brief = (input.brief ?? before?.brief ?? null) as JsonObject | null;
    if (isEmpty(brief)) throw refuse.invalid('brief', 'Give the brief: structure, timing, what not to do.');
    return { kind, body: null, fields: null, change_set: null, brief };
  }
  if (input.brief !== undefined) throw refuse.invalid('brief', 'A text has no brief in it.');
  const body = input.body === undefined ? (before?.body ?? null) : input.body;
  const fields = (input.fields === undefined ? (before?.fields ?? null) : input.fields) as JsonObject | null;
  const changes = input.change_set === undefined ? (before?.change_set ?? null) : input.change_set;
  const content = {
    kind,
    body: body?.trim() === '' ? null : body,
    fields: isEmpty(fields) ? null : fields,
    change_set: isEmpty(changes as object | null) ? null : (changes as Content['change_set']),
    brief: null,
  };
  if (content.body === null && content.fields === null && content.change_set === null)
    throw refuse.invalid('body', 'Give the text, a value for each field of the place, or the changed files.');
  return content;
}

async function newestOf(ctx: ReadContext, draft: DraftView): Promise<VersionRow | null> {
  if (draft.version_id === null) return null;
  return ctx.trx
    .selectFrom('draft_versions')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', draft.version_id)
    .executeTakeFirstOrThrow();
}

async function assertAssets(ctx: ReadContext, ids: readonly string[], productId: string): Promise<void> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return;
  const found = await ctx.trx
    .selectFrom('assets')
    .select(['id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('id', 'in', wanted)
    .execute();
  if (found.length < wanted.length) throw refuse.notFound('asset');
  if (found.some(({ state }) => state === 'missing'))
    throw refuse.state('missing', 'An asset has no file yet.', 'asset.list');
}

async function assertPageSets(ctx: ReadContext, { change_set }: SaveInput, productId: string): Promise<void> {
  const wanted = [...new Set((change_set ?? []).flatMap(({ page_set_id }) => page_set_id ?? []))];
  if (wanted.length === 0) return;
  const found = await ctx.trx
    .selectFrom('page_sets')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('id', 'in', wanted)
    .execute();
  if (found.length < wanted.length) throw refuse.notFound('page set');
}

/** An open draft of the same kind is written on. A task has one text at a time. */
async function draftOf(ctx: ReadContext, input: SaveInput, task: TaskView | null): Promise<DraftView | null> {
  if (input.draft_id != null) return findDraft(ctx, input.draft_id, true);
  const kind = input.kind ?? (input.brief === undefined ? 'text' : 'brief');
  if (task === null || task.draft_id === null || task.draft_kind !== kind || task.draft_state === 'sent')
    return null;
  return findDraft(ctx, task.draft_id, true);
}

/** What the draft is of, which a new version does not change. */
const settled = [
  'product_id',
  'task_id',
  'venue_id',
  'mail_thread_id',
  'lead_person_id',
  'mailbox_id',
] as const;
/** What stands on the draft and may change with a version. */
const movable = [
  'title',
  'link_id',
  'route',
  'text_kind',
  'answers_url',
  'account_id',
  'campaign_id',
] as const;

/** What the call changes on the draft itself. Nothing that an open request describes. */
async function changesOf(ctx: ReadContext, input: SaveInput, draft: DraftView) {
  for (const name of settled) {
    const given = input[name];
    if (given != null && given !== draft[name])
      throw refuse.invalid(name, 'The draft is for another one. Leave it out, or save a new draft.');
  }
  if (input.lead_id !== undefined) await assertLead(ctx, input.lead_id, draft);
  const changed = Object.fromEntries(
    movable.flatMap((name) => {
      const given = input[name];
      return given === undefined || given === draft[name] ? [] : [[name, given] as const];
    }),
  );
  const [first] = Object.keys(changed);
  // The request holds the exact text, and its title, place and account stand on the draft for all versions.
  if (first !== undefined && (draft.state === 'waiting_approval' || draft.state === 'approved'))
    throw refuse.state(
      draft.state.replaceAll('_', ' '),
      `Its ${first.replace(/_id$/, '').replaceAll('_', ' ')} is part of what was asked for. Withdraw the request to change it.`,
      'approval.cancel',
    );
  if (input.account_id != null && 'account_id' in changed) {
    if (draft.mailbox_id !== null) throw refuse.invalid('account_id', 'A mail goes out from a mailbox.');
    const place = await readPlace(ctx.trx, ctx.orgId, draft.venue_id);
    const task = draft.task_id === null ? null : await findTask(ctx, draft.task_id);
    await assertAccount(ctx, input.account_id, place, {
      answers: draft.answers_url !== null,
      promotes: task !== null && isPromotional(task.kind),
    });
  }
  if (input.campaign_id != null && 'campaign_id' in changed)
    await assertCampaign(ctx, input.campaign_id, draft.product_id);
  return changed;
}

async function assertLead(ctx: ReadContext, leadId: string, draft: DraftView): Promise<void> {
  const person = await ctx.trx
    .selectFrom('lead_people')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .where('id', '=', draft.lead_person_id)
    .executeTakeFirst();
  if (person === undefined) throw refuse.invalid('lead_id', 'The draft is for another lead.');
}

async function makeDraft(
  ctx: WriteContext,
  target: Target,
  of: { kind: string; title: string; language: string | null; fields: JsonObject | null },
  task: TaskView | null,
): Promise<string> {
  const { id } = await ctx.trx
    .insertInto('drafts')
    .values({
      org_id: ctx.orgId,
      ...target,
      kind: of.kind,
      title: of.title,
      language: of.language,
      fields: of.fields === null ? null : json(of.fields),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  // The checks and the release step find the review of a reply by its draft (11 section 7).
  if (task?.record_kind === 'store_review' && task.record_id !== null)
    await ctx.trx
      .updateTable('store_reviews')
      .set({ draft_id: id })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', task.record_id)
      .execute();
  return id;
}

/** How the draft goes on with its new version. The version that a request holds stays bound to it. */
async function moveDraft(ctx: WriteContext, draft: DraftView): Promise<void> {
  if (draft.state === 'drafting' || draft.state === 'approved') {
    await ctx.emit({
      name: 'draft.version_saved',
      record: { kind: 'draft', id: draft.id },
      product_id: draft.product_id,
      state_before: draft.state,
      state_after: draft.state,
    });
    return;
  }
  const wrote = ctx.caller.kind === 'platform_agent' && draft.author_kind === 'platform_agent';
  await ctx.transition({
    table: 'drafts',
    id: draft.id,
    to: draft.state === 'waiting_approval' ? 'waiting_approval' : 'drafting',
    // After two rounds between the Reviewer and the Drafter a person decides (21 section 6).
    ...(wrote && draft.state === 'flagged'
      ? { set: { review_rounds: Math.min(2, draft.review_rounds + 1) } }
      : {}),
  });
}

/** Answers the id of the draft. */
export async function saveDraft(ctx: WriteContext, input: SaveInput): Promise<string> {
  const named = input.task_id == null ? null : await findTask(ctx, input.task_id, true);
  const draft = await draftOf(ctx, input, named);
  if (draft?.state === 'sent') throw refuse.state('sent', 'It went out. Save a new draft.', 'draft.get');
  if (draft?.state === 'discarded') throw refuse.state('discarded', 'It was dropped. Save a new draft.');
  const task = named ?? (draft?.task_id == null ? null : await findTask(ctx, draft.task_id, true));
  if (task !== null) assertWorkedOn(task, draft === null);
  const before = draft === null ? null : await newestOf(ctx, draft);
  const content = contentOf(input, draft, before);

  const target = draft === null ? await targetOf(ctx, input, task) : null;
  const changed = draft === null ? {} : await changesOf(ctx, input, draft);
  const product_id = target?.product_id ?? draft?.product_id ?? '';
  const link_id = input.link_id;
  if (link_id != null) await linkOf(ctx, link_id, product_id);
  if (input.asset_ids !== undefined) await assertAssets(ctx, input.asset_ids, product_id);
  if (input.brief?.knowledge_item_id != null) {
    const known = await ctx.trx
      .selectFrom('knowledge_items')
      .select('id')
      .where('id', '=', input.brief.knowledge_item_id)
      .executeTakeFirst();
    if (known === undefined) throw refuse.notFound('knowledge item');
  }
  await assertPageSets(ctx, input, product_id);
  await checkLeftAlone(ctx, product_id, input.change_set ?? []);
  const personId = target?.lead_person_id ?? draft?.lead_person_id ?? null;
  const facts_used =
    input.facts_used === undefined
      ? ((before?.facts_used ?? []) as JsonObject[])
      : await factsOf(ctx, input.facts_used, { product_id, person_id: personId });
  const claims_left_out =
    input.claims_left_out === undefined
      ? ((before?.claims_left_out ?? []) as JsonObject[])
      : await leftOutOf(ctx, input.claims_left_out, product_id);
  const author = await authorOf(ctx, input.run_id, product_id);
  const language =
    input.language === undefined ? (draft?.language ?? task?.language ?? null) : input.language;
  const title = input.title ?? draft?.title ?? '';

  const id =
    target === null
      ? (draft?.id ?? '')
      : await makeDraft(ctx, target, { kind: content.kind, title, language, fields: content.fields }, task);
  const version = await ctx.trx
    .insertInto('draft_versions')
    .values({
      org_id: ctx.orgId,
      draft_id: id,
      version: (draft?.version ?? 0) + 1,
      ...author,
      body: content.body,
      fields: content.fields === null ? null : json(content.fields),
      change_set: content.change_set === null ? null : json(content.change_set as unknown as JsonObject[]),
      brief: content.brief === null ? null : json(content.brief),
      language,
      asset_ids: input.asset_ids ?? before?.asset_ids ?? [],
      note: input.note === '' ? null : (input.note ?? null),
      facts_used: json(facts_used),
      open_slots: json((input.open_slots ?? before?.open_slots ?? []) as JsonObject[]),
      claims_left_out: json(claims_left_out),
      has_disclosure: input.has_disclosure ?? null,
    })
    .returning(['id', 'version'])
    .executeTakeFirstOrThrow();
  ctx.record({ kind: 'draft', id, name: title === '' ? 'A draft' : title, product_id });
  if (draft === null) {
    await ctx.created({ table: 'drafts', id, state: 'drafting', product_id });
  } else {
    const isBound = draft.state === 'waiting_approval' || draft.state === 'approved';
    const patch = {
      ...changed,
      ...(isBound
        ? {}
        : {
            language,
            fields: content.fields === null ? null : json(content.fields),
          }),
    };
    if (Object.keys(patch).length > 0) {
      await ctx.trx
        .updateTable('drafts')
        .set(patch)
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', id)
        .execute();
    }
    await moveDraft(ctx, draft);
  }

  const results = await ctx.guardrails.check(ctx.port, { draft_version_id: version.id });
  if (results.some(({ flags }) => flags.some(({ flag }) => flag === 'brief_only_prose')))
    throw refuse.guardrail(
      'text_tier',
      'This place is Brief only: the platform holds no prose for it. Save a brief, and write the text yourself.',
      { operation: 'draft.check' },
    );
  ctx.audit({ details: { version: version.version, version_id: version.id } });
  return id;
}
