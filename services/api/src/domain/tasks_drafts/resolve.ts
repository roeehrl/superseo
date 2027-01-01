/** What a new task takes from its plan item, its conversation, its place and the record it is about. */
import { type TextTier, textTier } from '@superseo/api-contract/manifest/guardrails';
import { type TaskKind, type TaskRoute, taskKind } from '@superseo/api-contract/manifest/task-kinds';
import type { RecordRef } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { unblocking } from '../machines/raise-task.ts';
import { type Place, postsAs, tierOn } from '../release/place.ts';

/**
 * The kind of a task that has none of its own. A run that could not finish and a draft take that of the task
 * they worked for. For the rest it is a look by the person: at a mail thread, or at a place.
 */
export async function kindAbout(trx: Trx, orgId: string, record: RecordRef | undefined): Promise<TaskKind> {
  if (record === undefined) return unblocking({});
  if (record.kind === 'mail_thread') return 'outreach.unsorted';
  const task = trx.selectFrom('tasks').select('tasks.kind').where('tasks.org_id', '=', orgId);
  const found =
    record.kind === 'task'
      ? await task.where('tasks.id', '=', record.id).executeTakeFirst()
      : record.kind === 'draft'
        ? await task
            .innerJoin('drafts', (join) =>
              join.onRef('drafts.task_id', '=', 'tasks.id').onRef('drafts.org_id', '=', 'tasks.org_id'),
            )
            .where('drafts.id', '=', record.id)
            .executeTakeFirst()
        : record.kind === 'run'
          ? await task.where('tasks.run_id', '=', record.id).orderBy('tasks.created_at').executeTakeFirst()
          : undefined;
  const mailbox_id = record.kind === 'draft' ? await mailboxOf(trx, orgId, record.id) : null;
  return unblocking({ mailbox_id, ...(found === undefined ? {} : { task_kind: found.kind }) });
}

async function mailboxOf(trx: Trx, orgId: string, draftId: string): Promise<string | null> {
  const draft = await trx
    .selectFrom('drafts')
    .select('mailbox_id')
    .where('org_id', '=', orgId)
    .where('id', '=', draftId)
    .executeTakeFirst();
  return draft?.mailbox_id ?? null;
}

export const engineOf = (kind: TaskKind): string => kind.slice(0, kind.indexOf('.'));

const isRoute = (route: string | null | undefined): route is TaskRoute =>
  route === 'api' || route === 'browser' || route === 'by_hand' || route === 'pull_request';

/**
 * How it goes out. The caller's word first, then the plan's and the conversation's, then the place with what
 * the organization set there, and last the one route that its kind has. Chapter 13 section 5.4.
 */
export function routeOf(of: {
  readonly kind: TaskKind;
  readonly given: string | undefined;
  readonly planned: string | null;
  readonly found: string | null;
  readonly place: Place | null;
  readonly answers: boolean;
  readonly account_id: string | null;
}): TaskRoute | null {
  const { routes } = taskKind(of.kind);
  const fits = (route: string | null | undefined): route is TaskRoute =>
    isRoute(route) && (routes.length === 0 || routes.includes(route));
  const { place } = of;
  // "Let the platform post here as me" is on for this account. Chapter 28 section 3.
  const asThem = postsAs(place, of.account_id, of.answers ? 'reply' : 'post');
  const there = place === null ? null : of.answers ? place.reply_route : place.post_route;
  if (of.kind === 'oss.list_submission' || of.kind === 'answers.agent_directory_submission') {
    if (
      place?.verify_state !== 'verified' ||
      of.answers ||
      !of.account_id ||
      of.given === 'by_hand' ||
      of.planned === 'by_hand' ||
      tierOn(place, of.account_id, 'elsewhere') !== 'draft_ok'
    )
      return 'by_hand';
    if (of.kind === 'answers.agent_directory_submission') {
      return place.network === 'claude_connectors_directory' && there === 'browser' ? 'browser' : 'by_hand';
    }
    const list = place.community?.toLowerCase() ?? '';
    return place.network === 'github' &&
      there === 'pull_request' &&
      ['jaywcjlove/awesome-mac', 'ichait/awesome-macos', 'serhii-londar/open-source-mac-os-apps'].includes(
        list,
      )
      ? 'pull_request'
      : 'by_hand';
  }
  const candidates = [
    of.given,
    of.planned,
    of.found,
    asThem && there === 'by_hand' ? 'browser' : there,
    routes.length === 1 ? routes[0] : null,
  ];
  return candidates.find(fits) ?? null;
}

/** The strictest of what the caller, the plan and the place say. Null: the task has no text. */
export function tierFor(of: {
  readonly kind: TaskKind;
  readonly given: string | undefined;
  readonly planned: string | null;
  readonly place: Place | null;
  readonly answers: boolean;
  readonly account_id: string | null;
  /** A post on the account's own feed, or a reply under one. Chapter 13 section 5.3. */
  readonly in_own_channel: boolean;
}): TextTier | null {
  const { text_tiers, tier_from } = taskKind(of.kind);
  const { place } = of;
  const switched = postsAs(place, of.account_id, of.answers ? 'reply' : 'post');
  const there =
    place === null || (text_tiers.length === 0 && tier_from === null)
      ? null
      : switched
        ? 'draft_ok'
        : tierOn(place, of.account_id, of.in_own_channel ? 'own_channel' : 'elsewhere');
  const said = [of.given, of.planned, there].filter((tier) => tier !== undefined && tier !== null);
  const strictest = (said as TextTier[]).toSorted(
    (a, b) => textTier(b).strictness - textTier(a).strictness,
  )[0];
  if (of.kind === 'oss.list_submission' && there === null) return 'brief_only';
  return strictest ?? (text_tiers.length === 1 ? (text_tiers[0] ?? null) : null);
}
