/** Every name one manifest takes from another, or from the registries, exists there. */
import { describe, expect, it } from 'vitest';
import * as contract from '../src/index.ts';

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
