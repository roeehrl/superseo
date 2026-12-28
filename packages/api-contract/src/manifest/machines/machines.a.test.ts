import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mainOperation } from '../../registry/index.ts';
import { isEventName } from '../events.ts';
import {
  type KeyedMachine,
  keyedTransition,
  type MachineOfWork,
  machinesOfWork,
  machineTimer,
} from './index.a.ts';
import { machineTransitions, machineTransitionsFrom } from './shape.b.ts';

const chapter = readFileSync(
  new URL('../../../../../docs/design/21-state-machines.md', import.meta.url),
  'utf8',
).split('\n');

const headings: Record<MachineOfWork, string> = {
  product: '## 2. ',
  plan_item: '## 3. ',
  task: '## 4. ',
  campaign: '## 5. ',
  draft: '## 6. ',
  check_result: '## 7. ',
  approval_request: '## 8. ',
  standing_approval: '### 8.1 ',
  placement: '## 9. ',
};

/** The rows of the table of a section whose first heading cell is one of `first`. */
function rowsOf(section: string, first: readonly string[]): string[][] {
  const start = chapter.findIndex((line) => line.startsWith(section));
  const after = chapter.slice(start + 1);
  const end = after.findIndex((line) => /^##+ /.test(line));
  const lines = after.slice(0, end);
  const head = lines.findIndex((line) => first.some((word) => line.startsWith(`| ${word} |`)));
  const table = lines.slice(head + 2);
  const stop = table.findIndex((line) => !line.startsWith('|'));
  return table.slice(0, stop).map((line) =>
    line
      .slice(1, -1)
      .split('|')
      .map((cell) => cell.trim()),
  );
}

const names = (cell: string | undefined) => [...(cell ?? '').matchAll(/`([^`]+)`/g)].map((match) => match[1]);

const actors: Record<string, string> = {
  member: 'Member',
  admin: 'Admin',
  supervisor: 'Supervisor',
  operator: 'Operator',
  job: 'Job',
  sender: 'Sender',
  provider: 'Provider',
  person_only: 'A person only',
  release_step: 'The release step',
};

const entries = Object.entries(machinesOfWork) as [MachineOfWork, KeyedMachine][];

describe.each(entries)('the machine of %s', (name, machine) => {
  const states = machine.states.map((state) => state.key);
  const table = rowsOf(headings[name], ['From']);
  const listed = machine.transitions.filter((transition) => !transition.derived);

  it('has the states of the chapter', () => {
    expect(states).toEqual(rowsOf(headings[name], ['State', 'Result']).map((row) => names(row[0])[0]));
  });

  it('has each row of the transition table, in its order', () => {
    expect(listed).toHaveLength(table.length);
    listed.forEach((transition, index) => {
      const row = table[index] ?? [];
      const where = `${name} row ${index + 1}`;
      expect(transition.source, where).toMatch(new RegExp(` row ${index + 1}$`));
      if (row[0]?.startsWith('Any')) expect(transition.from.length, where).toBeGreaterThan(1);
      else expect(transition.from, where).toEqual(names(row[0]));
      if (row[1] === 'The same state') expect(transition.lands, where).toBe('same');
      else expect(transition.to, where).toEqual(names(row[1]));
      expect(transition.events, where).toEqual(names(row[5]).filter((word) => word?.includes('.')));
      if (!row[4]?.startsWith('Any')) expect(transition.operations, where).toEqual(names(row[4]));
      for (const actor of transition.who) expect(row[3], where).toContain(actors[actor]);
      expect(transition.refused_when.length > 0, where).toBe((row[6] ?? '') !== '');
    });
  });

  it('names only its own states and timers, and each key once', () => {
    const keys = machine.transitions.map((transition) => transition.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(states).toContain(machine.initial);
    for (const transition of machine.transitions) {
      expect(keyedTransition(machine, transition.key)).toBe(transition);
      for (const state of [...transition.from, ...transition.to]) expect(states).toContain(state);
      for (const timer of transition.timers ?? []) expect(machineTimer(machine, timer).key).toBe(timer);
    }
    for (const kept of machine.kept) for (const state of kept.in) expect(states).toContain(state);
    expect(machine.events).toEqual([
      ...new Set(machine.transitions.flatMap((transition) => transition.events)),
    ]);
  });

  it('raises only events of the list', () => {
    const raised = [machine, ...machine.kept, ...machine.timers].flatMap(({ events }) => events);
    const awaited = machine.transitions.flatMap((transition) => transition.on_events ?? []);
    expect([...raised, ...awaited].filter((event) => !isEventName(event))).toEqual([]);
  });

  it('reaches every state, and marks the ones nothing leaves', () => {
    for (const state of machine.states) {
      expect(machine.transitions.some((transition) => transition.to.includes(state.key))).toBe(true);
      const leaves = machineTransitionsFrom(machine, state.key).filter(({ lands }) => lands !== 'same');
      expect(state.end === true, state.key).toBe(leaves.length === 0);
    }
  });

  it('gives a change to a person alone exactly where the operation is closed to agents', () => {
    for (const { operations, who, key } of machine.transitions) {
      if (operations.length === 0) continue;
      const closed = operations.every((operation) => mainOperation(operation).agents === 'never');
      expect(who.includes('person_only'), key).toBe(closed);
    }
  });
});

it('answers which rows allow a change, and none for a change that is refused', () => {
  const { plan_item, draft, approval_request } = machinesOfWork;
  expect(machineTransitions(plan_item, 'proposed', 'accepted')).toHaveLength(2);
  expect(machineTransitions(plan_item, 'done', 'running')).toEqual([]);
  expect(machineTransitions(draft, 'waiting_approval', 'waiting_approval')).toHaveLength(2);
  expect(machineTransitions(approval_request, null, 'approved')).toHaveLength(1);
});
