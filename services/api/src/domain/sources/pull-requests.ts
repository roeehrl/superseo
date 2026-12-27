/**
 * Pull requests on the organization's own repository: what may be opened, how a job opens one, and how an answer
 * shows it. Chapter 09 section 5.3, chapter 12 section 5.2, chapter 21 section 9.
 *
 * The job `send.pull_request` works in three steps:
 *   const asked = await pullRequestToOpen(call, draft_id);     // null: nothing waits
 *   ... GitHub, with asked.write, and then with asked.replaces for an older one that is still open ...
 *   await recordPullRequest(call, machines, draft_id, answer); // or refuseRepository(call, draft_id, reason)
 * Everything that had to hold is looked at again in the first step. A refusal that it throws is final too: the job
 * gives its text to refuseRepository.
 */
import { createHash } from 'node:crypto';
import type { TaskState } from '@superseo/api-contract/manifest/machines/task';
import type { QueueGroup } from '@superseo/api-contract/manifest/task-kinds';
import { refuse } from '@superseo/api-contract/ops';
import type { PullRequest, PullRequestState } from '@superseo/api-contract/ops/main/source';
import type { MachinePort } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { json } from '@superseo/db';
import { type ChangedFile, changedFileShape, pacingShape } from '@superseo/guardrails/shapes';
import { type RawBuilder, sql } from 'kysely';
import { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { isAfter, type Place } from '../../page.ts';
import { actOf, follow } from '../release/desk.ts';
import { storedPlaces } from '../stores/assets.ts';
import {
  type At,
  askedDraft,
  type Draft,
  type DraftVersion,
  type JobAt,
  namedRepository,
  type OwnRepository,
  ownRepository,
  readyVersion,
  stillStands,
  taskIsOpen,
} from './repository.ts';

/** Chapter 12 section 5.2: at most three of the platform's are open on one repository (Assumed). */
export const openMost = 3;
/** Chapter 09 section 5.2. */
const pagesMost = 50;
/** GitHub's own limits of one call, as the adapter has them. */
const filesMost = 100;
const titleMost = 256;
const bodyMost = 65_000;
/** Chapter 09 section 5.3: one that nobody merged is closed after 30 days. */
const closesAfterMs = 30 * 24 * 3_600_000;

const changeSetSchema = z.array(changedFileShape);
export function changesOf(version: { readonly change_set: unknown } | undefined): ChangedFile[] {
  const read = changeSetSchema.safeParse(version?.change_set ?? []);
  return read.success ? read.data : [];
}

const climbs = (path: string): boolean =>
  path.startsWith('/') || path.includes('\\') || path.split('/').includes('..');
function isInside(path: string, folder: string): boolean {
  const plain = folder.replace(/^\.?\//, '').replace(/\/+$/, '');
  return plain !== '' && (path === plain || path.startsWith(`${plain}/`));
}

/** `pr_paths` may have been narrowed since the checks ran, so the files are held against it again. */
function checkFiles(files: readonly ChangedFile[], { source, repository }: OwnRepository): void {
  if (files.length === 0) {
    throw refuse.state('without a change', 'Its version holds no files for a pull request.', 'draft.save');
  }
  if (source.pr_paths.length === 0) {
    throw refuse.state(
      'without agreed folders',
      `Say which folders of ${repository} a pull request may touch.`,
      'source.update',
    );
  }
  const outside = files.find(
    ({ path }) => climbs(path) || !source.pr_paths.some((folder) => isInside(path, folder)),
  );
  if (outside !== undefined) {
    throw refuse.guardrail('mechanical', `${outside.path} is outside the folders agreed for ${repository}.`, {
      operation: 'source.update',
    });
  }
  const pages = files.filter(({ url, after }) => url != null && after !== null).length;
  if (pages > pagesMost || files.length > filesMost) {
    const what =
      pages > pagesMost ? `${pages} pages, and ${pagesMost}` : `${files.length} files, and ${filesMost}`;
    throw refuse.guardrail('mechanical', `It has ${what} are the most in one pull request. Split it.`);
  }
}

const onRepository = (column: string, repository: string): RawBuilder<boolean> =>
  sql<boolean>`position(${`github.com/${repository.toLowerCase()}/pull/`} in lower(${sql.ref(column)})) > 0`;

const plain = (url: string): string => url.replace(/\/+$/, '');

/** A person marked these pages to be left alone, so nothing the platform makes changes them. Chapter 09 section 3. */
export async function checkLeftAlone(
  { trx, orgId }: At,
  productId: string,
  files: readonly Pick<ChangedFile, 'path' | 'url'>[],
): Promise<void> {
  if (files.length === 0) return;
  const urls = files.flatMap(({ url }) => (url == null ? [] : [plain(url)]));
  const page = await trx
    .selectFrom('site_pages')
    .select(['url', 'title'])
    .where('org_id', '=', orgId)
    .where('product_id', '=', productId)
    .where('left_alone', '=', true)
    .where((eb) =>
      eb.or([
        eb(
          'repo_path',
          'in',
          files.map(({ path }) => path),
        ),
        ...(urls.length === 0 ? [] : [eb(eb.fn<string>('rtrim', ['url', eb.val('/')]), 'in', urls)]),
      ]),
    )
    .orderBy('url')
    .executeTakeFirst();
  if (page !== undefined) {
    throw refuse.state(
      'to be left alone',
      `${page.url} is marked so, and this would change it.`,
      'source.page_update',
    );
  }
}

const whyNoPages: Readonly<Record<string, string>> = {
  proposed: 'Its pilot has not begun.',
  frozen: 'It is frozen, and takes no page until it was reviewed again.',
  retired: 'It was given up.',
};

/**
 * New pages of a page set: none before its pilot, none while it is frozen, and in the pilot no more than the pilot
 * has, with those that are open or merged. Chapter 09 sections 3 and 5.2.
 */
async function checkSets(
  { trx, orgId }: At,
  draft: Draft,
  files: readonly ChangedFile[],
  replacedId: string | null,
): Promise<void> {
  const addedTo = (all: readonly ChangedFile[], setId: string) =>
    all.filter(({ before, after, page_set_id: id }) => before === null && after !== null && id === setId);
  const setIds = [...new Set(files.flatMap(({ page_set_id: id }) => id ?? []))].filter(
    (id) => addedTo(files, id).length > 0,
  );
  if (setIds.length === 0) return;
  const sets = await trx
    .selectFrom('page_sets')
    .select(['id', 'name', 'state', 'pilot_size'])
    .where('org_id', '=', orgId)
    .where('product_id', '=', draft.product_id)
    .where('id', 'in', setIds)
    .orderBy('id')
    // The pages of a pilot are counted one change after the other.
    .forUpdate()
    .execute();
  if (sets.length < setIds.length) throw refuse.notFound('page set');
  for (const set of sets) {
    const why = whyNoPages[set.state];
    if (why !== undefined) {
      throw refuse.state(
        set.state,
        `The set ${set.name} takes no new page. ${why}`,
        'source.page_set_update',
      );
    }
    if (set.state !== 'pilot') continue;
    const pages = await trx
      .selectFrom('site_pages')
      .select(['url', 'repo_path'])
      .where('org_id', '=', orgId)
      .where('page_set_id', '=', set.id)
      .execute();
    const { rows: others } = await sql<{ change_set: unknown }>`
      select v.change_set from placements p
        join draft_versions v on v.org_id = p.org_id and v.id = p.draft_version_id
        where p.org_id = ${orgId} and p.product_id = ${draft.product_id} and p.route = 'pull_request'
          and p.pr_state in ('open', 'merged') and p.id is distinct from ${replacedId}::uuid
          and v.change_set @> jsonb_build_array(jsonb_build_object('page_set_id', ${set.id}::text))
      union all
      select v.change_set from drafts d
        join draft_versions v on v.org_id = d.org_id and v.id = d.repository_version_id
        where d.org_id = ${orgId} and d.product_id = ${draft.product_id} and d.route = 'pull_request'
          and d.repository_state = 'queued' and d.id <> ${draft.id}
          and v.change_set @> jsonb_build_array(jsonb_build_object('page_set_id', ${set.id}::text))`.execute(
      trx,
    );
    const known = new Set(pages.flatMap(({ url, repo_path: path }) => [plain(url), path]));
    const coming = new Set(
      [...others.flatMap((other) => addedTo(changesOf(other), set.id)), ...addedTo(files, set.id)]
        .filter(({ url, path }) => !known.has(path) && (url == null || !known.has(plain(url))))
        .map(({ url, path }) => (url == null ? path : plain(url))),
    );
    const total = pages.length + coming.size;
    if (total > set.pilot_size) {
      throw refuse.state(
        'a pilot',
        `The set ${set.name} would have ${total} pages, and its pilot has ${set.pilot_size}. Record its review first.`,
        'source.page_set_update',
      );
    }
  }
}

/** The pull requests of the platform that are open on a repository or on their way, but for the draft's own. */
async function openOn(
  { trx, orgId }: At,
  repository: string,
  butDraftId: string,
  replacedId: string | null,
): Promise<number> {
  const open = await trx
    .selectFrom('placements as p')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('p.org_id', '=', orgId)
    .where('p.route', '=', 'pull_request')
    .where('p.pr_state', '=', 'open')
    .where('p.id', 'is distinct from', replacedId)
    .where(onRepository('p.url', repository))
    .executeTakeFirstOrThrow();
  const coming = await trx
    .selectFrom('drafts as d')
    .innerJoin('product_sources as s', (join) =>
      join.onRef('s.org_id', '=', 'd.org_id').onRef('s.id', '=', 'd.repository_source_id'),
    )
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('d.org_id', '=', orgId)
    .where('d.route', '=', 'pull_request')
    .where('d.repository_state', '=', 'queued')
    .where('d.id', '<>', butDraftId)
    .where((eb) => eb(eb.fn('lower', ['s.repository']), '=', repository.toLowerCase()))
    .executeTakeFirstOrThrow();
  return Number(open.n) + Number(coming.n);
}

/** The rulebook and the organization's own settings can only lower the number. */
async function mostOn({ trx, orgId }: At, venueId: string): Promise<number> {
  const rows = [
    await trx.selectFrom('venues').select('pacing').where('id', '=', venueId).executeTakeFirst(),
    await trx
      .selectFrom('org_venue_overrides')
      .select('pacing')
      .where('org_id', '=', orgId)
      .where('venue_id', '=', venueId)
      .executeTakeFirst(),
  ];
  const own = rows.flatMap((row) => {
    const read = pacingShape.safeParse(row?.pacing ?? {});
    // A value that cannot be read lets nothing through.
    return read.success ? (read.data.open_pull_requests_most ?? []) : 0;
  });
  return Math.min(openMost, ...own);
}

/** The pull requests that were opened for the draft, or for another draft of its task. The oldest first. */
const placementsOf = ({ trx, orgId }: At, draft: Draft) =>
  trx
    .selectFrom('placements as p')
    .leftJoin('draft_versions as v', (join) =>
      join.onRef('v.org_id', '=', 'p.org_id').onRef('v.id', '=', 'p.draft_version_id'),
    )
    .select(['p.id', 'p.pr_number', 'p.pr_state', 'p.draft_version_id'])
    .where('p.org_id', '=', orgId)
    .where('p.route', '=', 'pull_request')
    .where((eb) =>
      eb.or([
        eb('v.draft_id', '=', draft.id),
        ...(draft.task_id === null ? [] : [eb('p.task_id', '=', draft.task_id)]),
      ]),
    )
    .orderBy('p.created_at')
    .orderBy('p.id')
    .execute();
type Made = Awaited<ReturnType<typeof placementsOf>>;

export interface ToOpen {
  readonly version: DraftVersion;
  readonly files: readonly ChangedFile[];
  readonly target: OwnRepository;
  readonly made: Made;
  /** The one that is open for this task or this draft. It is closed for the new one (09 section 11). */
  readonly replaces: Made[number] | null;
  readonly open: number;
  readonly most: number;
}

/** What has to hold of a version of a draft as it is asked for, and again as the job asks GitHub. */
async function mayGoOut(at: At, draft: Draft, version: DraftVersion, lock: boolean): Promise<ToOpen> {
  await taskIsOpen(at, draft, lock);
  const made = await placementsOf(at, draft);
  const same = made.find(({ draft_version_id: id }) => id === version.id);
  if (same !== undefined) {
    // One that was closed is not proposed again as it was (12 section 12).
    throw refuse.state(
      same.pr_state ?? 'open',
      `This version is pull request ${same.pr_number}.`,
      'source.pull_request_get',
    );
  }
  const target = await ownRepository(at, draft.product_id, namedRepository(draft), 'pull_requests.write');
  if (lock) {
    await at.trx
      .selectFrom('product_sources')
      .select('id')
      .where('org_id', '=', at.orgId)
      .where((eb) => eb(eb.fn('lower', ['repository']), '=', target.repository.toLowerCase()))
      .orderBy('id')
      .forUpdate()
      .execute();
  }
  const files = changesOf(version);
  checkFiles(files, target);
  if (draft.title.trim() === '') throw refuse.state('without a title', 'Give it one.', 'draft.save');
  if ((version.body ?? '').length > bodyMost) {
    throw refuse.state('too long', `A description has ${bodyMost} characters at most.`, 'draft.save');
  }
  const replaces = made.findLast(({ pr_state }) => pr_state === 'open') ?? null;
  await checkLeftAlone(at, draft.product_id, files);
  await checkSets(at, draft, files, replaces?.id ?? null);
  const most = await mostOn(at, draft.venue_id);
  const open = await openOn(at, target.repository, draft.id, replaces?.id ?? null);
  if (open >= most) {
    throw refuse.limit(
      `${open} of ${most} pull requests are open on ${target.repository}. Merge or close one first.`,
    );
  }
  return { version, files, target, made, replaces, open, most };
}

/**
 * All that has to hold before a draft becomes a pull request. `lock` makes the second of two that come at once
 * count the first.
 */
export async function mayOpen(ctx: ReadContext, draft: Draft, lock: boolean): Promise<ToOpen> {
  if (draft.route !== 'pull_request') {
    throw refuse.state('no change to a repository', 'Its route is another one than a pull request.');
  }
  if (draft.repository_state === 'queued') {
    throw refuse.state('being opened', 'GitHub is asked now.', 'source.pull_request_get');
  }
  if (ctx.caller.kind === 'platform_agent' && draft.task_id === null) {
    throw refuse.state('without a task', 'A pull request of the platform answers one task.', 'task.create');
  }
  const found = await mayGoOut(ctx, draft, await readyVersion(ctx, draft), lock);
  if (draft.task_id !== null) {
    // One task is one pull request (12 section 5.2). The task is locked, so a second draft of it waits here.
    const other = await ctx.trx
      .selectFrom('drafts')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('task_id', '=', draft.task_id)
      .where('id', '<>', draft.id)
      .where('route', '=', 'pull_request')
      .where('repository_state', '=', 'queued')
      .executeTakeFirst();
    if (other !== undefined) {
      throw refuse.state(
        'being opened',
        `GitHub is asked now for the draft ${other.id} of the same task.`,
        'source.pull_request_get',
      );
    }
  }
  return found;
}

/** The id that git gives a file, so that GitHub's file is known to be the one that was read. */
const blobId = (text: string): string => {
  const bytes = Buffer.from(text);
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
};

export interface PullRequestToOpen {
  /** For `checkLeaving`: what a pause may hold. */
  readonly from: { readonly product_id: string; readonly venue_id: string; readonly route: 'pull_request' };
  /** As `host.write` takes it. */
  readonly write: {
    readonly connection_id: string;
    readonly method: 'pull_request.open';
    readonly args: Readonly<Record<string, unknown>>;
    readonly key: string;
  };
  /** The older one of the same task or draft, for `pull_request.close` once the new one is there. */
  readonly replaces: {
    readonly placement_id: string;
    readonly repository: string;
    readonly number: number;
  } | null;
}

/** For the job: what GitHub is asked. Null: nothing waits. It refuses what stopped being allowed since. */
export async function pullRequestToOpen(call: JobAt, draftId: string): Promise<PullRequestToOpen | null> {
  const asked = await askedDraft(call, draftId);
  if (asked === null || asked.draft.route !== 'pull_request') return null;
  const { draft, version } = asked;
  await stillStands(call, draft, version);
  const { files, target, made, replaces } = await mayGoOut(call, draft, version, true);
  // A branch is of one change alone. A task that had a pull request before gets a new one for the next.
  const own = `superseo/${draft.task_id ?? draft.id}`;
  const branch = made.length === 0 ? own : `${own}-${version.id.slice(0, 8)}`;
  const { pr_base_branch: base } = target.source;
  const title = draft.title.slice(0, titleMost);
  return {
    from: { product_id: draft.product_id, venue_id: draft.venue_id, route: 'pull_request' },
    write: {
      connection_id: target.connection_id,
      method: 'pull_request.open',
      args: {
        repository: target.repository,
        title,
        body: version.body ?? '',
        branch,
        ...(base === null ? {} : { base }),
        commit_message: title,
        files: files.map(({ path, before, after }) => ({
          path,
          ...(after === null ? { is_deleted: true } : { text: after }),
          expected_sha: before === null ? null : blobId(before),
        })),
      },
      key: version.id,
    },
    replaces:
      replaces === null || replaces.pr_number === null
        ? null
        : { placement_id: replaces.id, repository: target.repository, number: replaces.pr_number },
  };
}

type Machines = Pick<MachinePort<Trx>, 'transition' | 'created'>;

/** The task waits for the customer, under "Would move faster with you". Nothing else waits for the task. */
export async function waitForCustomer(call: JobAt, machines: Machines, taskId: string | null): Promise<void> {
  if (taskId === null) return;
  // It may have been asked for before the daily turn began the task. Its work is done now, so it has begun.
  await follow(actOf(call), 'tasks', taskId, {
    from: ['scheduled'],
    to: 'preparing',
    event: 'task.preparing',
  });
  const task = await call.trx
    .selectFrom('tasks')
    .select('state')
    .where('org_id', '=', call.orgId)
    .where('id', '=', taskId)
    .forUpdate()
    .executeTakeFirst();
  if (task?.state === 'preparing') {
    const set = { queue_group: 'unblock' };
    await machines.transition(call, {
      table: 'tasks',
      id: taskId,
      from: ['preparing'],
      to: 'needs_person',
      set,
    });
  } else if (task?.state === 'needs_person') {
    await call.trx
      .updateTable('tasks')
      .set({ queue_group: 'unblock' })
      .where('org_id', '=', call.orgId)
      .where('id', '=', taskId)
      .execute();
  }
}

/** GitHub opened it: from now on it is a placement. A second call for the same one changes nothing. */
export async function recordPullRequest(
  call: JobAt,
  machines: Machines,
  draftId: string,
  opened: { readonly number: number; readonly url: string },
): Promise<string | null> {
  const asked = await askedDraft(call, draftId);
  if (asked === null) return null;
  const { draft, version } = asked;
  const { trx, orgId } = call;
  const now = call.clock.now();
  const closesAt = new Date(now.getTime() + closesAfterMs);
  const made = await trx
    .insertInto('placements')
    .values({
      org_id: orgId,
      product_id: draft.product_id,
      campaign_id: draft.campaign_id,
      task_id: draft.task_id,
      draft_version_id: version.id,
      venue_id: draft.venue_id,
      route: 'pull_request',
      url: opened.url,
      // It stands on the organization's own repository, where nobody is told of the product.
      is_promotional: false,
      posted_by_kind: 'platform',
      posted_at: now,
      recorded_by: draft.repository_asked_by,
      recorded_via_login_id: draft.repository_asked_via_login_id,
      pr_number: opened.number,
      pr_state: 'open',
      pr_close_at: closesAt,
    })
    // Somebody may have recorded the address by hand while GitHub answered.
    .onConflict((oc) => oc.columns(['org_id', 'url']).where('is_shared_url', '=', false).doNothing())
    .returning('id')
    .executeTakeFirst();
  const { id } =
    made ??
    (await trx
      .updateTable('placements')
      // The platform opened it, whoever wrote the address down. So it counts and is watched as one of its own.
      .set({
        draft_version_id: version.id,
        task_id: draft.task_id,
        campaign_id: draft.campaign_id,
        route: 'pull_request',
        posted_by_kind: 'platform',
        posted_by: null,
        is_promotional: false,
        pr_number: opened.number,
        pr_state: sql`coalesce(pr_state, 'open')`,
        pr_close_at: sql`case when coalesce(pr_state, 'open') = 'open' then ${closesAt}::timestamptz end`,
      })
      .where('org_id', '=', orgId)
      .where('url', '=', opened.url)
      .where('is_shared_url', '=', false)
      .returning('id')
      .executeTakeFirstOrThrow());
  if (made !== undefined) {
    const { product_id } = draft;
    await machines.created(call, { table: 'placements', id, state: 'recorded', product_id });
  }
  await trx
    .updateTable('drafts')
    .set({ repository_state: 'done' })
    .where('org_id', '=', orgId)
    .where('id', '=', draft.id)
    .execute();
  await waitForCustomer(call, machines, draft.task_id);
  // From here on it waits for a merge, which nobody but the customer makes (09 section 5.3, step 9).
  await call.emit({
    name: 'pull_request.opened',
    record: { kind: 'placement', id },
    product_id: draft.product_id,
    params: { number: opened.number, closes_at: closesAt.toISOString() },
  });
  return id;
}

const isReadme = ({ path }: ChangedFile): boolean => /^readme(\.|$)/i.test(path.split('/').at(-1) ?? '');

/**
 * A person merged it. What it changes is on the default branch, so a demo recording that its change of a README
 * shows is linked there: the gate of a launch asks for that (chapter 12 section 6).
 */
export async function recordMerged(call: JobAt, placementId: string): Promise<boolean> {
  const { trx, orgId } = call;
  const merged = await trx
    .updateTable('placements')
    .set({ pr_state: 'merged', pr_close_at: null })
    .where('org_id', '=', orgId)
    .where('id', '=', placementId)
    .where('pr_state', '=', 'open')
    .returning(['draft_version_id', 'venue_id'])
    .executeTakeFirst();
  if (merged === undefined) return false;
  if (merged.draft_version_id === null) return true;
  const version = await trx
    .selectFrom('draft_versions')
    .select(['change_set', 'asset_ids'])
    .where('org_id', '=', orgId)
    .where('id', '=', merged.draft_version_id)
    .executeTakeFirst();
  const readme = changesOf(version).find((file) => isReadme(file) && file.after !== null);
  if (version === undefined || readme === undefined || version.asset_ids.length === 0) return true;
  const place = { kind: 'readme', name: readme.path } as const;
  const recordings = await trx
    .selectFrom('assets')
    .select(['id', 'where_used'])
    .where('org_id', '=', orgId)
    .where('id', 'in', version.asset_ids)
    .where('kind', '=', 'demo_recording')
    .forUpdate()
    .execute();
  for (const { id, where_used } of recordings) {
    const places = storedPlaces.parse(where_used);
    if (places.some((one) => one.kind === place.kind && one.name === place.name)) continue;
    await trx
      .updateTable('assets')
      .set({ where_used: json([...places, place]) })
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .execute();
  }
  return true;
}

/** GitHub closed the older one of the same task or draft. */
export async function recordReplaced(
  call: JobAt,
  machines: Machines,
  placementId: string,
  by: number,
): Promise<void> {
  const older = await call.trx
    .updateTable('placements')
    .set({ pr_state: 'closed', pr_close_at: null })
    .where('org_id', '=', call.orgId)
    .where('id', '=', placementId)
    .where('pr_state', '=', 'open')
    .returning('state')
    .executeTakeFirst();
  if (older === undefined || older.state === 'removed') return;
  await machines.transition(call, {
    table: 'placements',
    id: placementId,
    to: 'removed',
    set: { removed_reason: `Pull request ${by} took its place.`, removed_by_whom: 'platform' },
  });
}

// ------------------------------------------------------------------------------------------- how it is shown

interface Row {
  readonly id: string;
  readonly at: Date;
  readonly placement_id: string | null;
  readonly draft_id: string | null;
  readonly draft_version_id: string | null;
  readonly product_id: string | null;
  readonly repository: string | null;
  readonly number: number | null;
  readonly title: string | null;
  readonly url: string | null;
  readonly state: PullRequestState;
  readonly reason: string | null;
  readonly files: number | null;
  readonly description: string | null;
  readonly change_set: unknown;
  readonly task_id: string | null;
  readonly task_title: string | null;
  readonly task_state: TaskState | null;
  readonly task_group: QueueGroup | null;
  readonly opened_at: Date;
  readonly opened_by: string | null;
  readonly opened_via: string | null;
  readonly closes_at: Date | null;
  readonly live_at: Date | null;
  readonly checked_at: Date | null;
}

export interface PullRequestFilter {
  readonly product_id?: string | undefined;
  readonly repository?: string | undefined;
  readonly states?: readonly PullRequestState[] | undefined;
  readonly placement_id?: string | undefined;
  readonly draft_id?: string | undefined;
}

/**
 * The pull requests that were opened, and those that GitHub is asked for or refused. The files themselves are
 * read for one alone. The newest first.
 */
export async function readPullRequests(
  { trx, orgId }: At,
  filter: PullRequestFilter,
  page: { readonly after?: Place | undefined; readonly limit: number },
): Promise<Row[]> {
  const { product_id, repository, states, placement_id, draft_id } = filter;
  const one = placement_id !== undefined || draft_id !== undefined;
  const where = [
    ...(product_id === undefined ? [] : [sql`product_id = ${product_id}`]),
    ...(repository === undefined ? [] : [sql`lower(repository) = ${repository.toLowerCase()}`]),
    ...(states === undefined ? [] : [sql`state = any(${[...states]})`]),
    ...(placement_id === undefined ? [] : [sql`placement_id = ${placement_id}`]),
    ...(draft_id === undefined ? [] : [sql`draft_id = ${draft_id}`]),
    isAfter('at', 'id', page.after),
  ];
  const { rows } = await sql<Row>`
    with pulls as (
      select p.id, p.created_at as at, p.id as placement_id, v.draft_id, p.draft_version_id, p.product_id,
        substring(p.url from 'github\\.com/([^/]+/[^/]+)/pull/') as repository, p.pr_number as number, d.title,
        p.url, p.pr_state as state, p.removed_reason as reason, p.task_id, p.posted_at as opened_at,
        p.recorded_by as opened_by, p.recorded_via_login_id as opened_via,
        case when p.pr_state = 'open' then p.pr_close_at end as closes_at, p.live_verified_at as live_at,
        p.last_checked_at as checked_at
      from placements p
        left join draft_versions v on v.org_id = p.org_id and v.id = p.draft_version_id
        left join drafts d on d.org_id = v.org_id and d.id = v.draft_id
      where p.org_id = ${orgId} and p.route = 'pull_request' and p.pr_number is not null
      union all
      select d.id, d.repository_asked_at, null, d.id, d.repository_version_id, d.product_id, s.repository, null,
        d.title, null, case d.repository_state when 'queued' then 'opening' else 'refused' end, d.repository_error,
        d.task_id, d.repository_asked_at, d.repository_asked_by, d.repository_asked_via_login_id, null, null, null
      from drafts d
        left join product_sources s on s.org_id = d.org_id and s.id = d.repository_source_id
      where d.org_id = ${orgId} and d.route = 'pull_request' and d.repository_state in ('queued', 'refused')
    )
    select pulls.*, jsonb_array_length(v.change_set) as files, v.body as description,
      ${one ? sql`v.change_set` : sql`null::jsonb`} as change_set,
      t.title as task_title, t.state as task_state, t.queue_group as task_group
    from (select * from pulls where ${sql.join(where, sql` and `)}
      order by at desc, id desc limit ${page.limit}) as pulls
      left join draft_versions v on v.org_id = ${orgId} and v.id = pulls.draft_version_id
      left join tasks t on t.org_id = ${orgId} and t.id = pulls.task_id
    order by pulls.at desc, pulls.id desc`.execute(trx);
  return rows;
}

export async function showPullRequests(ctx: ReadContext, rows: readonly Row[]): Promise<PullRequest[]> {
  const opener = (row: Row) => ({ by: row.opened_by, via: row.opened_via });
  const named = await actorsOf(ctx, rows.map(opener));
  return rows.map((row) => ({
    placement_id: row.placement_id,
    draft_id: row.draft_id,
    product_id: row.product_id,
    repository: row.repository,
    number: row.number,
    title: row.title ?? (row.number === null ? '' : `Pull request ${row.number}`),
    url: row.url,
    state: row.state,
    reason: row.reason,
    files: row.files,
    task:
      row.task_id === null || row.task_state === null
        ? null
        : { id: row.task_id, title: row.task_title ?? '', state: row.task_state, group: row.task_group },
    opened: { by: named(opener(row)), at: row.opened_at.toISOString() },
    closes_at: row.closes_at?.toISOString() ?? null,
    live_at: row.live_at?.toISOString() ?? null,
  }));
}
