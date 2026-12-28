import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isEventName } from '../events.ts';
import { pageTimers, runsAloneJobs, timers } from '../timers.ts';
import {
  decisionMachine,
  defaultRules,
  neverByDefault,
  type RecordMachine,
  type RecordMachineKey,
  type RecordTransition,
  recordMachines,
  streamStops,
} from './index.c.ts';
import type { MachineActor } from './shape.b.ts';

const chapter = readFileSync(
  new URL('../../../../../docs/design/21-state-machines.md', import.meta.url),
  'utf8',
).split('\n');

/** The tables of a section, each with its heading row first. */
function tablesOf(section: string): string[][][] {
  const start = chapter.findIndex((line) => line.startsWith(section));
  if (start < 0) throw new Error(`No section ${section}`);
  const after = chapter.slice(start + 1);
  const end = after.findIndex((line) => /^##+ /.test(line));
  const tables: string[][][] = [];
  let open = false;
  for (const line of end < 0 ? after : after.slice(0, end)) {
    if (!line.startsWith('|')) {
      open = false;
      continue;
    }
    if (!open) tables.push([]);
    open = true;
    if (/^\|[-|]+$/.test(line)) continue;
    tables.at(-1)?.push(
      line
        .slice(1, -1)
        .split('|')
        .map((cell) => cell.trim()),
    );
  }
  return tables;
}

const rowsOf = (section: string, first: string, nth = 0): string[][] =>
  tablesOf(section)
    .filter((table) => table[0]?.[0] === first)
    [nth]?.slice(1) ?? [];

const names = (cell: string | undefined) => [...(cell ?? '').matchAll(/`([^`]+)`/g)].map((match) => match[1]);

const actors: Partial<Record<MachineActor, string>> = {
  member: 'Member',
  supervisor: 'Supervisor',
  job: 'Job',
  platform_admin: 'Admin of the platform',
};

const machines = Object.entries(recordMachines) as [RecordMachineKey, RecordMachine][];

function listed(keys: readonly RecordMachineKey[]): RecordTransition[] {
  const rowOf = (transition: RecordTransition) => Number(/ row (\d+)$/.exec(transition.source)?.[1]);
  return machines
    .filter(([key]) => keys.includes(key))
    .flatMap(([, machine]) => machine.transitions.filter((transition) => !transition.derived))
    .sort((a, b) => rowOf(a) - rowOf(b));
}

const tableTests: { section: string; keys: RecordMachineKey[] }[] = [
  { section: '## 18. ', keys: ['sample_round'] },
  { section: '## 19. ', keys: ['insight', 'revision'] },
  { section: '## 20. ', keys: ['lesson'] },
  { section: '## 21. ', keys: ['knowledge_item', 'learning_proposal'] },
  { section: '## 27. ', keys: ['notice'] },
];

describe.each(tableTests)('the transition table of $section', ({ section, keys }) => {
  it('is copied row by row, in its order', () => {
    const rows = rowsOf(section, 'From');
    const transitions = listed(keys);
    expect(transitions).toHaveLength(rows.length);
    transitions.forEach((transition, index) => {
      const row = rows[index] ?? [];
      const where = `${section}row ${index + 1}`;
      expect(transition.source, where).toMatch(new RegExp(` row ${index + 1}$`));
      expect(transition.from, where).toEqual(names(row[0]));
      expect(transition.to, where).toEqual(names(row[1]));
      expect(transition.operations, where).toEqual(names(row[4]));
      expect(transition.events, where).toEqual(names(row[5]));
      for (const actor of transition.who) expect(row[3], where).toContain(actors[actor]);
      expect(transition.refused_when.length > 0, where).toBe((row[6] ?? '') !== '');
    });
  });
});

it.each([
  ['## 18. ', 0, 'sample_round'],
  ['## 19. ', 0, 'insight'],
  ['## 19. ', 1, 'revision'],
  ['## 20. ', 0, 'lesson'],
  ['## 21. ', 0, 'knowledge_item'],
  ['## 21. ', 1, 'learning_proposal'],
  ['## 27. ', 0, 'notice'],
] as const)('has the states of table %s %i', (section, nth, key) => {
  const rows = rowsOf(section, 'State', nth);
  const { states } = recordMachines[key];
  expect(states.map((state) => state.key)).toEqual(rows.map((row) => names(row[0])[0]));
  expect(states.map((state) => state.meaning)).toEqual(rows.map((row) => row[1]));
});

it('has a machine with the listed values for every record of section 25', () => {
  const rows = rowsOf('## 25. ', 'Record');
  expect(rows).toHaveLength(18);
  for (const [, field, values] of rows) {
    const column = names(field)[0];
    const machine = machines.find(
      ([, { table, state_column }]) => `${table}.${state_column}` === column,
    )?.[1];
    expect(machine, column).toBeDefined();
    const listedValues = names((values ?? '').split('. ')[0]);
    const words =
      listedValues.length > 0 ? listedValues : (values ?? '').split(', ').map((w) => w.replaceAll(' ', '_'));
    expect(machine?.states.map((state) => state.key).sort(), column).toEqual([...words].sort());
  }
});

it('raises each event of section 25.1 from its machine', () => {
  const raised = new Set<string>(machines.flatMap(([, machine]) => machine.events));
  for (const [record, events] of rowsOf('### 25.1 ', 'Record')) {
    if (record === 'A pause') continue;
    for (const event of names(events)) expect(raised.has(event ?? ''), event).toBe(true);
  }
});

describe.each(machines)('the machine of %s', (_key, machine) => {
  const states = machine.states.map((state) => state.key);

  it('names only its own states and events of the list', () => {
    expect(states).toContain(machine.initial);
    for (const { from, to } of machine.transitions) {
      for (const state of [...from, ...to]) expect(states).toContain(state);
    }
    expect(machine.events).toEqual([...new Set(machine.transitions.flatMap(({ events }) => events))]);
    expect(machine.events.filter((event) => !isEventName(event))).toEqual([]);
  });

  it('reaches every state, and marks the ones nothing leaves', () => {
    for (const state of machine.states) {
      expect(
        machine.transitions.some(({ to }) => to.includes(state.key)),
        state.key,
      ).toBe(true);
      const left = machine.transitions.some(
        ({ from, to, lands }) =>
          lands !== 'same' && from.includes(state.key) && to.some((next) => next !== state.key),
      );
      expect(state.end !== true, state.key).toBe(left);
    }
  });
});

it('has one machine for one column', () => {
  const columns = machines.map(([, { table, state_column }]) => `${table}.${state_column}`);
  expect(new Set(columns).size).toBe(columns.length);
});

it('has the tables of section 26', () => {
  const [lists, never] = [rowsOf('## 26. ', 'Record'), rowsOf('## 26. ', 'Waiting thing')];
  expect(defaultRules.map((rule) => rule.at_answer_by)).toEqual(lists.map((row) => row[3]));
  expect(neverByDefault.map(({ waiting, instead }) => [waiting, instead])).toEqual(
    never.map((row) => [row[0], row[1]]),
  );
  expect(decisionMachine.transitions).toHaveLength(rowsOf('## 26. ', 'From').length);
});

it('has every line of the page of timers, with its record', () => {
  const rows = rowsOf('## 22. ', 'Record');
  expect(new Set(pageTimers.map((timer) => timer.page_row)).size).toBe(rows.length);
  for (const timer of pageTimers) expect(rows[timer.page_row - 1]?.[0], timer.key).toBe(timer.record);
  expect(new Set(timers.map((timer) => timer.key)).size).toBe(timers.length);
});

it('has the jobs and the stops of section 28', () => {
  const jobs = rowsOf('## 28. ', 'Job kind');
  expect(runsAloneJobs.map((job) => [`\`${job.key}\``, job.queued_when])).toEqual(
    jobs.map((row) => [row[0], row[1]]),
  );
  expect(streamStops.map((stop) => stop.what)).toEqual(
    rowsOf('## 28. ', 'What can stop a stream').map((row) => row[0]),
  );
  for (const [, events] of rowsOf('## 28. ', 'Record')) {
    for (const event of names(events)) expect(isEventName(event ?? ''), event).toBe(true);
  }
});
