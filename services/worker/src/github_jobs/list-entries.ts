/**
 * An entry on a curated list that a person asked for and did not report. Chapter 12 section 11: the collector looks for
 * a pull request by their GitHub login on that list, and records it if it is there. After seven days with none, the task
 * ends as `not_posted`, and nothing else waited for it.
 */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { sql } from 'kysely';
import { z } from 'zod';
import type { RepositoryToRead } from './reading.ts';
import { threadShape } from './threads.ts';

const dayMs = 86_400_000;
const givesUpAfterMs = 7 * dayMs;

const foundShape = z.object({ pull_requests: z.array(threadShape) });

interface Waiting {
  readonly id: string;
  readonly since: Date;
  readonly list: string | null;
}

/** The lists are repositories: the community of their entry on GitHub, or what its address says. */
const waitingOf = ({ ctx, org_id, product_id }: RepositoryToRead) =>
  ctx.inOrg(org_id, async ({ trx }) => {
    const { rows: tasks } = await sql<Waiting>`
      select t.id, t.needs_person_at as since, coalesce(case when v.network = 'github' then v.community end,
        substring(v.url from 'github\\.com/([^/]+/[^/#?]+)')) as list
      from tasks t join venues v on v.id = t.venue_id
      where t.org_id = ${org_id} and t.product_id = ${product_id} and t.kind = 'oss.list_submission'
        and t.state = 'needs_person' and t.queue_group = 'post_by_hand' and t.record_id is null
        and t.needs_person_at <= ${new Date(ctx.clock.now().getTime() - dayMs)}
      order by t.needs_person_at, t.id`.execute(trx);
    const { rows: people } = await sql<{ login: string }>`
      select distinct github_login as login from accounts
      where org_id = ${org_id} and removed_at is null and github_login is not null order by 1`.execute(trx);
    return { tasks, logins: people.map(({ login }) => login) };
  });

export async function findUnreported(at: RepositoryToRead): Promise<void> {
  const { ctx, org_id } = at;
  const { tasks, logins } = await waitingOf(at);
  for (const { id, since, list } of tasks) {
    if (await isRecorded(at, { id, since, list }, logins)) continue;
    if (ctx.clock.now().getTime() - since.getTime() < givesUpAfterMs) continue;
    await ctx.inOrg(org_id, (call) =>
      follow(actOf(call), 'tasks', id, {
        from: ['needs_person'],
        to: 'not_posted',
        set: { not_posted_reason: 'No pull request appeared on the list within seven days' },
        event: 'task.not_posted',
      }),
    );
  }
}

async function isRecorded(
  { ctx, org_id, ask }: RepositoryToRead,
  { id, since, list }: Waiting,
  logins: readonly string[],
): Promise<boolean> {
  if (list === null) return false;
  for (const author of logins) {
    const { pull_requests } = await ask(
      'pull_requests.by_author',
      { repository: list, author, since: since.toISOString() },
      foundShape,
    );
    // One that they opened before the brief was offered is about something else.
    const found = pull_requests.find(({ created_at }) => Date.parse(created_at) >= since.getTime());
    if (found === undefined) continue;
    const answer = await ctx.routes.asSystem({ org_id, kind: ctx.kind }, 'placement.record', {
      task_id: id,
      url: found.url,
      posted_at: found.created_at,
    });
    if (answer.status === 'ok') return true;
    ctx.log.warn({ task_id: id }, 'A pull request on a list was found and could not be recorded');
  }
  return false;
}
