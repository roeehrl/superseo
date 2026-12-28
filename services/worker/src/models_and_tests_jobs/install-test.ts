/** What the install test says about the install paths of a product, and what follows from it. Chapter 12 section 5.3. */
import { raiseTask } from '@superseo/api/machines';
import type { testedSystemSchema } from '@superseo/api-contract/ops/main/source';
import type { PortCall } from '@superseo/api-contract/ports';
import { json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import type { RepositoryToRead } from '../github_jobs/reading.ts';

const runShape = z.object({
  id: z.number(),
  status: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type RunOfTest = z.infer<typeof runShape>;
/** Null: the repository has no such workflow. */
export const runsShape = z.object({ runs: z.array(runShape) }).nullable();

const jobShape = z.object({
  id: z.number(),
  name: z.string(),
  conclusion: z.string().nullable(),
  runs_on: z.array(z.string()),
});
type TestJob = z.infer<typeof jobShape>;
const jobsShape = z.object({ jobs: z.array(jobShape) });
const logShape = z.object({ log: z.string().nullable() });

export type TestedSystem = z.infer<typeof testedSystemSchema>;
const systemsNeeded = 3;
/** The end of what a machine printed says why it failed. */
const longestOutput = 6000;

/** Reading a run is a permission of its own, which an App that was installed earlier may not have. */
export async function mayReadRuns({ ctx, org_id, connection_id }: RepositoryToRead): Promise<boolean> {
  const { scopes } = await ctx.inOrg(org_id, ({ trx }) =>
    trx
      .selectFrom('connections')
      .select('scopes')
      .where('org_id', '=', org_id)
      .where('id', '=', connection_id)
      .executeTakeFirstOrThrow(),
  );
  return scopes.some((scope) => scope.startsWith('actions:'));
}

interface PathToTest {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly install_line: string;
}

/** The paths with a line to run. Where the entry bar of a channel is not met there is none that could work. */
export const pathsToTest = ({ ctx, org_id, product_id }: RepositoryToRead): Promise<PathToTest[]> =>
  ctx.inOrg(org_id, ({ trx }) =>
    trx
      .selectFrom('install_paths')
      .select(['id', 'kind', 'name', 'install_line'])
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .where('install_line', '<>', '')
      .where('state', '<>', 'gate_not_met')
      .orderBy('created_at')
      .orderBy('id')
      .execute(),
  );

const systems = [
  ['macOS', /^mac/i],
  ['Windows', /^win/i],
  ['Linux', /^(?:ubuntu|linux|debian|fedora|alpine)/i],
] as const;
const systemOf = ({ runs_on, name }: TestJob): string | null => {
  // What it runs on says it for certain. A machine of the customer's own may be named anyhow.
  for (const words of [runs_on, name.split(/[^\p{L}\p{N}]+/u)]) {
    const found = systems.find(([, form]) => words.some((word) => form.test(word)));
    if (found !== undefined) return found[0];
  }
  return null;
};

/** A job that was cancelled or skipped says nothing about the line. */
const resultOf = ({ conclusion }: TestJob): TestedSystem['result'] | null =>
  conclusion === 'success'
    ? 'passed'
    : conclusion === 'failure' || conclusion === 'timed_out'
      ? 'failed'
      : null;

/** Half of a character, which the database refuses. A cut can leave one. */
const halves = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** What a terminal would not show, and what the database cannot keep, is left out. */
const plainText = (log: string): string =>
  log
    .replaceAll('\r\n', '\n')
    // biome-ignore lint/suspicious/noControlCharactersInRegex: these are what is taken out
    .replaceAll(/\u001b\[[0-9;?]*[ -/]*[@-~]|[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .replaceAll(halves, '');

function endOf(log: string): string {
  if (log.length <= longestOutput) return log;
  const end = log.slice(-longestOutput).replaceAll(halves, '');
  return end.slice(end.indexOf('\n') + 1);
}

const inOneLine = (text: string): string => text.replaceAll(/\s+/g, ' ').trim();

/**
 * Which path a machine tried. With one there is no question. With more, its log shows the line that it ran, or the
 * name of the job names the path. A path that no machine tried keeps what it had.
 */
function triedBy(paths: readonly PathToTest[], { name }: TestJob, log: string | null): PathToTest[] {
  if (paths.length < 2) return [...paths];
  const said = inOneLine(log ?? '');
  const byLine = paths.filter(({ install_line }) => said.includes(inOneLine(install_line)));
  if (byLine.length > 0) return byLine;
  const words = name.toLowerCase();
  return paths.filter((path) => words.includes(path.kind.replaceAll('_', ' ')) || words.includes(path.kind));
}

/** What each path did on each system, by the run. */
export async function resultsOf(
  at: RepositoryToRead,
  run: RunOfTest,
): Promise<Map<string, Omit<TestedSystem, 'tag'>[]>> {
  const { repository } = at;
  const paths = await pathsToTest(at);
  const { jobs } = await at.ask('workflow_jobs', { repository, run_id: run.id }, jobsShape);
  const found = new Map<string, Map<string, Omit<TestedSystem, 'tag'>>>();
  for (const job of jobs) {
    const system = systemOf(job);
    const result = resultOf(job);
    if (system === null || result === null) continue;
    const needsLog = result === 'failed' || paths.length > 1;
    const answer = needsLog
      ? await at.ask('workflow_log', { repository, job_id: job.id }, logShape)
      : { log: null };
    const log = answer.log === null ? null : plainText(answer.log);
    for (const { id } of triedBy(paths, job, log)) {
      const own = found.get(id) ?? new Map();
      // Two machines of one system are one system, and it works only where both did.
      if (own.get(system)?.result !== 'failed') {
        own.set(system, {
          system,
          result,
          output: result === 'failed' && log !== null ? endOf(log) : null,
        });
      }
      found.set(id, own);
    }
  }
  return new Map([...found].map(([id, own]) => [id, [...own.values()]]));
}

/** `cli-v1.4.0-rc.2` as its name, its numbers and its preview. Null: the tag is no version. */
function versionOf(tag: string) {
  const [, name = '', numbers = '', preview = ''] =
    /^(.*?)[vV]?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(tag) ?? [];
  if (numbers === '') return null;
  return { name, numbers: numbers.split('.').map(BigInt), preview: preview === '' ? [] : preview.split('.') };
}

/** Below 0 where the first release is the older one, by the rules of semver.org. Null: the tags do not say. */
export function compareTags(first: string, second: string): number | null {
  if (first === second) return 0;
  const [a, b] = [versionOf(first), versionOf(second)];
  if (a === null || b === null || a.name !== b.name) return null;
  for (let at = 0; at < Math.max(a.numbers.length, b.numbers.length); at += 1) {
    const [x, y] = [a.numbers[at] ?? 0n, b.numbers[at] ?? 0n];
    if (x !== y) return x < y ? -1 : 1;
  }
  // A preview comes before its release.
  if (a.preview.length === 0 || b.preview.length === 0) {
    return Math.sign(b.preview.length - a.preview.length);
  }
  for (let at = 0; at < Math.max(a.preview.length, b.preview.length); at += 1) {
    const [x, y] = [a.preview[at], b.preview[at]];
    if (x === y) continue;
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
    const [xIsNumber, yIsNumber] = [/^\d+$/.test(x), /^\d+$/.test(y)];
    if (xIsNumber && yIsNumber) {
      if (BigInt(x) !== BigInt(y)) return BigInt(x) < BigInt(y) ? -1 : 1;
    } else if (xIsNumber !== yIsNumber) return xIsNumber ? -1 : 1;
    else return x < y ? -1 : 1;
  }
  return 0;
}

/** Keeps the result of one path, with its state and the task that a failure needs. False: it was known. */
export async function keepResult(
  ctx: JobContext,
  call: PortCall<Trx>,
  given: {
    readonly at: RepositoryToRead;
    readonly path_id: string;
    readonly tag: string;
    readonly run: RunOfTest;
    readonly systems: readonly Omit<TestedSystem, 'tag'>[];
  },
): Promise<boolean> {
  const { at, path_id, tag, run } = given;
  const { org_id, product_id } = at;
  const path = await call.trx
    .selectFrom('install_paths')
    .select(['name', 'state', 'last_tested_at', 'tested_systems'])
    .where('org_id', '=', org_id)
    .where('id', '=', path_id)
    .forUpdate()
    .executeTakeFirst();
  if (path === undefined) return false;
  const ended = new Date(run.updated_at);
  const known = z.array(z.looseObject({ tag: z.string() })).parse(path.tested_systems)[0]?.tag;
  const order = known === undefined ? null : compareTags(tag, known);
  // The test of an old release can be run again today. It says nothing about what people install now.
  if (order !== null && order < 0) return false;
  // Of one release, or where the tags do not say: a run that ended later was read before, and this one is older. A
  // newer release counts whenever its run ended.
  if ((order ?? 0) === 0 && path.last_tested_at !== null && path.last_tested_at > ended) return false;
  const set = {
    tested_systems: json(given.systems.map((one) => ({ ...one, tag }))),
    last_tested_at: ended,
  };
  const failed = given.systems.filter(({ result }) => result === 'failed');
  const isLive = failed.length === 0 && given.systems.length >= systemsNeeded;
  const to = failed.length > 0 ? 'broken' : isLive ? 'live' : path.state;
  if (to === path.state) {
    if (path.last_tested_at?.getTime() === ended.getTime()) return false;
    await call.trx
      .updateTable('install_paths')
      .set(set)
      .where('org_id', '=', org_id)
      .where('id', '=', path_id)
      .execute();
  } else {
    await ctx.ports.machines.transition(call, {
      table: 'install_paths',
      id: path_id,
      from: to === 'live' ? ['planned', 'broken'] : ['live', 'planned'],
      to,
      set,
    });
  }
  if (failed.length === 0) return true;
  const where = failed.map(({ system }) => system).join(' and ');
  await raiseTask(call, {
    product_id,
    kind: 'oss.repo_fix',
    title: `Repair the install line of ${path.name}`,
    reason: `Its install test failed on ${where}. What the test printed is kept with the install path. Until it passes, nothing sends people there.`,
    record: { kind: 'install_path', id: path_id },
    minutes: 15,
    prepared: true,
  });
  return true;
}

/**
 * The tasks that wait for the install test of this release, or rest on it, look at their gates now. Where nothing
 * is new, only those are looked at that a run which was cut short did not come to.
 */
export async function lookAtInstallGates(
  ctx: JobContext,
  { org_id, product_id, tag }: { readonly org_id: string; readonly product_id: string; readonly tag: string },
  isNew: boolean,
): Promise<void> {
  const waiting = await ctx.inOrg(org_id, async ({ trx }) => {
    const { rows } = await sql<{ id: string }>`
      select t.id from tasks t where t.org_id = ${org_id} and t.product_id = ${product_id}
        and t.state in ('scheduled', 'preparing', 'needs_person', 'held')
        and exists (select from jsonb_array_elements(t.gates) g
          where g ->> 'key' = 'install_tested' and coalesce(g ->> 'value', ${tag}) = ${tag}
            and (${isNew} or g ->> 'checked_at' is null or (g ->> 'checked_at')::timestamptz < (
              select max(p.updated_at) from install_paths p
              where p.org_id = t.org_id and p.product_id = t.product_id)))
      order by t.id`.execute(trx);
    return rows;
  });
  for (const { id } of waiting) {
    const answer = await ctx.routes.asSystem({ org_id, kind: ctx.kind }, 'task.gate_check', {
      task_id: id,
      answers: [],
    });
    if (answer.status !== 'ok') ctx.log.warn({ task_id: id }, 'The gates of a task could not be looked at');
  }
}
