/** Agent types as small as a test needs them, in the shape that their own folders have. */
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import {
  type AnyAgentDefinition,
  defineAgentType,
  quoteSchema,
  resultOf,
  type TurnEvent,
} from '../src/define.ts';
import { knowledgeFor } from '../src/knowledge.ts';

export const findings = z.strictObject({
  answer: z.string(),
  quotes: z.array(quoteSchema).default([]),
});

export const drafter = defineAgentType({
  key: 'drafter',
  base: { items: ['Write short sentences'], summary: 'Writes one draft' },
  brief: z.strictObject({
    task_id: idSchema,
    thread: z.string().optional(),
    waits: z.boolean().default(false),
  }),
  job: (brief) => `Write the draft for the task ${brief.task_id}.`,
  async gather(brief, _about, kit) {
    const task = await kit.call('task.get', { task_id: brief.task_id });
    const knowledge = await knowledgeFor(kit, { query: 'how to answer a thread' });
    return {
      reference: [
        { title: 'The task', text: JSON.stringify(task.status === 'ok' ? task.data : null) },
        ...knowledge,
      ],
      ...(brief.thread === undefined
        ? {}
        : {
            outside: [
              {
                from: 'thread',
                source: 'https://forum.example/t/1',
                read_at: '2026-01-05T10:00:00Z',
                text: brief.thread,
              },
            ],
          }),
    };
  },
  phases: () => [{ task: 'drafter.write', result: 'draft' }],
  results: {
    draft: resultOf({
      schema: z.strictObject({ text: z.string() }),
      async record({ text }, about, kit) {
        await kit.call('draft.save', { body: text, run_id: about.runId });
      },
    }),
  },
  waitAfter: (operation, _input, answer) =>
    operation === 'fact.list' &&
    answer.status === 'ok' &&
    typeof answer.data === 'object' &&
    'job' in (answer.data ?? {})
      ? {
          events: ['thread.answered'],
          record: { kind: 'thread', id: (answer.data as { job: string }).job },
          most_seconds: 3600,
        }
      : null,
});

export const researcher = defineAgentType({
  key: 'researcher',
  base: { items: ['Open what you cite'], summary: 'Answers one question' },
  brief: z.strictObject({ question: z.string() }),
  job: ({ question }) => question,
  phases: () => [{ task: 'researcher.report', result: 'findings' }],
  results: { findings: resultOf({ schema: findings }) },
});

export const sorter = defineAgentType({
  key: 'sorter',
  base: { items: ['One kind'], summary: 'Sorts one message' },
  brief: z.strictObject({ message_id: idSchema }),
  job: ({ message_id }) => `Sort the message ${message_id}.`,
  phases: () => [{ task: 'sorter.classify', tools: 'none', result: 'kind' }],
  results: { kind: resultOf({ schema: z.strictObject({ kind: z.string() }) }) },
  startsOn: [{ event: 'thread.opened', brief: (event) => ({ brief: { message_id: event.record.id } }) }],
});

export const operator = defineAgentType({
  key: 'operator',
  base: { items: ['Read before you act'], summary: 'Works one session' },
  brief: z.strictObject({ goal: z.string() }),
  job: ({ goal }) => goal,
  phases: () => [{ task: 'operator.act', result: 'done' }],
  results: { done: resultOf({ schema: z.strictObject({ done: z.boolean() }) }) },
  noProgressSeconds: 180,
});

const list = (events: readonly TurnEvent[]) =>
  events.map(({ name, record }) => `${name} ${record.id}`).join('\n');

export const supervisor = defineAgentType({
  key: 'supervisor',
  base: { items: ['Rules first'], summary: 'Runs one product' },
  brief: z.strictObject({}),
  job: () => 'Look after the product.',
  phases: () => [{ task: 'supervisor.step' }],
  results: {},
  turn: {
    rules: {
      'approval.approved': async (event, _about, kit) => {
        await kit.call('task.update', { task_id: event.record.id, note: 'It is on its way' });
        return 'settled';
      },
      'product.planned': async () => 'model',
    },
    scheduled: async () => 'model',
    job: ({ events, schedule }) => `Decide what to do.\n${schedule ?? ''}\n${list(events)}`,
    phases: () => [{ task: 'supervisor.step' }],
  },
});

export const orchestrator = defineAgentType({
  key: 'orchestrator',
  base: { items: ['Share the budget'], summary: 'Runs the organization' },
  brief: z.strictObject({}),
  job: () => 'Share the budget.',
  phases: () => [{ task: 'orchestrator.turn' }],
  results: {},
  turn: {
    rules: { 'product.registered': async () => 'model' },
    job: ({ events }) => `Share the budget.\n${list(events)}`,
    phases: () => [{ task: 'orchestrator.turn' }],
  },
});

/** Reads a draft whose record names this provider as its writer. */
export const reviewerOf = (provider: string | null) =>
  defineAgentType({
    key: 'reviewer',
    base: { items: ['Read the text'], summary: 'Checks one text' },
    brief: z.strictObject({ draft_id: idSchema }),
    job: ({ draft_id }) => `Check the draft ${draft_id}.`,
    gather: async () => ({ notProviders: provider === null ? [] : [provider] }),
    phases: () => [{ task: 'reviewer.check', tools: 'none', result: 'review' }],
    results: { review: resultOf({ schema: z.strictObject({ verdict: z.string() }) }) },
  });

export const definitions: readonly AnyAgentDefinition[] = [
  drafter,
  researcher,
  sorter,
  operator,
  supervisor,
  orchestrator,
];
