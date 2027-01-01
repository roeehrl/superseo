/**
 * What is written on the organization's own repository, and what has to hold first. Chapter 09 section 5.3,
 * chapter 12 sections 5.2 and 9. A change only leaves its question on the draft or the task. A job asks GitHub,
 * and looks at all of this again as it does.
 */
import { refuse } from '@superseo/api-contract/ops';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Drafts, DraftVersions, Trx } from '@superseo/db';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { readChecks, stopping, whyStopped } from '../release/checks.ts';
import { type Source, seenRepository, whyUnseen } from './store.ts';

export type Draft = Selectable<Drafts>;
export type DraftVersion = Selectable<DraftVersions>;
/** The place of the question: a handler's context, and the call of a job. */
export type At = { readonly trx: Trx; readonly orgId: string };
export type JobAt = PortCall<Trx> & { readonly orgId: string };

export type RepositoryWrite = 'pull_requests.write' | 'releases.write' | 'labels.write' | 'metadata.write';

export interface OwnRepository {
  readonly source: Source;
  /** `owner/name`, as GitHub writes it. */
  readonly repository: string;
  readonly connection_id: string;
}

const capabilitySchema = z.object({ state: z.string(), reason: z.string().optional() });

/** GitHub asks for the permission on issues only when the first labels or the first reply are wanted. */
const askedLater: ReadonlySet<RepositoryWrite> = new Set(['labels.write']);

/**
 * The product's repository that the GitHub App may write on. A product with several names one, as
 * `drafts.fields.repository` does. The platform writes on no repository that the organization did not connect.
 */
export async function ownRepository(
  { trx, orgId }: At,
  productId: string,
  named: string | null,
  what: RepositoryWrite,
): Promise<OwnRepository> {
  const all = await trx
    .selectFrom('product_sources')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('product_id', '=', productId)
    .where('kind', '=', 'repository')
    .where('repository', 'is not', null)
    .where('removed_at', 'is', null)
    .orderBy('created_at')
    .execute();
  const fits =
    named === null ? all : all.filter((one) => one.repository?.toLowerCase() === named.toLowerCase());
  const [source, another] = fits;
  if (source === undefined || source.repository === null) {
    throw named === null
      ? refuse.state('without a repository', 'Add the repository of the product first.', 'source.add')
      : refuse.state('without its repository', `${named} is no source of the product.`, 'source.add');
  }
  if (another !== undefined) {
    const names = fits.map(({ repository }) => repository).join(' or ');
    throw refuse.state(
      'not clear',
      `The product has several, and nothing says which one is meant: ${names}.`,
    );
  }
  const seen = await seenRepository(trx, orgId, source.repository);
  if (seen === null) {
    const { text, operation } = await whyUnseen(trx, orgId, source.repository);
    throw refuse.state('not connected', text, operation);
  }
  const { can_write, capabilities } = await trx
    .selectFrom('connections')
    .select(['can_write', 'capabilities'])
    .where('org_id', '=', orgId)
    .where('id', '=', seen.connection_id)
    .executeTakeFirstOrThrow();
  const known = capabilitySchema.safeParse((capabilities as Record<string, unknown> | null)?.[what]);
  const works = known.success ? known.data.state === 'works' : !askedLater.has(what);
  if (!can_write || !works) {
    const why = (known.success ? known.data.reason : undefined) ?? 'The GitHub App may only read it';
    throw refuse.state('read only', `${why}. Allow it at the connection.`, 'connection.reconnect');
  }
  return { source, repository: seen.repository, connection_id: seen.connection_id };
}

const fieldsSchema = z.object({ repository: z.string().min(1) });
export const namedRepository = (draft: Pick<Draft, 'fields'>): string | null => {
  const read = fieldsSchema.safeParse(draft.fields);
  return read.success ? read.data.repository : null;
};

/** The draft, for a caller who may see its product. */
export async function findDraft(ctx: ReadContext, id: string, lock = false): Promise<Draft> {
  let query = ctx.trx.selectFrom('drafts').selectAll().where('org_id', '=', ctx.orgId).where('id', '=', id);
  if (lock) query = query.forUpdate();
  const draft = await query.executeTakeFirst();
  if (draft === undefined) throw refuse.notFound('draft');
  ctx.inScope(draft.product_id);
  return draft;
}

export const newestVersion = ({ trx, orgId }: At, draftId: string): Promise<DraftVersion | undefined> =>
  trx
    .selectFrom('draft_versions')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('draft_id', '=', draftId)
    .orderBy('version', 'desc')
    .executeTakeFirst();

/**
 * The newest version of a draft that may be written on the repository: it passed its checks, and no part that
 * only the person can supply is open. The Pacing check is not read here, because the open pull requests are
 * counted anew.
 */
export async function readyVersion(at: At, draft: Draft): Promise<DraftVersion> {
  const version = await newestVersion(at, draft.id);
  if (version === undefined) throw refuse.state('empty', 'Save its text first.', 'draft.save');
  const slots = Array.isArray(version.open_slots) ? version.open_slots.length : 0;
  if (slots > 0) {
    const what = slots === 1 ? 'One part is' : `${slots} parts are`;
    throw refuse.state('not finished', `${what} still open that only a person can fill.`, 'draft.save');
  }
  const checks = await readChecks(at.trx, at.orgId, version.id);
  const stopped = stopping(checks.filter(({ check }) => check !== 'pacing'));
  if (stopped?.stands === 'fail') {
    throw refuse.guardrail(stopped.check, whyStopped(stopped), { operation: 'draft.get' });
  }
  if (stopped !== undefined) {
    throw refuse.state('not checked', whyStopped(stopped), 'draft.recheck');
  }
  if (draft.state !== 'ready') {
    throw refuse.state(
      draft.state.replaceAll('_', ' '),
      'Only a draft that is ready is written on the repository.',
      'draft.get',
    );
  }
  return version;
}

/** The states of a task whose change may still go out. */
const openTasks = ['scheduled', 'preparing', 'needs_person'];

/** Nothing is written on the repository for a task that is over, or that something holds. `lock`: it stays so. */
export async function taskIsOpen(
  { trx, orgId }: At,
  { task_id: taskId }: Pick<Draft, 'task_id'>,
  lock: boolean,
): Promise<void> {
  if (taskId === null) return;
  let query = trx.selectFrom('tasks').select('state').where('org_id', '=', orgId).where('id', '=', taskId);
  if (lock) query = query.forUpdate();
  const task = await query.executeTakeFirst();
  if (task === undefined || openTasks.includes(task.state)) return;
  throw refuse.state(
    task.state.replaceAll('_', ' '),
    'Nothing is written on the repository for its task now.',
    task.state === 'skipped' || task.state === 'not_posted' ? 'task.reopen' : 'task.get',
  );
}

/** For a job: what was asked for may still go. A newer version, or one that has to be checked again, may not. */
export async function stillStands(call: JobAt, draft: Draft, version: DraftVersion): Promise<void> {
  const ready = await readyVersion(call, draft);
  if (ready.id !== version.id) {
    throw refuse.state('changed since', 'A newer version of the draft is there. Ask for that one.');
  }
  await taskIsOpen(call, draft, true);
}

export interface Asked {
  readonly membership_id: string | null;
  readonly login_id: string | null;
}

/** Leaves the question on the draft. The newest one stands. */
export async function askRepository(
  { trx, orgId }: At,
  draft: Draft,
  given: {
    readonly version_id: string;
    readonly source_id: string;
    readonly now: Date;
    readonly who: Asked;
    readonly release?: { readonly tag: string; readonly name: string; readonly target: string | null };
  },
): Promise<void> {
  const { release } = given;
  await trx
    .updateTable('drafts')
    .set({
      repository_state: 'queued',
      repository_version_id: given.version_id,
      repository_source_id: given.source_id,
      repository_asked_at: given.now,
      repository_asked_by: given.who.membership_id,
      repository_asked_via_login_id: given.who.login_id,
      repository_error: null,
      ...(release === undefined
        ? {}
        : {
            release_tag: release.tag,
            release_name: release.name,
            release_target: release.target,
            release_url: null,
          }),
    })
    .where('org_id', '=', orgId)
    .where('id', '=', draft.id)
    .execute();
}

/** For a job: the draft that waits for GitHub, locked, with the version that was asked for. Null: it is done. */
export async function askedDraft(
  { trx, orgId }: At,
  draftId: string,
): Promise<{ draft: Draft; version: DraftVersion } | null> {
  const draft = await trx
    .selectFrom('drafts')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', draftId)
    .forUpdate()
    .executeTakeFirst();
  if (draft === undefined || draft.repository_state !== 'queued' || draft.repository_version_id === null) {
    return null;
  }
  const version = await trx
    .selectFrom('draft_versions')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', draft.repository_version_id)
    .executeTakeFirstOrThrow();
  return { draft, version };
}

/** GitHub did not take it, for good. A person reads the reason, and may ask again. */
export async function refuseRepository(call: JobAt, draftId: string, reason: string): Promise<void> {
  await call.trx
    .updateTable('drafts')
    .set({ repository_state: 'refused', repository_error: reason })
    .where('org_id', '=', call.orgId)
    .where('id', '=', draftId)
    .where('repository_state', '=', 'queued')
    .execute();
}
