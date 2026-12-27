/** Every name one manifest takes from another, or from the registries, exists there. */
import { describe, expect, it } from 'vitest';
import * as contract from '../src/index.ts';
import { agentOperations } from '../src/manifest/agent-operations.ts';

/** Every string kept under one of the fields, at any depth of any exported list, with where it stands. */
function namesUnder(fields: ReadonlySet<string>): [where: string, name: string][] {
  const found: [string, string][] = [];
  const walk = (value: unknown, where: string, field: string): void => {
    if (typeof value === 'string') {
      if (fields.has(field)) found.push([where, value]);
    } else if (Array.isArray(value)) {
      value.forEach((item, index) => {
        walk(item, `${where}[${index}]`, field);
      });
    } else if (typeof value === 'object' && value !== null && !('_zod' in value) && !(value instanceof Map)) {
      for (const [key, item] of Object.entries(value)) walk(item, `${where}.${key}`, key);
    }
  };
  for (const [name, value] of Object.entries(contract)) {
    if (typeof value !== 'function') walk(value, name, name);
  }
  return found;
}

const strangers = (names: [string, string][], known: Iterable<string>) => {
  const all = new Set(known);
  return names.filter(([, name]) => !all.has(name));
};
const keys = (entries: readonly { key: string }[]) => entries.map(({ key }) => key);

const operations = [...contract.mainOperations, ...contract.adminOperations].map(({ name }) => name);

describe('a name in a manifest', () => {
  it('of an operation is a line of a registry', () => {
    const fields = new Set([
      'operation',
      'operations',
      'check_operation',
      'platform_check_operation',
      'heldByNoAgentType',
      'on_demand',
      'recorded_with',
    ]);
    const names = namesUnder(fields);
    expect(names.length).toBeGreaterThan(2000);
    expect(strangers(names, operations)).toEqual([]);
  });

  it('of an event is an event', () => {
    const names = namesUnder(new Set(['event', 'on_events']));
    const lists = namesUnder(new Set(['events'])).filter(([where]) => !where.startsWith('events['));
    expect(lists.length).toBeGreaterThan(200);
    expect(strangers([...names, ...lists], keys(contract.events))).toEqual([]);
  });

  it('of a model task is a model task', () => {
    const names = namesUnder(new Set(['models', 'model_task', 'model_tasks']));
    expect(names.length).toBeGreaterThan(30);
    expect(strangers(names, keys(contract.modelTasks))).toEqual([]);
  });

  it('of a job is a job kind', () => {
    const known = keys(contract.jobs);
    const named = namesUnder(new Set(['job'])).filter(([where]) => !where.startsWith('machineActorKinds.'));
    expect(named.length).toBeGreaterThan(50);
    expect(strangers(named, known)).toEqual([]);
    expect(
      strangers(
        contract.collectors.map(({ key }) => ['collectors', key]),
        known,
      ),
    ).toEqual([]);
    expect(
      strangers(
        contract.runsAloneJobs.map(({ key }) => ['runsAloneJobs', key]),
        known,
      ),
    ).toEqual([]);
  });
});

it('no manifest holds a key twice', () => {
  const twice: string[] = [];
  for (const [name, value] of Object.entries(contract)) {
    if (!Array.isArray(value)) continue;
    const held = value.map((item) => (typeof item === 'object' && item !== null ? item.key : item));
    if (held.some((key) => typeof key !== 'string')) continue;
    if (new Set(held).size !== held.length) twice.push(name);
  }
  expect(twice).toEqual([]);
});

describe('parity checks 15 and 18', () => {
  it('check 15: every Supervisor-called operation in machine manifests is on the supervisor list', () => {
    const allowed = new Set<string>(agentOperations('supervisor'));
    const allMachines = [
      ...Object.values(contract.machinesOfWork),
      ...contract.machinesB,
      ...Object.values(contract.recordMachines),
    ];
    // Known Ch 21 doc mismatch: task.ts notes browser.act is called by the Operator (22 §3), not the supervisor.
    const knownDocMismatch = new Set([
      'Task.release_standing:browser.act',
      'Task.handoff_while_sending:browser.act',
    ]);
    const violations: string[] = [];
    for (const machine of allMachines) {
      for (const transition of machine.transitions) {
        const who = transition.who as readonly string[];
        // Shared rows (e.g. ['member', 'supervisor']) union operations across all listed callers.
        if (who.length !== 1 || who[0] !== 'supervisor') continue;
        const key = 'key' in transition ? String(transition.key) : transition.source;
        for (const op of transition.operations) {
          if (!allowed.has(op) && !knownDocMismatch.has(`${machine.record}.${key}:${op}`)) {
            violations.push(`${machine.record}.${key}: ${op}`);
          }
        }
      }
    }
    expect(violations).toEqual([]);

    const standing = contract.machinesOfWork.standing_approval.transitions;
    for (const op of ['standing.propose', 'standing.tighten', 'standing.pause', 'standing.end']) {
      expect(
        standing.some(
          (row) =>
            (row.operations as readonly string[]).includes(op) &&
            (row.who as readonly string[]).includes('supervisor'),
        ),
        op,
      ).toBe(true);
    }
    for (const op of ['standing.give', 'standing.decline', 'standing.renew', 'standing.resume']) {
      expect(
        standing.some(
          (row) =>
            (row.operations as readonly string[]).includes(op) &&
            (row.who as readonly string[]).includes('supervisor'),
        ),
        op,
      ).toBe(false);
    }
  });

  it('check 18: every event in Ch 28 §8.1 has a notice rule or unnamed notice with the declared urgency', () => {
    const required: readonly (readonly [string, 'stop' | 'needs_you' | 'fyi'])[] = [
      // stop
      ['standing.paused', 'stop'],
      ['mailbox.paused_itself', 'stop'],
      ['handoff.opened', 'stop'],
      ['connection.lost', 'stop'],
      ['mailbox.access_lost', 'stop'],
      ['pause.started', 'stop'],
      ['runway.low', 'stop'],
      // needs_you
      ['approval.requested', 'needs_you'],
      ['standing.proposed', 'needs_you'],
      ['standing.ending_soon', 'needs_you'],
      ['chat.question_asked', 'needs_you'],
      ['thread.reply_sorted', 'needs_you'],
      // fyi
      ['standing.released', 'fyi'],
      ['decision.defaulted', 'fyi'],
      ['experiment.read', 'fyi'],
    ];
    const allNotices = new Map<string, string>(
      [...contract.noticeRules, ...contract.unnamedNotices].map((entry) => [entry.event, entry.urgency]),
    );
    const knownEvents = new Set<string>(contract.events.map(({ key }) => key));
    for (const [event, urgency] of required) {
      expect(knownEvents.has(event), `event ${event} exists`).toBe(true);
      expect(allNotices.get(event), `notice urgency for ${event}`).toBe(urgency);
    }
  });
});
