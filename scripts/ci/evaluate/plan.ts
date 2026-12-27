/**
 * Which suites a change starts (chapter 26 section 7.4), and what it may still spend on them.
 *
 *   node scripts/ci/evaluate/plan.ts <base commit>
 *
 * Puts out `tasks`, a list in JSON that is empty when the change touches nothing of the models, and `key`, a name for
 * all that the outcome stands on. Two pushes with the same key have the same outcome, so the second pays for nothing.
 */
import { createHash } from 'node:crypto';
import { tasksTouchedBy } from '../../../packages/llm/src/evaluate.ts';
import { baseCommit, git, lines, output, summarize } from '../common.ts';

/** All that a model's answer in a suite can come from, and what grades it. */
const grounds = [
  'packages/agents',
  'packages/llm',
  'packages/guardrails',
  'packages/api-contract/src/manifest',
  'services/db/seed',
  'knowledge',
];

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
  const tasks = tasksTouchedBy(
    changed.map((path) =>
      /^services\/db\/seed\/(?:30_models|40_agents)\.ts$/.test(path) ? `packages/llm/src/${path}` : path,
    ),
  );
  const trees = [base, 'HEAD'].flatMap((commit) =>
    lines(git('ls-tree', '-r', '-d', commit, '--', ...grounds)),
  );
  output('tasks', JSON.stringify(tasks));
  output('key', planKey(trees, tasks));
  summarize(
    tasks.length === 0
      ? 'This change touches nothing that a model’s answer stands on, so no suite is run.'
      : `The suites that this change starts: ${tasks.map((task) => `\`${task}\``).join(', ')}`,
  );
}
