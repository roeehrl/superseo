/** How many calls one agent login holds open at a time. Chapter 24 section 14. */
import { codingAgentRates } from '@superseo/api-contract/manifest/guardrails';
import { refuse } from '@superseo/api-contract/ops';
import type { ApiCaller } from '@superseo/api-contract/ports';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import type { Redis } from 'ioredis';
import { callerKey } from '../pipeline/who.ts';

/** Takes a place unless all are taken. A place that nobody gave back, after a crash, is free at its end. */
const take = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[4]) then return 0 end
redis.call('ZADD', KEYS[1], ARGV[2], ARGV[3])
redis.call('PEXPIRE', KEYS[1], 600000)
return 1`;

export async function hold<Result>(
  parts: { redis: Redis; clock: Clock; ids: IdSource },
  tool: 'wait' | 'watch',
  caller: ApiCaller,
  lastsMs: number,
  work: () => Promise<Result>,
): Promise<Result> {
  if (caller.kind !== 'person_agent') return work();
  const { redis, clock, ids } = parts;
  const key = `hub:held:${tool}:${caller.orgId ?? 'platform'}:${callerKey(caller)}`;
  const place = ids.next();
  const now = clock.now().getTime();
  const most = codingAgentRates.waits_held_most;
  const taken = await redis.eval(take, 1, key, now, now + lastsMs + 10_000, place, most);
  if (Number(taken) === 0) {
    throw refuse.limit(`${most} calls of this login are held open already. Wait until one of them answers.`);
  }
  try {
    return await work();
  } finally {
    await redis.zrem(key, place);
  }
}
