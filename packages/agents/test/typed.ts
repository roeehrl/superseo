/** The definitions that ship, each run by the engine over fake models and fake routes. */
import { randomIds } from '@superseo/api-contract/primitives';
import { beforeAll, beforeEach } from 'vitest';
import type { AgentKey } from '../src/define.ts';
import { loadDefinitions } from '../src/load.ts';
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

export function useTypes() {
  let world: World;
  let start: Handler;
  beforeAll(async () => {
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
  const api = {
    get world() {
      return world;
    },
    /** What routes answer: data, or a handler. */
    answers(answers: Answers) {
      for (const [name, answer] of Object.entries(answers)) {
        world.handlers.set(name, typeof answer === 'function' ? (answer as Handler) : () => ok(answer));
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
    async on(name: string, record: { kind: string; id: string }, params: Record<string, unknown> = {}) {
      for (const task of ['supervisor.step', 'orchestrator.turn']) world.script(task, { text: 'Noted' });
      await world.emit({ name, record, product_id: world.productId, params } as never);
      await world.drain();
      await world.clock.advance(30_000);
      await world.drain();
    },
  };
  return api;
}
