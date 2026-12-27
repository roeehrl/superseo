/**
 * Each ranking update of Google's Search Status Dashboard as a mark that every organization sees. Chapter 09
 * sections 3, 4 and 7, chapter 15 section 3. The mark carries the first and the last day of the rollout, because a
 * verdict about search waits until a week after the last. An update that is only announced is a mark of the day on
 * which Google wrote of it, with a kind of its own, so that a plan holds back no verdict.
 *
 * It is read for the platform and for no organization, so no raw answer is kept: no row would name the file, and nothing
 * would remove it after its time. The address of Google's own entry is on each mark.
 */
import { isConnectorError } from '@superseo/connectors';
import { z } from 'zod';
import { UnreadableError } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { defineJob } from '../define.ts';
import { orWait } from '../github_jobs/reading.ts';

const provider = 'google_search_status';

const updatesSchema = z.array(
  z.object({
    id: z.string(),
    title: z.string(),
    kind: z.enum(['core', 'spam', 'other']),
    announced_on: z.iso.date(),
    starts_on: z.iso.date().nullable(),
    ends_on: z.iso.date().nullable(),
    url: z.url(),
  }),
);
type Update = z.infer<typeof updatesSchema>[number];

interface Mark {
  readonly subject: string;
  readonly kind: string;
  readonly starts_on: string;
  readonly ends_on: string | null;
  readonly note: string;
}

const kinds = { core: 'core_update', spam: 'spam_update', other: 'ranking_update' } as const;

/** Google's own name where it is a name and nothing else. The address of the entry says which update it is. */
const nameOf = ({ title }: Update): string =>
  /^[\p{L}\p{N} .,'()&-]{1,120}$/u.test(title) ? title : 'A ranking update';

const markOf = (update: Update): Omit<Mark, 'subject'> => {
  const { kind, announced_on, starts_on, ends_on, url } = update;
  const note = `${nameOf(update)}. ${url}`;
  if (starts_on === null) {
    return { kind: 'ranking_update_announced', starts_on: announced_on, ends_on: announced_on, note };
  }
  // The days are those of California, and an end before the start would be a slip of the dashboard.
  const ends = ends_on !== null && ends_on < starts_on ? starts_on : ends_on;
  return { kind: kinds[kind], starts_on, ends_on: ends, note };
};

/**
 * Makes what is new and sets right what Google changed since. Answers how many marks it wrote.
 *
 * The table holds one mark for a kind, a subject and a first day. A mark on everything has no subject. Only an update
 * that begins on the day of another one of its kind is told apart, by Google's own id.
 */
const save = (ctx: JobContext, updates: readonly Update[]): Promise<number> =>
  ctx.asPlatform(async ({ trx, ids }) => {
    const rows = await trx
      .selectFrom('annotations')
      .select(['id', 'subject', 'kind', 'starts_on', 'ends_on', 'note'])
      .where('org_id', 'is', null)
      .where('source', '=', provider)
      .forUpdate()
      .execute();
    const known = new Map(rows.map(({ id, ...mark }) => [id, mark as Mark]));
    let written = 0;
    for (const update of updates) {
      const said = markOf(update);
      // The first day and the kind can change from the announcement to the rollout, and the address does not.
      const before = [...known].find(([, { note }]) => note.endsWith(` ${update.url}`));
      const isTaken = [...known].some(
        ([id, { subject, kind, starts_on }]) =>
          id !== before?.[0] && subject === '' && kind === said.kind && starts_on === said.starts_on,
      );
      const mark: Mark = { ...said, subject: isTaken ? update.id : '' };
      if (before === undefined) {
        const id = ids.next();
        await trx
          .insertInto('annotations')
          .values({ id, org_id: null, source: provider, ...mark })
          .execute();
        known.set(id, mark);
      } else {
        const [id, was] = before;
        const isSame = (Object.keys(mark) as (keyof Mark)[]).every((key) => was[key] === mark[key]);
        if (isSame) continue;
        await trx.updateTable('annotations').set(mark).where('id', '=', id).execute();
        known.set(id, mark);
      }
      written += 1;
    }
    return written;
  });

export default defineJob<Record<string, never>>({
  kind: 'collect.search_status',
  payload: z.strictObject({}),
  run: (ctx) =>
    orWait(ctx, async () => {
      const { answer } = await ctx.ports.connectors.host.read(null, {
        provider,
        connection_id: null,
        method: 'ranking_updates',
        args: {},
        signal: ctx.signal,
      });
      const read = updatesSchema.safeParse(answer);
      if (!read.success) {
        const where = read.error.issues[0]?.path.join('.') ?? '';
        throw new UnreadableError(`The answer has another form than expected${where && `, at ${where}`}`);
      }
      const written = await save(ctx, read.data);
      ctx.log.info({ updates: read.data.length, written }, 'The ranking updates are marked');
      return undefined;
    }),
  async gaveUp(ctx, _payload, error) {
    // No record waits for it. Verdicts about search rest on it, so somebody has to know.
    ctx.log.error(
      {
        alert: 'collector_missed_day',
        level_of_alert: 'warn',
        provider,
        error_kind: isConnectorError(error) ? error.kind : null,
      },
      'The ranking updates were not read today',
    );
  },
});
