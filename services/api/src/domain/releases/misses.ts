/**
 * The trip `sent_back` for what never comes to the release step: chapter 21 section 8.2, chapter 28 section 2.4. The
 * step refuses an item whose check failed or could not run, and what is refused leaves no trace. So the item counts
 * where its draft goes to a person: after the writer's two rounds, or after a check was tried for an hour.
 */
import type { ReleaseItem } from '@superseo/api-contract/ports';
import { standingKindFor } from '../outreach/standing.ts';
import type { Act } from '../release/desk.ts';
import { readPlace } from '../release/place.ts';
import { countMiss } from '../release/trips.ts';
import { recordOf, type Shape, standingKindOf } from './kinds.ts';

const mostRounds = 2;
const day = 86_400_000;

const readDraft = (act: Act, draftId: string) =>
  act.trx
    .selectFrom('drafts')
    .innerJoinLateral(
      (eb) =>
        eb
          .selectFrom('draft_versions as v')
          .select(['v.id as version_id', 'v.check_state', 'v.author_kind'])
          .whereRef('v.org_id', '=', 'drafts.org_id')
          .whereRef('v.draft_id', '=', 'drafts.id')
          .orderBy('v.version', 'desc')
          .limit(1)
          .as('newest'),
      (join) => join.onTrue(),
    )
    .selectAll('drafts')
    .select(['newest.version_id', 'newest.check_state', 'newest.author_kind'])
    .where('drafts.org_id', '=', act.orgId)
    .where('drafts.id', '=', draftId)
    .executeTakeFirst();
type Draft = NonNullable<Awaited<ReturnType<typeof readDraft>>>;

const base = (draft: Draft) => ({
  payload: {},
  product_id: draft.product_id,
  campaign_id: draft.campaign_id,
  task_id: draft.task_id,
  draft_version_id: draft.version_id,
  text_kind: draft.text_kind,
  venue_id: draft.venue_id,
});

/** The text of a sequence. Until when it runs is known once it is released: before, its waits say how soon it can end. */
async function sequenceItem(act: Act, draft: Draft): Promise<ReleaseItem | null> {
  const row = await act.trx
    .selectFrom('sequences')
    .select(['id', 'lead_kind', 'campaign_id', 'mailbox_id', 'not_after'])
    .select((eb) =>
      eb
        .selectFrom('sequence_steps as s')
        .whereRef('s.org_id', '=', 'sequences.org_id')
        .whereRef('s.sequence_id', '=', 'sequences.id')
        .select(({ fn }) => fn.sum<string | null>('s.wait_days').as('days'))
        .as('days'),
    )
    .where('org_id', '=', act.orgId)
    .where('text_draft_id', '=', draft.id)
    .executeTakeFirst();
  if (row === undefined) return null;
  const ends = row.not_after ?? new Date(act.now.getTime() + Number(row.days ?? 0) * day);
  return {
    ...base(draft),
    payload: { not_after: ends.toISOString() },
    campaign_id: row.campaign_id,
    record: { kind: 'sequence', id: row.id },
    standing_kind: standingKindFor(row.lead_kind),
    mailbox_id: row.mailbox_id,
    route: 'api',
  };
}

async function noteItem(act: Act, draft: Draft, personId: string): Promise<ReleaseItem | null> {
  const person = await act.trx
    .selectFrom('lead_people as p')
    .innerJoin('leads as l', (join) =>
      join.onRef('l.org_id', '=', 'p.org_id').onRef('l.id', '=', 'p.lead_id'),
    )
    .select('l.kind')
    .where('p.org_id', '=', act.orgId)
    .where('p.id', '=', personId)
    .executeTakeFirst();
  if (person === undefined) return null;
  return {
    ...base(draft),
    record: { kind: 'lead_person', id: personId },
    standing_kind: standingKindFor(person.kind),
    mailbox_id: draft.mailbox_id,
    route: 'api',
  };
}

async function textItem(act: Act, draft: Draft): Promise<ReleaseItem | null> {
  const place = await readPlace(act.trx, act.orgId, draft.venue_id);
  if (place === null) return null;
  const task =
    draft.task_id === null
      ? null
      : ((await act.trx
          .selectFrom('tasks')
          .select(['kind', 'record_kind', 'record_id', 'account_id'])
          .where('org_id', '=', act.orgId)
          .where('id', '=', draft.task_id)
          .executeTakeFirst()) ?? null);
  const route = draft.route ?? (draft.answers_url === null ? place.post_route : place.reply_route);
  if (route !== 'api' && route !== 'browser') return null;
  const shape: Shape = { draft, task, place, route };
  return {
    ...base(draft),
    record: recordOf(task),
    standing_kind: standingKindOf(shape),
    account_id: draft.account_id ?? task?.account_id ?? null,
    route,
  };
}

/** The item that a release of the draft would be, with what its place in the scope is read from. */
async function itemOf(act: Act, draft: Draft): Promise<ReleaseItem | null> {
  if (draft.kind === 'brief') return null;
  if (draft.mail_thread_id !== null) {
    return {
      ...base(draft),
      record: { kind: 'mail_thread', id: draft.mail_thread_id },
      standing_kind: 'email_answer',
      text_kind: 'email_answer',
      mailbox_id: draft.mailbox_id,
      route: 'api',
    };
  }
  if (draft.lead_person_id !== null) return noteItem(act, draft, draft.lead_person_id);
  return draft.mailbox_id !== null ? sequenceItem(act, draft) : textItem(act, draft);
}

/** One draft is one item, however often it is checked again after a person has it. */
async function countOnce(act: Act, draft: Draft): Promise<void> {
  // What a person or their own agent wrote is no item of the writer's.
  if (draft.author_kind !== 'platform_agent' || draft.missed_at !== null) return;
  const item = await itemOf(act, draft);
  if (item === null || (await countMiss(act, item)).length === 0) return;
  await act.trx
    .updateTable('drafts')
    .set({ missed_at: act.now })
    .where('org_id', '=', act.orgId)
    .where('id', '=', draft.id)
    .execute();
}

/** Called in the transaction in which a draft became `flagged`. A text that failed once is written again first. */
export async function countGivenUp(act: Act, draftId: string): Promise<void> {
  const draft = await readDraft(act, draftId);
  if (draft === undefined || draft.check_state !== 'flagged' || draft.review_rounds < mostRounds) return;
  await countOnce(act, draft);
}

/** A check of this version was tried for an hour and could not run, and a person has it now. */
export async function countNeverChecked(act: Act, versionId: string): Promise<void> {
  const version = await act.trx
    .selectFrom('draft_versions')
    .select('draft_id')
    .where('org_id', '=', act.orgId)
    .where('id', '=', versionId)
    .executeTakeFirst();
  const draft = version === undefined ? undefined : await readDraft(act, version.draft_id);
  if (draft === undefined || draft.version_id !== versionId || draft.state !== 'flagged') return;
  await countOnce(act, draft);
}
