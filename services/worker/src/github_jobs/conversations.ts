/**
 * Issues, discussions and first pull requests from outside that wait for an answer: `opportunities` with the origin
 * `own`. Chapter 12 section 5.5, chapter 13 section 5.1, chapter 21 section 25.1. The Listener scores each one.
 */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { cancelAbout } from '@superseo/api/domain/release/requests';
import { holdFollowers } from '@superseo/api/domain/tasks_drafts/let-go';
import { readAddress } from '@superseo/api/domain/venues/conversation';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { RepositoryToRead } from './reading.ts';
import { byItsPeople, type Thread, wholeShape } from './threads.ts';

const hourMs = 3_600_000;
const extractMost = 8_000;

interface Place {
  readonly id: string;
  readonly stale_after_hours: number;
}

const keyOf = (thread: Thread): string => readAddress(thread.url).key;

/** The repository has an entry of its own in the rulebook. One that is new is read before anybody answers there. */
async function placeOf(call: PortCall<Trx>, repository: string): Promise<Place> {
  const read = () =>
    call.trx
      .selectFrom('venues')
      .select(['id', 'stale_after_hours'])
      .where('network', '=', 'github')
      .where((eb) => eb(eb.fn<string>('lower', ['community']), '=', repository.toLowerCase()))
      .limit(1)
      .executeTakeFirst();
  const known = await read();
  if (known !== undefined) return known;
  const { rows } = await sql<{ id: string }>`
    select app.venue_provisional('github', ${repository}) as id`.execute(call.trx);
  const id = rows[0]?.id ?? '';
  await call.enqueue({
    kind: 'research.verify',
    payload: { venue_id: id },
    key: `research.verify:${id}`,
  });
  const made = await read();
  if (made === undefined) throw new Error('The entry of the repository was made and is not there');
  return made;
}

/** GitHub's words for somebody who had nothing merged in the repository yet. */
const isFirst = ({ association }: Thread): boolean =>
  ['none', 'first_timer', 'first_time_contributor'].includes(association);

interface OpenOne {
  readonly id: string;
  readonly key: string;
  readonly task_id: string | null;
}

/** Those of these threads that still wait for an answer here, and those that are known at all. */
async function knownOf({ ctx, org_id, product_id }: RepositoryToRead, keys: readonly string[]) {
  return ctx.inOrg(org_id, async ({ trx }) => {
    const { rows } = await sql<OpenOne & { is_open: boolean }>`
      select o.id, o.conversation_key as key, o.state in ('new', 'queued') as is_open,
        (select t.id from tasks t where t.org_id = o.org_id and t.opportunity_id = o.id
          and t.state in ('scheduled', 'preparing', 'needs_person', 'held', 'sending')
          order by t.created_at desc limit 1) as task_id
      from opportunities o where o.org_id = ${org_id} and o.product_id = ${product_id}
        and o.origin = 'own' and o.conversation_key = any(${[...keys]}::text[])`.execute(trx);
    return new Map(rows.map((row) => [row.key, row]));
  });
}

/** It is over, or a member who is no bot said something on it. */
async function isAnswered({ ask, repository }: RepositoryToRead, thread: Thread): Promise<boolean> {
  if (thread.state !== 'open' || thread.is_answered === true) return true;
  // The reviews of a pull request are not in the number of its comments.
  if (thread.comments === 0 && thread.kind !== 'pull_request') return false;
  const whole = await ask(
    thread.kind === 'discussion' ? 'discussion.get' : 'issue.get',
    { repository, number: thread.number },
    wholeShape,
  );
  return whole === null || byItsPeople(whole.comments).length > 0;
}

async function add(at: RepositoryToRead, thread: Thread): Promise<void> {
  const { ctx, org_id, product_id, repository } = at;
  await ctx.inOrg(org_id, async (call) => {
    const now = call.clock.now();
    const place = await placeOf(call, repository);
    const posted_at = new Date(thread.created_at);
    const stale_at = new Date(posted_at.getTime() + place.stale_after_hours * hourMs);
    if (stale_at <= now) return;
    const made = await call.trx
      .insertInto('opportunities')
      .values({
        id: call.ids.next(),
        org_id,
        product_id,
        venue_id: place.id,
        url: thread.url,
        conversation_key: keyOf(thread),
        origin: 'own',
        title: thread.title,
        extract: thread.body.slice(0, extractMost),
        author_handle: thread.author,
        posted_at,
        seen_at: now,
        stale_at,
      })
      .onConflict((oc) => oc.columns(['org_id', 'product_id', 'conversation_key']).doNothing())
      .returning('id')
      .executeTakeFirst();
    if (made === undefined) return;
    await call.emit({
      name: 'opportunity.found',
      record: { kind: 'opportunity', id: made.id },
      product_id,
      state_after: 'new',
    });
    await call.enqueue({
      kind: 'listen.conversation',
      payload: { opportunity_id: made.id },
      key: `listen.conversation:${made.id}`,
    });
  });
}

const reason = 'It was answered or closed on GitHub';
const openTasks = ['scheduled', 'preparing', 'needs_person', 'held'] as const;

/**
 * Nobody has to answer it any more, so the task that was made for it ends with it, as with a plan item that went away.
 * One whose answer is on its way at this moment is left alone: its placement closes the conversation then.
 */
async function end({ ctx, org_id }: RepositoryToRead, open: OpenOne): Promise<void> {
  await ctx.inOrg(org_id, async (inner) => {
    const call = { ...inner, orgId: org_id };
    const row = await call.trx
      .selectFrom('opportunities')
      .select('state')
      .where('org_id', '=', org_id)
      .where('id', '=', open.id)
      .forUpdate()
      .executeTakeFirst();
    if (row?.state !== 'new' && row?.state !== 'queued') return;
    const { task_id } = open;
    if (task_id !== null) {
      const task = await call.trx
        .selectFrom('tasks')
        .select('state')
        .where('org_id', '=', org_id)
        .where('id', '=', task_id)
        .forUpdate()
        .executeTakeFirst();
      if (task?.state === 'sending') return;
      if (openTasks.some((state) => state === task?.state)) {
        await cancelAbout(actOf(call), { task_id }, { reason });
        await follow(actOf(call), 'tasks', task_id, {
          from: openTasks,
          to: 'cancelled',
          set: { cancel_reason: reason },
          event: 'task.cancelled',
          params: { reason },
        });
        await holdFollowers(actOf(call), [task_id]);
      }
    }
    await ctx.ports.machines.transition(call, { table: 'opportunities', id: open.id, to: 'expired' });
  });
}

/** `threads`: those that changed since the last reading. */
export async function followConversations(at: RepositoryToRead, threads: readonly Thread[]): Promise<void> {
  const { ctx, org_id, repository } = at;
  const theirs = threads.filter((thread) => thread.is_outside && !thread.author_is_bot);
  if (theirs.length === 0) return;
  const known = await knownOf(at, theirs.map(keyOf));
  const hours = await ctx.inOrg(org_id, async ({ trx }) => {
    const row = await trx
      .selectFrom('venues')
      .select('stale_after_hours')
      .where('network', '=', 'github')
      .where((eb) => eb(eb.fn<string>('lower', ['community']), '=', repository.toLowerCase()))
      .executeTakeFirst();
    return row?.stale_after_hours ?? 48;
  });
  const from = ctx.clock.now().getTime() - hours * hourMs;
  for (const thread of theirs) {
    const one = known.get(keyOf(thread));
    if (one !== undefined) {
      if (one.is_open && (await isAnswered(at, thread))) await end(at, one);
      continue;
    }
    // A pull request of somebody who had one merged before is the review's, and no conversation to answer.
    if (thread.kind === 'pull_request' && !isFirst(thread)) continue;
    if (Date.parse(thread.created_at) <= from || (await isAnswered(at, thread))) continue;
    await add(at, thread);
  }
}
