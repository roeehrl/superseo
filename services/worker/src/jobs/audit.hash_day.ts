/**
 * Writes a hash of yesterday's rows of each log beside the backup, where the platform's own database user
 * cannot reach it. A row that is changed or taken away later no longer fits it. Chapter 24 section 13. The
 * last week is made up for when a night was missed, and a hash that is there is never written again.
 */
import { sql } from 'kysely';
import { z } from 'zod';
import { defineJob } from '../define.ts';

export const hashedLogs = ['audit_log', 'access_log', 'mcp_calls', 'security_events'] as const;
export const hashKey = (day: string): string => `log-hashes/${day}.json`;

export default defineJob({
  kind: 'audit.hash_day',
  payload: z.object({}),
  async run({ asSystem, backups, now, signal, log }) {
    for (let ago = 7; ago >= 1; ago -= 1) {
      signal.throwIfAborted();
      const day = new Date(now.getTime() - ago * 86_400_000).toISOString().slice(0, 10);
      const there = await backups.get(hashKey(day));
      if (there !== null) {
        for await (const _ of there.body) break;
        continue;
      }
      const logs = await asSystem(async (trx) => {
        const found: { log: string; rows: number; sha256: string }[] = [];
        for (const name of hashedLogs) {
          const { rows } = await sql<{ row_count: string | number; hash: string }>`
            select row_count, hash from app.log_day_hash(${name}, ${day}::date)`.execute(trx);
          const [row] = rows;
          if (row === undefined) throw new Error(`${name} has no hash`);
          found.push({ log: name, rows: Number(row.row_count), sha256: row.hash });
        }
        return found;
      });
      const body = new TextEncoder().encode(`${JSON.stringify({ day, made_at: now.toISOString(), logs })}\n`);
      await backups.put({ key: hashKey(day), body, content_type: 'application/json' });
      log.info({ day }, 'The logs of a day are hashed');
    }
  },
});
