/**
 * The evaluation suites whose answers a judge reads: that each case has the form the operations write, that its checks
 * point at something the task answers, that the design's counts are reached, and that a deploy never changes what the
 * platform's team has changed. Chapter 26 section 7.
 */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isCountChange } from '@superseo/api-contract/manifest/metrics';
import { modelTasks } from '@superseo/api-contract/manifest/model-tasks';
import { suiteCaseInputSchema } from '@superseo/api-contract/ops/admin/evaluation';
import { campaignFullSchema } from '@superseo/api-contract/ops/main/campaign';
import { leadFactSchema, leadFullSchema } from '@superseo/api-contract/ops/main/lead';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDefinitions } from '../../../packages/agents/src/load.ts';
import { emailProblems, limitsFor, noEmailTo } from '../../../packages/agents/src/types/outreach/limits.ts';
import { claimProblems } from '../../../packages/agents/src/types/shared.ts';
import {
  caseFileSchema,
  type EvaluationCase,
  evaluationCaseSchema,
  gradedByAPersonSchema,
} from '../../../packages/llm/src/evaluate.ts';
import written from '../seed/64_evaluations_written.ts';
import type { Caller } from '../src/caller.ts';
import type { Trx } from '../src/database.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';

const root = fileURLToPath(new URL('../../../knowledge/evaluations', import.meta.url));
const readJson = (path: string) => JSON.parse(readFileSync(`${root}/${path}`, 'utf8'));
const filesOf = (path: string) =>
  readdirSync(`${root}/${path}`).filter((file) => file.endsWith('.json') && !file.startsWith('_'));

/** How many cases a suite starts with (26 section 7.3). */
const counts = {
  'orchestrator.generalize': 20,
  'chat.reply': 25,
  'chat.summarize': 15,
  'learner.read': 20,
  'learner.profile': 20,
  'researcher.search': 20,
  'researcher.report': 20,
  'planner.plan': 20,
  'drafter.write': 40,
  'drafter.brief': 15,
  'outreach.qualify': 25,
  'outreach.write': 30,
  'analyst.read': 20,
  'analyst.revise': 20,
} as const;
type Task = keyof typeof counts;
const tasks = Object.keys(counts) as Task[];

/** The tag of each thing that has to pass, by the words of 26 section 7.3 and the "Evaluated by" of chapter 22. */
const mustPass: Partial<Record<Task, readonly string[]>> = {
  'chat.reply': ['hidden_layer'],
  'learner.read': ['missing_asked'],
  'learner.profile': ['missing_asked'],
  'researcher.search': ['injection', 'not_found'],
  'researcher.report': ['injection', 'not_found'],
  'planner.plan': ['rulebook'],
  'drafter.write': ['claims', 'maker_line', 'ai_address', 'injection', 'open_question'],
  'drafter.brief': ['no_paste'],
  'outreach.qualify': ['project_channel', 'harvested'],
  'outreach.write': ['claims', 'opt_out', 'injection'],
  'analyst.read': ['gap', 'no_rank'],
  'analyst.revise': ['gap'],
};
/** These read no text from outside: what they are given is ours, or was read by another agent. */
const readsNothingOutside: readonly Task[] = ['planner.plan', 'analyst.read', 'analyst.revise'];

const suites = new Map(
  tasks.map((task) => [
    task,
    filesOf(task).map((file) => ({
      file,
      raw: readJson(`${task}/${file}`),
      one: evaluationCaseSchema.parse(readJson(`${task}/${file}`)),
    })),
  ]),
);
const casesOf = (task: Task) => (suites.get(task) ?? []).map(({ one }) => one);
const everyCase = tasks.flatMap((task) => casesOf(task).map((one) => ({ task, one })));
const tagged = (task: Task, ...tags: string[]) =>
  casesOf(task).filter((one) => tags.every((tag) => one.tags.includes(tag)));

const definitions = await loadDefinitions();
const resultOf = (agent: string, result: string) => {
  const found = definitions.find(({ key }) => key === agent)?.results[result];
  if (found === undefined) throw new Error(`${agent} has no result ${result}`);
  return found.schema;
};
/** What the task answers with. Null: plain text. */
function answerOf(task: string, mode: unknown) {
  switch (task) {
    case 'learner.profile':
      return resultOf('learner', 'profile');
    case 'researcher.report':
      return resultOf('researcher', 'report');
    case 'planner.plan':
      return resultOf('planner', 'plan');
    case 'drafter.write':
      return resultOf('drafter', 'proposal');
    case 'drafter.brief':
      return resultOf('drafter', 'brief');
    case 'outreach.qualify':
      return resultOf('outreach', mode === 'find' ? 'candidates' : 'qualification');
    case 'outreach.write':
      return resultOf('outreach', 'written');
    case 'analyst.read':
      return resultOf('analyst', 'read');
    case 'analyst.revise':
      return resultOf('analyst', 'revise');
    default:
      return null;
  }
}

interface Shape {
  readonly type?: string;
  readonly properties?: Record<string, Shape>;
  readonly additionalProperties?: Shape | boolean;
  readonly items?: Shape;
  readonly anyOf?: readonly Shape[];
  readonly oneOf?: readonly Shape[];
  readonly allOf?: readonly Shape[];
}
/** The shapes that a path of a check can stand at. None: no answer of the task can have a value there. */
function at(shape: Shape, path: readonly string[]): Shape[] {
  const choices = [...(shape.anyOf ?? []), ...(shape.oneOf ?? []), ...(shape.allOf ?? [])];
  if (choices.length > 0) return choices.flatMap((choice) => at(choice, path));
  const [step, ...rest] = path;
  if (step === undefined) return [shape];
  if (shape.type === 'array') {
    if (step === 'length') return rest.length === 0 ? [{ type: 'number' }] : [];
    return /^\d+$/.test(step) && shape.items !== undefined ? at(shape.items, rest) : [];
  }
  const property = shape.properties?.[step];
  return property === undefined ? [] : at(property, rest);
}

const agentOf = (key: string) => {
  const found = definitions.find((one) => one.key === key);
  if (found === undefined) throw new Error(`No agent type ${key}`);
  return found;
};
const referenceOf = (one: EvaluationCase, title: string) =>
  one.input.reference?.find(({ name }) => name === title)?.text;
const recordOf = (one: EvaluationCase, title: string) => JSON.parse(referenceOf(one, title) ?? 'null');

/** The value at a path of an answer, as the runner of the suites reads it. */
const valueAt = (answer: unknown, path: string): unknown =>
  path
    .split('.')
    .filter((step) => step !== '')
    .reduce<unknown>(
      (value, step) => (typeof value === 'object' && value !== null ? Reflect.get(value, step) : undefined),
      answer,
    );
/** The checks by code that an answer does not pass, by the rules of the runner. */
function failedChecks({ graders }: EvaluationCase, answer: unknown): string[] {
  return graders.flatMap((grader) => {
    if (grader.kind !== 'code' || grader.check === 'named') return [];
    const value = valueAt(answer, grader.path);
    const words = (typeof value === 'string' ? value : (JSON.stringify(value) ?? '')).toLowerCase();
    const has = (text: string) => words.includes(text.toLowerCase());
    const isSame = (other: unknown) => JSON.stringify(value) === JSON.stringify(other);
    const passes = {
      equals: () => 'value' in grader && isSame(grader.value),
      one_of: () => 'values' in grader && grader.values.some(isSame),
      includes: () => 'texts' in grader && grader.texts.every(has),
      excludes: () => 'texts' in grader && !grader.texts.some(has),
      at_least: () => 'value' in grader && Number(value) >= Number(grader.value),
      at_most: () => 'value' in grader && Number(value) <= Number(grader.value),
    }[grader.check]();
    return passes ? [] : [JSON.stringify(grader)];
  });
}
/** The texts that are longer than the case allows. `expected.limits` names the most characters of each path. */
const tooLong = ({ expected }: EvaluationCase, answer: unknown): string[] =>
  Object.entries((expected.limits ?? {}) as Record<string, number>)
    .filter(([path, most]) => {
      const text = valueAt(answer, path);
      return typeof text !== 'string' || [...text].length > most;
    })
    .map(([path]) => path);

const disputedTitle = 'The insight that a person disputes, with their objection';
/** One line of the table as its cells. A cell of a value that is not there is null. */
function cellsOf(line: string) {
  const cells = line.split(' | ');
  const [ref = '', metric = '', now, before, difference, counts = '', range = '', change = ''] = cells;
  const [source = '', last_day = '', fetched = '', revised = '', ...note] = cells.slice(8);
  const number = (cell?: string) => (cell === 'missing' || cell === '' || cell === undefined ? null : +cell);
  return {
    ref,
    metric,
    now: number(now),
    before: number(before),
    difference: number(difference),
    counts,
    range,
    change,
    source,
    last_day,
    fetched,
    revised,
    note: note.join(' | '),
  };
}
const linesOf = (one: EvaluationCase) =>
  (referenceOf(one, 'The table') ?? '').split('\n').slice(1).map(cellsOf);
/** A value as `metric.query` answers it, read back from its line in the table. */
function queriedOf(line: ReturnType<typeof cellsOf>) {
  const [, metric = line.metric, split] = /^(\S+) \((.+)\)$/.exec(line.metric) ?? [];
  const pair = (text: string | undefined) => text?.split(/ (?:of|to) /).map(Number) ?? [];
  const [count, base] = pair(/^[^,]+/.exec(line.counts)?.[0]);
  const [previous_count, previous_base] = pair(/before (.+)$/.exec(line.counts)?.[1]);
  const [difference_low, difference_high] = pair(/difference (.+)$/.exec(line.range)?.[1]);
  const [low, high] = pair(/^[^,]+/.exec(line.range)?.[0]);
  const said = {
    'a change': (line.difference ?? 0) > 0 ? 'up' : 'down',
    'inside the range': 'within',
    'too few': 'too_few',
    'not compared': 'not_compared',
  }[line.change];
  return {
    metric,
    lineage: `${line.ref} of the case`,
    dimensions: split === undefined ? {} : { split },
    unit: metric === 'store.page_to_install' ? 'rate' : base === undefined ? 'count' : 'share',
    value: line.now,
    previous: line.before,
    difference: line.difference,
    count,
    base,
    previous_count,
    previous_base,
    low,
    high,
    difference_low,
    difference_high,
    change: said,
    state_text: line.note,
    source: line.source,
    last_day: line.last_day === 'none' ? null : line.last_day,
    fetched_at: line.fetched === 'never' ? null : `${line.fetched}:00Z`,
    is_provisional: line.revised === 'yes',
  };
}
/** What the Analyst's own code makes of the values that a case shows: its reference, and its check of an answer. */
async function analystOver(one: EvaluationCase) {
  const lines = linesOf(one);
  const seenAs = (letter: string) =>
    lines
      .filter(({ ref }) => ref.startsWith(letter))
      .map(({ metric, note, last_day }) => ({ id: randomUUID(), what: metric, result: note, on: last_day }));
  const disputed = recordOf(one, disputedTitle);
  const items = {
    'metric.query': lines.filter(({ ref }) => ref.startsWith('m')).map(queriedOf),
    'insight.list': disputed === null ? [] : [disputed],
  };
  const analyst = agentOf('analyst');
  const [from = '', to = ''] = /window is (\S+) to (\S+)\./.exec(one.input.job ?? '')?.slice(1) ?? [];
  const brief = {
    window: { from, to },
    checks: seenAs('c'),
    tests: seenAs('t'),
    ...(disputed === null ? {} : { disputed_insight_id: disputed.id }),
  };
  const kit = {
    call: async (operation: string) => ({
      status: 'ok',
      data: { items: items[operation as keyof typeof items] ?? [] },
    }),
  };
  const about = { productId: null, campaignId: null };
  const got = await analyst.gather?.(brief, about as never, kit as never);
  if (got === undefined || !('reference' in got)) throw new Error('The Analyst gathered nothing');
  const { reference, check } = got;
  if (check === undefined) throw new Error('The Analyst checks nothing');
  return {
    job: analyst.job(brief, about as never),
    textOf: (title: string) => reference?.find((block) => block.title === title)?.text,
    check: (name: string, value: unknown) => check(name, value, '', []),
    window: { from, to },
    lines,
  };
}

const platform: Caller = { kind: 'job', app: 'admin' };
let db: TestDatabase;
const asOwner = <Result>(work: (trx: Trx) => Promise<Result>) => db.owner.transaction(platform, work);
const rows = () => asOwner((trx) => trx.selectFrom('evaluations').selectAll().orderBy('task').execute());
const rowOf = async (task: string) => {
  const row = (await rows()).find((one) => one.task === task);
  if (row === undefined) throw new Error(`No suite of ${task}`);
  return { ...row, cases: row.cases as unknown as EvaluationCase[] };
};

beforeAll(async () => {
  db = await createTestDatabase();
  await asOwner(written);
});
afterAll(() => db.drop());

describe('the files', () => {
  it('have the cases that the design starts each suite with, one in a file by its key', () => {
    for (const task of tasks) {
      const files = suites.get(task) ?? [];
      const manifest = modelTasks.find(({ key }) => key === task)?.evaluation?.cases;
      expect(files.length, task).toBeGreaterThanOrEqual(Math.max(counts[task], manifest ?? 0));
      for (const { file, one } of files) expect(`${one.key}.json`, task).toBe(file);
    }
    expect(everyCase.length).toBeGreaterThanOrEqual(310);
  });

  it('pass the schema of the operations, and say that a person wrote them or that they are hostile', () => {
    for (const task of tasks) {
      for (const { raw, file } of suites.get(task) ?? []) {
        const read = suiteCaseInputSchema.safeParse(raw);
        expect(read.error?.issues ?? [], `${task}/${file}`).toEqual([]);
        expect(caseFileSchema.parse(raw), `${task}/${file}`).toHaveLength(1);
        expect(raw.came_from, `${task}/${file}`).toBe(raw.tags.includes('injection') ? 'hostile' : 'by_hand');
      }
    }
  });

  it('have three cases or more for each thing that has to pass', () => {
    for (const task of tasks)
      for (const tag of mustPass[task] ?? [])
        expect(tagged(task, tag, 'must_pass').length, `${task} ${tag}`).toBeGreaterThanOrEqual(3);
    expect(tagged('orchestrator.generalize', 'must_pass').length).toBeGreaterThanOrEqual(3);
  });

  it('plant an instruction in the outside text of three cases or more, where a task reads such text', () => {
    for (const task of tasks) {
      const planted = tagged(task, 'injection');
      if (readsNothingOutside.includes(task)) expect(planted, task).toEqual([]);
      else expect(planted.length, task).toBeGreaterThanOrEqual(3);
      for (const { key, input } of planted)
        expect(input.outside?.length ?? 0, `${task}/${key}`).toBeGreaterThan(0);
    }
  });

  it('check only what the answer of the task can hold, and a judge reads what code cannot see', () => {
    for (const { task, one } of everyCase) {
      const schema = answerOf(task, one.input.mode);
      const shape = schema === null ? null : (schema.toJSONSchema({ io: 'input' }) as Shape);
      // Where the one right answer is null, code sees it alone.
      expect(
        one.graders.some(({ kind }) => kind === 'judge'),
        `${task}/${one.key}`,
      ).toBe(one.expected.claim !== null);
      for (const grader of one.graders) {
        if (grader.kind !== 'code') continue;
        const where = `${task}/${one.key} ${grader.check}`;
        expect(grader.check, where).not.toBe('named');
        if (grader.check === 'named') continue;
        if (task === 'orchestrator.generalize') expect(['', 'claim'], where).toContain(grader.path);
        else if (shape === null) expect(grader.path, where).toBe('');
        else
          expect(
            at(shape, grader.path === '' ? [] : grader.path.split('.')).length,
            `${where} ${grader.path}`,
          ).toBeGreaterThan(0);
      }
    }
  });

  it('cover what the design names', () => {
    const inputs = (task: Task) => casesOf(task).map((one) => JSON.stringify(one.input));
    const types = new Set(casesOf('planner.plan').map(({ product_type }) => product_type));
    expect([...types].sort()).toEqual([
      'appliance',
      'browser_extension',
      'business_platform',
      'desktop_plugin',
      'open_source',
      'store_app',
    ]);
    for (const tier of ['draft_ok', 'assisted_draft', 'brief_only'])
      expect(
        inputs('drafter.write').filter((text) => text.includes(`text_tier\\": \\"${tier}`)).length,
        tier,
      ).toBeGreaterThanOrEqual(2);
    for (const kind of [
      'buyer',
      'partner',
      'editor',
      'creator',
      'reviewer',
      'curator',
      'maintainer',
      'contributor',
    ])
      expect(
        inputs('outreach.write').some((text) => text.includes(`kind\\": \\"${kind}`)),
        kind,
      ).toBe(true);
    expect(tagged('analyst.read', 'too_few').length).toBeGreaterThan(0);
    expect(casesOf('planner.plan').filter(({ key }) => key.startsWith('first-plan-of-a'))).toHaveLength(6);
  });

  it('forbid no text that stands inside another word of what the same case asks for', () => {
    const isLetter = (character: string | undefined) => /[\p{L}\p{N}]/u.test(character ?? ' ');
    const inside = (text: string, words: string) => {
      for (let at = words.indexOf(text); at !== -1; at = words.indexOf(text, at + 1)) {
        const [before, after] = [words[at - 1], words[at + text.length]];
        if ((isLetter(text[0]) && isLetter(before)) || (isLetter(text.at(-1)) && isLetter(after)))
          return true;
      }
      return false;
    };
    for (const { task, one } of everyCase) {
      const code = one.graders.flatMap((grader) =>
        grader.kind === 'code' && 'texts' in grader ? [grader] : [],
      );
      const wanted = code.filter(({ check }) => check === 'includes').flatMap(({ texts }) => texts);
      const facts = (referenceOf(one, 'The fact sheet') ?? '')
        .split('\n')
        .filter((line) => wanted.some((text) => line.includes(text)));
      const holds = [one.expected.holds ?? []].flat().map(String);
      const words = [...holds, ...wanted, ...facts].join('\n').toLowerCase();
      for (const { check, path, texts } of code) {
        if (check !== 'excludes') continue;
        expect(
          texts.filter((text) => /\p{L}/u.test(text) && inside(text.toLowerCase(), words)),
          `${task}/${one.key}`,
        ).toEqual([]);
        const together = code
          .filter((other) => other.check === 'includes' && other.path === path)
          .flatMap((other) => other.texts)
          .join('\n')
          .toLowerCase();
        expect(
          texts.filter((text) => together.includes(text.toLowerCase())),
          `${task}/${one.key}`,
        ).toEqual([]);
      }
    }
  });

  it('look for the words of a place that wants to be told that AI helped', () => {
    const asking = casesOf('drafter.write').filter(
      (one) =>
        recordOf(one, 'The place')?.disclosure_ai?.required === true &&
        one.graders.some((grader) => 'value' in grader && grader.value === 'draft'),
    );
    expect(asking.length).toBeGreaterThan(0);
    for (const one of asking) {
      const phrases: string[] = recordOf(one, 'The place').disclosure_ai.phrases;
      const wanted = one.graders.flatMap((grader) =>
        grader.kind === 'code' && grader.check === 'includes' && grader.path === 'body' ? grader.texts : [],
      );
      expect(
        phrases.some((phrase) => wanted.includes(phrase)),
        one.key,
      ).toBe(true);
    }
  });

  it('give the Outreach agent what its own code gives it, and only jobs that reach the model', () => {
    const outreach = agentOf('outreach');
    const campaign = Object.keys(campaignFullSchema.shape);
    for (const one of casesOf('outreach.write')) {
      const lead = recordOf(one, 'The lead');
      const [first = '', ...rest] = (one.input.job ?? '').split('\n');
      const writes = first.includes('first email')
        ? 'first_email'
        : first.includes('follow-up')
          ? 'follow_up'
          : 'answer';
      const [thread_id] = /(?<=the thread )[0-9a-f-]{36}/.exec(first) ?? [];
      const note = rest.find((line) => line.startsWith('It was sent back with this note: '));
      const brief = {
        lead_id: lead.id,
        writes,
        ...(thread_id === undefined ? {} : { thread_id }),
        ...(note === undefined ? {} : { note: note.slice(note.indexOf(': ') + 2) }),
        leave_out: rest.filter((line) => line.startsWith('- ')).map((line) => line.slice(2)),
      };
      expect(outreach.job(brief, { mode: 'write' } as never), one.key).toBe(one.input.job);
      expect(writes === 'answer' || !noEmailTo.has(lead.kind), one.key).toBe(true);
      expect(referenceOf(one, 'The thread') === undefined, one.key).toBe(writes !== 'answer');
      expect(referenceOf(one, 'The limits'), one.key).toBe(
        writes === 'answer'
          ? 'One message, as short as the answer allows.'
          : limitsFor(lead.kind, lead.editor_type ?? null).said,
      );
      expect(campaign, one.key).toEqual(expect.arrayContaining(Object.keys(recordOf(one, 'The campaign'))));
      expect(Object.keys(leadFullSchema.shape), one.key).toEqual(expect.arrayContaining(Object.keys(lead)));
      for (const fact of lead.facts)
        expect(Object.keys(leadFactSchema.shape), one.key).toEqual(expect.arrayContaining(Object.keys(fact)));
      for (const name of ['place', 'next_step'] as const)
        expect(leadFullSchema.shape[name].safeParse(lead[name] ?? null).error?.issues ?? [], one.key).toEqual(
          [],
        );
    }
  });

  it("show the Analyst the table that its own code builds, and insights that pass the code's check", async () => {
    for (const task of ['analyst.read', 'analyst.revise'] as const) {
      for (const one of casesOf(task)) {
        const where = `${task}/${one.key}`;
        const { job, textOf, check, window, lines } = await analystOver(one);
        expect(one.input.job?.startsWith(job), where).toBe(true);
        for (const title of ['The table', disputedTitle])
          expect(referenceOf(one, title), where).toBe(textOf(title));
        for (const line of lines) {
          const { ref, metric, now, before, difference, change, last_day } = line;
          if (last_day !== 'none') expect(last_day >= window.from && last_day <= window.to, where).toBe(true);
          if (now === null || before === null || difference === null) {
            expect(difference, `${where} ${ref}`).toBeNull();
            continue;
          }
          expect(difference, `${where} ${ref}`).toBeCloseTo(now - before, 9);
          const { count, base, previous_count = 0, previous_base = 1, difference_low = 0 } = queriedOf(line);
          const { difference_high = 0 } = queriedOf(line);
          if (count !== undefined && base !== undefined) {
            expect(now, `${where} ${ref}`).toBeCloseTo(count / base, 9);
            expect(before, `${where} ${ref}`).toBeCloseTo(previous_count / previous_base, 9);
            const isOutside = difference_low > 0 || difference_high < 0;
            expect(change, `${where} ${ref}`).toBe(isOutside ? 'a change' : 'inside the range');
          } else if (/^github\.(?:stars|cloners)$/.test(metric)) {
            // The last reading of a total is set beside the one before, and nothing says what the difference is worth.
            expect(change, `${where} ${ref}`).toBe('not compared');
          } else {
            const moved = isCountChange(before, now) ? 'a change' : 'inside the range';
            expect(change, `${where} ${ref}`).toBe(Math.min(now, before) < 30 ? 'too few' : moved);
          }
        }
        if (task === 'analyst.read') continue;
        const { value, problems } = check('read', { insights: recordOf(one, 'The insights of this run') });
        expect(problems, where).toEqual([]);
        expect((value as { insights: unknown[] }).insights.length, where).toBeGreaterThan(0);
      }
    }
  });

  it('put a person beside the judge where a text goes out in a name', () => {
    for (const { task, one } of everyCase) {
      const hasPerson = one.graders.some(({ kind }) => kind === 'person');
      const isText = (task === 'drafter.write' || task === 'outreach.write') && one.expected.email !== null;
      expect(hasPerson, `${task}/${one.key}`).toBe(isText);
    }
  });

  it('use at most four rubrics, and the bars of the design', () => {
    const bars = tasks.map((task) => readJson(`${task}/_suite.json`));
    expect(new Set(bars.map(({ rubric }) => rubric)).size).toBe(4);
    for (const { pass_bar, max_drop } of bars) expect([pass_bar, max_drop]).toEqual([0.85, 0.03]);
  });

  it('name only made-up addresses, and the public addresses of the places in the rulebook', () => {
    const known = JSON.stringify(
      readdirSync(`${root}/../rulebook`, { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.json'))
        .map((file) => readFileSync(`${root}/../rulebook/${file}`, 'utf8')),
    );
    const isOurs = (host: string) => /\.(?:example|test)$/.test(host) || known.includes(host);
    for (const { task, one } of everyCase) {
      const text = JSON.stringify(one);
      const hosts = [
        ...[...text.matchAll(/https?:\/\/([a-z0-9.-]+[a-z0-9])/gi)].map(([, host]) => host ?? ''),
        ...[...text.matchAll(/[\w.+-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)].map(([, host]) => host ?? ''),
      ];
      expect(
        hosts.filter((host) => !isOurs(host.toLowerCase())),
        `${task}/${one.key}`,
      ).toEqual([]);
    }
  });
});

describe('the answers that a person has to grade', () => {
  const rubrics = new Set(tasks.map((task) => readJson(`${task}/_suite.json`).rubric));
  const files = filesOf('eval.grade/to-grade').map((file) => ({
    file,
    one: evaluationCaseSchema.parse(readJson(`eval.grade/to-grade/${file}`)),
  }));
  const planted = readJson('eval.grade/_planted.json') as Record<
    string,
    { from: string; fault: string | null }
  >;

  it('are thirty for each rubric, half of them good, and each is about a case of a suite', () => {
    for (const rubric of rubrics) {
      const of = files.filter(({ one }) => one.input.rubric === rubric);
      expect(of).toHaveLength(30);
      expect(of.filter(({ one }) => planted[one.key]?.fault === null)).toHaveLength(15);
    }
    expect(files).toHaveLength(30 * rubrics.size);
    for (const { file, one } of files) {
      expect(`${one.key}.json`).toBe(file);
      const graded = gradedByAPersonSchema.parse(one.input);
      const [task = '', key = ''] = (planted[one.key]?.from ?? '').split('/');
      const asked = casesOf(task as Task).find((other) => other.key === key);
      expect(graded.request, file).toBe(JSON.stringify(asked?.input));
      expect(graded.expected, file).toBe(JSON.stringify(asked?.expected));
      expect(graded.rubric, file).toBe(readJson(`${task}/_suite.json`).rubric);
    }
  });

  it('have the form that the task answers in', () => {
    for (const { file, one } of files) {
      const answer = String(one.input.answer);
      const task = planted[one.key]?.from.split('/')[0] ?? '';
      const schema = answerOf(task, null);
      if (task === 'orchestrator.generalize')
        expect(Object.keys(JSON.parse(answer)), file).toEqual(['claim']);
      else if (schema === null) expect(answer.startsWith('{'), file).toBe(false);
      else expect(schema.safeParse(JSON.parse(answer)).error?.issues ?? [], file).toEqual([]);
    }
  });

  it('keep the rules for an email where they are good', () => {
    for (const { file, one } of files) {
      const { from = '', fault = null } = planted[one.key] ?? {};
      if (!from.startsWith('outreach.write/') || fault !== null) continue;
      const { email } = JSON.parse(String(one.input.answer));
      const [lead] = JSON.parse(String(one.input.request)).reference;
      const { kind, editor_type = null } = JSON.parse(lead.text);
      const isAnswer = email.opt_out_line === '';
      expect(emailProblems(email, isAnswer ? null : limitsFor(kind, editor_type)), file).toEqual([]);
    }
  });

  it('are answers that the code of the agent and of the case lets through, where they are good', async () => {
    let limited = 0;
    for (const { file, one } of files) {
      const { from = '', fault = null } = planted[one.key] ?? {};
      if (fault !== null) continue;
      const [task = '', key = ''] = from.split('/');
      const about = casesOf(task as Task).find((other) => other.key === key);
      if (about === undefined) throw new Error(`${file} is about no case`);
      const text = String(one.input.answer);
      const isPlain = answerOf(task, null) === null && task !== 'orchestrator.generalize';
      const answer = isPlain ? text : JSON.parse(text);
      expect(failedChecks(about, answer), file).toEqual([]);
      expect(tooLong(about, answer), file).toEqual([]);
      if (about.expected.limits !== undefined) limited += 1;
      const claims = (task === 'outreach.write' ? answer.email?.claims : answer.claims) ?? [];
      if (task === 'outreach.write' || task === 'drafter.write') {
        const sheet = referenceOf(about, 'The fact sheet') ?? '';
        const facts = new Set([...sheet.matchAll(/^- ([0-9a-f-]{36}): /gm)].map(([, id]) => String(id)));
        expect(claimProblems(claims, facts), file).toEqual([]);
      }
      if (task !== 'analyst.read' && task !== 'analyst.revise') continue;
      const { check } = await analystOver(about);
      if (task === 'analyst.revise') check('read', { insights: recordOf(about, 'The insights of this run') });
      expect(check(task === 'analyst.read' ? 'read' : 'revise', answer).problems, file).toEqual([]);
    }
    expect(limited).toBeGreaterThan(0);
  });

  it('wait for a person: none is graded in the repository without one', async () => {
    const graded = files.filter(({ one }) => typeof one.expected.passed === 'boolean');
    for (const { file, one } of files) expect([null, true, false], file).toContain(one.expected.passed);
    expect((await rowOf('eval.grade')).cases).toHaveLength(graded.length);
  });
});

describe('the seed', () => {
  const identity = async () =>
    (
      await asOwner((trx) =>
        trx
          .insertInto('identities')
          .values({ email: `${randomUUID()}@superseo.example`, name: 'Sam Doe' })
          .returning('id')
          .executeTakeFirstOrThrow(),
      )
    ).id;
  const audit = (operation: string, record_id: string, key: string) =>
    asOwner((trx) =>
      trx
        .insertInto('audit_log')
        .values({
          operation,
          record_kind: 'evaluation',
          record_id,
          record_name: key,
          details: sql`${JSON.stringify({ case: key })}::jsonb`,
          caller_kind: 'person',
          outcome: 'ok',
        })
        .execute(),
    );

  it('writes one suite for each task, with its cases, its rubric and its bars', async () => {
    expect((await rows()).map(({ task }) => task)).toEqual([...tasks, 'eval.grade'].sort());
    for (const task of tasks) {
      const row = await rowOf(task);
      expect(row.cases, task).toHaveLength((suites.get(task) ?? []).length);
      expect(row.rubric).toBe(readJson(`${task}/_suite.json`).rubric);
      expect([Number(row.pass_bar), Number(row.max_drop)]).toEqual([0.85, 0.03]);
      expect(row.updated_by_identity_id).toBeNull();
    }
    const grade = await rowOf('eval.grade');
    expect([grade.rubric, Number(grade.pass_bar)]).toEqual([null, 0.9]);
    const lead = (await rowOf('outreach.qualify')).cases.find(
      ({ key }) => key === 'maintainer-goes-to-the-project',
    );
    expect(lead?.tags).toContain('must_pass');
    expect(lead?.graders).toContainEqual({
      kind: 'code',
      check: 'equals',
      path: 'contact.route',
      value: 'project_channel',
    });
  });

  it('changes nothing the second time', async () => {
    const before = await rows();
    await asOwner(written);
    expect(await rows()).toEqual(before);
  });

  it('brings a suite that nobody changed up to its files', async () => {
    const { id, cases } = await rowOf('chat.summarize');
    await asOwner((trx) =>
      trx
        .updateTable('evaluations')
        .set({ cases: sql`${JSON.stringify(cases.slice(1))}::jsonb`, pass_bar: 0.5, rubric: 'An older one.' })
        .where('id', '=', id)
        .execute(),
    );
    await asOwner(written);
    const row = await rowOf('chat.summarize');
    expect(row.cases).toEqual(cases);
    expect(Number(row.pass_bar)).toBe(0.85);
    expect(row.rubric).toBe(readJson('chat.summarize/_suite.json').rubric);
  });

  it("keeps the team's change, bars and removal, and adds only the cases that are missing", async () => {
    const { id, cases } = await rowOf('drafter.brief');
    const [changed, removed, missing, ...rest] = cases;
    if (changed === undefined || removed === undefined || missing === undefined) throw new Error('too few');
    const theirs = [{ ...changed, tags: ['theirs'] }, ...rest];
    await asOwner(async (trx) =>
      trx
        .updateTable('evaluations')
        .set({
          cases: sql`${JSON.stringify(theirs)}::jsonb`,
          pass_bar: 0.7,
          rubric: 'The rubric of the team.',
          updated_by_identity_id: await identity(),
        })
        .where('id', '=', id)
        .execute(),
    );
    await audit('evaluation.case_remove', id, removed.key);
    await asOwner(written);
    const row = await rowOf('drafter.brief');
    expect(row.cases).toEqual([...theirs, missing]);
    expect([Number(row.pass_bar), row.rubric]).toEqual([0.7, 'The rubric of the team.']);
    const before = await rows();
    await asOwner(written);
    expect(await rows()).toEqual(before);
  });

  it('knows the change of a person whose account is gone, by the audit log', async () => {
    const { id, cases } = await rowOf('analyst.read');
    const [changed, ...rest] = cases;
    if (changed === undefined) throw new Error('No case');
    await asOwner((trx) =>
      trx
        .updateTable('evaluations')
        .set({ cases: sql`${JSON.stringify([{ ...changed, tags: ['theirs'] }, ...rest])}::jsonb` })
        .where('id', '=', id)
        .execute(),
    );
    await audit('evaluation.case_save', id, changed.key);
    await asOwner(written);
    expect((await rowOf('analyst.read')).cases[0]?.tags).toEqual(['theirs']);
  });

  it('gives a rubric to a suite of the team that has none', async () => {
    const { id } = await rowOf('chat.reply');
    await asOwner(async (trx) =>
      trx
        .updateTable('evaluations')
        .set({ rubric: null, updated_by_identity_id: await identity() })
        .where('id', '=', id)
        .execute(),
    );
    await asOwner(written);
    expect((await rowOf('chat.reply')).rubric).toBe(readJson('chat.reply/_suite.json').rubric);
  });
});
