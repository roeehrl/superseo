/** Every machine of the manifest on the real tables: what a row allows happens, and nothing else does. */
import { events as eventManifest } from '@superseo/api-contract/manifest/events';
import { RefusedError } from '@superseo/api-contract/ops';
import type { ApiCaller, MachineTable } from '@superseo/api-contract/ports';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  isDefaultRow,
  ownEvents,
  type Row,
  rowsBetween,
  rowsFor,
  type StateMachine,
  stateMachines,
} from './registry.ts';
import { callers, createWorld, idOf, isPlatform, jobCaller, type World } from './world.fixture.ts';

let world: World;
beforeAll(async () => {
  world = await createWorld();
});
afterAll(() => world?.close());

const yesterday = '2027-01-11T08:00:00Z';

/** What a sample row needs beside, so that the guards of its table hold. */
const given: Record<string, Record<string, unknown>> = {
  plan_items: { answer_by: yesterday },
  campaigns: { answer_by: yesterday },
  revisions: { answer_by: yesterday, default_action: 'accept', origin: 'platform' },
  org_lessons: { answer_by: yesterday, default_action: 'apply', rests_on_outside_text: false },
  prompt_sets: { answer_by: yesterday, default_action: 'release' },
  standing_approvals: { ends_at: '2027-02-09T09:00:00Z' },
  notifications: { urgency: 'stop' },
  sequences: {
    mailbox_id: idOf('mailbox'),
    approval_id: idOf('approval'),
    payload_hash: Buffer.alloc(32),
    not_after: '2027-02-12T09:00:00Z',
  },
  run_steps: { kind: 'wait' },
  releases: { kind: 'runner', version: '1.0.0', channel: 'stable', signature: 'a', state: 'offered' },
};

const login = { identity_id: idOf('identity'), level: 'operate' };

/** What the handler writes with a change, by the state it ends in. */
const setOf: Record<string, Record<string, Record<string, unknown>>> = {
  plan_items: { disputed: { dispute_reason: 'No' }, withdrawn: { withdrawn_reason: 'No' } },
  tasks: {
    needs_person: { queue_group: 'approve' },
    held: { held_reason: 'A gate is closed' },
    skipped: { skip_reason: 'Not now' },
    cancelled: { cancel_reason: 'Not needed' },
  },
  drafts: { stale: { stale_reason: 'A fact was retired' } },
  guardrail_checks: {
    not_run: { not_run_reason: 'No model answered' },
    overridden: { override_reason: 'It is right', check_key: 'mechanical' },
  },
  approvals: {
    sent_back: { decision_note: 'Shorter' },
    cancelled: { cancel_reason: 'Withdrawn' },
  },
  standing_approvals: {
    active: { examples: JSON.stringify([{}, {}, {}]) },
    declined: { decline_reason: 'Too wide' },
    ended: { end_reason: 'Its end passed' },
  },
  placements: { live: { verified_by: 'listener' } },
  leads: { closed: { closed_reason: 'no_reply' } },
  sequence_enrollments: { stopped: { stopped_reason: 'removed' } },
  browser_sessions: {
    closing: { ends_as: 'finished', end_reason: 'goal_met' },
    failed: { end_reason: 'crashed' },
    starting: { place: 'cloud' },
    stopped: { ends_as: 'stopped', end_reason: 'person_stopped' },
  },
  browser_profiles: { ready: { file_key: 'a', wrapped_key: Buffer.from('a') } },
  sample_rounds: {
    skipped: { state_reason: 'No budget' },
    stopped: { state_reason: 'The budget ran out' },
  },
  samples: { failed: { failed_reason: 'timeout' } },
  insights: {
    disputed: { objection: 'The number is wrong' },
    superseded: { superseded_by: idOf('newer insight') },
  },
  revisions: { rejected: { rejected_reason: 'Not now' } },
  learning_proposals: { rejected: { decision_reason: 'No source' } },
  facts: { rejected: { reject_reason: 'Not true' } },
  audit_findings: { dismissed: { dismissed_reason: 'Meant' } },
  page_sets: { expanding: { pilot_reviewed_at: '2027-01-11T09:00:00Z' } },
  opportunities: { dismissed: { dismissal_reason: 'not_now' } },
  product_venues: { closed: { state_reason: 'It closed' } },
  mcp_logins: { active: login, ended: { ended_reason: 'by_person' } },
  files: { failed: { failed_reason: 'No space' }, ready: { size_bytes: 1 } },
  abuse_flags: { resolved: { note: 'A mistake' } },
  platform_approvals: { rejected: { decided_reason: 'No' } },
  store_experiments: { read: { result: '{}', result_recorded_at: '2027-01-12T09:00:00Z' } },
  notifications: { snoozed: { snoozed_until: '2027-01-15T09:00:00Z' } },
  sequence_messages: {
    sent: { frozen_at: yesterday, message_hash: Buffer.alloc(32), gmail_message_id: 'a' },
  },
  platform_staff: { active: { identity_id: idOf('identity') } },
};

/** A state whose row in the table is reached by another way than the machine's own first step. */
const callerOf = (row: Row, table: string): ApiCaller => {
  const [who] = row.who;
  if (isPlatform(table)) return who === 'job' ? jobCaller('sweep.timers', 'admin') : callers.admin;
  if (row.who.some((one) => ['viewer', 'member', 'admin', 'owner', 'person_only'].includes(one))) {
    return callers.owner;
  }
  if (row.who.includes('supervisor')) return callers.supervisor;
  if (row.who.includes('platform_admin')) return callers.support;
  return jobCaller(isDefaultRow(row) ? 'decision.default' : (row.job ?? 'sweep.timers'));
};

const recordsOf = new Map<string, readonly string[]>(
  eventManifest.map((event) => [event.key, event.records]),
);

/** The event that a handler names, where the rows between two states have several of the record's own. */
function named(machine: StateMachine, { row, from, to }: Step): string | undefined {
  const own = (one: Row) => ownEvents(machine, one, to).filter((name) => name !== 'decision.defaulted');
  const all = new Set(rowsBetween(machine, from, to).flatMap(own));
  return all.size > 1 ? own(row)[0] : undefined;
}

interface Step {
  readonly row: Row;
  readonly from: string;
  readonly to: string;
}
const stepsOf = (machine: StateMachine): Step[] =>
  machine.transitions.flatMap((row) =>
    row.from.flatMap((from) =>
      row.to.filter((to) => rowsBetween(machine, from, to).includes(row)).map((to) => ({ row, from, to })),
    ),
  );

/** The shortest way to a state, over the rows of the machine itself. */
function wayTo(machine: StateMachine, start: string, goal: string): Step[] | null {
  const ways = new Map<string, Step[]>([[start, []]]);
  const open = [start];
  for (let state = open.shift(); state !== undefined; state = open.shift()) {
    if (state === goal) break;
    for (const step of stepsOf(machine)) {
      if (
        step.from !== state ||
        ways.has(step.to) ||
        step.row.operations.includes('decision.undo' as never)
      ) {
        continue;
      }
      ways.set(step.to, [...(ways.get(state) ?? []), step]);
      open.push(step.to);
    }
  }
  const way = ways.get(goal);
  if (way !== undefined) return way;
  if (rowsBetween(machine, null, goal).length > 0) return null;
  throw new Error(`${machine.table} never becomes ${goal} from ${start}`);
}

async function take(machine: StateMachine, id: string, step: Step) {
  const { row, to } = step;
  const { table } = machine;
  const caller = callerOf(row, table);
  const operation = row.operations[0] ?? ('jobKind' in caller ? caller.jobKind : 'run.stop');
  const event = named(machine, step);
  return world.as(caller, operation, (call) =>
    world.machines.transition(call, {
      table,
      id,
      to,
      set: extra(table, to),
      ...(event === undefined ? {} : { event: event as never }),
    }),
  );
}
const extra = (table: string, to: string) => setOf[table]?.[to] ?? {};

const samples = new Map<string, Record<string, unknown>>();

async function recordIn(machine: StateMachine, state: string): Promise<string> {
  const { table, state_column } = machine;
  await world.clear(table);
  const id = await world.insert(table, { ...given[table], ...(samples.get(table) ?? {}) });
  const start = String((await world.row(table, id))[state_column]);
  const way = wayTo(machine, start, state);
  if (way === null) {
    // It is made in that state, and no change leads there.
    await world.query(`update ${table} set ${state_column} = $2 where id = $1`, [id, state]);
    return id;
  }
  for (const step of way) {
    await arrange(table, id, step);
    await take(machine, id, step);
  }
  return id;
}

/** What has to be so in other tables before a change. */
async function arrange(table: string, id: string, { row, from, to }: Step): Promise<void> {
  if (table === 'campaigns' && from === 'proposed' && to === 'active') {
    const { audience_id } = await world.row(table, id);
    const [found] = await world.query('select 1 from audiences where id = $1', [audience_id]);
    if (found === undefined) {
      await world.insert('audiences', {
        id: audience_id,
        name: `Audience ${id}`,
        state: 'confirmed',
        confirmed_at: yesterday,
      });
    }
  }
  if (table === 'insights' && to === 'superseded') {
    await world.insert('insights', { id: idOf('newer insight') });
  }
  if (table === 'store_experiments' && to === 'read') {
    await world.query('update store_experiments set read_after = $2 where id = $1', [id, '2027-01-12']);
  }
  // The version of an instruction goes with the lesson, which holds when it was applied by default.
  if (row.operations.includes('decision.undo' as never) && table !== 'instruction_versions') {
    await world.query(`update ${table} set defaulted_at = $2 where id = $1`, [id, yesterday]);
  }
  if (row.lands === 'before') {
    await world.query(`update ${table} set state_before = $2 where id = $1`, [id, to]);
  }
}

describe.each(stateMachines.map((machine) => [machine.table, machine] as const))('%s', (table, machine) => {
  const steps = stepsOf(machine);

  it('makes every change that a row allows, and writes the events of that record', async () => {
    const failed: string[] = [];
    for (const step of steps) {
      const name = `${step.from} > ${step.to} (${step.row.operations[0] ?? step.row.who[0]})`;
      try {
        const id = await recordIn(machine, step.from);
        await arrange(table, id, step);
        const before = (await world.events(id)).length;
        const answer = await take(machine, id, step);
        expect(answer).toMatchObject({ from: step.from, to: step.to });
        expect((await world.row(table, id))[machine.state_column]).toBe(step.to);
        const written = (await world.events(id)).slice(before);
        for (const event of written) {
          expect(event).toMatchObject({ state_before: step.from, state_after: step.to });
          expect(step.row.events).toContain(event.name);
          expect(recordsOf.get(event.name)).toContain(table);
        }
        if (step.row.events.some((event) => recordsOf.get(event)?.includes(table))) {
          expect(written.length).toBeGreaterThan(0);
          expect(answer.event).not.toBeNull();
        } else expect(written).toEqual([]);
      } catch (error) {
        failed.push(
          `${name}: ${error instanceof RefusedError ? JSON.stringify(error.refusal) : String(error)}`,
        );
      }
    }
    expect(failed).toEqual([]);
  });

  it('refuses every pair of states that no row names, whoever asks, and says the state', async () => {
    const states = machine.states.map((state) => state.key);
    const askers = isPlatform(table)
      ? [callers.admin, jobCaller('sweep.timers', 'admin')]
      : [callers.owner, callers.supervisor, jobCaller('sweep.timers'), jobCaller('decision.default')];
    const reached = new Set(steps.flatMap((step) => [step.from, step.to]));
    for (const from of states.filter((state) => reached.has(state))) {
      const id = await recordIn(machine, from);
      const before = await world.row(table, id);
      for (const to of states.filter((state) => rowsBetween(machine, from, state).length === 0)) {
        for (const caller of askers) {
          const operation = machine.transitions.flatMap((row) => row.operations)[0] ?? 'run.stop';
          const refused = world.as(caller, operation, (call) =>
            world.machines.transition(call, { table, id, to, set: extra(table, to) }),
          );
          await expect(refused, `${from} > ${to}`).rejects.toMatchObject({
            refusal: { reason: 'state', next: { text: expect.stringContaining(from.replaceAll('_', ' ')) } },
          });
        }
      }
      expect(await world.row(table, id)).toEqual(before);
    }
  });

  it('refuses the callers and the operations that a row does not name', async () => {
    if (isPlatform(table)) return;
    const everyone = [
      callers.owner,
      callers.member,
      callers.viewer,
      callers.agentOfOwner,
      callers.supervisor,
    ];
    const asked = [...everyone, jobCaller('sweep.timers'), jobCaller('decision.default')];
    const seen = new Set<string>();
    for (const { from, to, row } of steps) {
      if (seen.has(`${from}>${to}`)) continue;
      seen.add(`${from}>${to}`);
      let id: string | null = null;
      for (const caller of asked) {
        for (const operation of [row.operations[0] ?? 'run.stop', 'settings.get']) {
          if (rowsFor(rowsBetween(machine, from, to), { caller, operation }).length > 0) continue;
          id ??= await recordIn(machine, from);
          const refused = world.as(caller, operation, (call) =>
            world.machines.transition(call, { table, id: id ?? '', to, set: extra(table, to) }),
          );
          await expect(refused, `${from} > ${to} ${caller.kind} ${operation}`).rejects.toMatchObject({
            refusal: { reason: 'state' },
          });
        }
      }
    }
  });
});

const tables = stateMachines.map((machine) => machine.table as MachineTable);
it('knows every column that it writes', async () => {
  const { stamps, emptied, reasonOf, movedAt } = await import('./side-fields.ts');
  const columns = await world.query<{ name: string }>(
    `select table_name || '.' || column_name as name from information_schema.columns where table_schema = 'public'`,
  );
  const known = new Set(columns.map((column) => column.name));
  const wrong: string[] = [];
  for (const [table, states] of Object.entries(stamps)) {
    for (const word of Object.values(states).flat()) {
      if (
        !known.has(`${table}.${word}_at`) &&
        !known.has(`${table}.${word}_by`) &&
        !known.has(`${table}.${word}`)
      )
        wrong.push(`${table}.${word}_at`);
    }
  }
  for (const [table, states] of [...Object.entries(emptied), ...Object.entries(reasonOf)]) {
    for (const column of Object.values(states).flat()) {
      if (!known.has(`${table}.${column}`)) wrong.push(`${table}.${column}`);
    }
  }
  for (const [table, column] of Object.entries(movedAt)) {
    if (!known.has(`${table}.${column}`)) wrong.push(`${table}.${column}`);
  }
  for (const table of [...Object.keys(stamps), ...Object.keys(emptied), ...Object.keys(reasonOf)]) {
    if (!(tables as string[]).includes(table)) wrong.push(table);
  }
  expect(wrong).toEqual([]);
});
