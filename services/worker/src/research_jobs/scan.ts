/**
 * The Scan of one pair of product type and surface. Chapter 16 section 5.4: proposals to add, edit or merge items.
 * What enters is a proposal with the pages that were opened for it, and never an item.
 */
import type { WriteContext } from '@superseo/api/context';
import { type ItemRow, items } from '@superseo/api/domain/knowledge/item';
import { waitingStates } from '@superseo/api/domain/knowledge/proposals';
import { type KnowledgeSource, knowledgeContentSchema } from '@superseo/api-contract/ops/main/knowledge';
import type { ProductType } from '@superseo/api-contract/ops/main/product';
import { sql } from 'kysely';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import { isLater } from '../reading/index.ts';
import { editOf, howToEdit, knownIn, paceSchema, sayItem, verifyDays, wordsSchema } from './items.ts';
import { type Gathered, gather, report } from './loop.ts';
import { runIdOf } from './model.ts';
import { keepSources } from './pages.ts';
import { queueVenueChecks, readPlaces, sayPlaces } from './places.ts';
import { hasProposed, propose } from './proposals.ts';
import { searchFailed } from './search.ts';
import { howToQuote, isDate, notStanding, quotedSchema, sourcesOf, strengthOf } from './sources.ts';

export interface Pair {
  readonly product_type: ProductType;
  readonly surface: ItemRow['surface'];
  /** The run that an admin started. On the schedule there is none. */
  readonly origin_run_id?: string | undefined;
}

/** What a reviewer can read of one scan. */
const findingsMost = 8;
const itemsMost = 60;

const findingsSchema = z.object({
  findings: z.array(
    z.object({
      do: z.enum(['add', 'edit', 'merge']),
      /** Of an edit and of a merge: the item that stays. */
      knowledge_item_id: z.string().nullable(),
      /** Of a merge: the items that go into it. */
      merges: z.array(z.string()),
      kind: z.enum(['tactic', 'fact', 'warning', 'dated_change']),
      new_words: wordsSchema,
      read_again: paceSchema,
      quotes: z.array(quotedSchema),
      why: z.string(),
      speaks_against: z.string(),
    }),
  ),
  /** The names of places whose own rules or limits a finding is about, from the list. */
  places: z.array(z.string()),
});
type Findings = z.infer<typeof findingsSchema>;
type Finding = Findings['findings'][number];

const how = `Each finding is one change of the shared knowledge, which a person decides about.

- do: "add" for what no item says. "edit" for an item that the pages show to be out of date, incomplete or wrong. "merge" where two or more items say the same: knowledge_item_id is the one that stays, and merges has the others.
- An item is one tactic, fact or warning in a few sentences, with when it works and when it fails. "dated_change" is something that a provider announced for a day, and effective_on is that day.
${howToEdit} For "add", title, summary and statement are never null, and confidence is "high", "medium" or "low".
- read_again: "limits_or_rules" for a provider's limits and rules, "yearly_report" for what rests on yearly reports, and "tactic" for the rest.
${howToQuote}
- why: what speaks for the change, in a few sentences. speaks_against: what speaks against it, and what was not tested.
- places: the names from the list of places whose own rules or limits a finding is about.
- At most ${findingsMost} findings, the strongest first. When nothing is new, findings is empty. That is a normal result.`;

const surfaceWords: Readonly<Record<ItemRow['surface'], string>> = {
  search: 'search engines',
  answers: 'the answers of AI assistants',
  stores: 'app stores and extension stores',
  oss: 'open source hosting and package registries',
  communities: 'communities and social networks',
  outreach: 'outreach by mail and to other publishers',
  measure: 'measuring results',
  knowledge: 'keeping facts about a product',
};

const readPair = (ctx: JobContext, { product_type, surface }: Pair) =>
  ctx.asPlatform(async ({ trx }) => {
    const { rows } = await sql<ItemRow>`select * from ${items} k where k.state <> 'retired'
      and k.surface = ${surface} and (k.product_types = '{}' or ${product_type} = any (k.product_types))
      order by k.last_verified_at nulls first, k.id limit ${itemsMost}`.execute(trx);
    const { rows: waiting } = await sql<{ title: string }>`
      select distinct change -> 'values' ->> 'title' as title from learning_proposals p
        cross join lateral jsonb_array_elements(p.diff -> 'changes') change
      where p.org_id is null and p.target = 'knowledge' and p.state = any (${[...waitingStates]}::text[])
        and change ->> 'action' = 'add' and change -> 'values' ->> 'surface' = ${surface}
      order by 1 limit ${itemsMost}`.execute(trx);
    return { known: rows, waiting: waiting.map(({ title }) => title), places: await readPlaces(trx) };
  });

function mistakesOf(gathered: Gathered, known: ReadonlySet<string>, { findings }: Findings): string[] {
  return findings.flatMap((finding, n) => {
    const name = `Finding ${n + 1}`;
    const wrong = notStanding(gathered, finding.quotes).map((why) => `${name}: ${why}`);
    if (finding.quotes.length === 0) wrong.push(`${name} rests on no quote`);
    const { title, summary, statement, effective_on } = finding.new_words;
    if (finding.do === 'add') {
      if (!title || !summary || !statement) wrong.push(`${name} has no title, summary or statement`);
      if (finding.kind === 'dated_change' && (effective_on === null || !isDate(effective_on)))
        wrong.push(`${name} is a dated change without its day`);
    } else {
      const named = [finding.knowledge_item_id ?? '', ...(finding.do === 'merge' ? finding.merges : [])];
      if (named.some((id) => !known.has(id))) wrong.push(`${name} names an item that is not on the list`);
      if (finding.do === 'merge' && finding.merges.length === 0) wrong.push(`${name} merges nothing`);
    }
    return wrong;
  });
}

const datedIn = (sources: readonly KnowledgeSource[]) => sources.map((source) => ({ ...source }));

async function proposeAdd(
  ctx: WriteContext,
  { product_type, surface }: Pair,
  finding: Finding,
  sources: readonly KnowledgeSource[],
  runId: string,
): Promise<string | null> {
  const { new_words: words, kind } = finding;
  const isDated = kind === 'dated_change';
  const day = words.effective_on;
  if (isDated && (day === null || !isDate(day))) return null;
  const values = knowledgeContentSchema.safeParse({
    key: null,
    kind,
    title: words.title ?? '',
    summary: words.summary ?? '',
    statement: words.statement ?? '',
    works_when: words.works_when ?? '',
    fails_when: words.fails_when ?? '',
    surface,
    product_types: [product_type],
    also_for: [],
    needs: [],
    phase: null,
    route: null,
    text_tier: null,
    mechanism: words.mechanism ?? '',
    mechanism_check: '',
    effort_minutes: null,
    lead_time_days: null,
    gates: [],
    evidence_strength: strengthOf(sources),
    confidence: words.confidence ?? 'low',
    verify_every_days: verifyDays[finding.read_again],
    effective_on: isDated ? day : null,
  });
  if (!values.success || values.data.summary === '' || values.data.statement === '') return null;
  return propose(ctx, {
    kind: isDated ? 'dated_change' : 'add',
    origin: 'scan',
    run_id: runId,
    knowledge_item_id: null,
    changes: [{ action: 'add', values: values.data, sources: datedIn(sources) }],
    note: finding.why,
    weakened_by: finding.speaks_against,
    evidence: datedIn(sources),
  });
}

async function proposeEdit(
  ctx: WriteContext,
  finding: Finding,
  sources: readonly KnowledgeSource[],
  allowed: ReadonlySet<string>,
  runId: string,
): Promise<string | null> {
  const id = finding.knowledge_item_id ?? '';
  if (!allowed.has(id)) return null;
  const known = await knownIn(ctx, id);
  if (known === null || known.item.state === 'retired') return null;
  const isMerge = finding.do === 'merge';
  const others: ItemRow[] = [];
  for (const other of isMerge ? new Set(finding.merges) : []) {
    const found = other === id || !allowed.has(other) ? null : await knownIn(ctx, other);
    if (found !== null && found.item.state !== 'retired') others.push(found.item);
  }
  const edit = editOf(known, finding.new_words, sources);
  // A merge without new words would lose what the others say, so it is no merge.
  if (edit === null || (isMerge && others.length === 0)) return null;
  const isDated = known.item.kind === 'dated_change' && others.every(({ kind }) => kind === 'dated_change');
  return propose(ctx, {
    kind: isDated ? 'dated_change' : isMerge ? 'merge' : 'edit',
    origin: 'scan',
    run_id: runId,
    knowledge_item_id: id,
    changes: [
      {
        action: 'edit',
        knowledge_item_id: id,
        based_on_version: known.item.version,
        values: edit.values,
        sources: edit.sources,
      },
      ...others.map((other) => ({
        action: 'retire' as const,
        knowledge_item_id: other.id,
        based_on_version: other.version,
        reason: 'merged' as const,
        replaced_by: id,
      })),
    ],
    note: finding.why,
    weakened_by: finding.speaks_against,
    evidence: datedIn(sources),
  });
}

export async function scan(ctx: JobContext, pair: Pair): Promise<Later | undefined> {
  const runId = pair.origin_run_id ?? runIdOf(ctx);
  const isDone = await ctx.asPlatform((call) => hasProposed(contextFor(call, ctx), runId));
  if (isDone) return undefined;
  const { known, waiting, places } = await readPair(ctx, pair);
  const type = pair.product_type.replaceAll('_', ' ');
  const gathered = await gather(ctx, {
    question: `What is new, or no longer true, about marketing a product of the type "${type}" through ${surfaceWords[pair.surface]}? Look for tactics with their conditions, rules and limits that a provider changed, warnings, and changes that a provider announced for a date. Compare what the pages say with the items that the platform has.`,
    band: 'market',
    start: [],
    reference: [
      { title: 'the items on this subject', text: known.map(sayItem).join('\n\n') || 'There is none.' },
      { title: 'what waits for a decision already', text: waiting.join('\n') || 'Nothing waits.' },
      { title: 'the places of the rulebook', text: sayPlaces(places) },
    ],
  });
  if (isLater(gathered)) return gathered;
  // Without a search a scan has no page to begin with, and nothing it could say.
  if (gathered.pages.size === 0 && gathered.search_error !== null) {
    return searchFailed(gathered.search_error, ctx.clock.now());
  }
  if (gathered.pages.size === 0) {
    ctx.log.info({ ...pair, unread: gathered.unread.length }, 'The scan opened no page');
    return undefined;
  }
  const ids = new Set(known.map(({ id }) => id));
  const found = await report(ctx, gathered, {
    how,
    output: findingsSchema,
    check: (output) => mistakesOf(gathered, ids, output),
  });
  if (isLater(found)) return found;

  const quoted = found.findings
    .slice(0, findingsMost)
    .flatMap(({ quotes }) => sourcesOf(gathered, quotes).map(({ url }) => url));
  await keepSources(ctx, runId, gathered.pages.values(), quoted);
  const written = await ctx.asPlatform(async (call) => {
    const write = contextFor(call, ctx);
    if (await hasProposed(write, runId)) return { proposed: 0, checks: 0 };
    let proposed = 0;
    for (const finding of found.findings.slice(0, findingsMost)) {
      const sources = sourcesOf(gathered, finding.quotes);
      if (sources.length === 0) continue;
      const id =
        finding.do === 'add'
          ? await proposeAdd(write, pair, finding, sources, runId)
          : await proposeEdit(write, finding, sources, ids, runId);
      if (id !== null) proposed += 1;
    }
    const checks = await queueVenueChecks(call, found.places, places, 'research_finding');
    return { proposed, checks };
  });
  ctx.log.info(
    { ...pair, ...written, dropped: found.findings.length - written.proposed, pages: gathered.pages.size },
    'The scan is over',
  );
  return undefined;
}
