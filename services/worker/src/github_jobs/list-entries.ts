/**
 * An entry on a curated list that a person asked for and did not report. Chapter 12 section 12: the collector looks for
 * a pull request by their GitHub login on that list, and records it if it is there. After seven days with none, the task
 * ends as `not_posted`, and nothing else waited for it.
 *
 * The task itself may end sooner, once the reply window of its place is over (chapter 21 section 4). The pull request is
 * looked for all the same until the seven days are over, and is recorded then for the product and the list.
 */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { listingKinds } from '@superseo/api/venues';
import { sql } from 'kysely';
import { z } from 'zod';
import type { RepositoryToRead } from './reading.ts';
import { type Thread, threadShape } from './threads.ts';

const dayMs = 86_400_000;
const givesUpAfterMs = 7 * dayMs;

const foundShape = z.object({ pull_requests: z.array(threadShape) });
type Found = Pick<Thread, 'number' | 'url' | 'title' | 'body' | 'created_at'>;

interface Waiting {
  readonly id: string;
  readonly product_id: string;
  readonly venue_id: string;
  readonly campaign_id: string | null;
  readonly is_open: boolean;
  /** False once the person was asked which product a pull request is for. */
  readonly is_by_hand: boolean;
  readonly since: Date;
  readonly list: string | null;
  /** The name of the product, its repositories and its addresses: what an entry of it says. */
  readonly known_by: readonly string[];
}

/** The lists are repositories: the community of their entry on GitHub, or what its address says. */
const waitingOf = ({ ctx, org_id }: RepositoryToRead) =>
  ctx.inOrg(org_id, async ({ trx }) => {
    const { rows: tasks } = await sql<Waiting>`
      select t.id, t.product_id, t.venue_id, t.campaign_id, t.state = 'needs_person' as is_open,
        t.queue_group is not distinct from 'post_by_hand' as is_by_hand, t.needs_person_at as since,
        lower(coalesce(case when v.network = 'github' then v.community end,
          substring(v.url from 'github\\.com/([^/]+/[^/#?]+)'))) as list,
        array(select p.name union select s.repository from product_sources s
            where s.org_id = t.org_id and s.product_id = t.product_id and s.repository is not null
          union select regexp_replace(s.url, '^https?://(www\\.)?|/+$', '', 'g') from product_sources s
            where s.org_id = t.org_id and s.product_id = t.product_id and s.url is not null) as known_by
      from tasks t join venues v on v.id = t.venue_id join products p on p.org_id = t.org_id and p.id = t.product_id
      where t.org_id = ${org_id} and t.kind = 'oss.list_submission' and t.record_id is null
        and (t.state = 'needs_person'
          or (t.state = 'not_posted' and t.needs_person_at > ${new Date(ctx.clock.now().getTime() - givesUpAfterMs)}))
        and not exists (select from placements o where o.org_id = t.org_id and o.task_id = t.id)
        and not exists (select from venue_listings vl where vl.org_id = t.org_id
          and vl.product_id = t.product_id and vl.venue_id = t.venue_id
          and vl.state in ('submitted', 'listed', 'rejected'))
      order by t.needs_person_at, t.id`.execute(trx);
    const { rows: people } = await sql<{ login: string }>`
      select distinct github_login as login from accounts
      where org_id = ${org_id} and removed_at is null and github_login is not null order by 1`.execute(trx);
    return { tasks, logins: people.map(({ login }) => login) };
  });

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** By its name as a whole word, its repository or its address. */
const names = ({ title, body }: Found, { known_by }: Waiting): boolean =>
  known_by.some((word) =>
    new RegExp(`(?<![\\p{L}\\p{N}])${escaped(word)}(?![\\p{L}\\p{N}])`, 'iu').test(`${title}\n${body}`),
  );

export async function findUnreported(at: RepositoryToRead): Promise<void> {
  const { ctx, org_id, product_id } = at;
  const { tasks, logins } = await waitingOf(at);
  const now = ctx.clock.now().getTime();
  for (const task of tasks) {
    // A person is not hurried on the first day.
    if (task.product_id !== product_id || (task.is_open && now - task.since.getTime() < dayMs)) continue;
    const others = tasks.filter(
      ({ product_id: other, list }) => other !== product_id && list !== null && list === task.list,
    );
    if (!task.is_open && (await adopt(at, task))) continue;
    if (await isFollowed(at, task, others, logins)) continue;
    if (!task.is_open || !task.is_by_hand || now - task.since.getTime() < givesUpAfterMs) continue;
    await ctx.inOrg(org_id, (call) =>
      follow(actOf(call), 'tasks', task.id, {
        from: ['needs_person'],
        to: 'not_posted',
        set: { not_posted_reason: 'No pull request appeared on the list within seven days' },
        event: 'task.not_posted',
      }),
    );
  }
}

/** The pull requests of the organization's people on the list that are no placement yet, the newest first. */
async function newOnes(
  { ctx, org_id, ask }: RepositoryToRead,
  { since, list }: Waiting,
  logins: readonly string[],
): Promise<Found[]> {
  const found: Found[] = [];
  for (const author of list === null ? [] : logins) {
    const { pull_requests } = await ask(
      'pull_requests_by_author',
      { repository: list, author, since: since.toISOString() },
      foundShape,
    );
    // One that they opened before the brief was offered is about something else.
    found.push(...pull_requests.filter(({ created_at }) => Date.parse(created_at) >= since.getTime()));
  }
  if (found.length === 0) return [];
  const { rows } = await ctx.inOrg(org_id, ({ trx }) =>
    sql<{ url: string }>`
      select lower(url) as url from placements
      where org_id = ${org_id} and lower(url) = any(${found.map(({ url }) => url.toLowerCase())}::text[])`.execute(
      trx,
    ),
  );
  const placed = new Set(rows.map(({ url }) => url));
  return found
    .filter(({ url }) => !placed.has(url.toLowerCase()))
    .sort((one, other) => Date.parse(other.created_at) - Date.parse(one.created_at));
}

/**
 * Whether the pull request of the task is recorded, or the person was asked for it. Where products of the organization
 * wait for the same list, one belongs to the product that it names alone.
 */
async function isFollowed(
  at: RepositoryToRead,
  task: Waiting,
  others: readonly Waiting[],
  logins: readonly string[],
): Promise<boolean> {
  const found = await newOnes(at, task, logins);
  const own = found.filter((one) => names(one, task) && !others.some((other) => names(one, other)));
  const candidates = others.length === 0 ? [...own, ...found.filter((one) => !own.includes(one))] : own;
  for (const one of candidates) if (await record(at, task, one)) return true;
  const unclear = found.filter(
    (one) => !own.includes(one) && (names(one, task) || !others.some((other) => names(one, other))),
  );
  if (others.length === 0 || unclear.length === 0) return false;
  await askWhose(at, task, unclear);
  return task.is_open;
}

async function record(at: RepositoryToRead, task: Waiting, { url, created_at }: Found): Promise<boolean> {
  const { ctx, org_id } = at;
  const { id, product_id, venue_id, is_open } = task;
  const blocked = await ctx.inOrg(org_id, ({ trx }) =>
    trx
      .selectFrom('venue_listings')
      .select('state')
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .where('venue_id', '=', venue_id)
      .where('state', 'in', ['submitted', 'listed', 'rejected'])
      .executeTakeFirst(),
  );
  if (blocked !== undefined) {
    ctx.log.warn(
      { task_id: id, venue_id, state: blocked.state },
      'A curated list already has a submitted, listed, or rejected entry',
    );
    return false;
  }
  const answer = await ctx.routes.asSystem({ org_id, kind: ctx.kind }, 'placement.record', {
    ...(is_open ? { task_id: id } : { product_id, venue_id }),
    url,
    posted_at: created_at,
  });
  if (answer.status !== 'ok') {
    ctx.log.warn({ task_id: id }, 'A pull request on a list was found and could not be recorded');
    return false;
  }
  if (!is_open) await adopt(at, task);
  return true;
}

/**
 * A task that had ended is not opened again, but the entry recorded since for its product and list is what it had been
 * with it. By itself, so that a run that was cut after the recording finds it.
 */
async function adopt(
  { ctx, org_id }: RepositoryToRead,
  { id, product_id, venue_id, campaign_id, since }: Waiting,
): Promise<boolean> {
  return ctx.inOrg(org_id, async (call) => {
    const entry = await call.trx
      .selectFrom('placements')
      .select('id')
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .where('venue_id', '=', venue_id)
      .where('task_id', 'is', null)
      .where('pr_number', 'is not', null)
      .where('posted_at', '>=', since)
      .orderBy('posted_at', 'desc')
      .forUpdate()
      .executeTakeFirst();
    if (entry === undefined) return false;
    await call.trx
      .insertInto('venue_listings')
      .values({ org_id, product_id, venue_id, kind: listingKinds['oss.list_submission'] ?? 'curated_list' })
      .onConflict((oc) => oc.columns(['org_id', 'product_id', 'venue_id']).doNothing())
      .execute();
    const listing = await call.trx
      .selectFrom('venue_listings')
      .select(['id', 'state'])
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .where('venue_id', '=', venue_id)
      .forUpdate()
      .executeTakeFirstOrThrow();
    if (listing.state !== 'absent') return false;
    await call.trx
      .updateTable('placements')
      .set({ task_id: id, campaign_id })
      .where('org_id', '=', org_id)
      .where('id', '=', entry.id)
      .execute();
    await follow(actOf(call), 'venue_listings', listing.id, {
      from: ['absent'],
      to: 'submitted',
    });
    return true;
  });
}

/** Said once, in the task that waits. In its own group it does not end by itself before the person says so. */
async function askWhose(
  { ctx, org_id }: RepositoryToRead,
  { id, list }: Waiting,
  unclear: readonly Found[],
): Promise<void> {
  const numbers = unclear.map(({ number }) => number).sort((one, other) => one - other);
  const which = numbers.length === 1 ? `Pull request ${numbers[0]}` : `Pull requests ${numbers.join(', ')}`;
  const { numUpdatedRows } = await ctx.inOrg(org_id, ({ trx }) =>
    trx
      .updateTable('tasks')
      .set({
        queue_group: 'unblock',
        reason: `${which} on ${list} came from your account, and more than one product waits for an entry there. Say here with its address if it is for this product, or skip the task.`,
      })
      .where('org_id', '=', org_id)
      .where('id', '=', id)
      .where('state', '=', 'needs_person')
      .where('queue_group', '=', 'post_by_hand')
      .executeTakeFirst(),
  );
  if (numUpdatedRows > 0n) ctx.log.info({ task_id: id }, 'It is not clear whose entry on a list it is');
}
