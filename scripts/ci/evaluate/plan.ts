/**
 * Which suites a change starts (chapter 26 section 7.4), and what it may still spend on them.
 *
 *   node scripts/ci/evaluate/plan.ts <base commit>
 *
 * Puts out `tasks`, a list in JSON that is empty when the change touches nothing of the models, and `key`, a name for
 * all that the outcome stands on. Two pushes with the same key have the same outcome, so the second pays for nothing.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tasksTouchedBy } from '../../../packages/llm/src/evaluate.ts';
import { judgeSample } from '../../../packages/llm/src/evaluation-gate.ts';
import { baseCommit, git, lines, output, root, summarize } from '../common.ts';

/** All that a model's answer in a suite can come from, and what grades it. */
const grounds = [
  'packages/agents',
  'packages/llm',
  'packages/guardrails',
  'packages/api-contract/src/manifest',
  'services/db/seed',
  'knowledge',
];

export interface CaseLike {
  readonly input?: { readonly rubric?: unknown } | undefined;
  readonly expected?: { readonly passed?: unknown } | undefined;
  readonly graders?: readonly { readonly kind?: string; readonly rubric?: string | undefined }[] | undefined;
}

export interface SuiteMeta {
  readonly rubric: string | null;
  readonly cases: readonly CaseLike[];
}

export interface GradedCounts {
  readonly total: number;
  readonly byRubric: ReadonlyMap<string, number>;
}

export interface PlannedTasks {
  readonly runnable: readonly string[];
  readonly waitingForGrades: readonly string[];
}

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

/** Counts answers in `eval.grade` that a person has marked passed or failed, per rubric. */
export function countGradedByRubric(cases: readonly CaseLike[]): GradedCounts {
  const byRubric = new Map<string, number>();
  let total = 0;
  for (const one of cases) {
    if (typeof one.expected?.passed !== 'boolean') continue;
    total += 1;
    const rubric = one.input?.rubric;
    if (typeof rubric === 'string' && rubric.trim() !== '') {
      byRubric.set(rubric, (byRubric.get(rubric) ?? 0) + 1);
    }
  }
  return { total, byRubric };
}

/** Rubrics referenced by judge graders across the given cases. */
export function rubricsUsedBy(cases: readonly CaseLike[], suiteRubric: string | null): string[] {
  const rubrics = new Set<string>();
  for (const one of cases) {
    for (const grader of one.graders ?? []) {
      if (grader.kind !== 'judge') continue;
      const rubric = grader.rubric ?? suiteRubric;
      if (rubric !== null && rubric !== '') rubrics.add(rubric);
    }
  }
  return [...rubrics];
}

/**
 * Separates touched tasks into runnable suites and suites waiting on human calibration grades.
 * `custom.run` belongs to each organization's own test bench and never runs as a platform suite.
 */
export function partitionEvaluatableTasks(
  touched: readonly string[],
  graded: GradedCounts,
  metaOf: (task: string) => SuiteMeta | null,
  needed = judgeSample,
): PlannedTasks {
  const runnable: string[] = [];
  const waitingForGrades: string[] = [];
  for (const task of touched) {
    if (task === 'custom.run') continue;
    if (task === 'eval.grade') {
      if (graded.total === 0) waitingForGrades.push(task);
      else runnable.push(task);
      continue;
    }
    const meta = metaOf(task);
    if (meta === null) {
      runnable.push(task);
      continue;
    }
    const rubrics = rubricsUsedBy(meta.cases, meta.rubric);
    const uncalibrated = rubrics.some((rubric) => (graded.byRubric.get(rubric) ?? 0) < needed);
    if (uncalibrated) waitingForGrades.push(task);
    else runnable.push(task);
  }
  return { runnable, waitingForGrades };
}

function loadCasesFromFolder(folder: string): CaseLike[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((file) => file.endsWith('.json') && !file.startsWith('_'))
    .sort()
    .flatMap((file) => {
      const value = readJson(join(folder, file));
      return (Array.isArray(value) ? value : [value]) as CaseLike[];
    });
}

function loadSuiteMeta(baseDir: string, task: string): SuiteMeta | null {
  const folder = join(baseDir, 'knowledge/evaluations', task);
  const suiteFile = join(folder, '_suite.json');
  if (!existsSync(folder)) return null;
  const rubric = existsSync(suiteFile)
    ? ((readJson(suiteFile) as { rubric?: string | null }).rubric ?? null)
    : null;
  return { rubric, cases: loadCasesFromFolder(folder) };
}

export function planKey(trees: readonly string[], tasks: readonly string[]): string {
  return createHash('sha256')
    .update(JSON.stringify([trees, tasks]))
    .digest('hex')
    .slice(0, 32);
}

if (import.meta.main) {
  const base = baseCommit(process.argv[2]);
  if (base === null) throw new Error('Name the commit that the change starts from');
  const changed = lines(git('diff', '--name-only', '--no-renames', base, 'HEAD'));
  // The routes and the first instructions are rows that the seed writes, and stand on these two files.
  const touched = tasksTouchedBy(
    changed.map((path) =>
      /^services\/db\/seed\/(?:30_models|40_agents)\.ts$/.test(path) ? `packages/llm/src/${path}` : path,
    ),
  );
  const graded = countGradedByRubric(
    loadCasesFromFolder(join(root, 'knowledge/evaluations/eval.grade/to-grade')),
  );
  const { runnable, waitingForGrades } = partitionEvaluatableTasks(touched, graded, (task) =>
    loadSuiteMeta(root, task),
  );
  const trees = [base, 'HEAD'].flatMap((commit) =>
    lines(git('ls-tree', '-r', '-d', commit, '--', ...grounds)),
  );
  output('tasks', JSON.stringify(runnable));
  output('key', planKey(trees, runnable));
  const summary: string[] = [
    runnable.length === 0
      ? 'This change touches nothing that a runnable suite stands on, so no suite is run.'
      : `The suites that this change starts: ${runnable.map((task) => `\`${task}\``).join(', ')}`,
  ];
  if (waitingForGrades.length > 0) {
    summary.push(
      `Waiting on a person's grades in \`knowledge/evaluations/eval.grade/to-grade/\`: ${waitingForGrades.map((task) => `\`${task}\``).join(', ')}`,
    );
  }
  summarize(summary.join('\n\n'));
}
