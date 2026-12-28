/**
 * The Watch of a dated change: "a changed date, or it happened". Chapter 16 section 5.4. Weekly, and daily in its
 * last 30 days. On the day the items and the entries that depend on it go to review, whatever the pages say.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import { isLater } from '../reading/index.ts';
import { editOf, howToEdit, type Known, knownIn, readItem, sayItem, wordsSchema } from './items.ts';
import { gather, report } from './loop.ts';
import { dayOf, runIdOf } from './model.ts';
import { keepSources } from './pages.ts';
import { placesOfChange, queueVenueChecks, readPlaces } from './places.ts';
import { hasProposed, propose } from './proposals.ts';
import { searchFailed } from './search.ts';
import {
  howToQuote,
  isDate,
  notStanding,
  quotedSchema,
  sourcesOf,
  stampSources,
  standing,
} from './sources.ts';

const startsMost = 6;

const watchSchema = z.object({
  outcome: z.enum(['as_announced', 'moved', 'happened', 'called_off', 'cannot_tell']),
  /** Of one that moved. */
  new_date: z.string().nullable(),
  new_words: wordsSchema,
  quotes: z.array(quotedSchema),
  why: z.string(),
});

const how = `Say what became of the change that was announced.

- outcome: "as_announced" when the pages still name the same day and it is ahead. "moved" when they name another day. "happened" when they say that it took effect. "called_off" when they say that it will not come. "cannot_tell" when no page says any of these.
- new_date: of "moved", the new day, as 2027-01-31. Null otherwise.
${howToEdit} Use them only for "moved", where the item names the day in its words. effective_on stays null.
${howToQuote} Every outcome except "cannot_tell" has at least one, and that of "moved" names the day.
- why: what the pages say, in one or two sentences.`;

/**
 * The design keeps no link from an item to the change it depends on. An item depends on it where it rests on a page
 * on which the change is announced. `since` is the day from which a reading knows of it: the announced one, or an
 * earlier one on which it was seen to have happened.
 */
async function reviewDependents(
  call: PortCall<Trx>,
  { item, sources }: Known,
  since: string,
): Promise<number> {
  const urls = sources.map(({ url }) => url);
  const { rows } = await sql<{ id: string }>`
    select k.id from knowledge_items k where k.id <> ${item.id}::uuid and k.state in ('live', 'due')
      and exists (select from knowledge_sources s where s.item_id = k.id and s.url = any (${urls}::text[]))
      -- One that was read on the day or after it has been reviewed.
      and coalesce((k.last_verified_at at time zone 'UTC')::date < ${since}::date, true)
      and not exists (select from learning_proposals p where p.org_id is null and p.origin = 'verify'
        and p.knowledge_item_id = k.id and (p.created_at at time zone 'UTC')::date >= ${since}::date)
    order by k.id`.execute(call.trx);
  for (const { id } of rows) {
    await call.enqueue({
      kind: 'research.verify',
      payload: { knowledge_item_id: id },
      key: `research.verify:${id}`,
    });
  }
  const places = placesOfChange({ title: item.title, urls }, await readPlaces(call.trx)).filter(
    ({ checked_at }) => checked_at === null || dayOf(checked_at) < since,
  );
  const names = places.map(({ name }) => name);
  return rows.length + (await queueVenueChecks(call, names, places, 'dated_change'));
}

export async function watch(ctx: JobContext, id: string): Promise<Later | undefined> {
  const known = await readItem(ctx, id);
  if (known === null) return undefined;
  const { item, sources } = known;
  if (item.state === 'retired' || item.kind !== 'dated_change' || item.effective_on === null)
    return undefined;
  const runId = runIdOf(ctx);
  const today = dayOf(ctx.now);
  const { effective_on } = item;
  const hasCome = effective_on <= today;
  const isDone = await ctx.asPlatform(async (call) => {
    if (await hasProposed(contextFor(call, ctx), runId)) return true;
    // Before a model is asked, so that a page that does not answer holds no review back.
    if (hasCome) {
      const queued = await reviewDependents(call, known, effective_on);
      ctx.log.info({ knowledge_item_id: id, queued }, 'What depends on the dated change is read again');
    }
    return false;
  });
  if (isDone) return undefined;

  const gathered = await gather(ctx, {
    question: `A change was announced for ${item.effective_on}, and today is ${today}. Is it still planned for that day, was it moved or called off, or has it happened?`,
    band: 'fact',
    start: sources.slice(0, startsMost).map(({ url }) => url),
    reference: [{ title: 'the item', text: sayItem(item) }],
  });
  if (isLater(gathered)) return gathered;
  if (gathered.pages.size === 0) {
    if (gathered.search_error !== null) return searchFailed(gathered.search_error, ctx.clock.now());
    ctx.log.warn({ knowledge_item_id: id, unread: gathered.unread }, 'No page about the change was readable');
    return undefined;
  }
  const said = await report(ctx, gathered, {
    how,
    output: watchSchema,
    check: ({ outcome, new_date, quotes }) => [
      ...notStanding(gathered, quotes),
      ...(outcome !== 'cannot_tell' && quotes.length === 0 ? ['The outcome rests on no quote'] : []),
      ...(outcome === 'moved' && (new_date === null || !isDate(new_date)) ? ['new_date is no day'] : []),
    ],
  });
  if (isLater(said)) return said;
  const read = sourcesOf(gathered, standing(gathered, said.quotes));
  if (said.outcome === 'cannot_tell' || read.length === 0) return undefined;

  if (said.outcome !== 'as_announced') {
    const urls = read.map(({ url }) => url);
    await keepSources(ctx, runId, gathered.pages.values(), urls);
  }
  await ctx.asPlatform(async (call) => {
    const write = contextFor(call, ctx);
    if (await hasProposed(write, runId)) return;
    const now = await knownIn(write, id);
    if (now === null || now.item.state === 'retired' || now.item.version !== item.version) return;
    // "A dated change arrives early: items and entries that depend on it go to review at once" (16 section 20). Once
    // for each proposal that says so: the change is seen again every day until somebody decides about it.
    const arrived = async (proposalId: string | null): Promise<void> => {
      if (proposalId === null || hasCome) return;
      const queued = await reviewDependents(call, now, today);
      ctx.log.info({ knowledge_item_id: id, queued }, 'The dated change came early');
    };
    const about = { knowledge_item_id: id, based_on_version: item.version };
    const base = {
      kind: 'dated_change',
      origin: 'watch',
      run_id: runId,
      knowledge_item_id: id,
      note: said.why,
      evidence: read,
    } as const;
    if (said.outcome === 'as_announced') {
      // The day stands. The pages were read today, and that is all that this says.
      await stampSources(write, id, gathered, read);
    } else if (said.outcome === 'moved') {
      if (said.new_date === null || !isDate(said.new_date)) return;
      const edit = editOf(now, { ...said.new_words, effective_on: said.new_date }, read);
      if (edit?.values.effective_on === undefined) return;
      const proposed = await propose(write, {
        ...base,
        changes: [{ action: 'edit', ...about, values: edit.values, sources: edit.sources }],
      });
      if (said.new_date <= today) await arrived(proposed);
    } else {
      const reason = said.outcome === 'happened' ? 'dated_change_arrived' : 'rule_changed';
      const proposed = await propose(write, {
        ...base,
        changes: [{ action: 'retire', ...about, reason, replaced_by: null }],
      });
      if (said.outcome === 'happened') await arrived(proposed);
    }
  });
  return undefined;
}
