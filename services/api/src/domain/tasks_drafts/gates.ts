/**
 * The gates of a task. Code reads what it can, and a person answers what only a person can see. Chapter 08
 * section 2, chapter 11 sections 3 and 5.1, chapter 12 section 5.7, chapter 13 section 5.11.
 */
import type { TaskGateState } from '@superseo/api-contract/manifest/machines/task_gate';
import { testedSystemSchema } from '@superseo/api-contract/ops/main/source';
import {
  type GateKey,
  gateInputSchema,
  isPersonGate,
  type TaskGate,
  taskGateSchema,
} from '@superseo/api-contract/ops/main/task';
import type { IdSource } from '@superseo/api-contract/primitives';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { stillShown } from '../stores/listings.ts';
import { assertRecord } from './records.ts';

export type GateInput = z.output<typeof gateInputSchema>;

/** What the reading of a gate needs of its task. */
export interface GatedTask {
  readonly id: string | null;
  readonly product_id: string;
  readonly campaign_id: string | null;
  readonly account_id: string | null;
  readonly venue_id: string | null;
  /** That of the listing which the task changes. */
  readonly language: string | null;
  readonly record_kind: string | null;
  readonly record_id: string | null;
}

export interface GateDesk {
  readonly trx: Trx;
  readonly orgId: string;
  readonly now: Date;
  /** The day of the organization. */
  readonly today: string;
}

interface Reading {
  readonly state: TaskGateState;
  readonly evidence: string;
}

/** The systems an install line is tested on: macOS, Linux and Windows. Chapter 12 section 5.7. */
const systemsTested = 3;
/** For how long a change of a listing is judged, and no other is made. Chapter 11 section 5.1. */
const judgedDays = 28;
const day = 86_400_000;

const isOpenOf = (gate: Pick<TaskGate, 'state'>): boolean => gate.state === 'met';
export const unmetOf = (gates: readonly TaskGate[]): TaskGate[] => gates.filter((gate) => !isOpenOf(gate));

const heldFor = 'A gate is not met: ';
/** Why a task is held, from its first gate that is not met. */
export const gateReason = (unmet: readonly TaskGate[]): string => `${heldFor}${unmet[0]?.says ?? ''}`;
/** Whether the gates hold the task, and not something else. */
export const isHeldForGate = (reason: string | null): boolean => reason?.startsWith(heldFor) === true;

/** `tasks.gates` as it is stored. Every row was written with this schema, so another shape is a fault. */
export const storedGates = (value: unknown): TaskGate[] => z.array(taskGateSchema).parse(value);

const needsOf: Readonly<Record<GateKey, string>> = {
  date: 'The day comes.',
  release_tagged:
    'The release is named by its tag, and published in the repository. A draft or a pre-release does not count.',
  demo_recorded: 'A demo recording that passed its demo-data check is linked in the README.',
  install_tested: 'The install line passes its test on three systems, on the tag of the release.',
  account_age: 'The account grows old enough.',
  account_may_post: 'You look at what the place says about your account, and answer.',
  no_experiment_running: 'The experiment ends and is read, and the last change was judged for 28 days.',
  fact_confirmed: 'The fact is confirmed.',
  connection_works: 'The connection is made, or repaired.',
  asset_ready: 'The asset is made and passes its demo-data check.',
  person: 'You look, and answer.',
};

/** A gate that nobody has looked at. */
export function gateOf(ids: IdSource, given: GateInput): TaskGate {
  return {
    id: ids.next(),
    key: given.key,
    says: given.says,
    state: 'unknown',
    needs: given.needs ?? needsOf[given.key],
    opens_on: given.opens_on ?? null,
    value: given.value ?? null,
    record: given.record ?? null,
    evidence: null,
    checked_at: null,
    answered_by: null,
  };
}

/** The record that a gate reads, where it reads one. */
const gateRecords: Partial<Record<GateKey, string>> = {
  fact_confirmed: 'fact',
  connection_works: 'connection',
  asset_ready: 'asset',
};

/** What a gate of `task.create` lacks to be read. Null: nothing. */
export function lacksOf(gate: GateInput): string | null {
  if (gate.key === 'date' && gate.opens_on === undefined) return 'A gate on a date needs opens_on.';
  if (gate.key === 'account_age' && !/^\d{1,4}$/.test(gate.value ?? ''))
    return 'A gate on the age of an account needs the number of days in value.';
  const kind = gateRecords[gate.key];
  return kind !== undefined && gate.record?.kind !== kind
    ? `This gate needs the ${kind} it is about in record.`
    : null;
}

/** The Planner says in words what a gate is and when it opens. */
const plannedSchema = z.object({ gate: z.string().min(1), opens: z.string().default('') });

interface PlannedItem {
  readonly gates: unknown;
  readonly gate_state: string;
  readonly blocked_until: string | null;
  readonly blocked_on: string | null;
}

/** The gates that a task takes over from its plan item. What the plan found open stays open. */
export function plannedGates(ids: IdSource, item: PlannedItem): TaskGate[] {
  const isOpen = item.gate_state === 'open';
  const listed = z.array(z.unknown()).parse(item.gates);
  const gates = listed.flatMap((value): TaskGate[] => {
    const whole = gateInputSchema.safeParse(value);
    if (whole.success) return [gateOf(ids, whole.data)];
    const planned = plannedSchema.safeParse(value);
    if (!planned.success) return [];
    const { gate, opens } = planned.data;
    const isDay = z.iso.date().safeParse(opens).success;
    const made = gateOf(ids, {
      key: isDay ? 'date' : 'person',
      says: gate.slice(0, 500),
      ...(isDay ? { opens_on: opens } : opens === '' ? {} : { needs: opens.slice(0, 500) }),
    });
    return [isOpen && !isDay ? { ...made, state: 'met', evidence: 'The plan found it open.' } : made];
  });
  const until = item.blocked_until;
  if (
    item.gate_state === 'blocked_until' &&
    until !== null &&
    !gates.some(({ opens_on }) => opens_on !== null && opens_on >= until)
  ) {
    gates.push(gateOf(ids, { key: 'date', says: 'The plan has it wait for a day.', opens_on: until }));
  }
  if (gates.length > 0 || isOpen) return gates;
  return [
    gateOf(ids, {
      key: 'person',
      says: item.blocked_on ?? 'The plan could not tell whether something blocks it.',
    }),
  ];
}

/** The gates of a launch, which hold whatever the plan says. By the network of the place. */
const launchGates: Readonly<Record<string, readonly GateInput[]>> = {
  hacker_news: [
    { key: 'release_tagged', says: 'The release is tagged.' },
    { key: 'demo_recorded', says: 'The demo is recorded.' },
    { key: 'install_tested', says: 'The install line is tested.' },
    {
      key: 'account_may_post',
      says: 'The account may post a Show HN.',
      needs: 'You look at the page the moderators point to, and answer. New accounts are restricted.',
    },
  ],
  product_hunt: [
    { key: 'account_age', says: 'The account is a week old, so that it can schedule.', value: '7' },
    { key: 'person', says: 'The account took part before the launch.' },
    { key: 'person', says: 'The gallery and the tagline are ready.' },
    { key: 'person', says: 'You are free for the whole day, from 00:01 Pacific time.' },
    { key: 'person', says: 'It was not launched before, or it has changed a great deal.' },
  ],
};

/** Those of the launch that `gates` does not have yet. */
export function missingLaunchGates(ids: IdSource, network: string, gates: readonly TaskGate[]): TaskGate[] {
  return (launchGates[network] ?? [])
    .filter(
      ({ key, says }) => !gates.some((gate) => gate.key === key && (key !== 'person' || gate.says === says)),
    )
    .map((gate) => gateOf(ids, gate));
}

const said = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value));

const isTagGate = (key: GateKey): boolean => key === 'release_tagged' || key === 'install_tested';
/** A person may name the tag of these. */
export const takesTag = isTagGate;

/**
 * The release that the task speaks of. An older one that is out says nothing about it, so its tag is named: by
 * the gate, by the other gate on it, or by the release notes of the campaign. Null: nobody named one yet.
 */
async function tagOf(desk: GateDesk, task: GatedTask, gates: readonly TaskGate[]): Promise<string | null> {
  const named = gates.find(({ key, value }) => isTagGate(key) && value !== null)?.value;
  if (named !== undefined) return named;
  if (task.campaign_id === null) return null;
  const notes = await desk.trx
    .selectFrom('drafts')
    .select('release_tag')
    .where('org_id', '=', desk.orgId)
    .where('product_id', '=', task.product_id)
    .where('campaign_id', '=', task.campaign_id)
    .where('state', '!=', 'discarded')
    .where('release_tag', 'is not', null)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  return notes?.release_tag ?? null;
}

const noTag: Reading = { state: 'unknown', evidence: 'Nobody named the tag of the release yet.' };

async function release(desk: GateDesk, task: GatedTask, tag: string | null): Promise<Reading> {
  if (tag === null) return noTag;
  // The collector of the repository stores a row for each release that is published, with its tag.
  const found = await desk.trx
    .selectFrom('metric_snapshots')
    .select('id')
    .where('org_id', '=', desk.orgId)
    .where('product_id', '=', task.product_id)
    .where('metric_key', '=', 'github.release_downloads')
    .where(
      sql<boolean>`dimensions->>'release' = ${tag}
        and coalesce(dimensions->>'draft', 'false') <> 'true'
        and coalesce(dimensions->>'prerelease', 'false') <> 'true'`,
    )
    .limit(1)
    .executeTakeFirst();
  if (found !== undefined) return { state: 'met', evidence: `The release ${tag} is published.` };
  const source = await desk.trx
    .selectFrom('metric_sources')
    .select('last_ok_at')
    .where('org_id', '=', desk.orgId)
    .where('product_id', '=', task.product_id)
    .where('source', '=', 'github_repository')
    .where('is_on', '=', true)
    .where('last_ok_at', 'is not', null)
    .orderBy('last_ok_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return source === undefined
    ? { state: 'unknown', evidence: 'The repository was not read yet.' }
    : { state: 'not_met', evidence: `The repository has no published release ${tag}.` };
}

async function demo(desk: GateDesk, task: GatedTask): Promise<Reading> {
  const demos = await desk.trx
    .selectFrom('assets')
    .select(['state', 'demo_check_result', 'where_used'])
    .where('org_id', '=', desk.orgId)
    .where('product_id', '=', task.product_id)
    .where('kind', '=', 'demo_recording')
    .execute();
  const current = demos.filter(({ state }) => state === 'current');
  if (current.length === 0) return { state: 'not_met', evidence: 'There is no current demo recording.' };
  const clean = current.filter(({ demo_check_result }) => demo_check_result === 'pass');
  if (clean.length === 0) {
    return current.some(({ demo_check_result }) => demo_check_result === 'fail')
      ? { state: 'failed', evidence: 'The recording shows data that is not demo data.' }
      : { state: 'not_met', evidence: 'The recording has not passed its demo-data check.' };
  }
  const isLinked = clean.some(({ where_used }) =>
    z
      .array(z.unknown())
      .parse(where_used)
      .some((place) => /readme/i.test(said(place))),
  );
  return isLinked
    ? { state: 'met', evidence: 'The recording is current, clean and linked in the README.' }
    : { state: 'not_met', evidence: 'The recording is ready, and the README does not link it.' };
}

async function install(desk: GateDesk, task: GatedTask, tag: string | null): Promise<Reading> {
  if (tag === null) return noTag;
  const paths = await desk.trx
    .selectFrom('install_paths')
    .select(['name', 'state', 'tested_systems'])
    .where('org_id', '=', desk.orgId)
    .where('product_id', '=', task.product_id)
    .where('install_line', '!=', '')
    .orderBy('name')
    .execute();
  if (paths.length === 0) return { state: 'not_met', evidence: 'There is no install line.' };
  // A test that does not say which release it ran on proves nothing about this one.
  const tested = paths.map(({ name, state, tested_systems }) => ({
    name,
    state,
    systems: z
      .array(z.unknown())
      .parse(tested_systems)
      .flatMap((value) => testedSystemSchema.safeParse(value).data ?? [])
      .filter((one) => one.tag === tag),
  }));
  for (const { name, state, systems } of tested) {
    const failed = systems.find(({ result }) => result === 'failed');
    if (failed !== undefined) return { state: 'failed', evidence: `${name} failed on ${failed.system}.` };
    if (state === 'broken') return { state: 'failed', evidence: `${name} is broken.` };
  }
  const good = tested.find(
    ({ systems }) =>
      systems.every(({ result }) => result === 'passed') &&
      new Set(systems.map(({ system }) => system)).size >= systemsTested,
  );
  if (good !== undefined) {
    return {
      state: 'met',
      evidence: `${good.name} installs ${tag} on ${good.systems.map(({ system }) => system).join(', ')}.`,
    };
  }
  return { state: 'not_met', evidence: `No install line was tested on three systems on ${tag}.` };
}

async function accountAge(desk: GateDesk, task: GatedTask, days: number): Promise<Reading> {
  if (task.account_id === null) return { state: 'unknown', evidence: 'The task names no account.' };
  const account = await desk.trx
    .selectFrom('accounts')
    .select(['handle', 'created_on'])
    .where('org_id', '=', desk.orgId)
    .where('id', '=', task.account_id)
    .executeTakeFirst();
  if (account === undefined || account.created_on === null)
    return { state: 'unknown', evidence: 'The age of the account was not read yet.' };
  const age = Math.floor((Date.parse(desk.today) - Date.parse(account.created_on)) / day);
  return {
    state: age >= days ? 'met' : 'not_met',
    evidence: `${account.handle} is ${age} days old, and needs ${days}.`,
  };
}

/** The listing that the task is about: the one it names, or else that of its place in its language. */
async function listingOf(desk: GateDesk, task: GatedTask) {
  const table = task.record_kind === 'store_listing' ? 'store_listings' : 'store_experiments';
  const named =
    task.record_id === null ||
    (task.record_kind !== 'store_listing' && task.record_kind !== 'store_experiment')
      ? undefined
      : await desk.trx
          .selectFrom(table)
          .select(['store', 'locale'])
          .where('org_id', '=', desk.orgId)
          .where('id', '=', task.record_id)
          .executeTakeFirst();
  if (named !== undefined) return { store: named.store, language: named.locale };
  const place =
    task.venue_id === null
      ? undefined
      : await desk.trx
          .selectFrom('venues')
          .select('network')
          .where('id', '=', task.venue_id)
          .executeTakeFirst();
  return { store: place?.network ?? null, language: task.language };
}

/**
 * An experiment and a change are judged on one listing: one store and one language (11 sections 5.1 and 5.3).
 * What the task does not say, it might touch, so everything there is counts.
 */
async function experiments(desk: GateDesk, task: GatedTask): Promise<Reading> {
  const { store, language } = await listingOf(desk, task);
  let live = desk.trx
    .selectFrom('store_experiments')
    .select(['store', 'locale', 'element'])
    .where('org_id', '=', desk.orgId)
    .where('product_id', '=', task.product_id)
    // One that was stopped is over once the store shows its variant no more.
    .where((eb) => eb.or([eb('state', 'in', ['in_review', 'running', 'ended']), stillShown]));
  if (store !== null) live = live.where('store', '=', store);
  if (language !== null) live = live.where(sameLanguage('locale', language));
  const running = await live.limit(1).executeTakeFirst();
  if (running !== undefined) {
    return {
      state: 'not_met',
      evidence: `An experiment on ${running.element} is not finished and read in ${running.store}, ${running.locale}.`,
    };
  }
  let done = desk.trx
    .selectFrom('tasks')
    .leftJoin('venues', 'venues.id', 'tasks.venue_id')
    .select(['tasks.title', 'tasks.completed_at'])
    .where('tasks.org_id', '=', desk.orgId)
    .where('tasks.product_id', '=', task.product_id)
    .where('tasks.kind', 'in', ['stores.listing_change', 'stores.listing_locale'])
    .where('tasks.state', '=', 'done')
    .where('tasks.completed_at', '>', new Date(desk.now.getTime() - judgedDays * day));
  if (task.id !== null) done = done.where('tasks.id', '!=', task.id);
  if (store !== null)
    done = done.where((eb) => eb.or([eb('tasks.venue_id', 'is', null), eb('venues.network', '=', store)]));
  if (language !== null)
    done = done.where((eb) =>
      eb.or([eb('tasks.language', 'is', null), sameLanguage('tasks.language', language)]),
    );
  const changed = await done.orderBy('tasks.completed_at', 'desc').limit(1).executeTakeFirst();
  return changed === undefined
    ? { state: 'met', evidence: 'Nothing else is judged on the listing.' }
    : { state: 'not_met', evidence: `"${changed.title}" is still judged.` };
}

/** `de` is every German listing and `de-AT` is one, so the two may be the same listing. `de-AT` and `de-DE` are not. */
const sameLanguage = (column: string, language: string) => {
  const held = sql`lower(replace(${sql.ref(column)}, '_', '-'))`;
  const asked = language.toLowerCase().replaceAll('_', '-');
  return sql<boolean>`(${held} = ${asked} or starts_with(${held}, ${asked} || '-') or starts_with(${asked}, ${held} || '-'))`;
};

async function fact(desk: GateDesk, productId: string, id: string): Promise<Reading> {
  const row = await desk.trx
    .selectFrom('facts')
    .select(['state', 'valid_until'])
    .where('org_id', '=', desk.orgId)
    .where((eb) => eb.or([eb('product_id', '=', productId), eb('product_id', 'is', null)]))
    .where('id', '=', id)
    .executeTakeFirst();
  if (row === undefined) return { state: 'unknown', evidence: 'The fact is gone.' };
  if (row.valid_until !== null && row.valid_until < desk.today)
    return { state: 'not_met', evidence: `The fact held until ${row.valid_until}.` };
  return { state: row.state === 'confirmed' ? 'met' : 'not_met', evidence: `The fact is ${row.state}.` };
}

async function connection(desk: GateDesk, id: string): Promise<Reading> {
  const row = await desk.trx
    .selectFrom('connections')
    .select(['state', 'provider'])
    .where('org_id', '=', desk.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (row === undefined) return { state: 'unknown', evidence: 'The connection is gone.' };
  return {
    state: row.state === 'healthy' ? 'met' : 'not_met',
    evidence: `The connection to ${row.provider} is ${row.state}.`,
  };
}

async function asset(desk: GateDesk, productId: string, id: string): Promise<Reading> {
  const row = await desk.trx
    .selectFrom('assets')
    .select(['state', 'demo_check_result'])
    .where('org_id', '=', desk.orgId)
    .where('product_id', '=', productId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (row === undefined) return { state: 'unknown', evidence: 'The asset is gone.' };
  if (row.state === 'current' && row.demo_check_result === 'fail')
    return { state: 'failed', evidence: 'It shows data that is not demo data.' };
  return row.state === 'current' && row.demo_check_result === 'pass'
    ? { state: 'met', evidence: 'It is current and passed its demo-data check.' }
    : { state: 'not_met', evidence: 'It is not current, or its demo-data check has not passed.' };
}

function read(
  desk: GateDesk,
  task: GatedTask,
  gate: TaskGate,
  tag: string | null,
): Promise<Reading> | Reading {
  switch (gate.key) {
    case 'date': {
      const { opens_on } = gate;
      if (opens_on === null) return { state: 'unknown', evidence: 'It has no day.' };
      return { state: opens_on <= desk.today ? 'met' : 'not_met', evidence: `It opens on ${opens_on}.` };
    }
    case 'release_tagged':
      return release(desk, task, gate.value ?? tag);
    case 'demo_recorded':
      return demo(desk, task);
    case 'install_tested':
      return install(desk, task, gate.value ?? tag);
    case 'account_age':
      return accountAge(desk, task, Number(gate.value));
    case 'no_experiment_running':
      return experiments(desk, task);
    case 'fact_confirmed':
      return fact(desk, task.product_id, gate.record?.id ?? '');
    case 'connection_works':
      return connection(desk, gate.record?.id ?? '');
    case 'asset_ready':
      return asset(desk, task.product_id, gate.record?.id ?? '');
    case 'account_may_post':
    case 'person':
      // Its state is what the person answered, and stays until they answer again.
      return { state: gate.state, evidence: gate.evidence ?? '' };
  }
}

/** Refuses a gate on a record of another product, and one on a record that is not there, whatever the gate reads. */
export async function assertGateRecords(
  desk: GateDesk,
  productId: string,
  gates: readonly TaskGate[],
): Promise<void> {
  for (const { record } of gates) if (record !== null) await assertRecord(desk, record, productId);
}

/** Reads every gate again. A gate of a person keeps its answer. */
export async function readGates(
  desk: GateDesk,
  task: GatedTask,
  gates: readonly TaskGate[],
): Promise<TaskGate[]> {
  const tag = gates.some(({ key }) => isTagGate(key)) ? await tagOf(desk, task, gates) : null;
  const checked: TaskGate[] = [];
  for (const gate of gates) {
    if (isPersonGate(gate.key)) {
      checked.push(gate);
      continue;
    }
    const { state, evidence } = await read(desk, task, gate, tag);
    checked.push({ ...gate, state, evidence, checked_at: desk.now.toISOString(), answered_by: null });
  }
  return checked;
}
