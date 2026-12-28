/**
 * Holds the files of the watching against each other and against the programs (25 sections 9 to 11):
 *
 * - every number that a rule or a dashboard reads is in numbers.ts, and every number there is read by one of them;
 * - every rule has a level, a sentence, a runbook that chapter 25 section 13 has, and a test in which it is quiet and one
 *   in which it fires;
 * - the rule NumberMissing asks for each number that is always there;
 * - the sums of monthly-cost.csv are right, and its lines are those of the chapter;
 * - the dashboards are what dashboards.ts makes.
 *
 *   node infra/metrics/check.ts              and the numbers that no program gives out yet, as a list to read
 *   node infra/metrics/check.ts --given      the same, and one of those is a failure. For a release
 */
import { execFileSync } from 'node:child_process';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { all, others, programs } from './numbers.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (path: string) => readFileSync(`${root}${path}`, 'utf8');
const problems: string[] = [];
const say = (problem: string) => problems.push(problem);

// ------------------------------------------------------------------------------------------ what the rules read

const known = new Map(all.map((given) => [given.name, given]));
const plainName = (name: string) => {
  const base = name.replace(/_(?:bucket|sum|count)$/, '');
  return known.get(base)?.type === 'histogram' ? base : name;
};
const readNames = new Set<string>();

/** The names of the numbers in an expression, and none of its labels, functions or keywords. */
function readExpression(expression: string, where: string): void {
  // One selector takes the numbers of two programs at once.
  const spread = expression.replace(
    /\{__name__=~"superseo_\(api\|worker\)_(\w+)"/g,
    'superseo_api_$1 superseo_worker_$1 {',
  );
  const bare = spread.replace(/"(?:[^"\\]|\\.)*"/g, '').replace(/\{[^}]*\}/g, ' ');
  for (const [name] of bare.matchAll(/\b(?:superseo[_:][\w:]+|(?:node|prometheus|grafana|process)_\w+)\b/g)) {
    if (others.some((pattern) => pattern.test(name))) continue;
    const own = plainName(name);
    if (known.has(own)) readNames.add(own);
    else say(`${where}: ${name} is not in numbers.ts`);
  }
}

const running = read('docs/design/25-running-it.md');
const section = (heading: string) => (running.split(`\n## ${heading}`)[1] ?? '').split('\n## ')[0] ?? '';
/** Each runbook has a heading in bold, and the short ones are rows of a table. */
const runbooks = [...section('13. Runbooks').matchAll(/^(?:\*\*(.+?)\*\*$|\| ([^|]+) \|)/gm)].map(
  ([, heading, row]) => (heading ?? row ?? '').replaceAll('`', '').replace(/\.$/, '').trim(),
);

/** For what the build chose after the chapter was written: the web search is a service of the stack (22 section 17). */
runbooks.push('The web search is blocked');

const tests = globSync('infra/metrics/tests/*.yml', { cwd: root }).map(read).join('\n').split('\n');
const alerts = new Set<string>();
for (const file of globSync('infra/metrics/prometheus/rules/*.yml', { cwd: root }).sort()) {
  const text = read(file).replace(/^\s*#.*$/gm, '');
  for (const rule of text.split(/\n\s+- (?=(?:alert|record): )/).slice(1)) {
    const name = /^(?:alert|record): (\S+)/.exec(rule)?.[1] ?? '';
    readExpression(/\bexpr: ([\s\S]*?)(?=\n\s+(?:for|labels):|$)/.exec(rule)?.[1] ?? '', `${file}, ${name}`);
    if (!rule.startsWith('alert:')) continue;
    if (alerts.has(name)) say(`${file}: ${name} is there twice`);
    alerts.add(name);
    if (!/\blevel: (?:page|warn)\b/.test(rule)) say(`${file}: ${name} has no level`);
    if (!/\bsays: ./.test(rule)) say(`${file}: ${name} says nothing`);
    const runbook = /\brunbook: (?:'([^']*)'|(.*?))(?:, (?:runbook_file|says):.*| \})?$/m.exec(rule);
    const heading = runbook?.[1] ?? runbook?.[2];
    if (heading !== undefined && !runbooks.includes(heading)) {
      say(`${file}: ${name} names the runbook "${heading}", which section 13 does not have`);
    }
    const runbookFile = /\brunbook_file: ([a-z0-9-]+\.md)\b/.exec(rule)?.[1];
    if (heading !== undefined && runbookFile === undefined) {
      say(`${file}: ${name} has a runbook label but no runbook_file`);
    } else if (runbookFile !== undefined && !existsSync(`${root}infra/runbooks/${runbookFile}`)) {
      say(`${file}: ${name} names infra/runbooks/${runbookFile}, which does not exist`);
    }
    const cases = tests.filter((line) => line.includes(`alertname="${name}"`));
    if (!cases.some((line) => line.includes('exp_samples: []'))) say(`tests: ${name} is never quiet`);
    if (!cases.some((line) => line.includes('value: 1 }'))) say(`tests: ${name} never fires`);
  }
}

// -------------------------------------------------------------------------------------------- the dashboards

for (const file of globSync('infra/metrics/grafana/provisioning/dashboards/json/*.json', { cwd: root })) {
  for (const [, expression = ''] of read(file).matchAll(/"expr": ("(?:[^"\\]|\\.)*")/g)) {
    readExpression(JSON.parse(expression) as string, file);
  }
}
try {
  execFileSync(process.execPath, [`${root}infra/metrics/dashboards.ts`, '--check'], { stdio: 'pipe' });
} catch (error) {
  say(String((error as { stderr?: Buffer }).stderr ?? error).trim());
}

// ------------------------------------------------------------------------------------- the list, and the programs

const watch = read('infra/metrics/prometheus/rules/watch.yml');
const sourceOf = (folder: string) =>
  globSync(`${folder}/**/*`, { cwd: root, withFileTypes: true })
    .filter((entry) => entry.isFile() && !/\.test\.ts$|\/tests?\//.test(`${entry.parentPath}/${entry.name}`))
    .map((entry) => readFileSync(`${entry.parentPath}/${entry.name}`, 'utf8'))
    .join('\n');
const sources = new Map(Object.entries(programs).map(([program, { source }]) => [program, sourceOf(source)]));

const notGiven: string[] = [];
for (const { name, program, type, labels, always, means } of all) {
  const series = type === 'histogram' ? `${name}_bucket` : name;
  if (always && !watch.includes(`absent(${series})`))
    say(`watch.yml: nothing asks whether ${series} is there`);
  if (!readNames.has(name)) say(`numbers.ts: nothing reads ${name}`);
  const text = sources.get(program) ?? '';
  const own = name.slice(programs[program].prefix.length);
  // In full, or as the first word that is given to the function that writes a number with its prefix.
  if (text.includes(name) || new RegExp(`\\b(?:gauge|counter|histogram|add)\\(\\s*'${own}'`).test(text))
    continue;
  notGiven.push(`${name}\n    ${type}${labels.length === 0 ? '' : ` by ${labels.join(', ')}`}. ${means}`);
}
const optional = ['superseo_backup_last_success_seconds', 'superseo_restore_drill_last_success_seconds'];
for (const [, name = ''] of watch.matchAll(/absent\((\w+)\)/g)) {
  if (known.get(plainName(name))?.always !== true && !optional.includes(name)) {
    say(`watch.yml: ${name} is not always there`);
  }
}

// ------------------------------------------------------------------------------------------- the monthly cost

const wholeOrganization = 'Organization, in all';
const cell = /(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g;
const table = read('infra/metrics/monthly-cost.csv')
  .trim()
  .split('\n')
  .slice(1)
  .map((line) => [...line.matchAll(cell)].map(([, quoted, plain]) => quoted ?? plain ?? ''))
  .map(([part = '', what = '', ...rest]) => ({ part, what, amounts: rest.slice(0, 3) }));
const costs = section('11. What it costs each month')
  .split('\n')
  .map((line) => line.replace(/[*|]/g, '').trim());

const sum = (column: number, part?: string) =>
  table
    .filter((row) => row.what !== 'In all' && row.what !== wholeOrganization)
    .filter((row) => part === undefined || row.part === part)
    .reduce((so_far, { amounts }) => so_far + Number(amounts[column]), 0);
/** The chapter counts with a paid search service. The one that was chosen is free, and the sum is less by as much. */
const settledSince = ['Web search', 'In all'];
for (const { part, what, amounts } of table) {
  const line = costs.find((row) => row.startsWith(what));
  if (line === undefined) say(`monthly-cost.csv: the chapter has no line "${what}"`);
  for (const amount of settledSince.includes(what) ? [] : amounts) {
    if (amount !== '' && !line?.includes(`$${amount}`)) {
      say(`monthly-cost.csv: ${what}: the chapter does not say $${amount}`);
    }
  }
  const given = amounts.map(Number);
  if (what === wholeOrganization && (given[0] !== sum(0, part) || given[1] !== sum(1, part))) {
    say('monthly-cost.csv: the model calls of the organization do not add up');
  }
  if (what === 'In all') {
    // The ceiling of the organization is its budget, and stands on the line of its sum alone.
    const budget = Number(table.find((row) => row.what === wholeOrganization)?.amounts[2]);
    for (const [index, adds] of [sum(0), sum(1), sum(2) + budget].entries()) {
      // The chapter says "about".
      if (Math.abs(adds - (given[index] ?? 0)) > 5) {
        say(`monthly-cost.csv: "In all" is ${given[index]}, and the lines add up to ${adds}`);
      }
    }
  }
}

if (notGiven.length > 0) {
  process.stdout.write(
    `No program gives out ${notGiven.length} of ${all.length} numbers, and what reads them is blind:\n`,
  );
  process.stdout.write(`${notGiven.map((line) => `  ${line}`).join('\n')}\n`);
  if (process.argv.includes('--given')) say('Numbers are missing: the list is above');
}
for (const problem of problems) process.stderr.write(`${problem}\n`);
if (problems.length === 0) process.stdout.write(`${alerts.size} alerts and ${all.length} numbers agree.\n`);
process.exitCode = problems.length === 0 ? 0 : 1;
