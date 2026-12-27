/**
 * Tries a product with one coding agent and no person: whether it can be installed from its public documentation, or
 * whether an agent picks it. Chapter 10 section 5.6, chapter 12 section 5.6.
 *
 * Without a trial in its payload, once a month and after a release, it asks for one of each agent. `source.trial_start`
 * makes the row and queues the job that has it.
 *
 * What says nothing about the product, such as an agent that could not be started, is `failed_reason` and no result:
 * a count never takes it for a stop. The place where an install stopped becomes a task for the repository.
 */
import { raiseTask } from '@superseo/api/machines';
import { orgFileKey } from '@superseo/api-contract/ports';
import { costOf, dayOf, type KnownModels, loadModels } from '@superseo/llm';
import { sql } from 'kysely';
import { z } from 'zod';
import { trialAgents, trialMostMicros } from '../api.ts';
import type { JobContext } from '../context.ts';
import { defineJob, GiveUpError, later } from '../define.ts';
import { keepSpending, moneyLeft } from '../models_and_tests_jobs/trial-ledger.ts';
import type { TrialEnd, Usage } from '../models_and_tests_jobs/trial-machine.ts';
import { pickOf, placeOf } from '../models_and_tests_jobs/trial-result.ts';

const payload = z.object({
  org_id: z.uuid(),
  product_id: z.uuid(),
  trial_id: z.uuid().optional(),
  release_tag: z.string().min(1).optional(),
});
type Payload = z.infer<typeof payload>;
interface Named extends Payload {
  readonly trial_id: string;
}

/** With less than this left an agent does not get past its first calls. */
const leastMicros = 100_000;

/** Asks for a trial of each agent, for the month or for the release. */
async function askForAll(ctx: JobContext, { org_id, product_id, release_tag }: Payload): Promise<void> {
  if (ctx.trials === undefined) {
    // Rows that all say the same of this platform would tell nobody anything about the product.
    ctx.log.warn({ product_id }, 'This platform has no machine for trials, so none is asked for');
    return;
  }
  const agents = await ctx.inOrg(org_id, ({ trx }) => trialAgents(trx));
  const why = release_tag ?? ctx.now.toISOString().slice(0, 7);
  for (const agent of agents) {
    const answer = await ctx.routes.asSystem(
      // The month or the release has one trial of each, however often this job runs.
      { org_id, kind: ctx.kind, key: `${product_id}:${why}:${agent.key}` },
      'source.trial_start',
      { product_id, agent: agent.key, ...(release_tag === undefined ? {} : { release_tag }) },
      { confirm: true },
    );
    // A product with no documentation, or with nothing that could be checked, is not tried. Neither is one twice.
    if (answer.status !== 'ok') ctx.log.info({ product_id, agent: agent.key }, 'The product is not tried');
  }
}

interface Prices {
  readonly models: KnownModels;
  readonly costOf: (model: string, usage: Usage) => number;
}
/** What a call costs, by the prices of the platform. One that has no price there counts as the dearest of all. */
async function priceList(ctx: JobContext, provider: string): Promise<Prices | null> {
  const models = await ctx.asPlatform(({ trx }) => loadModels(trx));
  const moment = { isBatch: false, day: dayOf(ctx.now) };
  const all = [...models.values()].filter(({ capabilities }) => !capabilities.embeddings);
  const probe: Usage = { input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
  if (all.every(({ prices }) => costOf(prices, probe, moment) === null)) return null;
  return {
    models,
    costOf(name, usage) {
      const known = models.get(`${provider}/${name}`);
      const cost = known === undefined ? null : costOf(known.prices, usage, moment);
      return cost ?? Math.max(...all.map(({ prices }) => costOf(prices, usage, moment) ?? 0));
    },
  };
}

const read = (ctx: JobContext, { org_id, product_id, trial_id }: Named) =>
  ctx.inOrg(org_id, async ({ trx }) => {
    const trial = await trx
      .selectFrom('agent_trials as t')
      .innerJoin('products as p', (join) =>
        join.onRef('p.org_id', '=', 't.org_id').onRef('p.id', '=', 't.product_id'),
      )
      .selectAll('t')
      .select(['p.name as product_name', 'p.key as product_key', 'p.state as product_state'])
      .where('t.org_id', '=', org_id)
      .where('t.product_id', '=', product_id)
      .where('t.id', '=', trial_id)
      .executeTakeFirst();
    if (trial === undefined) return null;
    const sources = await trx
      .selectFrom('product_sources')
      .select(['id', 'kind', 'url', 'repository'])
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .where('removed_at', 'is', null)
      .execute();
    const agent = (await trialAgents(trx)).find(({ key }) => key === trial.agent) ?? null;
    return { trial, sources, agent };
  });
type Found = NonNullable<Awaited<ReturnType<typeof read>>>;

/** The hosts that serve what is on each repository host. */
const besideRepository: Readonly<Record<string, readonly string[]>> = {
  'github.com': ['githubusercontent.com', 'ghcr.io', 'github.io'],
  'gitlab.com': ['gitlab.io', 'gitlab-static.net'],
  'bitbucket.org': ['bitbucket.io'],
};
/** The product's own sites and its repository host. The address that the agent was given is one of them. */
function hostsOf({ trial, sources }: Found): string[] {
  const given = /https?:\/\/\S+/.exec(trial.kind === 'install' ? trial.instruction : '')?.[0] ?? null;
  const addresses = [
    given,
    ...sources.filter(({ kind }) => kind !== 'store_listing').map(({ url }) => url),
    ...(sources.some(({ repository }) => repository !== null) ? ['https://github.com'] : []),
  ];
  const hosts = addresses.flatMap((one) =>
    one !== null && URL.canParse(one) ? [new URL(one).hostname.replace(/^www\./, '')] : [],
  );
  return [...new Set(hosts.flatMap((host) => [host, ...(besideRepository[host] ?? [])]))];
}

/** The transcript as a person reads it: what it was told, each step, each address, what it printed, the check. */
function transcriptOf({ trial }: Found, end: TrialEnd): string {
  const steps = end.steps.map(({ tool, did, failed, answer }) => {
    const mark = failed === true ? ' (failed)' : '';
    return `$ ${did}   [${tool}]${mark}${answer === '' ? '' : `\n${answer}`}`;
  });
  const requests = end.requests.map(
    ({ at, address, was_allowed }) => `${at.toISOString()} ${was_allowed ? 'open   ' : 'refused'} ${address}`,
  );
  const checked =
    end.how === 'done' && end.check !== null
      ? [`${end.check.passed ? 'It passed.' : 'It did not pass.'}`, end.check.output]
      : ['It was not run.'];
  const model = end.model ?? trial.model;
  return [
    `Told: ${trial.instruction}`,
    `Agent: ${trial.agent}${model === '' ? '' : `, ${model}`}, in ${trial.image}`,
    '',
    '== What it did ==',
    ...steps,
    '',
    '== What it asked for ==',
    ...requests,
    '',
    '== What it printed ==',
    end.output,
    '',
    ...(trial.check_command === null ? [] : [`== The check: ${trial.check_command} ==`, ...checked, '']),
  ].join('\n');
}

/** Keeps the transcript as a file of the organization, at one place for each trial. */
async function keepTranscript(ctx: JobContext, found: Found, end: TrialEnd): Promise<string> {
  const { org_id, id, product_id, agent, transcript } = found.trial;
  const r2_key = orgFileKey(org_id, 'trials', `${id}.txt`);
  const content_type = 'text/plain; charset=utf-8';
  const file_id =
    transcript ??
    (await ctx.inOrg(org_id, async (call) => {
      const file = ctx.ids.next();
      await call.trx
        .insertInto('files')
        .values({
          id: file,
          org_id,
          product_id,
          kind: 'capture',
          name: `Trial of ${agent}`,
          r2_key,
          content_type,
        })
        .execute();
      await ctx.ports.machines.created(call, { table: 'files', id: file, state: 'preparing', product_id });
      await call.trx
        .updateTable('agent_trials')
        .set({ transcript: file })
        .where('org_id', '=', org_id)
        .where('id', '=', id)
        .execute();
      return file;
    }));
  const body = Buffer.from(transcriptOf(found, end), 'utf8');
  const { size_bytes } = await ctx.ports.files.put({ key: r2_key, body, content_type });
  await ctx.inOrg(org_id, async (call) => {
    const { state } = await call.trx
      .selectFrom('files')
      .select('state')
      .where('org_id', '=', org_id)
      .where('id', '=', file_id)
      .executeTakeFirstOrThrow();
    if (state !== 'preparing') return;
    await ctx.ports.machines.transition(call, {
      table: 'files',
      id: file_id,
      from: ['preparing'],
      to: 'ready',
      set: { size_bytes },
    });
  });
  return file_id;
}

/** Which model it was, since a new version can turn a pick over. What was asked for stands where none answered. */
const modelOf = ({ model }: TrialEnd) => (model === null ? {} : { model });

/** Ends a trial that says nothing about the product. */
const fail = (
  ctx: JobContext,
  { org_id, trial_id }: Named,
  why: string,
  more: { cost_micros?: number; model?: string } = {},
) =>
  ctx.inOrg(org_id, ({ trx }) =>
    trx
      .updateTable('agent_trials')
      .set({ finished_at: ctx.clock.now(), failed_reason: why.slice(0, 1000), ...more })
      .where('org_id', '=', org_id)
      .where('id', '=', trial_id)
      .where('finished_at', 'is', null)
      .execute(),
  );

async function finish(ctx: JobContext, found: Found, end: TrialEnd, cost_micros: number): Promise<void> {
  const { trial, sources } = found;
  const { org_id, product_id, id } = trial;
  const repository = sources.find((source) => source.repository !== null);
  const names = [
    trial.product_name,
    trial.product_key,
    ...sources.flatMap((source) => source.repository?.split('/').at(-1) ?? []),
  ];
  const isInstall = trial.kind === 'install';
  const result = isInstall
    ? end.how === 'done' && end.check?.passed === true
      ? 'succeeded'
      : 'stopped'
    : pickOf(end, names);
  const stopped_at = result === 'stopped' ? placeOf(end) : null;
  await ctx.inOrg(org_id, async (call) => {
    const { numUpdatedRows } = await call.trx
      .updateTable('agent_trials')
      .set({
        result,
        stopped_at,
        cost_micros,
        ...modelOf(end),
        duration_ms: end.duration_ms,
        finished_at: ctx.clock.now(),
      })
      .where('org_id', '=', org_id)
      .where('id', '=', id)
      .where('finished_at', 'is', null)
      .executeTakeFirst();
    if (numUpdatedRows === 0n || !isInstall || result !== 'stopped' || repository === undefined) return;
    const name = found.agent?.name ?? trial.agent;
    // A month later the same agent stops at the same place: while that is being mended nothing more is asked.
    const { rows } = await sql`
      select t.id from tasks t join agent_trials other on other.org_id = t.org_id and other.id = t.record_id
      where t.org_id = ${org_id} and t.product_id = ${product_id} and t.kind = 'oss.repo_fix'
        and t.record_kind = 'agent_trial' and other.agent = ${trial.agent}
        and t.state in ('scheduled', 'preparing', 'needs_person', 'held', 'sending') limit 1`.execute(
      call.trx,
    );
    if (rows.length > 0) return;
    await raiseTask(call, {
      product_id,
      kind: 'oss.repo_fix',
      title: `Mend the place where ${name} stopped`,
      reason: `${name} was told to install ${trial.product_name} from its public documentation alone, and stopped. The trial has the place and the transcript. The next trial has to pass that step.`,
      record: { kind: 'agent_trial', id },
      minutes: 10,
      prepared: true,
    });
  });
}

async function readCheckpoint(
  ctx: JobContext,
  key: string,
): Promise<{ readonly end: TrialEnd; readonly cost_micros: number } | null> {
  const stored = await ctx.ports.files.get(key);
  if (stored === null) return null;
  const chunks: Uint8Array[] = [];
  for await (const chunk of stored.body) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
    readonly end: TrialEnd;
    readonly cost_micros: number;
  };
}

async function runTrial(ctx: JobContext, given: Named) {
  const found = await read(ctx, given);
  if (found === null) throw new GiveUpError(`There is no trial ${given.trial_id}`);
  const { trial, agent } = found;
  if (trial.finished_at !== null) return undefined;
  const endKey = orgFileKey(given.org_id, 'trials', `${given.trial_id}.end.json`);
  let done = await readCheckpoint(ctx, endKey);
  if (done === null) {
    const { trials } = ctx;
    if (trials === undefined) return void (await fail(ctx, given, 'The platform has no machine for trials.'));
    if (trial.product_state === 'archived') return void (await fail(ctx, given, 'The product was archived.'));
    if (agent === null) return void (await fail(ctx, given, `${trial.agent} is not tried any more.`));
    const provider = agent.key_of.toLowerCase();
    const prices = await priceList(ctx, provider);
    if (prices === null)
      return void (await fail(ctx, given, 'No model has a price, so nothing would end it.'));
    // What an earlier try spent was spent, however it ended, and the ceiling is that of the trial.
    const before = Number(trial.cost_micros);
    const most_micros = Math.min(
      trialMostMicros - before,
      await moneyLeft(ctx, given.org_id, given.product_id),
    );
    if (most_micros < leastMicros) {
      const why =
        trialMostMicros - before < leastMicros ? 'It was cut short too often.' : 'The budget is spent.';
      return void (await fail(ctx, given, why));
    }
    await ctx.inOrg(given.org_id, ({ trx }) =>
      trx
        .updateTable('agent_trials')
        .set({ started_at: ctx.clock.now() })
        .where('org_id', '=', given.org_id)
        .where('id', '=', given.trial_id)
        .where('started_at', 'is', null)
        .execute(),
    );

    const end = await trials.run(
      {
        trial_id: trial.id,
        agent: { ...agent, image: trial.image },
        model: trial.model,
        instruction: trial.instruction,
        check_command: trial.check_command,
        hosts: hostsOf(found),
        most_micros,
        costOf: prices.costOf,
        spending: keepSpending(ctx, {
          ...given,
          run_id: trial.run_id,
          provider,
          before,
          models: prices.models,
        }),
      },
      ctx.signal,
    );
    const cost_micros = before + end.cost_micros;
    if (end.how === 'interrupted') {
      return later(ctx.clock.now(), 'The worker had to stop in the middle of a trial');
    }
    // Checkpoint TrialEnd before writing the transcript or finishing so retries never re-run the paid agent.
    done = { end, cost_micros };
    await ctx.ports.files.put({
      key: endKey,
      body: Buffer.from(JSON.stringify(done), 'utf8'),
      content_type: 'application/json',
    });
  }
  const { end, cost_micros } = done;
  await keepTranscript(ctx, found, end);
  if (end.how === 'not_run') {
    await fail(ctx, given, end.why, { cost_micros, ...modelOf(end) });
  } else {
    await finish(ctx, found, end, cost_micros);
  }
  await ctx.ports.files.remove(endKey).catch((error: unknown) => {
    ctx.log.warn({ trial_id: given.trial_id, error: String(error) }, 'The trial checkpoint was not removed');
  });
  return undefined;
}

export default defineJob<Payload>({
  kind: 'trial.run',
  payload,
  // It names no model task, and starts an agent all the same.
  holds: { agents: true },
  async run(ctx, given) {
    const { trial_id } = given;
    if (trial_id !== undefined) return runTrial(ctx, { ...given, trial_id });
    await askForAll(ctx, given);
    return undefined;
  },
  async gaveUp(ctx, given, error) {
    const { trial_id } = given;
    if (trial_id === undefined) return;
    ctx.log.error({ trial_id, error: String(error) }, 'A trial could not be run');
    await fail(ctx, { ...given, trial_id }, 'The machine for trials could not be reached.');
  },
});
