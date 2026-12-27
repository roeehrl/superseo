/** The definitions that ship, each run by the engine over fake models and fake routes. */
import { isBuiltContract } from '@superseo/api-contract/ops';
import { randomIds } from '@superseo/api-contract/primitives';
import { isMainOperation } from '@superseo/api-contract/registry';
import { afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { z } from 'zod';
import type { AgentKey } from '../src/define.ts';
import { loadDefinitions } from '../src/load.ts';
import { type Contracts, loadMainContracts } from '../src/tools.ts';
import { createWorld, type Handler, ok, type World } from './world.ts';

export const id = () => randomIds.next();
export const readAt = '2026-01-05T10:00:00.000Z';
export const outside = (source: string, text: string, from = 'page') => ({
  from,
  source,
  read_at: readAt,
  text,
});
export const quote = (source: string, text: string, from = 'page') => ({
  from,
  source,
  read_at: readAt,
  quote: text,
});
export const fact = { id: id(), statement: 'It runs offline', state: 'confirmed', is_public: true };

type Answers = Record<string, unknown>;

type Schema = Readonly<Record<string, unknown>>;
/**
 * The fields of an answer that its contract does not have. A test says only what matters to it, so a field that is
 * left out is no mistake. One that is invented hides a definition that reads what no route gives.
 */
function invented(value: unknown, schema: Schema, whole: Schema, path: string): string[] {
  if (value === null || typeof value !== 'object') return [];
  if (typeof schema.$ref === 'string') {
    const held = schema.$ref
      .split('/')
      .slice(1)
      .reduce<unknown>((at, name) => (at as Schema)[name], whole);
    return invented(value, held as Schema, whole, path);
  }
  const among = (schema.anyOf ?? schema.oneOf) as readonly Schema[] | undefined;
  if (among !== undefined) {
    const found = among
      .filter(({ type }) => type !== 'null')
      .map((one) => invented(value, one, whole, path))
      .toSorted((a, b) => a.length - b.length);
    return found[0] ?? [];
  }
  if (Array.isArray(value)) {
    return schema.items === undefined
      ? []
      : value.flatMap((item) => invented(item, schema.items as Schema, whole, `${path}[]`));
  }
  const { properties, additionalProperties } = schema as {
    properties?: Schema;
    additionalProperties?: unknown;
  };
  if (properties === undefined && additionalProperties !== false) return [];
  return Object.entries(value).flatMap(([name, held]) => {
    const inner = properties?.[name] ?? (additionalProperties === false ? undefined : additionalProperties);
    if (inner === undefined) return [`${path}.${name}`];
    return typeof inner === 'object' ? invented(held, inner as Schema, whole, `${path}.${name}`) : [];
  });
}

export function useTypes() {
  let world: World;
  let start: Handler;
  let contracts: Contracts;
  const answered: { operation: string; data: unknown }[] = [];
  beforeAll(async () => {
    contracts = await loadMainContracts();
    world = await createWorld(await loadDefinitions());
    const started = world.handlers.get('run.start');
    if (started === undefined) throw new Error('The world starts no runs');
    start = started;
  });
  beforeEach(() => {
    world.calls.length = 0;
    for (const name of [...world.handlers.keys()]) world.handlers.delete(name);
    for (const provider of [world.anthropic, world.gemini]) provider.reset();
    // A run that is started here is held to the brief of its type, has its row, and goes no further.
    world.handlers.set('run.start', (request, call) => {
      const { agent_type, brief } = request.input as { agent_type: 'drafter'; brief: unknown };
      world.deps.catalog.get(agent_type).brief.parse(brief);
      return start(request, { ...call, enqueue: async () => {} } as typeof call);
    });
    api.answers({
      'fact.list': { items: [fact] },
      'fact.never_say_list': { items: [{ kind: 'phrase', value: 'best in class' }] },
      'knowledge.search': { items: [] },
    });
  });
  // The routes are fakes, so this is what holds the calls of a definition to what the real ones take.
  afterEach(() => {
    const wrong = world.calls.flatMap(({ operation, input }) => {
      const contract = isMainOperation(operation) ? contracts(operation) : undefined;
      if (contract === undefined || !isBuiltContract(contract)) return [`${operation} has no contract`];
      const read = contract.input.safeParse(input);
      return read.success ? [] : [`${operation}: ${z.prettifyError(read.error)}`];
    });
    const strange = answered.splice(0).flatMap(({ operation, data }) => {
      const contract = isMainOperation(operation) ? contracts(operation) : undefined;
      if (contract === undefined || !isBuiltContract(contract)) return [];
      const schema = z.toJSONSchema(contract.output, { unrepresentable: 'any' }) as Schema;
      return invented(data, schema, schema, operation);
    });
    expect([...new Set([...wrong, ...strange])]).toEqual([]);
  });
  const api = {
    get world() {
      return world;
    },
    /** What routes answer: data, or a handler. */
    answers(answers: Answers) {
      for (const [name, answer] of Object.entries(answers)) {
        world.handlers.set(name, async (request, call) => {
          const given = typeof answer === 'function' ? await (answer as Handler)(request, call) : ok(answer);
          if (given.status === 'ok') answered.push({ operation: name, data: given.data });
          return given;
        });
      }
    },
    async run(type: Exclude<AgentKey, 'custom'>, brief: unknown, mode?: string) {
      const runId = await world.start({ agent: { type }, brief, ...(mode === undefined ? {} : { mode }) });
      await world.work(runId);
      return world.run(runId);
    },
    /** What was called, without who called. */
    inputs: (name: string) => world.made(name).map(({ input }) => input as Record<string, unknown>),
    /** All that a model was shown for a task, in one text. */
    shown(task: string) {
      return world
        .asked(task)
        .map(({ system, messages }) => JSON.stringify([system.map(({ text }) => text), messages]))
        .join('\n');
    },
    /** One event of the product, and the turn that reads it. */
    async on(
      name: string,
      record: { kind: string; id: string },
      params: Record<string, unknown> = {},
      /** What the supervisor's model does with it, where the rules leave it to one. */
      ...replies: Parameters<World['script']>[1][]
    ) {
      for (const task of ['supervisor.step', 'orchestrator.turn']) world.script(task, { text: 'Noted' });
      const [first, ...rest] = replies;
      if (first !== undefined) world.script('supervisor.step', first, ...rest);
      await world.emit({ name, record, product_id: world.productId, params } as never);
      await world.drain();
      await world.clock.advance(30_000);
      await world.drain();
    },
  };
  return api;
}
