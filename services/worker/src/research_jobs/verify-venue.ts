/**
 * The check of one rulebook entry. Chapter 16 section 12: tighten first, ask after. The place's own rules pages are
 * read and compared with the entry, field by field.
 *
 *   nothing differs     the entry is verified, the pages are kept, and a report about it is answered
 *   stricter            it holds at once as provisional and waits for a person of the platform. Each organization's
 *                       standing approvals for the place stop by `venue.apply_change`
 *   looser, or neither  it waits for a person and changes nothing
 *   no page readable    the entry is not verified any more
 *
 * Only the pages of the place and the provider's documents can do the first two (./evidence.ts). What any other page
 * says, such as one that an organization reported, waits for a person.
 */
import type { WriteContext } from '@superseo/api/context';
import { isSame, venueDiffShape } from '@superseo/api/domain/venues/entry';
import { captureFolder, columnsOf, comparedWith, type Entry } from '@superseo/api/venues';
import { type VenueEdit, venueEditSchema } from '@superseo/api-contract/ops/admin/venue';
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import { isLater, type ReadPage } from '../reading/index.ts';
import { isSameAddress, networkHostsOf, type PagesOfPlace, pagesOfPlace } from './evidence.ts';
import { type Gathered, gather, pageWith, report } from './loop.ts';
import { dayOf, runIdOf } from './model.ts';
import { type KeptPage, keepPages } from './pages.ts';
import { type CheckReason, changesAhead, placesOfChange, readPlaces } from './places.ts';
import { launchesGoOn } from './round.ts';
import { searchFailed } from './search.ts';

const startsMost = 8;

/** What a rules page can say of an entry. Its name, its hosts and what a session may do there are no rule of a page. */
const checkedFields = {
  listen_route: true,
  post_route: true,
  reply_route: true,
  text_tier: true,
  tier_reason: true,
  self_promotion: true,
  disclosure_maker: true,
  disclosure_ai: true,
  pacing: true,
  account_gates: true,
  rules: true,
  gets_removed: true,
  automation_rule: true,
  account_risk: true,
  links_max: true,
  title_form: true,
  language: true,
} as const;
type Field = keyof typeof checkedFields;
const fieldNames = Object.keys(checkedFields) as Field[];
const entrySchema = z.strictObject(venueEditSchema.shape).pick(checkedFields).partial();

const checkSchema = z.object({
  /** False: no page that was read holds the place's rules. */
  has_rules: z.boolean(),
  /** Only the fields that differ, each whole. */
  entry: entrySchema,
  /** A rule that is new in words alone forbids or asks for something that the entry does not. */
  is_stricter: z.boolean(),
  /** For each field that differs, the words that say so. Where none does, the words that show that the entry holds. */
  quotes: z.array(
    z.object({ field: z.enum(fieldNames as [Field, ...Field[]]), url: z.string(), quote: z.string() }),
  ),
  why: z.string(),
});
type Check = z.infer<typeof checkSchema>;

const how = `Compare what the pages say with the entry of the place, field by field.

- has_rules: true when a page that was read holds the rules of this place, or, for an API route, the provider's documents. A page about something else holds none.
- entry: only the fields in which the pages differ from the entry, each with its whole new value. Leave out every field that the pages confirm, and every field that they do not speak about. When nothing differs it is empty. That is the usual result.
- The routes are "api", "browser", "by_hand" and "none": what the platform may use there to listen, to post and to reply. text_tier is "brief_only" where generated text is not allowed, "assisted_draft" where a person has to write with help, and "draft_ok" where a draft may be used as it is. tier_reason quotes the rule it rests on.
- pacing and account_gates replace the whole of what the entry has, so repeat the limits that still hold. rules is the whole list too: repeat the rules that still hold as the entry has them, and give a new one as the page has it, word for word, with source_url as the page it stands on.
- is_stricter: true when a rule that is new in words forbids or asks for something that the entry does not.
- quotes: for each field in entry at least one passage, copied word for word, with the address of its page. When nothing differs, at least one passage from a page of the place itself that shows a rule as the entry has it, with the field that it confirms.
- Pages of somebody else, such as an article about the place, prove nothing by themselves. Do not mix their passages with those of the place's own pages for one field.
- why: what changed, in one or two sentences.`;

export interface VenueToCheck {
  readonly venue_id: string;
  readonly trigger?: CheckReason | undefined;
}

interface Report {
  readonly id: string;
  readonly url: string | null;
  readonly detail: string;
}
interface Checked {
  readonly entry: Entry;
  readonly reports: readonly Report[];
  readonly trigger: CheckReason;
  readonly every_days: number;
  readonly place: PagesOfPlace;
}

const findEntryOf = (trx: Trx, id: string, lock = false): Promise<Entry | undefined> =>
  trx
    .selectFrom('venues')
    .selectAll()
    .where('id', '=', id)
    .$if(lock, (query) => query.forUpdate())
    .executeTakeFirst();

/** Whoever queued it before its date and did not say why: the records tell. */
function triggerOf(entry: Entry, reports: readonly Report[], given: CheckReason | undefined): CheckReason {
  if (given !== undefined) return given;
  if (reports.length > 0) return 'report';
  const since = entry.last_verified_at === null ? '' : dayOf(entry.last_verified_at);
  const seen = z
    .array(z.looseObject({ kind: z.string(), on: z.string() }))
    .safeParse(entry.observations).data;
  return seen?.some(({ kind, on }) => kind === 'removal' && since !== '' && on >= since)
    ? 'removal'
    : 'schedule';
}

/** "30 for places whose default route is By hand and for any entry with a dated change ahead, 90 for the rest". */
async function everyDaysOf(trx: Trx, entry: Entry): Promise<number> {
  const { verify_every_days: every, post_route } = entry;
  // A number that a person of the platform set by hand is theirs.
  if (every !== 30 && every !== 90) return every;
  if (post_route === 'by_hand') return 30;
  const places = (await readPlaces(trx)).filter(({ id }) => id === entry.id);
  const ahead = await changesAhead(trx);
  return ahead.some((change) => placesOfChange(change, places).length > 0) ? 30 : 90;
}

async function readChecked(
  ctx: JobContext,
  { venue_id, trigger }: VenueToCheck,
  runId: string,
): Promise<Checked | null> {
  return ctx.asPlatform(async ({ trx }) => {
    const entry = await findEntryOf(trx, venue_id);
    if (entry === undefined || (await isChecked(trx, runId))) return null;
    const reports = await trx
      .selectFrom('venue_requests')
      .select(['id', 'url', 'detail'])
      .where('venue_id', '=', venue_id)
      .where('kind', '=', 'report')
      .where('state', '=', 'asked')
      .orderBy('created_at')
      .limit(20)
      .execute();
    return {
      entry,
      reports,
      trigger: triggerOf(entry, reports, trigger),
      every_days: await everyDaysOf(trx, entry),
      place: pagesOfPlace(entry, await networkHostsOf(trx, entry)),
    };
  });
}

const isChecked = async (trx: Trx, runId: string): Promise<boolean> =>
  (await trx
    .selectFrom('venue_verifications')
    .select('id')
    .where('run_id', '=', runId)
    .limit(1)
    .executeTakeFirst()) !== undefined;

const fieldOf = (entry: Entry, field: string): unknown =>
  (entry as unknown as Readonly<Record<string, unknown>>)[field] ?? null;

const sayEntry = (entry: Entry): string =>
  JSON.stringify(
    {
      place: entry.name,
      network: entry.network,
      community: entry.community,
      ...Object.fromEntries(fieldNames.map((field) => [field, fieldOf(entry, field)])),
    },
    null,
    2,
  );

/* -------------------------------------------------------------------------------- what the pages change */

type Quote = Check['quotes'][number];
/** The page that a quote names, where its words stand in it and the page may prove what is asked of it. */
type FindPage = (quote: Pick<Quote, 'url' | 'quote'> & Partial<Pick<Quote, 'field'>>) => ReadPage | undefined;

const textOf = (rule: unknown): string =>
  typeof rule === 'string' ? rule : (z.looseObject({ text: z.string() }).safeParse(rule).data?.text ?? '');
const listOf = (rules: unknown): unknown[] => z.array(z.unknown()).parse(rules ?? []);

/** Rules that the entry has already stand as they are. A new one has to stand in a page that was read. */
function rulesThatStand(entry: Entry, find: FindPage, rules: NonNullable<VenueEdit['rules']>) {
  const held = new Map(listOf(entry.rules).map((rule) => [textOf(rule), rule]));
  return rules.flatMap((rule): unknown[] => {
    const known = held.get(rule.text);
    if (known !== undefined) return [known];
    const { source_url: url } = rule;
    const page = url === undefined ? undefined : find({ url, quote: rule.text });
    return page === undefined ? [] : [{ text: rule.text, source_url: page.url }];
  });
}

/** The fields that differ and whose words stand in a page. */
function changesIn(entry: Entry, check: Check, find: FindPage): Record<string, unknown> {
  const pages = new Map<string, ReadPage>();
  for (const one of check.quotes) {
    const page = find(one);
    if (page !== undefined) pages.set(one.field, page);
  }
  const changes: Record<string, unknown> = {};
  for (const [field, given] of Object.entries(check.entry)) {
    if (given === undefined || !pages.has(field)) continue;
    const value = field === 'rules' ? rulesThatStand(entry, find, check.entry.rules ?? []) : given;
    if (!isSame(fieldOf(entry, field), value)) changes[field] = value;
  }
  const page = pages.get('automation_rule');
  if ('automation_rule' in changes && page !== undefined) {
    changes.automation_rule_read_on = dayOf(page.text.read_at);
  }
  return changes;
}

/** The page of a quote if it is the place's own, or one that the place sent the reader on to. */
const ownPageOf =
  (gathered: Gathered, place: PagesOfPlace): FindPage =>
  (quote) => {
    const page = pageWith(gathered, quote);
    return page !== undefined && isOwnPage(gathered, place, page.url) ? page : undefined;
  };
const isOwnPage = ({ led }: Gathered, { counts }: PagesOfPlace, url: string): boolean =>
  counts(url) ||
  [...led].some(([at, asked]) => isSameAddress(at, url) && asked.some((address) => counts(address)));

const wordFields: ReadonlySet<string> = new Set([
  'rules',
  'tier_reason',
  'gets_removed',
  'automation_rule',
  'automation_rule_read_on',
  'account_risk',
]);
/** What an edit may hold (ops/admin/venue.ts): the length of a text, and the number of rules. */
const wordsMost = 4_000;
const rulesMost = 100;

/**
 * A new text of a field that holds rules in words takes the old one away, and nobody can say by code that nothing
 * was lost with it. So the old words stay beside the new ones until a person has decided about the new text.
 */
function withOldWords(field: string, before: unknown, after: unknown): unknown {
  if (field === 'rules') {
    const held = listOf(before);
    const known = new Set(held.map(textOf));
    return [...held, ...listOf(after).filter((rule) => !known.has(textOf(rule)))];
  }
  if (field === 'automation_rule_read_on' || typeof before !== 'string' || typeof after !== 'string') {
    return after;
  }
  if (before === '' || after.includes(before)) return after;
  return before.includes(after) ? before : `${before}\n${after}`;
}
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * What holds at once and what waits. A looser value is never applied by itself, also where it came with a stricter
 * one: the limits and the gates are told apart one by one.
 */
export function splitChanges(
  entry: Entry,
  changes: Readonly<Record<string, unknown>>,
  isStricterInWords: boolean,
): { tight: Record<string, unknown>; waits: Record<string, unknown> } {
  const tight: Record<string, unknown> = {};
  const waits: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(changes)) {
    if (field === 'pacing' || field === 'account_gates') {
      const before = isObject(fieldOf(entry, field))
        ? (fieldOf(entry, field) as Record<string, unknown>)
        : {};
      const after = isObject(value) ? value : {};
      const strict = { ...before };
      for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (isSame(before[key] ?? null, after[key] ?? null)) continue;
        const one = { ...before, [key]: after[key] };
        if (after[key] === undefined) delete one[key];
        if (comparedWith(entry, { [field]: one }) !== 'tightened') continue;
        if (after[key] === undefined) delete strict[key];
        else strict[key] = after[key];
      }
      if (!isSame(before, strict)) tight[field] = strict;
      if (!isSame(strict, after)) waits[field] = value;
      continue;
    }
    const how = comparedWith(entry, { [field]: value });
    if (how === 'tightened') tight[field] = value;
    else if (how === 'pending' && isStricterInWords && wordFields.has(field)) {
      // The reason of a tier goes where its tier goes (below).
      const whole =
        field === 'tier_reason' && 'text_tier' in changes
          ? value
          : withOldWords(field, fieldOf(entry, field), value);
      const fits = Array.isArray(whole)
        ? whole.length <= rulesMost
        : typeof whole !== 'string' || whole.length <= wordsMost;
      if (fits && !isSame(fieldOf(entry, field), whole)) tight[field] = whole;
      if (!fits || !isSame(whole, value)) waits[field] = value;
    } else waits[field] = value;
  }
  // The reason of a tier says why the tier is what it is, so it goes with it.
  if ('text_tier' in changes && 'tier_reason' in changes) {
    const [from, to] = 'text_tier' in tight ? [waits, tight] : [tight, waits];
    if ('tier_reason' in from) {
      to.tier_reason = from.tier_reason;
      delete from.tier_reason;
    }
  }
  return { tight, waits };
}

/* ------------------------------------------------------------------------------------------- writing it */

interface Finished {
  readonly runId: string;
  readonly trigger: CheckReason;
  readonly pages: readonly KeptPage[];
}

async function writeCheck(
  { trx, now }: WriteContext,
  venueId: string,
  { runId, trigger, pages }: Finished,
  values: {
    readonly result: 'no_change' | 'tightened' | 'loosened' | 'pending' | 'could_not_read';
    readonly diff?: { readonly before: Record<string, unknown>; readonly after: Record<string, unknown> };
    readonly is_applied?: boolean;
  },
): Promise<string> {
  const { result, diff, is_applied = false } = values;
  const { id } = await trx
    .insertInto('venue_verifications')
    .values({
      venue_id: venueId,
      run_id: runId,
      trigger,
      pages_read: json(pages.map((page) => ({ ...page }))),
      result,
      diff: diff === undefined ? null : json(diff as unknown as JsonObject),
      applied_provisionally: is_applied,
      applied_at: is_applied ? now : null,
      finished_at: now,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

/** Writes the event once for the platform and once in every organization with a product tied to the place. */
const tell = ({ trx }: PortCall<Trx>, id: string, event: string, was: string, became: string) =>
  sql`select app.tell_of_venue(${id}::uuid, ${event}, ${was}, ${became}, 'research.verify')`.execute(trx);

const diffFrom = (entry: Entry, after: Record<string, unknown>) => ({
  before: Object.fromEntries(Object.keys(after).map((field) => [field, fieldOf(entry, field)])),
  after,
});

const holdsProvisionally = async (trx: Trx, venueId: string): Promise<boolean> =>
  (await trx
    .selectFrom('venue_verifications')
    .select('id')
    .where('venue_id', '=', venueId)
    .where('applied_provisionally', '=', true)
    .where('decision', 'is', null)
    .limit(1)
    .executeTakeFirst()) !== undefined;

async function verified(
  ctx: JobContext,
  call: PortCall<Trx>,
  { entry, reports, every_days }: Checked,
  finished: Finished,
): Promise<void> {
  const write = contextFor(call, ctx);
  const set = { last_verified_at: write.now, verify_every_days: every_days };
  // A stricter rule of an earlier check is why nothing differs now. It holds until a person has decided about it,
  // and that decision verifies the entry and answers the reports.
  const isOpen = await holdsProvisionally(call.trx, entry.id);
  if (entry.verify_state === 'verified' || isOpen) {
    await call.trx.updateTable('venues').set(set).where('id', '=', entry.id).execute();
  } else {
    await ctx.ports.machines.transition(call, {
      table: 'venues',
      id: entry.id,
      to: 'verified',
      event: 'venue.verified',
      set: { ...set, due_at: null },
    });
    await sql`select app.tell_tied_of_venue(${entry.id}::uuid, 'venue.verified', ${entry.verify_state},
      'verified')`.execute(call.trx);
  }
  // Also where it was verified all the time: a launch waits for a reading that is late enough.
  if (!isOpen) await launchesGoOn(call, entry.id);
  await writeCheck(write, entry.id, finished, { result: 'no_change' });
  if (reports.length > 0 && !isOpen) {
    await sql`select app.answer_venue_requests(${reports.map(({ id }) => id)}::uuid[], ${entry.id}::uuid,
      ${`We read the rules of ${entry.name} again, and its entry stands as it was.`})`.execute(call.trx);
  }
}

/** A stricter rule holds from here on, and the job that carries it into the organizations waits behind this commit. */
async function tighten(
  ctx: JobContext,
  call: PortCall<Trx>,
  entry: Entry,
  after: Record<string, unknown>,
  finished: Finished,
): Promise<Entry> {
  const write = contextFor(call, ctx);
  let state = entry.verify_state;
  if (state === 'verified') {
    // An admin or a finding asked before its date. The entry is due from the moment in which it was seen to be wrong.
    state = 'due';
    await call.trx
      .updateTable('venues')
      .set({ verify_state: state, due_at: write.now })
      .where('id', '=', entry.id)
      .execute();
    await tell(call, entry.id, 'venue.check_due', 'verified', state);
  }
  const id = await writeCheck(write, entry.id, finished, {
    result: 'tightened',
    diff: diffFrom(entry, after),
    is_applied: true,
  });
  const next = await call.trx
    .updateTable('venues')
    .set({
      ...columnsOf(after),
      version: sql<number>`version + 1`,
      provisional_since: sql<Date>`coalesce(provisional_since, ${write.now}::timestamptz)`,
    })
    .where('id', '=', entry.id)
    .returningAll()
    .executeTakeFirstOrThrow();
  await tell(call, entry.id, 'venue.provisional', state, state);
  await call.enqueue({
    kind: 'venue.apply_change',
    payload: { venue_verification_id: id, stage: 'applied' },
    key: `venue.apply_change:${id}:applied`,
  });
  return next;
}

/**
 * One that says the same waits already, or it waits from now on. It writes no event and changes no entry. Where it
 * waits already, the row of this check says what was found and holds no change, so that the queue has it once.
 */
async function putInQueue(
  ctx: JobContext,
  call: PortCall<Trx>,
  entry: Entry,
  after: Record<string, unknown>,
  finished: Finished,
  hasRow: boolean,
): Promise<void> {
  const waiting = await call.trx
    .selectFrom('venue_verifications')
    .select('diff')
    .where('venue_id', '=', entry.id)
    .where('diff', 'is not', null)
    .where('decision', 'is', null)
    .execute();
  const isThere = waiting.some(({ diff }) => isSame(venueDiffShape.parse(diff).after, after));
  if (isThere && hasRow) return;
  await writeCheck(contextFor(call, ctx), entry.id, finished, {
    // One that is stricter comes here where a page of somebody else says it. Accepted, it pauses what a rule of the
    // place would have paused.
    result: comparedWith(entry, after),
    ...(isThere ? {} : { diff: diffFrom(entry, after) }),
  });
}

async function unread(
  ctx: JobContext,
  call: PortCall<Trx>,
  entry: Entry,
  { own }: PagesOfPlace,
  finished: Finished,
): Promise<void> {
  // Of a place without any page, such as the product's own site, none is gone and none asks for a sign-in.
  if (entry.verify_state !== 'unverified' && own.length > 0) {
    await call.trx
      .updateTable('venues')
      .set({ verify_state: 'unverified', due_at: null })
      .where('id', '=', entry.id)
      .execute();
    await tell(call, entry.id, 'venue.unverified', entry.verify_state, 'unverified');
  }
  await writeCheck(contextFor(call, ctx), entry.id, finished, { result: 'could_not_read' });
}

/* ------------------------------------------------------------------------------------------- the check */

/** The page may be there in an hour. The others need a sign-in or a person, or are gone. */
const mayPass: ReadonlySet<string> = new Set(['timeout', 'unreachable']);
export class PagesAwayError extends Error {
  override name = 'PagesAwayError';
}

export async function verifyVenue(ctx: JobContext, asked: VenueToCheck): Promise<Later | undefined> {
  const runId = runIdOf(ctx);
  const checked = await readChecked(ctx, asked, runId);
  if (checked === null) return undefined;
  const { entry, reports, trigger, place } = checked;
  const { own } = place;
  const start = [...own, ...reports.flatMap(({ url }) => url ?? [])];
  const isApi = [entry.listen_route, entry.post_route, entry.reply_route].includes('api');
  const gathered = await gather(ctx, {
    question: `What are the rules of ${entry.name} now, for whoever writes there? Read the place's own rules pages${isApi ? " and the provider's documents of its API" : ''}, and compare them with the entry. The pages of the place that the entry rests on: ${own.join(' ') || 'none'}.`,
    band: 'fact',
    start: [...new Set(start)].slice(0, startsMost),
    reference: [{ title: 'the entry of the rulebook', text: sayEntry(entry) }],
    outside: reports
      .filter(({ detail }) => detail !== '')
      .map(({ detail }) => ({ from: 'a rule as somebody reported it', text: detail })),
  });
  if (isLater(gathered)) return gathered;
  const finished = async (): Promise<Finished> => ({
    runId,
    trigger,
    pages: await keepPages(ctx, `${captureFolder}${entry.id}`, gathered.pages.values()),
  });
  const couldNotRead = async (): Promise<undefined> => {
    assertAnswered(entry, own, gathered);
    await writeUnread(ctx, entry.id, place, await finished());
    return undefined;
  };
  if (gathered.pages.size === 0) {
    if (own.length === 0 && gathered.search_error !== null) {
      return searchFailed(gathered.search_error, ctx.clock.now());
    }
    return couldNotRead();
  }
  const isRead = [...gathered.pages.keys()].some((url) => isOwnPage(gathered, place, url));
  // Before a model is paid: at the next try the place itself may say it.
  if (!isRead) assertAnswered(entry, own, gathered);
  const findOwn = ownPageOf(gathered, place);
  /** A field for which a page of somebody else speaks too is not shown by the place alone. */
  const mixed = ({ quotes }: Check): ReadonlySet<string> =>
    new Set(
      quotes
        .filter((one) => pageWith(gathered, one) !== undefined && findOwn(one) === undefined)
        .map(({ field }) => field),
    );
  const check = await report(ctx, gathered, {
    how,
    output: checkSchema,
    check(form) {
      const { entry: changes, quotes, has_rules } = form;
      const fields = Object.keys(changes);
      const foreign = mixed(form);
      const isOwn = (field: string) =>
        quotes.some((one) => one.field === field && findOwn(one) !== undefined);
      return [
        ...fields
          .filter(
            (field) => !quotes.some((one) => one.field === field && pageWith(gathered, one) !== undefined),
          )
          .map((field) => `No words that stand in a page say that ${field} changed`),
        ...fields
          .filter((field) => foreign.has(field) && isOwn(field))
          .map((field) => `The passages for ${field} mix pages of the place with pages of somebody else`),
        ...(has_rules && isRead && fields.length === 0 && !quotes.some((one) => findOwn(one) !== undefined)
          ? ['Nothing differs, and no passage from a page of the place itself shows that the entry holds']
          : []),
      ];
    },
  });
  if (isLater(check)) return check;
  if (!check.has_rules) return couldNotRead();

  const done = await finished();
  await ctx.asPlatform(async (call) => {
    const now = await findEntryOf(call.trx, entry.id, true);
    if (now === undefined || (await isChecked(call.trx, runId))) return;
    // Compared with the entry as it stands: an admin may have changed it while the pages were read.
    const said = changesIn(now, check, (quote) => pageWith(gathered, quote));
    if (!isRead) {
      await unread(ctx, call, now, place, done);
      if (Object.keys(said).length > 0) await putInQueue(ctx, call, now, said, done, true);
      return;
    }
    if (Object.keys(said).length === 0) {
      const claimed = Object.keys(check.entry).length > 0 && now.version === entry.version;
      const isShown = check.quotes.some((one) => findOwn(one) !== undefined);
      // The run saw a difference that it could not show, or shows nothing. That verifies no entry.
      if (!isShown || (claimed && !isOnlyRepeated(now, check))) {
        await writeCheck(contextFor(call, ctx), now.id, done, { result: 'pending' });
        return;
      }
      await verified(ctx, call, { ...checked, entry: now }, done);
      return;
    }
    const foreign = mixed(check);
    const shown = changesIn(now, check, (quote) =>
      quote.field !== undefined && foreign.has(quote.field) ? undefined : findOwn(quote),
    );
    const { tight, waits } = splitChanges(now, shown, check.is_stricter);
    // What only a page of somebody else says is a proposal, whether it is stricter or not.
    for (const [field, value] of Object.entries(said)) {
      if (!isSame(shown[field], value)) waits[field] = value;
    }
    const isTighter = Object.keys(tight).length > 0;
    const next = isTighter ? await tighten(ctx, call, now, tight, done) : now;
    if (Object.keys(waits).length > 0) await putInQueue(ctx, call, next, waits, done, isTighter);
  });
  return undefined;
}

/** A site that did not answer now may answer at the next try. `gaveUp` says so after the last one. */
function assertAnswered({ name }: Entry, own: readonly string[], { unread: away }: Gathered): void {
  if (away.some(({ reason, url }) => mayPass.has(reason) && own.some((one) => isSameAddress(one, url)))) {
    throw new PagesAwayError(`The rules of ${name} did not answer`);
  }
}

/** Every field that the form names has the value that the entry has. */
const isOnlyRepeated = (entry: Entry, check: Check): boolean =>
  Object.entries(check.entry).every(([field, value]) => isSame(fieldOf(entry, field), value));

async function writeUnread(
  ctx: JobContext,
  venueId: string,
  place: PagesOfPlace,
  finished: Finished,
): Promise<void> {
  await ctx.asPlatform(async (call) => {
    const now = await findEntryOf(call.trx, venueId, true);
    if (now === undefined || (await isChecked(call.trx, finished.runId))) return;
    await unread(ctx, call, now, place, finished);
  });
}

/** After the last try. An entry whose rules nobody could read is not relied on. */
export async function venueGaveUp(ctx: JobContext, asked: VenueToCheck, error: unknown): Promise<void> {
  if (!(error instanceof PagesAwayError)) return;
  const runId = runIdOf(ctx);
  const checked = await readChecked(ctx, asked, runId);
  if (checked === null) return;
  await writeUnread(ctx, asked.venue_id, checked.place, { runId, trigger: checked.trigger, pages: [] });
}
