/**
 * The answer of a chat as it is written, from the worker that runs the agent to the page that shows the thread.
 * Chapter 05 section 5, chapter 22 section 16.3.
 *
 * The parts stand in a list in Redis for as long as a page may come back for them, and a message only says that
 * the list grew. A page that connects late, or again, reads the list from its beginning. What counts is the
 * message in the thread: a list that is lost costs the person the sight of the writing and nothing else.
 */
import type { ApiCaller } from '@superseo/api-contract/ports';
import type { Clock } from '@superseo/api-contract/primitives';
import type { Trx } from '@superseo/db';
import type { Redis } from 'ioredis';
import { createBell } from '../bell.ts';
import { busOf, channelOn, channels } from '../bus.ts';

export type ChatPart =
  | { readonly type: 'text'; readonly text: string }
  /** What was shown before it is void. */
  | { readonly type: 'restart' }
  /** The answer stands in the thread. */
  | { readonly type: 'done' };

/** Longer than an answer takes, with a page that lost its connection in it. */
const keptSeconds = 900;
/** The run is looked at this often while nothing is written: its worker may be gone for good. */
const lookMs = 15_000;

/** For the worker. The parts of one run are added in the order in which this is called. */
export async function announceChatText(
  redis: Redis,
  orgId: string,
  runId: string,
  part: ChatPart,
): Promise<void> {
  const name = channels.chat(orgId, runId);
  await redis
    .multi()
    .rpush(name, JSON.stringify(part))
    .expire(name, keptSeconds)
    .publish(channelOn(redis, name), 'grew')
    .exec();
}

export interface ChatRun {
  readonly hasEnded: boolean;
}

/** The run that answers in a thread which this caller may read, or null. The rows of a private thread are its owner's. */
export async function readChatRun(trx: Trx, orgId: string, runId: string): Promise<ChatRun | null> {
  const run = await trx
    .selectFrom('runs')
    .select(['finished_at', 'trigger_detail'])
    .where('org_id', '=', orgId)
    .where('id', '=', runId)
    .executeTakeFirst();
  const { thread_id: threadId } = (run?.trigger_detail ?? {}) as { thread_id?: unknown };
  if (run === undefined || typeof threadId !== 'string') return null;
  const thread = await trx
    .selectFrom('chat_threads')
    .select('id')
    .where('org_id', '=', orgId)
    .where('id', '=', threadId)
    .executeTakeFirst();
  return thread === undefined ? null : { hasEnded: run.finished_at !== null };
}

export interface FollowChat {
  readonly redis: Redis;
  readonly clock: Clock;
  readonly runId: string;
  readonly signal: AbortSignal;
  /** Reads the run as the caller. It throws where the caller may not read it any more. */
  read(): Promise<ChatRun>;
}

/** Every part from the first one on, until the answer is done. Null: nothing new, and the connection still stands. */
export async function* followChat(
  caller: ApiCaller & { readonly orgId: string },
  { redis, clock, runId, signal, read }: FollowChat,
): AsyncGenerator<ChatPart | null, void, undefined> {
  const name = channels.chat(caller.orgId, runId);
  const bell = createBell(clock);
  const leave = await busOf(redis).subscribe(name, () => bell.ring());
  try {
    let seen = 0;
    for (;;) {
      // Read before the list: what an ended run wrote is in the list by then.
      const { hasEnded } = await read();
      let grew = true;
      while (grew) {
        const parts = await redis.lrange(name, seen, -1);
        seen += parts.length;
        for (const text of parts) {
          const part = JSON.parse(text) as ChatPart;
          yield part;
          if (part.type === 'done') return;
        }
        if (signal.aborted) return;
        if (hasEnded) {
          // It ended with no word about it, or so long ago that the list is gone. The thread has the answer.
          yield { type: 'done' };
          return;
        }
        const heard = await bell.wait(lookMs, signal);
        if (heard === 'ended') return;
        grew = heard === 'rung';
      }
      yield null;
    }
  } finally {
    leave();
  }
}
