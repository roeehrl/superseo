/**
 * The numbers that exist only on the screen of a console, once a week, on a reading day and on the day an experiment
 * may be read. Chapter 04 section 5, chapter 09 sections 4 and 9, chapter 10 section 4.4, chapter 11 sections 4.3,
 * 4.6 and 5.3. An Operator reads each screen as the signed-in user, code checks what it says, and the picture of the
 * screen is kept beside it. Which consoles there are follows from the account, and which screens from the product.
 *
 * A hand-off that nobody takes is tried again at most 3 times. Then a task says that the source waits for a person,
 * and its numbers keep their last day. A screen that could not be read holds up no other.
 */
import { hostsOf, readPlaces } from '@superseo/api/domain/browser/places';
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { letGo } from '@superseo/api/domain/tasks_drafts/let-go';
import { raiseTask } from '@superseo/api/machines';
import { experimentDays, recordResult } from '@superseo/api/stores';
import { orgFileKey, type PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { isListed } from '@superseo/guardrails/browser';
import { sql } from 'kysely';
import { takePicture } from '../agent_reading_jobs/picture.ts';
import {
  type Console,
  consoles,
  goalOf,
  pointsOf,
  type ScreenKey,
  type ScreenValue,
  understand,
} from '../agent_reading_jobs/screens.ts';
import { asSupervisor } from '../agent_reading_jobs/supervisor.ts';
import { runOf } from '../agent_runs/index.ts';
import { addDays } from '../api.ts';
import { annotate, type CollectorRun, collectNumbers, UnreadableError } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { type AnyJob, GiveUpError, type JobDefinition, type Later, later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import { isLater, type OperatorFound, readWithOperator } from '../reading/index.ts';
import { openRunOf, putSettings } from '../search_numbers_jobs/rows.ts';

const kind = 'collect.console_screen';
const hour = 3_600_000;
const triesMost = 3;
/** A person who could not take the hand-off within its hour may come some hours later. */
const afterLapseMs = 4 * hour;
/** How long a reading waits for its first Operator before a person is told what holds it. */
const startsWithinMs = 48 * hour;
/** Why the tasks of search stand still, as the calendar shows it (09 section 9). */
const actionReason = 'Search Console shows a manual action or a security issue.';

interface Experiment {
  readonly id: string;
  readonly locale: string;
  readonly element: string;
  readonly read_after: string;
}
interface Work {
  readonly console: Console;
  readonly screen: ScreenKey;
  /** What it is about: the property, the app, or the experiment. */
  readonly subject: string;
  readonly experiment: Experiment | null;
}
interface Read<Key extends ScreenKey = ScreenKey> {
  readonly work: Work & { readonly screen: Key };
  readonly value: ScreenValue<Key>;
  readonly file_id: string;
  readonly operator_run_id: string;
}
interface Missed {
  readonly work: Work;
  readonly why: string;
}
interface Answer {
  readonly read: readonly Read[];
  readonly missed: readonly Missed[];
}

const nameOf = ({ console, screen, experiment }: Work): string =>
  `${console.name}, ${screen.replaceAll('_', ' ')}${experiment === null ? '' : ` ${experiment.element}`}`;
const today = (ctx: JobContext): string => ctx.clock.now().toISOString().slice(0, 10);

/** The screens that this account can show of this product. */
function plan(run: CollectorRun): Promise<{ run_id: string; since: Date; account_id: string; all: Work[] }> {
  const { ctx, org_id, product_id, source, account_id } = run;
  return ctx.inOrg(org_id, async (call) => {
    const { trx } = call;
    const account =
      account_id === null
        ? undefined
        : await trx
            .selectFrom('accounts')
            .select(['id', 'venue_id'])
            .where('org_id', '=', org_id)
            .where('id', '=', account_id)
            .where('removed_at', 'is', null)
            .executeTakeFirst();
    if (account === undefined) throw new GiveUpError('The source names no account that is signed in there');
    const hosts = (await readPlaces({ trx }, [account.venue_id])).flatMap(hostsOf);
    const own = consoles.filter(({ host }) => isListed(host, hosts));
    if (own.length === 0) throw new GiveUpError('The place of its account is none of the consoles');
    const sources = await trx
      .selectFrom('product_sources')
      .select(['kind', 'url', 'store', 'store_item_id'])
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .where('kind', 'in', ['site', 'store_listing'])
      .where('removed_at', 'is', null)
      .orderBy('created_at')
      .execute();
    const { rows: experiments } = await sql<Experiment & { store: string }>`
      select id, store, locale, element, read_after::text from store_experiments
      where org_id = ${org_id} and product_id = ${product_id} and state in ('running', 'ended')
        and result is null and read_after <= ${today(ctx)}::date order by started_at, id`.execute(trx);
    const all = own.flatMap((console): Work[] => {
      const about = sources.find((one) =>
        console.of === 'site' ? one.kind === 'site' : one.store === console.of,
      );
      const subject = about === undefined ? null : console.of === 'site' ? about.url : about.store_item_id;
      if (subject === null) return [];
      return console.screens.flatMap((screen): Work[] =>
        screen !== 'experiment'
          ? [{ console, screen, subject, experiment: null }]
          : experiments
              .filter(({ store }) => store === console.of)
              .map(({ store: _store, ...experiment }) => ({
                console,
                screen,
                subject: `the app ${subject}, the listing in ${experiment.locale}, and the test of its ${experiment.element.replaceAll('_', ' ')}`,
                experiment,
              })),
      );
    });
    const run_id = await openRunOf(call, source.id);
    if (run_id === null) throw new Error('The run of the collector is not open');
    const { created_at: since } = await trx
      .selectFrom('collector_runs')
      .select('created_at')
      .where('org_id', '=', org_id)
      .where('id', '=', run_id)
      .executeTakeFirstOrThrow();
    return { run_id, since, account_id: account.id, all };
  });
}

/**
 * How the session of an Operator and its run ended. An Operator closes its session itself. One that it left open is
 * closed here, because an account has one live session, and the next screen and the picture need it.
 */
async function endOf(ctx: JobContext, org_id: string, run_id: string) {
  const { rows } = await ctx.inOrg(org_id, ({ trx }) =>
    sql<{
      state: string;
      ended_at: Date | null;
      end_reason: string | null;
      session_id: string | null;
      session_state: string | null;
    }>`
      select r.state, coalesce(s.ended_at, r.finished_at) as ended_at, s.end_reason, s.id as session_id,
        s.state as session_state
      from runs r
        left join run_content c on c.org_id = r.org_id and c.run_id = r.id and c.kind = 'job'
          and c.content -> 'request' is not null and not c.is_shadow
        left join browser_sessions s on s.org_id = r.org_id
          and s.id::text = c.content -> 'request' -> 'brief' ->> 'session_id'
      where r.org_id = ${org_id} and r.id = ${run_id}
      order by s.id nulls last limit 1`.execute(trx),
  );
  const [end] = rows;
  if (end?.session_id != null && ['queued', 'starting', 'running'].includes(end.session_state ?? '')) {
    const answer = await ctx.routes.asSystem({ org_id, kind }, 'browser.session_close', {
      session_id: end.session_id,
      note: 'Its Operator had ended',
    });
    if (answer.status === 'refused') ctx.log.info({ run_id }, 'The session of an Operator is not closed');
  }
  return end;
}

type Seen =
  | { readonly found: OperatorFound; readonly run_id: string }
  | { readonly missed: string }
  /** Nothing more can be read with this account before somebody acts. */
  | { readonly over: string }
  | Later;

/** One screen, read by an Operator. A hand-off that lapsed is tried again some hours later. */
async function readScreen(
  { ctx, org_id, product_id }: CollectorRun,
  { account_id, key, goal, since }: { account_id: string; key: string; goal: string; since: Date },
): Promise<Seen> {
  for (let n = 1; ; n += 1) {
    const got = await readWithOperator(ctx, { org_id, product_id, account_id, goal, key: `${key}:${n}` });
    if (isLater(got)) {
      // A switch that stays off, or an account that may open no browser where it is signed in, never ends by waiting.
      const isOld = ctx.clock.now().getTime() - since.getTime() >= startsWithinMs;
      const isIdle = isOld && (await ctx.inOrg(org_id, (call) => runOf(call, `${key}:${n}`))) === null;
      return isIdle ? { over: got.because } : got;
    }
    if (got.run_id === null) return { over: 'refused' in got ? got.refused : 'No Operator started' };
    const end = await endOf(ctx, org_id, got.run_id);
    if ('found' in got && got.found.outcome === 'goal_met') return got;
    const why = 'found' in got ? got.found.why : got.refused;
    const lapsed = end?.end_reason === 'handoff_lapsed' || end?.end_reason === 'person_idle';
    if (!lapsed && !('found' in got && got.found.outcome === 'needs_person')) {
      if (end?.end_reason === 'signed_out')
        return { over: 'The account is signed out. A person signs in first' };
      return end?.state === 'stopped' || end?.state === 'stopped_budget' ? { over: why } : { missed: why };
    }
    if (n === triesMost)
      return { over: `Nobody took the hand-off, ${triesMost} times. It waits for a person` };
    const again = new Date((end?.ended_at ?? ctx.clock.now()).getTime() + afterLapseMs);
    if (again > ctx.clock.now()) return later(again, 'Nobody took the hand-off');
  }
}

/** A manual action stops the tasks of search, and the supervisor asks a person (09 section 9). */
async function tellOfAction(
  { ctx, org_id, product_id }: CollectorRun,
  { operator_run_id, value }: Read<'manual_actions'>,
) {
  const { manual_actions: actions, security_issues: issues } = value;
  if (actions.length + issues.length === 0) return;
  const answer = await ctx.routes.asAgent(
    { org_id, run_id: operator_run_id, agent_type: 'supervisor', product_id },
    'manual_action',
    'chat.thread_open',
    {
      subject: 'search.manual_action',
      anchor: { kind: 'product', id: product_id },
      title: 'Search Console reports an action against the site',
      body: `Search Console shows ${actions.length} manual actions and ${issues.length} security issues for the site. The tasks of search are held until it shows none. Only a person can read the report, decide what is done about it and ask Google to look again: open Search Console, then Security and manual actions.`,
    },
  );
  if (answer.status !== 'ok') {
    ctx.log.error({ org_id, product_id, answer }, 'Nobody was told of a manual action');
  }
}

async function readAll(run: CollectorRun): Promise<Answer | Later> {
  const { ctx, org_id, product_id } = run;
  const { run_id, since, account_id, all } = await plan(run);
  const read: Read[] = [];
  const missed: Missed[] = [];
  const parts: string[] = [];
  let bytes = 0;
  const folder = `console_screen/${run_id}`;
  const store = async (name: string, content: object) => {
    const key = orgFileKey(org_id, 'raw', `${folder}/${name}.json`);
    const body = Buffer.from(JSON.stringify(content));
    await ctx.ports.files.put({ key, body, content_type: 'application/json' });
    bytes += body.length;
    return key;
  };
  let over: string | null = null;
  for (const work of all) {
    if (over !== null) {
      missed.push({ work, why: over });
      continue;
    }
    const { console, screen, subject, experiment } = work;
    const name = experiment === null ? `${console.key}-${screen}` : `${console.key}-${experiment.id}`;
    const goal = goalOf(screen, console, subject);
    const key = `${kind}:${run_id}:${name}`;
    const seen = await readScreen(run, { account_id, key, goal, since });
    if (isLater(seen)) return seen;
    if ('over' in seen) over = seen.over;
    if (!('found' in seen)) {
      missed.push({ work, why: 'over' in seen ? seen.over : seen.missed });
      continue;
    }
    const { found, run_id: operator_run_id } = seen;
    const address = found.url ?? `https://${console.host}/`;
    const picture = await takePicture(ctx, {
      org_id,
      product_id,
      account_id,
      run_id: operator_run_id,
      address,
      name: `${nameOf(work)}, ${today(ctx)}.png`,
      key: `${folder}/${name}.png`,
    });
    if (isLater(picture)) return picture;
    // Before anything reads it: also what makes no sense is kept, with the picture it was read from.
    const file_id = 'file_id' in picture ? picture.file_id : null;
    parts.push(
      await store(name, {
        request: { method: 'SCREEN', url: address, body: { goal } },
        response: {
          status: 200,
          headers: {},
          json: { ...found, screenshot_file_id: file_id, run_id: operator_run_id },
        },
      }),
    );
    if ('failed' in picture) {
      if (picture.isOver) over = picture.failed;
      missed.push({ work, why: `There is no picture of the screen. ${picture.failed}` });
      continue;
    }
    const understood = understand(screen, found.value, addDays(today(ctx), 1));
    if ('wrong' in understood) missed.push({ work, why: understood.wrong });
    else read.push({ work, value: understood.value, file_id: picture.file_id, operator_run_id });
  }
  if (parts.length > 0) {
    const index = {
      provider: 'console_screen',
      method: 'read',
      taken_at: ctx.clock.now().toISOString(),
      parts,
    };
    run.keep({ key: await store('index', index), bytes });
  }
  if (read.length === 0 && all.length > 0) {
    if (over !== null) throw new GiveUpError(over);
    throw new UnreadableError(missed.map(({ work, why }) => `${nameOf(work)}: ${why}`).join('. '));
  }
  for (const one of read) {
    if (one.work.screen === 'manual_actions') await tellOfAction(run, one as Read<'manual_actions'>);
  }
  return { read, missed };
}

/** The tasks of search stand still while an action is shown, and go on when it is gone. */
async function holdSearch(call: PortCall<Trx>, product_id: string, isShown: boolean): Promise<void> {
  const desk = actOf(call);
  const tasks = await call.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', call.orgId)
    .where('product_id', '=', product_id)
    .where('engine', '=', 'search')
    .where('state', '=', isShown ? 'scheduled' : 'held')
    .$if(!isShown, (query) => query.where('held_reason', '=', actionReason))
    .orderBy('id')
    .execute();
  for (const { id } of tasks) {
    if (!isShown) await letGo(desk, id, [actionReason]);
    else {
      await follow(desk, 'tasks', id, {
        from: ['scheduled'],
        to: 'held',
        set: { held_reason: actionReason },
        event: 'task.held',
        params: { reason: actionReason },
      });
    }
  }
}

/** A link that is known stays as it is, with the task that earned it, and was seen once more. */
async function keepLinks(
  { trx, orgId, clock }: PortCall<Trx>,
  product_id: string,
  { links }: ScreenValue<'links'>,
) {
  const hostOf = (address: string) => new URL(address).host.replace(/^www\./, '');
  const outside = links.filter(({ from_url, to_url }) => hostOf(from_url) !== hostOf(to_url));
  const rows = [...new Map(outside.map((link) => [`${link.from_url} ${link.to_url}`, link])).values()];
  if (rows.length === 0) return;
  const now = clock.now();
  await sql`
    insert into earned_links (org_id, product_id, from_url, to_url, linked, first_seen, last_seen, found_by)
    select ${orgId}, ${product_id}, l.from_url, l.to_url, true, ${now}, ${now}, 'search_console'
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as l(from_url text, to_url text)
    on conflict (org_id, product_id, from_url, to_url)
    do update set linked = true, last_seen = excluded.last_seen`.execute(trx);
}

/** Google moved to other click measures in June and July 2026, and nothing is compared across it (15 section 7.4). */
async function markBreak(call: PortCall<Trx>, product_id: string): Promise<void> {
  for (const subject of ['play.install_clicks', 'play.listing_ctr', 'play.benchmarks']) {
    await annotate(call, {
      product_id,
      kind: 'source_break',
      subject,
      starts_on: '2026-06-01',
      ends_on: '2026-07-31',
      source: kind,
      note: 'Google Play changed what it counts as a click on a listing',
    });
  }
}

/** Records what the console says of an experiment. False: its figures do not reach the read date yet. */
async function recordExperiment(
  ctx: JobContext,
  call: PortCall<Trx>,
  product_id: string,
  { work: { experiment }, value, file_id, operator_run_id: run_id }: Read<'experiment'>,
): Promise<boolean> {
  if (experiment === null) return true;
  if (value.figures_until < addDays(experiment.read_after, -1) || value.figures_until > today(ctx))
    return false;
  const held = await call.trx
    .selectFrom('store_experiments')
    .select([
      'state',
      sql<string>`read_after::text`.as('read_after'),
      sql<string>`(started_at at time zone 'UTC')::date::text`.as('started_on'),
    ])
    .where('org_id', '=', call.orgId)
    .where('id', '=', experiment.id)
    .forUpdate()
    .executeTakeFirst();
  // A person recorded it, or stopped it, while the console was read.
  if (held === undefined || !['running', 'ended'].includes(held.state)) return true;
  if (held.read_after !== experiment.read_after) return true;
  const isFinal = value.verdict !== 'none' || today(ctx) >= addDays(held.started_on, experimentDays.most);
  if (held.state === 'running' && isFinal) {
    // The end is the store's, which a job sees. What it showed is recorded for the product (21 section 25.1).
    const table = 'store_experiments' as const;
    await ctx.ports.machines.transition(call, { table, id: experiment.id, from: ['running'], to: 'ended' });
  }
  const own = contextFor(asSupervisor(call, 'store.experiment_record', { product_id, run_id }), ctx);
  const { current, variant, difference_percent, ...said } = value;
  await recordResult(Object.assign(own, { who: { ...own.who, run_id } }), {
    experiment_id: experiment.id,
    ...said,
    ...(current === null ? {} : { current }),
    ...(variant === null ? {} : { variant }),
    ...(difference_percent === null ? {} : { difference_percent }),
    file_id,
  });
  return true;
}

const taskKindOf = (isStore: boolean) => (isStore ? 'stores.console_read' : 'measure.repair');

/** The number falls back to a person, once while the task is open (11 section 9). */
const askPerson = (
  call: PortCall<Trx>,
  product_id: string,
  sourceId: string,
  isStore: boolean,
  reason: string,
) =>
  raiseTask(call, {
    product_id,
    kind: taskKindOf(isStore),
    title: 'A number on the screen of a console could not be read',
    reason: reason.slice(0, 1_000),
    record: { kind: 'metric_source', id: sourceId },
  });

async function closeTasks(call: PortCall<Trx>, sourceId: string): Promise<void> {
  const tasks = await call.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', call.orgId)
    .where('record_kind', '=', 'metric_source')
    .where('record_id', '=', sourceId)
    .where('kind', 'in', [taskKindOf(true), taskKindOf(false)])
    .where('state', '=', 'needs_person')
    .execute();
  for (const { id } of tasks) {
    await follow(actOf(call), 'tasks', id, { from: ['needs_person'], to: 'done', event: 'task.done' });
  }
}

const isOf =
  <Key extends ScreenKey>(key: Key) =>
  (one: Read): one is Read<Key> =>
    one.work.screen === key;
const isStore = ({ console }: Work): boolean => console.of !== 'site';

const collect = collectNumbers<Answer>({
  kind,
  // The consoles of Google and of Bing count their days there, and Apple's too.
  zone: 'America/Los_Angeles',
  read: readAll,
  points: ({ read }) => {
    let raw_row = 0;
    return read.flatMap(({ work, value }) => {
      const row = raw_row++;
      return pointsOf(work.screen, value).map((point) => ({ ...point, raw_row: row }));
    });
  },
  async also(call, { read, missed }, { ctx, product_id, source }) {
    for (const { value } of read.filter(isOf('manual_actions'))) {
      const isShown = value.manual_actions.length + value.security_issues.length > 0;
      await holdSearch(call, product_id, isShown);
      await putSettings(call, source.id, { manual_actions: value });
    }
    for (const { value } of read.filter(isOf('links'))) await keepLinks(call, product_id, value);
    if (read.some(isOf('play_listing'))) await markBreak(call, product_id);
    let isEarly = false;
    for (const one of read.filter(isOf('experiment'))) {
      if (!(await recordExperiment(ctx, call, product_id, one))) isEarly = true;
    }
    if (isEarly) {
      // The figures of Google Play run about three days behind, so it is looked at again tomorrow.
      const next = new Date(call.clock.now().getTime() + 24 * hour);
      await sql`update metric_sources set next_run_at = least(next_run_at, ${next})
        where org_id = ${call.orgId} and id = ${source.id}`.execute(call.trx);
    }
    const [first] = missed;
    if (first === undefined) return closeTasks(call, source.id);
    const reason = missed.map(({ work, why }) => `${nameOf(work)}: ${why}`).join('. ');
    await askPerson(call, product_id, source.id, isStore(first.work), reason);
  },
}) as unknown as JobDefinition<{ org_id: string; metric_source_id: string; account_id?: string }>;

export default {
  ...collect,
  async gaveUp(ctx, payload, error) {
    await collect.gaveUp?.(ctx, payload, error);
    const isPlain = error instanceof UnreadableError || error instanceof GiveUpError;
    await ctx.inOrg(payload.org_id, async (call) => {
      const source = await call.trx
        .selectFrom('metric_sources')
        .select(['id', 'product_id'])
        .where('org_id', '=', payload.org_id)
        .where('id', '=', payload.metric_source_id)
        .executeTakeFirst();
      if (source === undefined) return;
      const sites = await call.trx
        .selectFrom('product_sources')
        .select('id')
        .where('org_id', '=', payload.org_id)
        .where('product_id', '=', source.product_id)
        .where('kind', '=', 'store_listing')
        .where('removed_at', 'is', null)
        .limit(1)
        .execute();
      const reason = isPlain ? error.message : 'The console could not be read';
      await askPerson(call, source.product_id, source.id, sites.length > 0, reason);
    });
  },
} satisfies JobDefinition<{
  org_id: string;
  metric_source_id: string;
  account_id?: string;
}> as unknown as AnyJob;
