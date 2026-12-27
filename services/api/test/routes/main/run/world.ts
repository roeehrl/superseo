/** A run with its trace, stored as the engine stores it. */
import { codonic, type TestApp } from '@superseo/api/testing';
import { type JsonObject, json, type Runs } from '@superseo/db';
import {
  buildModelCall,
  buildRun,
  buildRunContent,
  buildRunStep,
} from '@superseo/testing/builders/knowledge_agents';
import { buildProduct } from '@superseo/testing/builders/product';
import type { Insertable } from 'kysely';

const org_id = codonic.id;
/** A value for a `jsonb` column of a builder. */
export const stored = (value: unknown) => json(value as JsonObject) as never;
export const fence = (text: string, from = 'reply', source = 'https://forum.example/1') =>
  `<<outside k7 from="${from}" source="${source}" read="2027-01-11T08:00Z">>\n${text}\n<<end k7>>`;

/** A run that ended, or in the state that is given, with what it was asked. */
export async function askedRun(
  app: TestApp,
  request: Readonly<Record<string, unknown>> = {},
  values: Partial<Insertable<Runs>> = {},
) {
  const run = await buildRun(app.build, {
    org_id,
    agent_type: 'researcher',
    trigger: 'person',
    state: 'failed',
    ...values,
  });
  await buildRunContent(app.build, {
    org_id,
    run_id: run.id,
    content: stored({
      request: {
        kind: 'job',
        brief: { question: 'Which directories take developer tools?' },
        mode: null,
        becomes: null,
        campaign_id: null,
        passed_micros: null,
        ...request,
      },
    }),
  });
  return run;
}

export interface StepOf {
  readonly seq: number;
  readonly key: string;
  readonly kind?: 'model_call' | 'tool_call' | 'handoff';
  readonly input?: Readonly<Record<string, unknown>>;
  readonly output?: Readonly<Record<string, unknown>>;
  readonly subject?: string;
  readonly values?: Readonly<Record<string, unknown>>;
}

/** One step that is done, with what went in and what came out. */
export async function tracedStep(app: TestApp, run_id: string, of: StepOf) {
  const { seq, key, kind = 'tool_call', input = {}, output, subject = 'run_trace', values = {} } = of;
  const step = await buildRunStep(app.build, { org_id, run_id, seq, kind, state: 'done', ...values });
  await buildRunContent(app.build, {
    org_id,
    run_id,
    step_id: step.id,
    kind: kind === 'model_call' ? 'message' : 'tool_input',
    subject: 'run_trace',
    content: stored({ ...input, key }),
  });
  if (output !== undefined) {
    await buildRunContent(app.build, {
      org_id,
      run_id,
      step_id: step.id,
      direction: 'output',
      kind: kind === 'model_call' ? 'model_output' : 'tool_output',
      subject,
      content: stored(output),
    });
  }
  return step;
}

/** A failed run of a product with a model call that asked for a tool, that tool's answer and a last answer. */
export async function tracedRun(app: TestApp, values: Partial<Insertable<Runs>> = {}) {
  const { id: product_id } = await buildProduct(app.build, { org_id, name: 'Lingolens' });
  const run = await askedRun(app, {}, { product_id, spent_micros: 7000, steps_used: 3, ...values });
  const asks = await tracedStep(app, run.id, {
    seq: 0,
    key: 'model:0:0',
    kind: 'model_call',
    input: {
      task: 'researcher.search',
      tools: ['fact__list'],
      messages: [
        {
          role: 'user',
          parts: [
            { type: 'text', text: 'The opening with every block of the prompt' },
            { type: 'text', text: 'Begin.' },
          ],
        },
      ],
    },
    output: {
      parts: [
        { type: 'private', provider: 'anthropic', model: 'sample-model', data: 'private thought' },
        { type: 'tool_call', id: 'a', name: 'fact__list', input: { state: 'confirmed' } },
      ],
      text: '',
      output: null,
      stop: 'tool_calls',
      changed_from: null,
      tries: 2,
    },
    values: {
      name: 'researcher.search',
      task: 'researcher.search',
      provider: 'anthropic',
      tier: 'balanced',
      input_tokens: 1000,
      output_tokens: 200,
      cost_micros: 5000,
      duration_ms: 1200,
    },
  });
  await buildModelCall(app.build, {
    org_id,
    run_id: run.id,
    run_step_id: asks.id,
    product_id,
    agent_type: 'researcher',
    tier: 'balanced',
    outcome: 'overloaded',
    cost_micros: 0,
    input_tokens: 0,
    output_tokens: 0,
  });
  await buildModelCall(app.build, {
    org_id,
    run_id: run.id,
    run_step_id: asks.id,
    product_id,
    agent_type: 'researcher',
    tier: 'balanced',
    cache_read_tokens: 300,
  });
  return { run, product_id, asks };
}
