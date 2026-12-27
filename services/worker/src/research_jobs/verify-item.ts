/**
 * The Verify of one item: "still true", an edit, or a proposal to retire. Chapter 16 section 5.4. "Still true" is the
 * one thing a run writes on an item, and it changes no word of it. The same run answers a reviewer's question about a
 * proposal (16 section 10): the pages go to the proposal, which stays what it was.
 */
import {
  diffOfProposal,
  evidenceOf,
  findProposal,
  type StoredProposal,
  waitingStates,
} from '@superseo/api/domain/knowledge/proposals';
import { stored } from '@superseo/api/knowledge';
import { RefusedError } from '@superseo/api-contract/ops';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import { isLater } from '../reading/index.ts';
import {
  editOf,
  howToEdit,
  isContradicted,
  type Known,
  knownIn,
  readItem,
  sayItem,
  wordsSchema,
} from './items.ts';
import { gather, report } from './loop.ts';
import { day, hour, runIdOf } from './model.ts';
import { keepSources } from './pages.ts';
import { hasProposed, propose } from './proposals.ts';
import { searchFailed } from './search.ts';
import {
  howToQuote,
  joined,
  notStanding,
  quotedSchema,
  sourcesOf,
  stampSources,
  standing,
} from './sources.ts';

const startsMost = 6;
/** One that was read so lately was read by the try before this one. */
const justNow = hour;

const verdictSchema = z.object({
  verdict: z.enum(['still_true', 'changed', 'no_longer_true', 'cannot_tell']),
  new_words: wordsSchema,
  /** Of one that is no longer true. */
  because: z.enum(['contradicted', 'rule_changed']).nullable(),
  quotes: z.array(quotedSchema),
  why: z.string(),
  speaks_against: z.string(),
});

const how = `Say whether the item still holds.

- verdict: "still_true" when a page that was read says so. "changed" when its subject is the same and some of its words are not right any more. "no_longer_true" when a stronger page contradicts it, or when the provider changed the rule that it rests on. "cannot_tell" when no page answers.
${howToEdit} All of them are null unless the verdict is "changed".
- because: of "no_longer_true", "contradicted" or "rule_changed". Null otherwise.
${howToQuote} Every verdict except "cannot_tell" has at least one.
- why: what the pages say, in a few sentences. speaks_against: what speaks against it.`;

/**
 * Nothing of an item changes where no page was read. Its date stays, so it is still marked as due, and the daily
 * round has it read again later (./round.ts).
 */
async function verify(ctx: JobContext, known: Known): Promise<Later | undefined> {
  const { item } = known;
  const runId = runIdOf(ctx);
  const isTriggered = await ctx.asPlatform((call) => isContradicted(call, ctx, item.id));
  const gathered = await gather(ctx, {
    question: `Does this item of the knowledge base still hold? Read its sources again first, and then look for something newer.${isTriggered ? ' Results on the platform speak against it, so look for what contradicts it.' : ''}`,
    band: 'fact',
    start: known.sources.slice(0, startsMost).map(({ url }) => url),
    reference: [{ title: 'the item', text: sayItem(item) }],
  });
  if (isLater(gathered)) return gathered;
  if (gathered.pages.size === 0) {
    if (gathered.search_error !== null) return searchFailed(gathered.search_error, ctx.clock.now());
    ctx.log.warn(
      { knowledge_item_id: item.id, unread: gathered.unread },
      'No source of the item was readable',
    );
    return undefined;
  }
  const said = await report(ctx, gathered, {
    how,
    output: verdictSchema,
    check: ({ verdict, quotes }) => [
      ...notStanding(gathered, quotes),
      ...(verdict !== 'cannot_tell' && quotes.length === 0 ? ['The verdict rests on no quote'] : []),
    ],
  });
  if (isLater(said)) return said;
  const quotes = standing(gathered, said.quotes);
  if (said.verdict === 'cannot_tell' || quotes.length === 0) {
    ctx.log.info({ knowledge_item_id: item.id }, 'The pages do not say whether the item holds');
    return undefined;
  }
  const read = sourcesOf(gathered, quotes);
  if (said.verdict === 'still_true') {
    await keepSources(ctx, item.id, gathered.pages.values());
    await ctx.asPlatform(async (call) => {
      const write = contextFor(call, ctx);
      const now = await knownIn(write, item.id);
      // It was retired or written anew meanwhile, and nobody asked whether that holds.
      if (now === null || now.item.state === 'retired' || now.item.version !== item.version) return;
      const at = ctx.clock.now();
      const set = {
        last_verified_at: at,
        verify_due_at: new Date(at.getTime() + item.verify_every_days * day),
      };
      if (now.item.state === 'due') {
        await stampVerified(ctx, call, item.id, set);
      } else {
        await call.trx.updateTable('knowledge_items').set(set).where('id', '=', item.id).execute();
      }
      await stampSources(write, item.id, gathered, read);
    });
    return undefined;
  }

  const urls = read.map(({ url }) => url);
  await keepSources(ctx, runId, gathered.pages.values(), urls);
  await ctx.asPlatform(async (call) => {
    const write = contextFor(call, ctx);
    if (await hasProposed(write, runId)) return;
    const now = await knownIn(write, item.id);
    if (now === null || now.item.state === 'retired' || now.item.version !== item.version) return;
    const edit = said.verdict === 'changed' ? editOf(now, said.new_words, read) : null;
    if (said.verdict === 'changed' && edit === null) return;
    const about = { knowledge_item_id: item.id, based_on_version: item.version };
    const isDated = item.kind === 'dated_change';
    await propose(write, {
      kind: isDated ? 'dated_change' : edit === null ? 'retire' : 'edit',
      origin: isTriggered ? 'triggered' : 'verify',
      run_id: runId,
      knowledge_item_id: item.id,
      changes: [
        edit === null
          ? { action: 'retire', ...about, reason: said.because ?? 'contradicted', replaced_by: null }
          : { action: 'edit', ...about, values: edit.values, sources: edit.sources },
      ],
      note: said.why,
      weakened_by: said.speaks_against,
      evidence: read,
    });
  });
  return undefined;
}

const stampVerified = (
  { ports }: JobContext,
  call: PortCall<Trx>,
  id: string,
  set: Readonly<Record<string, unknown>>,
) => ports.machines.transition(call, { table: 'knowledge_items', id, from: ['due'], to: 'live', set });

export async function verifyItem(ctx: JobContext, id: string): Promise<Later | undefined> {
  const known = await readItem(ctx, id);
  if (known === null || known.item.state === 'retired') return undefined;
  const { state, last_verified_at: last } = known.item;
  if (ctx.attempt > 1 && state === 'live' && last !== null && ctx.now.getTime() - last.getTime() < justNow) {
    return undefined;
  }
  return verify(ctx, known);
}

/* ------------------------------------------------------------------------- the question of a reviewer */

const answerSchema = z.object({ answer: z.string(), quotes: z.array(quotedSchema) });
const howToAnswer = `Answer the question of a reviewer about a change that is proposed. You decide nothing: the reviewer does.

- answer: what the pages say to the question, in a few sentences, or that they do not say it.
${howToQuote} Leave it empty when no page answers.`;

const findWaiting = async (
  ctx: JobContext,
  call: PortCall<Trx>,
  id: string,
): Promise<StoredProposal | null> => {
  try {
    const row = await findProposal(contextFor(call, ctx), id);
    return (waitingStates as readonly string[]).includes(row.state) ? row : null;
  } catch (error) {
    if (error instanceof RefusedError) return null;
    throw error;
  }
};

/** Marks which question an answer is for, so that a second try finds it. */
const answered = (question: string): string => `Asked: ${question.trim().slice(0, 300)}`;

export async function answerQuestion(ctx: JobContext, proposalId: string): Promise<Later | undefined> {
  const proposal = await ctx.asPlatform((call) => findWaiting(ctx, call, proposalId));
  const question = proposal?.question ?? null;
  if (proposal === null || question === null) return undefined;
  const diff = diffOfProposal(proposal);
  if (diff.note.includes(answered(question))) return undefined;
  const evidence = evidenceOf(proposal);
  const itemId = proposal.knowledge_item_id;
  const known = itemId === null ? null : await readItem(ctx, itemId);
  const urls = [...evidence.map(({ url }) => url), ...(known?.sources ?? []).map(({ url }) => url)];
  const gathered = await gather(ctx, {
    question: `A reviewer asks about a proposed change of the knowledge base: ${question}`,
    band: 'fact',
    start: [...new Set(urls.filter((url) => url !== null))].slice(0, startsMost),
    reference: [
      ...(known === null ? [] : [{ title: 'the item', text: sayItem(known.item) }]),
      {
        title: 'what is proposed',
        text: JSON.stringify({ changes: diff.changes, record: diff.record, note: diff.note }, null, 2),
      },
    ],
  });
  if (isLater(gathered)) return gathered;
  if (gathered.pages.size === 0 && gathered.search_error !== null) {
    return searchFailed(gathered.search_error, ctx.clock.now());
  }
  const said = await report(ctx, gathered, {
    how: howToAnswer,
    output: answerSchema,
    check: ({ quotes }) => notStanding(gathered, quotes),
  });
  if (isLater(said)) return said;
  const read = sourcesOf(gathered, said.quotes);
  const urls_read = read.map(({ url }) => url);
  await keepSources(ctx, proposal.origin_run_id ?? proposalId, gathered.pages.values(), urls_read);
  const says = read.length === 0 ? 'No page that was read answers it.' : said.answer.trim();
  await ctx.asPlatform(async (call) => {
    const now = await findWaiting(ctx, call, proposalId);
    if (now === null || now.question !== question) return;
    const before = diffOfProposal(now);
    if (before.note.includes(answered(question))) return;
    const results = evidenceOf(now).filter(({ url }) => url === null);
    const pages = evidenceOf(now).flatMap(({ url, ...rest }) => (url === null ? [] : [{ url, ...rest }]));
    const note = `${answered(question)}\n${says}`.slice(0, 1_200);
    await call.trx
      .updateTable('learning_proposals')
      .set({
        diff: stored({ ...before, note: [before.note.slice(0, 790), note].filter(Boolean).join('\n\n') }),
        evidence: stored([...results, ...joined(pages, read)]),
      })
      .where('id', '=', proposalId)
      .execute();
  });
  return undefined;
}

/** After the last try. Nothing changed, and somebody has to know that the date is only as good as the last reading. */
export function sayUnverified(ctx: JobContext, about: Record<string, unknown>, error: unknown): void {
  const kind = error instanceof GiveUpError ? 'gave_up' : 'failed';
  ctx.log.error({ alert: 'research_failed', level_of_alert: 'warn', ...about, outcome: kind }, String(error));
}
