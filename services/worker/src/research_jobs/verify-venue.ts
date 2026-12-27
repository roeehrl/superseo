/**
 * The check of one rulebook entry. Chapter 16 section 12: tighten first, ask after. The place's own rules pages are
 * read and compared with the entry, field by field.
 *
 *   nothing differs     the entry is verified, the pages are kept, and a report about it is answered
 *   stricter            it holds at once as provisional and waits for a person of the platform. Each organization's
 *                       standing approvals for the place stop by `venue.apply_change`
 *   looser, or neither  it waits for a person and changes nothing
 *   no page readable    the entry is not verified any more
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
import { isLater } from '../reading/index.ts';
import { type Gathered, gather, pageWith, report } from './loop.ts';
import { dayOf, runIdOf } from './model.ts';
import { type KeptPage, keepPages } from './pages.ts';
import { type CheckReason, changesAhead, placesOfChange, readPlaces } from './places.ts';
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
  /** For each field that differs, the words that say so. */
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
- pacing and account_gates replace the whole of what the entry has, so repeat the limits that still hold. rules is the whole list too: a rule as the page has it, word for word, with source_url as the page it stands on.
- is_stricter: true when a rule that is new in words forbids or asks for something that the entry does not.
- quotes: for each field in entry at least one passage, copied word for word, with the address of its page.
- why: what changed, in one or two sentences.`;

type Trigger = CheckReason | 'schedule' | 'report' | 'removal';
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
  readonly trigger: Trigger;
  readonly every_days: number;
}

const findEntryOf = (trx: Trx, id: string, lock = false): Promise<Entry | undefined> =>
  trx
    .selectFrom('venues')
    .selectAll()
    .where('id', '=', id)
    .$if(lock, (query) => query.forUpdate())
    .executeTakeFirst();

/** Whoever queued it for another reason than its date did not always say so. The records tell. */
function triggerOf(entry: Entry, reports: readonly Report[], given: CheckReason | undefined): Trigger {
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

const ruleUrls = (entry: Entry): string[] =>
  z
    .array(z.unknown())
    .parse(entry.rules)
    .flatMap((rule) => z.looseObject({ source_url: z.url() }).safeParse(rule).data?.source_url ?? []);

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

/** Rules that the entry has already stand as they are. A new one has to stand in a page that was read. */
function rulesThatStand(entry: Entry, gathered: Gathered, rules: NonNullable<VenueEdit['rules']>) {
  const textOf = (rule: unknown) =>
    typeof rule === 'string' ? rule : (z.looseObject({ text: z.string() }).safeParse(rule).data?.text ?? '');
  const held = new Map(
    z
      .array(z.unknown())
      .parse(entry.rules)
      .map((rule) => [textOf(rule), rule]),
  );
  return rules.flatMap((rule): unknown[] => {
    const known = held.get(rule.text);
    if (known !== undefined) return [known];
    const { source_url: url } = rule;
    const page = url === undefined ? undefined : pageWith(gathered, { url, quote: rule.text });
    return page === undefined ? [] : [{ text: rule.text, source_url: page.url }];
  });
}

/** The fields that differ and whose words stand in a page. */
function changesIn(entry: Entry, gathered: Gathered, check: Check): Record<string, unknown> {
  const quoted = new Set(
    check.quotes.filter((one) => pageWith(gathered, one) !== undefined).map(({ field }) => field),
  );
  const changes: Record<string, unknown> = {};
  for (const [field, given] of Object.entries(check.entry)) {
    if (given === undefined || !quoted.has(field as Field)) continue;
    const value = field === 'rules' ? rulesThatStand(entry, gathered, check.entry.rules ?? []) : given;
    if (!isSame(fieldOf(entry, field), value)) changes[field] = value;
  }
  if ('automation_rule' in changes) {
    const [page] = gathered.pages.values();
    changes.automation_rule_read_on = page === undefined ? null : dayOf(page.text.read_at);
  }
  return changes;
}

const wordFields: ReadonlySet<string> = new Set([
  'rules',
  'tier_reason',
  'gets_removed',
  'automation_rule',
  'automation_rule_read_on',
  'account_risk',
]);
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
    else if (how === 'pending' && isStricterInWords && wordFields.has(field)) tight[field] = value;
    else waits[field] = value;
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
  readonly trigger: Trigger;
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

async function verified(
  ctx: JobContext,
  call: PortCall<Trx>,
  { entry, reports, every_days }: Checked,
  finished: Finished,
): Promise<void> {
  const write = contextFor(call, ctx);
  const set = { last_verified_at: write.now, verify_every_days: every_days };
  if (entry.verify_state === 'verified') {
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
  await writeCheck(write, entry.id, finished, { result: 'no_change' });
  if (reports.length > 0) {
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

/** One that says the same waits already, or it waits from now on. It writes no event and changes no entry. */
async function putInQueue(
  ctx: JobContext,
  call: PortCall<Trx>,
  entry: Entry,
  after: Record<string, unknown>,
  finished: Finished,
): Promise<void> {
  const waiting = await call.trx
    .selectFrom('venue_verifications')
    .select('diff')
    .where('venue_id', '=', entry.id)
    .where('diff', 'is not', null)
    .where('decision', 'is', null)
    .execute();
  const isThere = waiting.some(({ diff }) => isSame(venueDiffShape.parse(diff).after, after));
  if (isThere) return;
  const compared = comparedWith(entry, after);
  await writeCheck(contextFor(call, ctx), entry.id, finished, {
    result: compared === 'loosened' ? 'loosened' : 'pending',
    diff: diffFrom(entry, after),
  });
}

async function unread(ctx: JobContext, call: PortCall<Trx>, entry: Entry, finished: Finished): Promise<void> {
  if (entry.verify_state !== 'unverified') {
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
  const { entry, reports, trigger } = checked;
  const own = [...new Set([...(entry.url === null ? [] : [entry.url]), ...ruleUrls(entry)])];
  const start = [...own, ...reports.flatMap(({ url }) => url ?? [])];
  const isApi = [entry.listen_route, entry.post_route, entry.reply_route].includes('api');
  const gathered = await gather(ctx, {
    question: `What are the rules of ${entry.name} now, for whoever writes there? Read the place's own rules pages${isApi ? " and the provider's documents of its API" : ''}, and compare them with the entry.`,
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
    // A site that did not answer now may answer at the next try. `gaveUp` says so after the last one.
    if (gathered.unread.some(({ reason, url }) => mayPass.has(reason) && own.includes(url))) {
      throw new PagesAwayError(`The rules of ${entry.name} did not answer`);
    }
    await writeUnread(ctx, entry.id, await finished());
    return undefined;
  };
  if (gathered.pages.size === 0) {
    if (own.length === 0 && gathered.search_error !== null) {
      return searchFailed(gathered.search_error, ctx.clock.now());
    }
    return couldNotRead();
  }
  const check = await report(ctx, gathered, {
    how,
    output: checkSchema,
    check: ({ entry: changes, quotes }) => {
      const missing = Object.keys(changes).filter(
        (field) => !quotes.some((one) => one.field === field && pageWith(gathered, one) !== undefined),
      );
      return missing.map((field) => `No words that stand in a page say that ${field} changed`);
    },
  });
  if (isLater(check)) return check;
  if (!check.has_rules) return couldNotRead();

  const done = await finished();
  await ctx.asPlatform(async (call) => {
    const now = await findEntryOf(call.trx, entry.id, true);
    if (now === undefined || (await isChecked(call.trx, runId))) return;
    // Compared with the entry as it stands: an admin may have changed it while the pages were read.
    const changes = changesIn(now, gathered, check);
    if (Object.keys(changes).length === 0) {
      const claimed = Object.keys(check.entry).length > 0 && now.version === entry.version;
      // The run saw a difference that it could not show. That is no reading that finds nothing changed.
      if (claimed && !isOnlyRepeated(now, check)) {
        await writeCheck(contextFor(call, ctx), now.id, done, { result: 'pending' });
        return;
      }
      await verified(ctx, call, { ...checked, entry: now }, done);
      return;
    }
    const { tight, waits } = splitChanges(now, changes, check.is_stricter);
    const next = Object.keys(tight).length === 0 ? now : await tighten(ctx, call, now, tight, done);
    if (Object.keys(waits).length > 0) await putInQueue(ctx, call, next, waits, done);
  });
  return undefined;
}

/** Every field that the form names has the value that the entry has. */
const isOnlyRepeated = (entry: Entry, check: Check): boolean =>
  Object.entries(check.entry).every(([field, value]) => isSame(fieldOf(entry, field), value));

async function writeUnread(ctx: JobContext, venueId: string, finished: Finished): Promise<void> {
  await ctx.asPlatform(async (call) => {
    const now = await findEntryOf(call.trx, venueId, true);
    if (now === undefined || (await isChecked(call.trx, finished.runId))) return;
    await unread(ctx, call, now, finished);
  });
}

/** After the last try. An entry whose rules nobody could read is not relied on. */
export async function venueGaveUp(ctx: JobContext, asked: VenueToCheck, error: unknown): Promise<void> {
  if (!(error instanceof PagesAwayError)) return;
  const runId = runIdOf(ctx);
  const checked = await readChecked(ctx, asked, runId);
  if (checked === null) return;
  await writeUnread(ctx, asked.venue_id, { runId, trigger: checked.trigger, pages: [] });
}
