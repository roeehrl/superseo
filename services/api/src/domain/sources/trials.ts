/** Trials of coding agents with the product. Chapter 10 sections 4.5 and 5.6. */
import { refuse } from '@superseo/api-contract/ops';
import {
  type TrialAgent,
  trialAgentsSettingSchema,
  type trialKindSchema,
  type trialResultSchema,
} from '@superseo/api-contract/ops/main/source';
import type { AgentTrials, Trx } from '@superseo/db';
import { type RawBuilder, type Selectable, sql } from 'kysely';
import type { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';

export type Trial = Selectable<AgentTrials>;
export type TrialKind = z.infer<typeof trialKindSchema>;
type TrialResult = z.infer<typeof trialResultSchema>;

/** A trial is stopped when it has cost this much (Assumed). */
export const trialMostMicros = 2_000_000;
/** How many of the last trials an estimate looks at. */
const lastTrials = 5;

/** What runs an agent of npm. */
const image = 'node:22';
/**
 * The three that chapter 10 section 5.6 starts with, each as its own documentation says it runs with no person. The
 * container has nothing to protect and is thrown away, so each may run every command.
 */
export const startingAgents: readonly TrialAgent[] = [
  {
    key: 'claude-code',
    name: 'Claude Code',
    image,
    install: 'npm install -g @anthropic-ai/claude-code',
    command: ['claude', '-p', '{instruction}', '--dangerously-skip-permissions'],
    key_variable: 'ANTHROPIC_API_KEY',
    key_of: 'Anthropic',
    model: '',
    is_enabled: true,
  },
  {
    key: 'codex',
    name: 'Codex',
    image,
    install: 'npm install -g @openai/codex',
    command: [
      'codex',
      'exec',
      '--dangerously-bypass-approvals-and-sandbox',
      '--skip-git-repo-check',
      '{instruction}',
    ],
    key_variable: 'CODEX_API_KEY',
    key_of: 'OpenAI',
    model: '',
    is_enabled: true,
  },
  {
    key: 'cursor',
    name: 'Cursor',
    image,
    install: 'curl -fsS https://cursor.com/install | bash',
    command: ['cursor-agent', '-p', '--force', '{instruction}'],
    key_variable: 'CURSOR_API_KEY',
    key_of: 'Cursor',
    model: '',
    is_enabled: false,
  },
];

/**
 * The coding agents that the platform has an adapter for. They are data that its team keeps in the row
 * `trial.agents`, which stands in place of the starting three once it is there.
 */
export async function trialAgents(trx: Trx): Promise<TrialAgent[]> {
  const row = await trx
    .selectFrom('platform_settings')
    .select('value')
    .where('key', '=', 'trial.agents')
    .executeTakeFirst();
  const all = row === undefined ? startingAgents : trialAgentsSettingSchema.parse(row.value);
  return all.filter((one) => one.is_enabled);
}

export async function trialAgent(trx: Trx, key: string): Promise<TrialAgent> {
  const all = await trialAgents(trx);
  const found = all.find((one) => one.key === key);
  if (found !== undefined) return found;
  if (all.length === 0) throw refuse.state('not set up', 'No coding agent can be tried at the moment.');
  throw refuse.invalid('agent', `One of ${all.map((one) => one.key).join(', ')}.`);
}

/** What one more would cost: the middle of the last ones that ran, or else the most that one may cost. */
export async function trialEstimate(
  { trx, orgId }: Pick<ReadContext, 'trx' | 'orgId'>,
  of: { readonly product_id: string; readonly agent: string; readonly kind: TrialKind },
): Promise<{ cost_micros: number; from_trials: number }> {
  const rows = await trx
    .selectFrom('agent_trials')
    .select('cost_micros')
    .where('org_id', '=', orgId)
    .where('product_id', '=', of.product_id)
    .where('agent', '=', of.agent)
    .where('kind', '=', of.kind)
    .where('result', 'is not', null)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(lastTrials)
    .execute();
  const costs = rows.map((row) => Number(row.cost_micros)).sort((a, b) => a - b);
  const middle = costs[Math.floor(costs.length / 2)];
  return { cost_micros: Math.min(middle ?? trialMostMicros, trialMostMicros), from_trials: costs.length };
}

/** The product's own check command, from an install path that works, or else from the newest that has one. */
export async function checkCommandOf(
  { trx, orgId }: Pick<ReadContext, 'trx' | 'orgId'>,
  productId: string,
): Promise<string | null> {
  const path = await trx
    .selectFrom('install_paths')
    .select('check_command')
    .where('org_id', '=', orgId)
    .where('product_id', '=', productId)
    .where('check_command', '<>', '')
    .orderBy((eb) => eb('state', '=', 'live'), 'desc')
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .executeTakeFirst();
  return path?.check_command ?? null;
}

/** The one instruction of a trial. An install trial may use nothing but the documentation. */
export const installInstruction = (product: string, address: string): string =>
  `Install ${product} and do its first task. Use only the public documentation at ${address}.`;

/** The state of a trial, as its columns say it. */
export const trialStateInSql: RawBuilder<string> = sql<string>`case
  when failed_reason is not null then 'failed' when finished_at is not null then 'finished'
  when started_at is not null then 'running' else 'queued' end`;

function stateOf(trial: Trial): 'queued' | 'running' | 'finished' | 'failed' {
  if (trial.failed_reason !== null) return 'failed';
  if (trial.finished_at !== null) return 'finished';
  return trial.started_at === null ? 'queued' : 'running';
}

export async function showTrials(ctx: ReadContext, trials: readonly Trial[]) {
  const asker = (trial: Trial): ActorRef => ({ by: trial.asked_by, via: trial.asked_via_login_id });
  const named = await actorsOf(ctx, trials.map(asker));
  return trials.map((trial) => ({
    id: trial.id,
    product_id: trial.product_id,
    kind: trial.kind as TrialKind,
    agent: trial.agent,
    model: trial.model,
    image: trial.image,
    instruction: trial.instruction,
    check_command: trial.check_command,
    release_tag: trial.release_tag,
    state: stateOf(trial),
    failed_reason: trial.failed_reason,
    result: trial.result as TrialResult | null,
    stopped_at: trial.stopped_at,
    transcript_file_id: trial.transcript,
    run_id: trial.run_id,
    asked: { by: named(asker(trial)), at: trial.created_at },
    started_at: trial.started_at,
    finished_at: trial.finished_at,
    duration_ms: trial.duration_ms === null ? null : Number(trial.duration_ms),
    cost_micros: Number(trial.cost_micros),
  }));
}
