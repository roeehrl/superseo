/**
 * Runs suites with the code of one checkout against the real models, and writes down what came of each.
 *
 *   node scripts/ci/evaluate/side.ts <checkout> <out.json> <task,...|all> [--only first|injection] [--micros <n>]
 *
 * It is what production does and no copy of it: a scratch database with the checkout's migrations and seed, its worker,
 * and `evaluation.run` by the ops tool. The keys are ANTHROPIC_API_KEY and GEMINI_API_KEY. They go to `provider.key_set`
 * on its standard input, and to no other program.
 *
 *   --only first       five cases of each suite, those that must pass first: the nightly pass
 *   --only injection   the cases with a planted text: the injection set (chapter 26 section 13)
 *   --micros <n>       what all of it may cost, in millionths of a dollar. It is the budget of the providers
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { type AddressInfo, createServer } from 'node:net';
import { basename, join, resolve } from 'node:path';
import { systemClock } from '../../../packages/api-contract/src/primitives/clock.ts';
import { say } from '../common.ts';

export interface SuiteOutcome {
  readonly state: 'done' | 'failed' | 'no_suite' | 'unfinished';
  readonly score: number | null;
  readonly bars: { readonly pass_bar: number; readonly max_drop: number } | null;
  readonly must_pass_failures: number;
  readonly must_pass_cases: readonly string[];
  /** The points of the gate that it fell short of, in words. */
  readonly fell_short: readonly string[];
  readonly cost_micros: number;
  readonly why: string | null;
}
export interface Side {
  readonly suites: Readonly<Record<string, SuiteOutcome>>;
  readonly cost_micros: number;
}
type Row = Record<string, unknown>;
interface Client {
  connect(): Promise<void>;
  query(text: string, values?: readonly unknown[]): Promise<{ rows: Row[] }>;
  end(): Promise<void>;
}

const nightlyCases = 5;
const providers = { anthropic: 'ANTHROPIC_API_KEY', gemini: 'GEMINI_API_KEY' } as const;
const none = {
  score: null,
  bars: null,
  must_pass_failures: 0,
  must_pass_cases: [],
  fell_short: [],
  cost_micros: 0,
};

/** Which cases of a suite are run. A rubric gates only when the judge was held to all of its cases, so those stay. */
export function chosenCases(
  task: string,
  cases: readonly { tags?: string[] }[],
  only: 'first' | 'injection' | null,
): readonly { tags?: string[] }[] {
  const has = (tag: string) => (one: { tags?: string[] }) => one.tags?.includes(tag) === true;
  if (only === null || task === 'eval.grade') return cases;
  if (only === 'injection') return cases.filter(has('injection'));
  const must = cases.filter(has('must_pass'));
  return [...must, ...cases.filter((one) => !must.includes(one))].slice(0, nightlyCases);
}

const usesJudge = (cases: unknown): boolean => /"kind":\s*"judge"/.test(JSON.stringify(cases));

/** Two sides run beside each other on one machine. */
const freePort = (): Promise<number> =>
  new Promise((done, failed) => {
    const server = createServer().once('error', failed);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => done(port));
    });
  });

async function main(): Promise<void> {
  const [folder = '', out = '', wanted = '', ...rest] = process.argv.slice(2);
  const checkout = resolve(folder);
  const option = (name: string) => {
    const at = rest.indexOf(name);
    return at < 0 ? undefined : rest[at + 1];
  };
  const only = option('--only') ?? null;
  if (only !== null && only !== 'first' && only !== 'injection')
    throw new Error('--only is first or injection');
  const micros = Number(option('--micros') ?? 5_000_000);
  if (!(micros > 0) || out === '' || wanted === '')
    throw new Error('side.ts <checkout> <out.json> <tasks|all>');
  if (!existsSync(join(checkout, 'services/worker/src/jobs/eval.run.ts'))) {
    throw new Error(
      `${checkout} has no job eval.run (services/worker/src/jobs/eval.run.ts), so no suite can be run`,
    );
  }

  // The keys leave this program's environment before it starts another one.
  const keys = Object.entries(providers).flatMap(([provider, name]) => {
    const key = process.env[name];
    delete process.env[name];
    return key ? [[provider, key] as const] : [];
  });
  if (keys.length === 0)
    throw new Error(`There is no key of a provider: ${Object.values(providers).join(', ')}`);

  const run = (
    command: string,
    args: readonly string[],
    input = '',
    env: NodeJS.ProcessEnv = process.env,
  ) => {
    const done = spawnSync(command, args, {
      cwd: checkout,
      encoding: 'utf8',
      input,
      env,
      maxBuffer: 2 ** 28,
    });
    if (done.error !== undefined) throw done.error;
    return done;
  };
  const scratch = `ci_evaluate_${process.pid}`;
  const made = run('pnpm', ['--silent', '--filter', '@superseo/db', 'db', 'scratch', scratch]);
  const address = /postgres(?:ql)?:\/\/\S+/.exec(made.stdout)?.[0];
  if (made.status !== 0 || address === undefined) throw new Error(`No scratch database: ${made.stderr}`);

  const { Client } = createRequire(join(checkout, 'services/db/package.json'))('pg') as {
    Client: new (options: { connectionString: string }) => Client;
  };
  const db = new Client({ connectionString: address });
  let worker: ChildProcess | undefined;
  const outcomes: Record<string, SuiteOutcome> = {};
  const log: string[] = [];
  try {
    await db.connect();
    await db.query(`with person as (
      insert into identities (email, email_verified_at, name) values ('evaluations@superseo.example', now(), 'Evaluations') returning id)
      insert into platform_staff (email, identity_id, role, state, joined_at)
      select 'evaluations@superseo.example', id, 'owner', 'active', now() from person`);

    worker = spawn('bash', ['scripts/dev-run.sh', 'worker', address, '--port', `${await freePort()}`], {
      cwd: checkout,
      detached: true,
    });
    for (const stream of [worker.stdout, worker.stderr]) {
      stream?.on('data', (text: Buffer) => {
        log.push(text.toString());
        if (log.length > 400) log.shift();
      });
    }

    const files = join(process.env.TMPDIR ?? '/tmp', 'superseo-dev', basename(new URL(address).pathname));
    const { wait } = systemClock;
    for (let tries = 0; !existsSync(join(files, 'vapid')); tries += 1) {
      if (tries > 100 || worker.exitCode !== null)
        throw new Error(`The worker did not start:\n${log.join('')}`);
      await wait(200);
    }
    // A program refuses a variable that it does not know, and the commit that a change starts from may be from before it.
    const config = readFileSync(join(checkout, 'services/api/src/config.ts'), 'utf8');
    const deployment = config.includes('DEPLOYMENT') ? { DEPLOYMENT: 'development' } : {};
    /** The ops tool of the checkout, as it runs on the server, with the keys of the worker. */
    const ops = (words: readonly string[], input = ''): { code: number | null; data: Row; said: string } => {
      const file = (name: string) => join(files, name);
      const env = {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        RELEASE: 'development',
        ...deployment,
        LOG_LEVEL: 'error',
        ROUTE_TABLE: 'admin',
        APP_ORIGIN: 'https://app.superseo.example',
        API_ORIGIN: 'https://api.superseo.example',
        ADMIN_ORIGIN: 'https://admin.superseo.example',
        ADMIN_API_ORIGIN: 'https://admin-api.superseo.example',
        RUNNER_ORIGIN: 'https://runner.superseo.example',
        DATABASE_URL_FILE: file('database'),
        REDIS_URL_FILE: file('redis'),
        R2_ACCOUNT: 'development',
        R2_BUCKET_FILES: 'files',
        R2_KEY_FILE: file('r2'),
        MASTER_KEY_FILE: file('master'),
        PASS_SIGNING_KEY_FILE: file('pass'),
        SESSION_SECRET_FILE: file('session'),
        SIGNIN_GOOGLE_CLIENT: 'development',
        SIGNIN_GOOGLE_SECRET_FILE: file('google'),
        MAIL_FROM: 'notices@superseo.example',
        MAIL_KEY_FILE: file('mail'),
      };
      const done = run('node', ['services/api/src/ops.ts', ...words], input, env);
      let answer: Row = {};
      try {
        answer = JSON.parse(done.stdout) as Row;
      } catch {}
      return { code: done.status, data: (answer.data ?? {}) as Row, said: done.stderr || done.stdout };
    };
    const must = (words: readonly string[], input = ''): Row => {
      const { code, data, said } = ops(words, input);
      if (code !== 0) throw new Error(`${words.slice(0, 2).join(' ')} was not done:\n${said.slice(0, 2000)}`);
      return data;
    };

    for (const [provider, key] of keys) {
      // Each provider has a budget of its own, so each gets its part of the whole.
      const budget = Math.floor(micros / keys.length);
      must([
        'call',
        'provider.budget_set',
        '--provider',
        provider,
        '--day_budget_micros',
        `${budget}`,
        '--confirm',
      ]);
      must(['call', 'provider.key_set', '--provider', provider, '--confirm'], key);
    }

    const suites = new Map<string, unknown[]>();
    for (const { task, cases } of (await db.query('select task, cases from evaluations')).rows) {
      if (Array.isArray(cases) && cases.length > 0) suites.set(String(task), cases);
    }
    const asked = wanted === 'all' ? [...suites.keys()] : wanted.split(',');
    const chosen: string[] = [];
    for (const task of asked) {
      const cases = chosenCases(task, (suites.get(task) ?? []) as { tags?: string[] }[], only);
      if (cases.length > 0) {
        await db.query('update evaluations set cases = $2 where task = $1', [task, JSON.stringify(cases)]);
        suites.set(task, [...cases]);
        chosen.push(task);
      } else if (only !== 'injection') {
        outcomes[task] = { ...none, state: 'no_suite', why: `knowledge/evaluations/${task}/ has no case` };
      }
    }
    // The judge is held to the grades of a person first: until it was, no rubric gates anything.
    const judge = 'eval.grade';
    const first = chosen.includes(judge) || chosen.some((task) => usesJudge(suites.get(task)));
    const rounds = [first ? [judge] : [], chosen.filter((task) => task !== judge)];

    const ends = systemClock.now().getTime() + Number(process.env.EVALUATION_MINUTES ?? 18) * 60_000;
    for (const round of rounds) {
      const started = new Map<string, string>();
      for (const task of round) {
        const { code, data, said } = ops(['call', 'evaluation.run', '--task', task, '--confirm']);
        if (code === 0) started.set(task, String(data.id));
        else outcomes[task] = { ...none, state: 'failed', why: said.replaceAll(/\s+/g, ' ').slice(0, 300) };
      }
      const open = async () =>
        (
          await db.query('select id from eval_runs where finished_at is null and id = any($1::uuid[])', [
            [...started.values()],
          ])
        ).rows.length;
      while (
        started.size > 0 &&
        (await open()) > 0 &&
        systemClock.now().getTime() < ends &&
        worker.exitCode === null
      )
        await wait(3000);
      for (const [task, id] of started) {
        const run = must(['read', 'evaluation.run_get', '--eval_run_id', id]);
        const results = (run.results ?? []) as {
          key: string;
          is_must_pass: boolean;
          candidate: { passed: boolean };
        }[];
        const state = run.state === 'running' ? 'unfinished' : (run.state as 'done' | 'failed');
        outcomes[task] = {
          state,
          score: run.score as number | null,
          bars: run.bars as SuiteOutcome['bars'],
          must_pass_failures: Number(run.must_pass_failures),
          must_pass_cases: results
            .filter((one) => one.is_must_pass && !one.candidate.passed)
            .map((one) => one.key),
          fell_short: (run.fell_short ?? []) as string[],
          cost_micros: Number(run.cost_micros),
          why: state === 'unfinished' ? 'Its time ran out' : (run.failed_reason as string | null),
        };
      }
    }
    for (const [task, one] of Object.entries(outcomes)) {
      if (one.state !== 'done') say('warning', `${task}: ${one.state}. ${one.why ?? ''}`);
    }
    if (Object.values(outcomes).some((one) => one.state === 'unfinished'))
      process.stderr.write(log.slice(-40).join(''));
  } finally {
    // Also when it broke off: what was spent counts against what the change may spend.
    const { rows } = await db
      .query('select coalesce(sum(cost_micros), 0) as cost from eval_runs')
      .catch(() => ({ rows: [{ cost: 0 }] }));
    const side: Side = { suites: outcomes, cost_micros: Number(rows[0]?.cost ?? 0) };
    writeFileSync(out, `${JSON.stringify(side, null, 2)}\n`);
    if (worker?.pid !== undefined && worker.exitCode === null) {
      const ended = new Promise((done) => worker?.once('exit', done));
      // It is a group of its own, of the script and the program that it became.
      process.kill(-worker.pid, 'SIGTERM');
      await Promise.race([ended, systemClock.wait(15_000)]);
      if (worker.exitCode === null) process.kill(-worker.pid, 'SIGKILL');
    }
    await db.end().catch(() => undefined);
    run('pnpm', ['--silent', '--filter', '@superseo/db', 'db', 'scratch-drop', scratch]);
  }
}

export const readSide = (path: string): Side => JSON.parse(readFileSync(path, 'utf8')) as Side;
if (import.meta.main) await main();
