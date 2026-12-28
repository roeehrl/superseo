/**
 * The text of a sequence as one draft: chapter 14 section 6.7, chapter 23 section 12.1. A release under a standing
 * approval asks that all eight checks passed and that a second reader agreed, and both read one version of a draft.
 * Its body is the first email as the first person gets it. Its fields are the later emails and the sentences that
 * were written for the others. It is kept for every sequence of a kind that such an approval can cover, whether
 * there is one or not: a sequence that was written before it was given is released under it all the same.
 */
import { isDeepStrictEqual } from 'node:util';
import { refuse } from '@superseo/api-contract/ops';
import { type JsonObject, type JsonValue, json } from '@superseo/db';
import type { ReadContext, WriteContext } from '../../context.ts';
import { type HeldCheck, readChecks, whyStopped } from '../release/checks.ts';
import { actOf, deskOf, follow } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import { openStates, unsentStates } from './people.ts';
import { coveringNow, standingKindFor } from './standing.ts';

const strictest = ['person_agent', 'platform_agent', 'person'] as const;

/** The place of the rulebook for mail to a kind of lead, or else the one for mail as such. */
export async function mailPlace(ctx: Pick<ReadContext, 'trx'>, leadKind: string): Promise<string | null> {
  const rows = await ctx.trx
    .selectFrom('venues')
    .select(['id', 'community'])
    .where('network', '=', 'email')
    .where((eb) => eb.or([eb('community', '=', leadKind), eb('community', 'is', null)]))
    .orderBy('id')
    .execute();
  return (rows.find(({ community }) => community !== null) ?? rows[0])?.id ?? null;
}

/** What it takes to keep a text: a handler has it, and so has a step of the platform's own. */
export type Keeping = Pick<WriteContext, 'trx' | 'orgId' | 'ids' | 'emit' | 'guardrails' | 'port'>;
type Reading = Pick<ReadContext, 'trx' | 'orgId'>;

const readRow = (ctx: Reading, sequenceId: string) =>
  ctx.trx
    .selectFrom('sequences')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', sequenceId)
    .executeTakeFirstOrThrow();
type Row = Awaited<ReturnType<typeof readRow>>;

/** What stands to be sent, as one text. Null: there is nobody to read it, or nothing to read. */
async function textOf(ctx: Reading, sequenceId: string) {
  const rows = await ctx.trx
    .selectFrom('sequence_messages as m')
    .innerJoin('sequence_enrollments as e', (join) =>
      join.onRef('e.org_id', '=', 'm.org_id').onRef('e.id', '=', 'm.enrollment_id'),
    )
    .innerJoin('sequence_steps as s', (join) =>
      join.onRef('s.org_id', '=', 'm.org_id').onRef('s.id', '=', 'm.step_id'),
    )
    .select([
      'm.enrollment_id',
      'm.position',
      'm.subject',
      'm.body',
      'm.variable_line',
      'm.line_author_kind',
      'm.line_author_provider',
      's.author_kind',
      's.author_provider',
    ])
    .where('m.org_id', '=', ctx.orgId)
    .where('m.sequence_id', '=', sequenceId)
    .where('m.state', 'in', unsentStates)
    .where('e.state', 'in', openStates)
    .orderBy('e.created_at')
    .orderBy('e.id')
    .orderBy('m.position')
    .execute();
  const [first] = rows;
  if (first === undefined) return null;
  const later = rows.filter((row) => row.enrollment_id === first.enrollment_id && row !== first);
  const lines = rows.flatMap(({ enrollment_id, variable_line }) =>
    variable_line === null || enrollment_id === first.enrollment_id ? [] : [variable_line],
  );
  const authors = new Set(
    rows.flatMap((row) => [row.author_kind, ...(row.variable_line === null ? [] : [row.line_author_kind])]),
  );
  return {
    title: first.subject ?? '',
    body: first.body,
    fields: {
      ...Object.fromEntries(later.map(({ position, body }) => [`email_${position}`, body])),
      ...(lines.length === 0 ? {} : { personal_lines: lines }),
    } as JsonObject,
    author_kind: strictest.find((kind) => authors.has(kind)) ?? 'platform_agent',
    author_provider:
      rows.flatMap((row) => row.author_provider ?? row.line_author_provider ?? []).at(0) ?? null,
  };
}
type Text = NonNullable<Awaited<ReturnType<typeof textOf>>>;

async function newestVersion(ctx: Reading, draftId: string | null) {
  if (draftId === null) return undefined;
  return ctx.trx
    .selectFrom('drafts as d')
    .innerJoin('draft_versions as v', (join) =>
      join.onRef('v.org_id', '=', 'd.org_id').onRef('v.draft_id', '=', 'd.id'),
    )
    .select([
      'd.id as draft_id',
      'd.state',
      'd.title',
      'd.mailbox_id',
      'd.campaign_id',
      'd.review_rounds',
      'v.id',
      'v.version',
      'v.body',
      'v.fields',
      'v.author_kind',
    ])
    .where('d.org_id', '=', ctx.orgId)
    .where('d.id', '=', draftId)
    .orderBy('v.version', 'desc')
    .limit(1)
    .executeTakeFirst();
}
type Version = NonNullable<Awaited<ReturnType<typeof newestVersion>>>;

const holds = (version: Version, row: Row, text: Text): boolean =>
  version.title === text.title &&
  version.body === text.body &&
  version.author_kind === text.author_kind &&
  version.mailbox_id === row.mailbox_id &&
  version.campaign_id === row.campaign_id &&
  isDeepStrictEqual(version.fields ?? {}, text.fields);

const isOver = (version: Version): boolean => version.state === 'sent' || version.state === 'discarded';

/** A request for the sequence as it was is withdrawn, also one that only the second reader knows of. */
async function withdraw(ctx: WriteContext, sequenceId: string, draftId: string | null): Promise<void> {
  const desk = deskOf(ctx);
  await cancelAbout(
    desk,
    { record: { kind: 'sequence', id: sequenceId } },
    { reason: 'The sequence was changed', keepsRecords: true },
  );
  if (draftId === null) return;
  await follow(desk, 'drafts', draftId, { from: ['waiting_approval', 'approved'], to: 'ready' });
}

/** After a change to a draft of a sequence: saves its text as a new version, and has it checked. */
export async function keepText(ctx: WriteContext, sequenceId: string): Promise<void> {
  const row = await readRow(ctx, sequenceId);
  await withdraw(ctx, sequenceId, row.text_draft_id);
  await saveText(ctx, row);
}

/**
 * After people went out of sequences: less needs no new yes, so a request that is open goes on without them, and
 * only a draft that nobody asked for yet has its text kept anew.
 */
export async function keepTextsOfFewer(ctx: Keeping, sequenceIds: readonly string[]): Promise<void> {
  if (sequenceIds.length === 0) return;
  const drafts = await ctx.trx
    .selectFrom('sequences as s')
    .select('s.id')
    .where('s.org_id', '=', ctx.orgId)
    .where('s.id', 'in', [...sequenceIds])
    .where('s.state', '=', 'draft')
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('approvals as a')
            .select('a.id')
            .whereRef('a.org_id', '=', 's.org_id')
            .whereRef('a.record_id', '=', 's.id')
            .where('a.record_kind', '=', 'sequence')
            .where('a.state', 'in', ['pending', 'approved']),
        ),
      ),
    )
    .orderBy('s.id')
    .execute();
  for (const { id } of drafts) await saveText(ctx, await readRow(ctx, id));
}

async function saveText(ctx: Keeping, row: Row): Promise<void> {
  const sequenceId = row.id;
  const text = await textOf(ctx, sequenceId);
  if (text === null || row.mailbox_id === null || standingKindFor(row.lead_kind) === null) return;
  const venue_id = await mailPlace(ctx, row.lead_kind);
  if (venue_id === null) return;
  const held = await newestVersion(ctx, row.text_draft_id);
  if (held !== undefined && !isOver(held) && holds(held, row, text)) return;

  const about = {
    title: text.title,
    mailbox_id: row.mailbox_id,
    campaign_id: row.campaign_id,
    language: row.language,
    fields: json(text.fields),
  };
  let draftId = held === undefined || isOver(held) ? null : held.draft_id;
  if (draftId === null) {
    draftId = ctx.ids.next();
    await ctx.trx
      .insertInto('drafts')
      .values({
        id: draftId,
        org_id: ctx.orgId,
        product_id: row.product_id,
        venue_id,
        route: 'api',
        text_kind: 'first_email',
        ...about,
      })
      .execute();
    await ctx.trx
      .updateTable('sequences')
      .set({ text_draft_id: draftId })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', sequenceId)
      .execute();
  } else {
    await follow(actOf(ctx.port), 'drafts', draftId, {
      from: ['flagged', 'ready', 'sent_back', 'stale'],
      to: 'drafting',
      // An agent that writes over a text that failed has used one of its two rounds (21 section 6).
      ...(held?.state === 'flagged' && ctx.port.caller.kind === 'platform_agent'
        ? { set: { review_rounds: Math.min(2, held.review_rounds + 1) } }
        : {}),
    });
    await ctx.trx
      .updateTable('drafts')
      .set(about)
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', draftId)
      .execute();
  }
  const { id } = await ctx.trx
    .insertInto('draft_versions')
    .values({
      org_id: ctx.orgId,
      draft_id: draftId,
      version: held === undefined || isOver(held) ? 1 : held.version + 1,
      author_kind: text.author_kind,
      ...(text.author_kind === 'platform_agent'
        ? {
            author_agent_type: 'outreach',
            author_provider: text.author_provider,
            run_id: row.created_run_id,
          }
        : { author_id: row.created_by, author_via_login_id: row.created_via_login_id }),
      body: text.body,
      fields: Object.keys(text.fields).length === 0 ? null : json(text.fields),
      language: row.language,
      facts_used: json(row.facts_used as JsonValue),
      claims_left_out: json(row.claims_left_out as JsonValue),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await ctx.emit({
    name: 'draft.version_saved',
    record: { kind: 'draft', id: draftId },
    product_id: row.product_id,
    state_after: 'drafting',
  });
  await ctx.guardrails.check(ctx.port, { draft_version_id: id });
}

/** The checks that a model finishes. The rest of them code has made on every single message. */
const byModel: ReadonlySet<string> = new Set(['fact_sheet', 'near_duplicate', 'reviewer']);
const isUndecided = ({ stands }: HeldCheck): boolean => stands === 'pending' || stands === 'stale';

/**
 * The version that a release of this sequence is bound to. Null: no version holds the text as it stands, or one
 * could not be checked, so a person is asked. A check of its text that failed refuses the release, and one that
 * is still under way asks for a moment.
 */
export async function textToRelease(ctx: ReadContext, sequenceId: string): Promise<string | null> {
  const row = await readRow(ctx, sequenceId);
  const text = await textOf(ctx, sequenceId);
  const held = await newestVersion(ctx, row.text_draft_id);
  if (text === null || held === undefined || isOver(held) || !holds(held, row, text)) return null;
  const checks = await readChecks(ctx.trx, ctx.orgId, held.id);
  const failed = checks.find(({ check, stands }) => stands === 'fail' && byModel.has(check));
  if (failed !== undefined) {
    throw refuse.guardrail(failed.check, whyStopped(failed), { operation: 'draft.get' });
  }
  // A person who sent it back wants another text, not another try under the standing approval.
  if (held.state === 'sent_back') return null;
  if (checks.some(({ stands }) => stands === 'fail' || stands === 'not_run')) return null;
  const waits = checks.find(isUndecided);
  if (waits !== undefined) {
    // With nothing that could release it alone, a person reads it whatever the checks of a model will say.
    if ((await coveringNow(ctx, row)) === null) return null;
    throw refuse.guardrail(waits.check, whyStopped(waits), { operation: 'outreach.sequence_preview' });
  }
  return held.id;
}

/** The sequence is gone or over, and nothing will read its text again. */
export async function dropText(ctx: WriteContext, draftId: string | null): Promise<void> {
  if (draftId === null) return;
  await follow(deskOf(ctx), 'drafts', draftId, {
    from: ['drafting', 'flagged', 'ready', 'waiting_approval', 'sent_back', 'approved', 'stale'],
    to: 'discarded',
  });
}
