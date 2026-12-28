/** Rate limits in Redis: a bucket for each caller that fills at the limit's pace. Chapter 24 section 14. */
import type { RateLimit, RatePort, RateTaken } from '@superseo/api-contract/ports';
import type { Clock } from '@superseo/api-contract/primitives';

/** The one command that is needed of the client: `ioredis` has it. */
export interface RedisScripts {
  eval(script: string, keys: number, ...args: (string | number)[]): Promise<unknown>;
}

/** Takes one from the bucket, and answers 0, or the milliseconds until there is one. */
const take = `
local held = redis.call('HMGET', KEYS[1], 'left', 'at')
local burst, pace, now = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
local left = tonumber(held[1]) or burst
local at = tonumber(held[2]) or now
left = math.min(burst, left + math.max(0, now - at) * pace)
local wait = 0
if left >= 1 then left = left - 1 else wait = math.ceil((1 - left) / pace) end
redis.call('HSET', KEYS[1], 'left', tostring(left), 'at', math.max(now, at))
redis.call('PEXPIRE', KEYS[1], math.ceil(burst / pace) + 1000)
return wait`;

export function createRates(options: { redis: RedisScripts; clock: Pick<Clock, 'now'> }): RatePort {
  const { redis, clock } = options;
  return {
    async take(limit: RateLimit, who: string): Promise<RateTaken> {
      const now = clock.now().getTime();
      const wait = await redis.eval(
        take,
        1,
        `rate:${limit.name}:${who}`,
        limit.burst ?? limit.amount,
        limit.amount / limit.per_ms,
        now,
      );
      return Number(wait) === 0 ? { ok: true } : { ok: false, retry_at: new Date(now + Number(wait)) };
    },
  };
}
