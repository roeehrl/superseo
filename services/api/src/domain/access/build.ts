/** The build's own record, as the screen Operations shows it. Chapter 18b section 4.3, chapter 26 section 3. */
import type { ReadContext } from '../../context.ts';

/** The release of the servers that was recorded last. A rollback is a release too: its build is the older one. */
export async function buildOf(ctx: ReadContext) {
  const row = await ctx.trx
    .selectFrom('releases')
    .select(['version', 'commit_sha', 'released_at', 'parity_passed_at'])
    .where('kind', '=', 'server')
    .orderBy('released_at', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row ?? null;
}
