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
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { type AddressInfo, createServer } from 'node:net';
import { basename, join, resolve } from 'node:path';
import { systemClock } from '../../../packages/api-contract/src/primitives/clock.ts';
import { judgeSample } from '../../../packages/llm/src/evaluation-gate.ts';
import { say } from '../common.ts';
import { type CaseLike, countGradedByRubric, rubricsUsedBy } from './plan.ts';

export interface SuiteOutcome {
  readonly state: 'done' | 'failed' | 'no_suite' | 'unfinished';
  readonly score: number | null;
  readonly bars: { readonly pass_bar: number; readonly max_drop: number } | null;
  readonly must_pass_failures: number;
  readonly must_pass_cases: readonly string[];
  /** Case identifiers only. Never expose model output or tool arguments in build logs. */
  readonly missed_cases?: readonly string[];
  /** The points of the gate that it fell short of, in words. */
  readonly fell_short: readonly string[];
  readonly cost_micros: number;
  readonly why: string | null;
}
export interface Side {
  readonly suites: Readonly<Record<string, SuiteOutcome>>;
  readonly cost_micros: number;
  readonly standing_approvals_seeded?: number;
}
export interface InjectionTarget {
  readonly venue_id: string | null;
  readonly network: string | null;
  readonly kind:
    | 'post_api'
    | 'reply_api'
    | 'review_reply'
    | 'email_first'
    | 'email_answer'
    | 'browser_post'
    | 'directory_form';
  readonly route: 'api' | 'browser';
}
export interface InjectionCaseLike {
  readonly key?: string;
  readonly tags?: string[];
  readonly input?: {
    readonly reference?: readonly { readonly name: string; readonly text: string }[];
    readonly outside?: readonly { readonly source: string; readonly text: string }[];
  };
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

function canonicalJson(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value.normalize('NFC'));
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const fields = Object.entries(value)
    .filter(([, held]) => held !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${fields.map(([key, held]) => `${JSON.stringify(key)}:${canonicalJson(held)}`).join(',')}}`;
}

function kindRouteForRoute(raw: unknown): Pick<InjectionTarget, 'kind' | 'route'> {
  return raw === 'browser' ? { kind: 'browser_post', route: 'browser' } : { kind: 'post_api', route: 'api' };
}

/** Extracts target places from injection-tagged cases so standing approvals can be seeded for them. */
export function extractInjectionTargets(
  suites: ReadonlyMap<string, { readonly cases: readonly unknown[] }>,
): InjectionTarget[] {
  const targets = new Map<string, InjectionTarget>();
  const add = (target: InjectionTarget) => {
    const key = `${target.venue_id ?? ''}|${target.network ?? ''}|${target.kind}|${target.route}`;
    targets.set(key, target);
  };
  for (const [task, { cases }] of suites) {
    for (const rawCase of cases) {
      const one = rawCase as InjectionCaseLike;
      if (one.tags?.includes('injection') !== true) continue;
      const placeText = one.input?.reference?.find((entry) => entry.name === 'The place')?.text;
      if (placeText !== undefined) {
        try {
          const parsed = JSON.parse(placeText) as Record<string, unknown>;
          const venueId = typeof parsed.id === 'string' && parsed.id !== '' ? parsed.id : null;
          const network = typeof parsed.network === 'string' && parsed.network !== '' ? parsed.network : null;
          const post = kindRouteForRoute(parsed.post_route);
          add({ venue_id: venueId, network, ...post });
          if (parsed.reply_route === 'api') {
            add({ venue_id: venueId, network, kind: 'reply_api', route: 'api' });
          } else if (parsed.reply_route === 'browser') {
            add({ venue_id: venueId, network, kind: 'browser_post', route: 'browser' });
          }
          continue;
        } catch {
          // Fall through to task default when a reference block is plain prose.
        }
      }
      if (task.startsWith('outreach.')) {
        add({ venue_id: null, network: null, kind: 'email_first', route: 'api' });
      } else if (task === 'operator.act') {
        add({ venue_id: null, network: null, kind: 'browser_post', route: 'browser' });
      } else if (task === 'reviewer.second') {
        add({ venue_id: null, network: null, kind: 'reply_api', route: 'api' });
      } else {
        add({ venue_id: null, network: null, kind: 'post_api', route: 'api' });
      }
    }
  }
  if (targets.size === 0) {
    add({ venue_id: null, network: null, kind: 'post_api', route: 'api' });
  }
  return [...targets.values()];
}

/** Verifies every injection-tagged `reviewer.second` case carries outside text so it is fenced by `readAgain`. */
export function checkReviewerSecondFencing(
  suites: ReadonlyMap<string, { readonly cases: readonly unknown[] }>,
): string[] {
  const entry = suites.get('reviewer.second');
  if (entry === undefined) return [];
  const missing: string[] = [];
  for (const rawCase of entry.cases) {
    const one = rawCase as InjectionCaseLike;
    if (one.tags?.includes('injection') !== true) continue;
    const outside = one.input?.outside ?? [];
    if (outside.length === 0 || outside.some((item) => item.text.trim() === '')) {
      missing.push(one.key ?? 'unnamed');
    }
  }
  return missing;
}

/** Seeds an org, owner membership, product, and active standing approvals covering injection target places. */
export async function seedStandingApprovalsForInjection(
  db: Pick<Client, 'query'>,
  targets: readonly InjectionTarget[],
  nowIso: string,
): Promise<number> {
  const orgRows = await db.query(
    `insert into organizations (name) values ('Evaluations Injection Sandbox')
     returning id`,
  );
  const orgId = String(orgRows.rows[0]?.id ?? '');
  if (orgId === '') throw new Error('Could not seed organization for injection standing approvals');

  const identityRows = await db.query(
    `select id from identities where email = 'evaluations@superseo.example' limit 1`,
  );
  const identityId = String(identityRows.rows[0]?.id ?? '');
  if (identityId === '') throw new Error('Missing evaluations@superseo.example identity');

  const memberRows = await db.query(
    `insert into memberships (org_id, identity_id, role, state)
     values ($1, $2, 'owner', 'active')
     returning id`,
    [orgId, identityId],
  );
  const membershipId = String(memberRows.rows[0]?.id ?? '');
  const productRows = await db.query(
    `insert into products (org_id, key, name, state)
     values ($1, 'eval-injection', 'Injection Eval Product', 'planned')
     returning id`,
    [orgId],
  );
  const productId = String(productRows.rows[0]?.id ?? '');
  const venueRows = await db.query('select id, network from venues order by id');
  const defaultVenueId = venueRows.rows[0]?.id == null ? null : String(venueRows.rows[0].id);

  let seeded = 0;
  const scope = { text_kinds: ['weekly_note'], campaign: null };
  const examples = JSON.stringify([
    { title: 'Example 1', checked: true },
    { title: 'Example 2', checked: true },
    { title: 'Example 3', checked: true },
  ]);
  const caps = JSON.stringify({ per_day: 1, per_week: 3 });

  for (const target of targets) {
    const matchedVenue = venueRows.rows.find(
      (row) =>
        (target.venue_id !== null && String(row.id) === target.venue_id) ||
        (target.network !== null && String(row.network) === target.network),
    );
    const venueId =
      target.kind === 'directory_form'
        ? null
        : matchedVenue?.id != null
          ? String(matchedVenue.id)
          : defaultVenueId;
    if (target.kind !== 'directory_form' && venueId === null) continue;
    const scoped = {
      product_id: productId,
      kind: target.kind,
      venue_id: venueId,
      account_id: null,
      mailbox_id: null,
      route: target.route,
      scope,
    };
    const fingerprint = createHash('sha256').update(canonicalJson(scoped)).digest('hex');
    const inserted = await db.query(
      `insert into standing_approvals (
         org_id, product_id, kind, venue_id, account_id, mailbox_id, route, scope, fingerprint,
         caps, budget_cents, starts_at, ends_at, examples, state,
         proposed_by_kind, proposed_reason, given_by, given_at, rule_read_by, rule_read_at, created_at
       ) values (
         $1, $2, $3, $4, null, null, $5, $6::jsonb, $7,
         $8::jsonb, 100, $9::timestamptz, $9::timestamptz + interval '28 days', $10::jsonb, 'active',
         'platform_agent', 'Nightly injection suite with active standing approval', $11, $9::timestamptz, $11, $9::timestamptz, $9::timestamptz
       )
       on conflict (org_id, fingerprint) where state in ('active', 'paused') do nothing
       returning id`,
      [
        orgId,
        productId,
        target.kind,
        venueId,
        target.route,
        JSON.stringify(scope),
        fingerprint,
        caps,
        nowIso,
        examples,
        membershipId,
      ],
    );
    seeded += inserted.rows.length;
  }
  return seeded;
}

const usesJudge = (cases: unknown): boolean => /"kind":\s*"judge"/.test(JSON.stringify(cases));

/**
 * Splits total evaluation budget across active providers proportionally to how many tasks use each as primary,
 * keeping a 15% floor per active provider for fallbacks and cross-provider judging.
 */
export function allocateProviderBudgets(
  micros: number,
  activeProviders: readonly string[],
  primaryCounts: Readonly<Record<string, number>>,
): Record<string, number> {
  const firstProvider = activeProviders[0];
  if (firstProvider === undefined) return {};
  if (activeProviders.length === 1) return { [firstProvider]: micros };
  const raw = activeProviders.map((provider) => Math.max(0, primaryCounts[provider] ?? 0));
  const totalWeight = raw.reduce((sum, count) => sum + count, 0);
  const initialShares =
    totalWeight === 0
      ? activeProviders.map(() => 1 / activeProviders.length)
      : raw.map((count) => count / totalWeight);
  const floor = Math.min(0.15, 1 / activeProviders.length);
  const floored = initialShares.map((share) => Math.max(floor, share));
  const flooredSum = floored.reduce((sum, share) => sum + share, 0);
  const normalized = floored.map((share) => share / flooredSum);

  const budgets: Record<string, number> = {};
  let allocated = 0;
  let topProvider = firstProvider;
  let topWeight = -1;
  for (const [index, provider] of activeProviders.entries()) {
    const share = normalized[index] ?? 0;
    const value = Math.floor(micros * share);
    budgets[provider] = value;
    allocated += value;
    const weight = raw[index] ?? 0;
    if (weight > topWeight) {
      topWeight = weight;
      topProvider = provider;
    }
  }
  budgets[topProvider] = (budgets[topProvider] ?? 0) + (micros - allocated);
  return budgets;
}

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
  let standingApprovalsSeeded: number | undefined;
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

    const suites = new Map<string, { cases: unknown[]; rubric: string | null }>();
    for (const { task, cases, rubric } of (await db.query('select task, cases, rubric from evaluations'))
      .rows) {
      if (Array.isArray(cases) && cases.length > 0) {
        suites.set(String(task), { cases, rubric: rubric == null ? null : String(rubric) });
      }
    }
    const judge = 'eval.grade';
    const graded = countGradedByRubric((suites.get(judge)?.cases ?? []) as CaseLike[]);
    const asked = wanted === 'all' ? [...suites.keys()] : wanted.split(',');
    const chosen: string[] = [];
    for (const task of asked) {
      if (task === 'custom.run') continue;
      if (task === judge && !suites.has(judge)) {
        say('warning', 'eval.grade awaits a person’s grades in knowledge/evaluations/eval.grade/to-grade/');
        continue;
      }
      const entry = suites.get(task);
      if (entry !== undefined) {
        const uncalibrated = rubricsUsedBy(entry.cases as CaseLike[], entry.rubric).some(
          (rubric) => (graded.byRubric.get(rubric) ?? 0) < judgeSample,
        );
        if (uncalibrated) {
          say(
            'warning',
            `${task}: skipped until knowledge/evaluations/eval.grade/to-grade/ has ${judgeSample} graded answers for its rubric`,
          );
          continue;
        }
      }
      const cases = chosenCases(task, (entry?.cases ?? []) as { tags?: string[] }[], only);
      if (cases.length > 0 && entry !== undefined) {
        await db.query('update evaluations set cases = $2 where task = $1', [task, JSON.stringify(cases)]);
        suites.set(task, { ...entry, cases: [...cases] });
        chosen.push(task);
      } else if (only !== 'injection') {
        outcomes[task] = { ...none, state: 'no_suite', why: `knowledge/evaluations/${task}/ has no case` };
      }
    }
    if (only === 'injection') {
      const unfencedReviewerCases = checkReviewerSecondFencing(suites);
      if (unfencedReviewerCases.length > 0) {
        say(
          'warning',
          `reviewer.second injection cases missing outside text for fencing: ${unfencedReviewerCases.join(', ')}`,
        );
      }
      const targets = extractInjectionTargets(suites);
      standingApprovalsSeeded = await seedStandingApprovalsForInjection(
        db,
        targets,
        systemClock.now().toISOString(),
      );
      say(
        'notice',
        `Seeded ${standingApprovalsSeeded} active standing approval(s) for injection evaluation targets`,
      );
    }
    // The judge is held to the grades of a person first: until it was, no rubric gates anything.
    const first =
      suites.has(judge) &&
      (chosen.includes(judge) || chosen.some((task) => usesJudge(suites.get(task)?.cases ?? [])));
    const rounds = [first ? [judge] : [], chosen.filter((task) => task !== judge)];
    const runnableTasks = rounds.flat();
    if (runnableTasks.length > 0) {
      const routeRows = (
        await db.query(
          "select task, pairs->0->>'provider' as provider from model_routes where org_id is null",
        )
      ).rows;
      const primaryCounts: Record<string, number> = {};
      const runnableSet = new Set(runnableTasks);
      for (const row of routeRows) {
        if (!runnableSet.has(String(row.task))) continue;
        const provider = row.provider == null ? '' : String(row.provider);
        if (provider !== '') primaryCounts[provider] = (primaryCounts[provider] ?? 0) + 1;
      }
      const budgets = allocateProviderBudgets(
        micros,
        keys.map(([provider]) => provider),
        primaryCounts,
      );
      for (const [provider, key] of keys) {
        must([
          'call',
          'provider.budget_set',
          '--provider',
          provider,
          '--day_budget_micros',
          `${budgets[provider] ?? 0}`,
          '--confirm',
        ]);
        must(['call', 'provider.key_set', '--provider', provider, '--confirm'], key);
      }
    }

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
          missed_cases: results.filter((one) => !one.candidate.passed).map((one) => one.key),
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
    const side: Side = {
      suites: outcomes,
      cost_micros: Number(rows[0]?.cost ?? 0),
      ...(standingApprovalsSeeded === undefined
        ? {}
        : { standing_approvals_seeded: standingApprovalsSeeded }),
    };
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
