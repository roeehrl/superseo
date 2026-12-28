/**
 * What the agents did: runs in every state of chapter 21 section 15, each with its steps, what went into them and
 * came out, and the calls of a model that they paid for. Their times count back from now, so that a run that works
 * began minutes ago in every database. The screens Runs, RunDetail and Agents.
 */
import { buildModelCall, buildRun, buildRunContent, buildRunStep } from '../../builders/knowledge_agents.ts';
import { fixedId } from '../../ids.ts';
import { codonic, loginIdOf, people, tidewater } from '../index.ts';
import {
  agents,
  approvals,
  campaigns,
  drafts,
  facts,
  handoffs,
  knowledge,
  products,
  runs,
  sources,
  tasks,
} from './ids.ts';
import type { Kit } from './kit.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

type Step =
  | readonly [kind: 'model', task: string, says: string]
  | readonly [kind: 'tool', operation: string, says: string]
  | readonly [kind: 'hand', to: Handed, says: string]
  | readonly [kind: 'failed', operation: string, says: string];
type Handed = {
  readonly type: string;
  readonly mode?: string;
  readonly brief: Record<string, unknown>;
  readonly steps: readonly Step[];
};

interface Told {
  readonly key: keyof typeof runs;
  readonly org_id?: string;
  readonly agent_id: string;
  readonly type?: string;
  readonly product_id?: string;
  readonly goal: string;
  readonly turn?: string;
  /** Minutes before now. */
  readonly began: number;
  /** Minutes of work. */
  readonly worked: number;
  readonly budget: number;
  readonly cost: number;
  readonly state: string;
  readonly reason?: string;
  readonly waits?: { readonly kind: string; readonly id: string; readonly hours: number };
  readonly steps: readonly Step[];
  readonly result?: string;
  readonly campaign_id?: string;
  readonly values?: Partial<Parameters<typeof buildRun>[1]>;
}

type Models = ReadonlyMap<
  string,
  { readonly provider: string; readonly model: string; readonly tier: string }
>;

/** The first pair of the route of each task, as the seed has it. */
async function readModels(kit: Kit): Promise<Models> {
  const routes = await kit.trx
    .selectFrom('model_routes')
    .select(['task', 'pairs'])
    .where('active', '=', true)
    .execute();
  const tiers = await kit.trx.selectFrom('models').select(['key', 'tier']).execute();
  return new Map(
    routes.flatMap(({ task, pairs }) => {
      const [first] = pairs as unknown as readonly { provider: string; model: string }[];
      if (first === undefined) return [];
      const tier = tiers.find(({ key }) => key === first.model)?.tier ?? 'balanced';
      return [[task, { provider: first.provider, model: first.model, tier }] as const];
    }),
  );
}

export type SeedRun = (told: Told) => Promise<void>;

/** Writes a run, and one below it for each subagent that it handed work to. */
export async function runWriter(kit: Kit): Promise<SeedRun> {
  const models = await modelsOf(kit);
  const modelOf = (task: string) =>
    models.get(task) ?? { provider: 'anthropic', model: 'sample-model', tier: 'balanced' };
  const { later } = kit;

  const countModels = (steps: readonly Step[]): number =>
    steps.reduce(
      (sum, step) => sum + (step[0] === 'model' ? 1 : step[0] === 'hand' ? countModels(step[1].steps) : 0),
      0,
    );
  const countAll = (steps: readonly Step[]): number =>
    steps.reduce((sum, step) => sum + (step[0] === 'hand' ? 1 + countAll(step[1].steps) : 1), 0);

  async function write(
    told: Told,
    run: {
      id: string;
      parent: string | null;
      type: string;
      from: number;
      until: number;
      each: number;
      steps: readonly Step[];
      brief: Record<string, unknown>;
      mode: string | null;
      isTop: boolean;
    },
  ): Promise<void> {
    const { org_id = codonic.id, product_id = null } = told;
    const { id, steps, from, until } = run;
    const state = run.isTop ? told.state : 'done';
    const isOver = !['queued', 'running', 'waiting'].includes(state);
    const own = steps.filter(([kind]) => kind === 'model').length * run.each;
    const all = countAll(steps);
    const unit = all === 0 ? 0 : (until - from) / all;
    const waits =
      run.isTop && told.waits !== undefined
        ? { what: told.waits.kind, record: { kind: told.waits.kind, id: told.waits.id } }
        : null;
    const wait_until = told.waits === undefined ? null : kit.at(told.waits.hours * HOUR);
    const route = run.isTop && steps.length > 0 ? modelOf('supervisor.step') : modelOf('drafter.write');
    await buildRun(kit, {
      id,
      org_id,
      agent_id: run.isTop ? told.agent_id : null,
      agent_type: run.type,
      product_id,
      parent_run_id: run.parent,
      trigger: run.isTop ? 'schedule' : 'parent',
      trigger_detail: run.isTop && told.turn !== undefined ? { kind: 'turn', schedule: told.turn } : {},
      state,
      state_reason: run.isTop ? (told.reason ?? null) : null,
      ...(waits === null ? {} : { waits_for: waits, wait_until }),
      budget_micros: run.isTop ? told.budget : Math.max(Math.ceil((own * 2) / 10_000) * 10_000, 50_000),
      spent_micros: own,
      max_steps: 60,
      steps_used: steps.length,
      created_at: kit.at(from - 2_000),
      started_at: state === 'queued' ? null : kit.at(from),
      ...(state === 'running' ? { deadline_at: kit.at(20 * MINUTE) } : {}),
      finished_at: isOver ? kit.at(until) : null,
      knowledge_item_versions: [{ item_id: knowledge.checkable_facts, version: 1 }] as never,
      model_pairs: { [run.type]: { provider: route.provider, model: route.model } },
      trace_context: `00-${id.replaceAll('-', '')}-${id.slice(0, 8)}${id.slice(9, 13)}0000-01`,
      ...(run.isTop ? told.values : {}),
    });
    const write_content = (
      step_id: string | null,
      direction: string,
      kind: string,
      seq: number,
      content: object,
      values: object = {},
    ) =>
      buildRunContent(later, {
        org_id,
        run_id: id,
        step_id,
        direction,
        kind,
        seq,
        content: content as never,
        created_at: kit.at(from),
        ...values,
      });
    const isTurn = run.isTop && told.turn !== undefined;
    await write_content(null, 'input', 'job', 1, {
      request: {
        kind: isTurn ? 'turn' : 'job',
        ...(isTurn ? { turn: { schedule: told.turn } } : { brief: run.brief }),
        mode: run.mode,
        becomes: null,
        campaign_id: told.campaign_id ?? null,
      },
    });
    const blocks = [
      [1, 'instructions', 'safety_layers', 'Safety rules', 'Nothing leaves without the yes it needs.'],
      [2, 'instructions', 'base_instructions', 'The role', 'What this agent does, and what it hands on.'],
      [6, 'reference', null, 'The product', 'The profile, the confirmed facts and the phrases never to say.'],
      [
        9,
        'reference',
        'shared_knowledge',
        'What is known',
        'Engines answer from pages that state checkable facts.',
      ],
    ] as const;
    for (const [n, [layer, kind, subject, title, text]] of blocks.entries()) {
      await write_content(null, 'input', kind, n + 2, { title, summary: title, text }, { layer, subject });
    }

    let at = from;
    for (const [n, step] of steps.entries()) {
      const seq = n + 1;
      const step_id = fixedId('run_step', `${id} ${seq}`);
      const isLast = seq === steps.length;
      const isRunning = isLast && state === 'running';
      const inside = step[0] === 'hand' ? countAll(step[1].steps) : 0;
      const ends = at + unit * (1 + inside);
      const common = {
        id: step_id,
        org_id,
        run_id: id,
        seq,
        created_at: kit.at(at),
        state: isRunning ? 'running' : step[0] === 'failed' ? 'failed' : 'done',
        finished_at: isRunning ? null : kit.at(ends),
        duration_ms: isRunning ? null : Math.round(ends - at),
      };
      if (step[0] === 'model') {
        const [, task, says] = step;
        const { provider, model, tier } = modelOf(task);
        const input_tokens = 1_800 + seq * 90;
        const output_tokens = 160 + seq * 11;
        await buildRunStep(later, {
          ...common,
          kind: 'model_call',
          name: says,
          task,
          provider,
          tier,
          input_tokens,
          output_tokens,
          cost_micros: isRunning ? 0 : run.each,
        });
        await write_content(step_id, 'input', 'message', 0, {
          key: `model:${n}:0`,
          tools: ['fact.list', 'draft.save'],
          messages: [{ role: 'user', parts: [{ type: 'text', text: says }] }],
        });
        await write_content(
          step_id,
          'input',
          'reference',
          1,
          { route: { kind: 'fixed', version: 1, reason: 'The first pair of the route' } },
          { subject: 'model_routes' },
        );
        if (!isRunning) {
          await write_content(step_id, 'output', 'model_output', 2, {
            text: says,
            parts: [{ type: 'text', text: says }],
            output: null,
            stop: 'end',
          });
          await buildModelCall(later, {
            org_id,
            run_id: id,
            run_step_id: step_id,
            agent_type: run.type,
            product_id,
            campaign_id: told.campaign_id ?? null,
            task,
            provider,
            model,
            tier,
            route_version: 1,
            route_kind: 'fixed',
            route_reason: 'The first pair of the route',
            input_tokens,
            output_tokens,
            cache_read_tokens: 900,
            cost_micros: run.each,
            duration_ms: Math.round(ends - at),
            created_at: kit.at(ends),
          });
        }
      } else if (step[0] === 'hand') {
        const [, to, says] = step;
        const child = fixedId('run', `${id} ${seq}`);
        await write(told, {
          id: child,
          parent: id,
          type: to.type,
          from: at + unit * 0.5,
          until: ends,
          each: run.each,
          steps: to.steps,
          brief: to.brief,
          mode: to.mode ?? null,
          isTop: false,
        });
        await buildRunStep(later, { ...common, kind: 'handoff', name: says, child_run_id: child });
        await write_content(step_id, 'input', 'tool_input', 0, { input: to.brief, confirm: false });
        await write_content(step_id, 'output', 'tool_output', 1, { answer: { data: { result: says } } });
      } else {
        const [kind, operation, says] = step;
        await buildRunStep(later, {
          ...common,
          kind: 'tool_call',
          name: says,
          operation,
          failed_reason: kind === 'failed' ? says : null,
        });
        await write_content(step_id, 'input', 'tool_input', 0, { input: {}, confirm: false });
        await write_content(step_id, 'output', 'tool_output', 1, { answer: { summary: says } });
      }
      at = ends;
    }
    if (waits !== null) {
      await buildRunStep(later, {
        id: fixedId('run_step', `${id} wait`),
        org_id,
        run_id: id,
        seq: steps.length + 1,
        kind: 'wait',
        state: 'waiting',
        name: 'Waits for a person',
        waits_for: waits,
        wait_until,
        created_at: kit.at(until),
      });
    }
    if (isOver) {
      await write_content(null, 'output', 'result', 90, { result: { summary: told.result ?? told.goal } });
    }
  }

  return async (told) => {
    const from = Math.max(-told.began * MINUTE, kit.oldest.getTime() - kit.now.getTime() + HOUR);
    const calls = countModels(told.steps);
    await write(told, {
      id: runs[told.key],
      parent: null,
      type: told.type ?? (told.product_id === undefined ? 'orchestrator' : 'supervisor'),
      from,
      until: Math.min(from + told.worked * MINUTE, -1_000),
      each: calls === 0 ? 0 : Math.round(told.cost / calls),
      steps: told.steps,
      brief: { goal: told.goal },
      mode: null,
      isTop: true,
    });
  };
}

const think = (says: string): Step => ['model', 'supervisor.step', says];
const reads = (operation: string, says: string): Step => ['tool', operation, says];
const many = (count: number, made: (n: number) => Step): Step[] =>
  Array.from({ length: count }, (_, n) => made(n + 1));

export async function seedRuns(kit: Kit): Promise<void> {
  const run = await runWriter(kit);
  const mrfix = { agent_id: agents.mrfix, product_id: products.mrfix } as const;
  const pad = { agent_id: agents.pad, product_id: products.pad } as const;
  const hopsesh = { agent_id: agents.hopsesh, product_id: products.hopsesh } as const;
  /** Minutes since a time of today, or of a day before. */
  const since = (days: number, time: string) =>
    Math.max((kit.now.getTime() - kit.moment(days, time).getTime()) / MINUTE, 1);

  const reviewer = (draft: string): Step => [
    'hand',
    {
      type: 'reviewer',
      brief: { draft_id: draft },
      steps: [
        reads('draft.get', 'The draft, with nothing of who wrote it'),
        reads('fact.list', 'The confirmed facts and the phrases never to say'),
        ['model', 'reviewer.check', 'Every claim is on the fact sheet, and the tone is right for the place'],
      ],
    },
    'Handoff to the Reviewer: all checks passed',
  ];
  const drafter = (task_id: string, says: string): Step => [
    'hand',
    {
      type: 'drafter',
      brief: { task_id },
      steps: [
        reads('fact.list', 'The confirmed facts'),
        reads('venue.get', 'The rules of the place'),
        ['model', 'drafter.write', says],
        reads('draft.save', 'Saved as version 1'),
      ],
    },
    says,
  ];

  // Now, and the last two hours.
  await run({
    key: 'balance',
    agent_id: agents.orchestrator,
    goal: 'Balance today’s budget across 3 products',
    began: 0.6,
    worked: 1,
    budget: 100_000,
    cost: 20_000,
    state: 'running',
    values: { trigger: 'rule' },
    steps: [
      ['model', 'orchestrator.turn', 'What each product needs today'],
      reads('agent.directive_list', 'The shares as they stand'),
      ['model', 'decide.judge', 'Whether hopsesh gets more for its launch'],
    ],
  });
  await run({
    key: 'pad_sweep',
    ...pad,
    goal: 'Morning sweep: read 14 new threads',
    began: 1.8,
    worked: 3,
    budget: 250_000,
    cost: 40_000,
    state: 'running',
    steps: [
      think('Which places to read this morning'),
      reads('opportunity.list', '14 new threads'),
      ...many(9, (n) => ['model', 'listener.score', `Thread ${n} of 14: how well it fits`]),
    ],
  });
  await run({
    key: 'mrfix_replies',
    ...mrfix,
    campaign_id: campaigns.nordic,
    goal: 'Answer 2 studios that replied to the sequence',
    began: 4.2,
    worked: 6,
    budget: 400_000,
    cost: 90_000,
    state: 'running',
    values: { trigger: 'event' },
    steps: [
      think('Two studios answered. Both ask to see it'),
      reads('mail.thread_get', 'The mail of the first studio'),
      reads('fact.list', '13 facts and 7 phrases'),
      ['model', 'outreach.write', 'Reply 1 of 2'],
      reads('draft.save', 'Reply 1 saved'),
      reads('mail.thread_get', 'The mail of the second studio'),
      reads('lead.get', 'What is known of the studio'),
      think('The second asks about file formats'),
      ['model', 'outreach.write', 'Reply 2 of 2'],
    ],
  });
  await run({
    key: 'queued',
    ...hopsesh,
    goal: 'Read the thread on session hand-off again',
    began: 0.2,
    worked: 0,
    budget: 100_000,
    cost: 0,
    state: 'queued',
    steps: [],
  });
  await run({
    key: 'sort_replies',
    ...mrfix,
    campaign_id: campaigns.nordic,
    goal: 'Sort 2 replies from Nordic studios',
    began: 9,
    worked: 0.15,
    budget: 50_000,
    cost: 10_000,
    state: 'done',
    result: 'Both sorted as Interested',
    values: { trigger: 'event' },
    steps: [
      reads('mail.thread_list', 'Two new replies'),
      ['model', 'sorter.classify', 'Reply 1: interested'],
      ['model', 'sorter.classify', 'Reply 2: interested'],
      reads('lead.move', 'Both leads moved to Replied'),
    ],
  });
  await run({
    key: 'price_drafts',
    ...mrfix,
    campaign_id: campaigns.small_studios,
    goal: 'Two forum replies that need a price',
    began: 21,
    worked: 6,
    budget: 200_000,
    cost: 50_000,
    state: 'waiting',
    waits: { kind: 'fact', id: facts.price, hours: 24 },
    steps: [
      think('Both threads ask what a seat costs'),
      reads('fact.list', 'No price among 13 facts'),
      drafter(tasks.thread_answers, 'Two replies, both without a price'),
      reviewer(drafts.studio_answer),
      reads('fact.request', 'Asked: is the price per seat public?'),
    ],
  });
  await run({
    key: 'console_read',
    ...pad,
    goal: 'Read the numbers Play Console shows only on screen',
    began: 31,
    worked: 19,
    budget: 150_000,
    cost: 60_000,
    state: 'waiting',
    waits: { kind: 'handoff', id: handoffs.sms_code, hours: 1 },
    steps: [
      think('Three reports are on screen only'),
      [
        'hand',
        {
          type: 'operator',
          mode: 'read',
          brief: { task_id: tasks.pad_console, session_id: fixedId('browser_session', 'console_read') },
          steps: many(13, (n) => ['model', 'operator.act', `Step ${n} in Play Console`]),
        },
        'Handoff to the Operator: three reports read, then a code by SMS',
      ],
    ],
  });
  await run({
    key: 'answers_moved',
    ...mrfix,
    goal: 'What moved in AI answers this week',
    began: 31,
    worked: 1.6,
    budget: 150_000,
    cost: 40_000,
    state: 'done',
    result: 'Named in 22% of the answers, from 15%. The guide is cited by three of four engines.',
    values: {
      trigger: 'person',
      started_by: people.dana.membershipId,
      started_via_login_id: loginIdOf(people.dana.identityId, 'operate'),
    },
    steps: [
      think('Which rounds to compare'),
      reads('answer.coverage', 'The last two rounds'),
      reads('answer.sources', 'Which pages the engines cite'),
      ['model', 'analyst.read', 'The rise is outside its band'],
      reads('metric.get', 'Visits from AI answers'),
      ['model', 'analyst.read', 'What else could explain it'],
      think('Three sentences for the person'),
    ],
  });
  await run({
    key: 'hop_sweep',
    ...hopsesh,
    goal: 'Sweep: coding-agent threads on 3 networks',
    began: 40,
    worked: 6.8,
    budget: 200_000,
    cost: 70_000,
    state: 'done',
    result: '31 read, 1 became a task',
    steps: [
      think('Bluesky, Mastodon and Hacker News'),
      reads('opportunity.list', '31 new threads'),
      ...many(20, (n) => ['model', 'listener.score', `Thread ${n}: how well it fits`]),
      reads('opportunity.queue', 'One became a task'),
    ],
  });
  await run({
    key: 'readme_audit',
    ...hopsesh,
    campaign_id: campaigns.launch,
    goal: 'Audit the README and the 0.9 release notes',
    began: 61,
    worked: 16.8,
    budget: 200_000,
    cost: 60_000,
    state: 'done',
    result: '2 fixes proposed as one pull request',
    steps: [
      think('The README and the notes are read as a new user reads them'),
      [
        'hand',
        {
          type: 'auditor',
          brief: { source_id: sources.hopsesh_repository },
          steps: many(12, (n) => ['model', 'auditor.check', `Check ${n} of 12`]),
        },
        'Handoff to the Auditor: 12 checks',
      ],
      drafter(tasks.hop_readme, 'Two fixes in the README'),
      reviewer(drafts.readme_fix),
      reads('approval.request', 'A pull request waits for its merge'),
    ],
  });
  await run({
    key: 'review_pages',
    ...pad,
    goal: 'Read 6 review pages on Inkbridge and TabDraw',
    began: 80,
    worked: 1.9,
    budget: 150_000,
    cost: 30_000,
    state: 'failed',
    reason: 'A page timed out 3 times. The retry rule gave up at step 8.',
    steps: [
      think('Which pages say how the two compare'),
      ...many(6, (n) => ['model', 'researcher.search', `Page ${n} of 6`]),
      ['failed', 'source.read', 'The page did not answer in time, three times'],
    ],
  });
  await run({
    key: 'compare_apps',
    ...pad,
    goal: 'Compare 12 tablet-as-pen-display apps',
    began: 98,
    worked: 11.5,
    budget: 150_000,
    cost: 150_000,
    state: 'stopped_budget',
    reason: '9 of 12 read when the budget ran out. The result is kept.',
    values: { partial: true },
    steps: [
      think('Twelve apps, one table'),
      ...many(9, (n) => ['model', 'researcher.search', `App ${n} of 12`]),
      ['model', 'researcher.report', 'What the nine have in common'],
    ],
  });
  await run({
    key: 'show_hn',
    ...hopsesh,
    campaign_id: campaigns.launch,
    goal: 'Show HN brief for 0.9',
    began: since(0, '07:20'),
    worked: 19.7,
    budget: 300_000,
    cost: 120_000,
    state: 'waiting',
    waits: { kind: 'task', id: tasks.hop_show_hn, hours: 50 },
    steps: [
      think('The place wants a person’s own words, so this is a brief'),
      reads('venue.get', 'Brief only'),
      reads('fact.list', 'The facts that are confirmed'),
      ['model', 'drafter.brief', 'Seven points, the order, and what not to do'],
      reviewer(drafts.show_hn_brief),
    ],
  });
  await run({
    key: 'forum_refused',
    ...mrfix,
    campaign_id: campaigns.small_studios,
    goal: 'Reply in an architecture forum',
    began: since(0, '06:02'),
    worked: 0.5,
    budget: 100_000,
    cost: 20_000,
    state: 'done',
    result: 'The draft was refused by the fact sheet: no price is on it',
    steps: [think('The question asks for a price'), drafter(tasks.forum_reply, 'A reply that names a price')],
  });
  await run({
    key: 'linkedin',
    ...mrfix,
    campaign_id: campaigns.small_studios,
    goal: 'LinkedIn post on clashes',
    began: since(0, '05:01'),
    worked: 8.7,
    budget: 300_000,
    cost: 110_000,
    state: 'waiting',
    waits: { kind: 'approval', id: approvals.linkedin_post, hours: 164 },
    steps: [
      think('The third post of the series'),
      drafter(tasks.linkedin_post, 'The post, 118 words'),
      reviewer(drafts.linkedin_post),
      reads('approval.request', 'It waits for Dana, because it is her own profile'),
    ],
  });
  await run({
    key: 'experiment_b',
    ...pad,
    campaign_id: campaigns.artists,
    goal: 'Play listing experiment B: a new short description',
    began: since(0, '04:44'),
    worked: 7,
    budget: 300_000,
    cost: 80_000,
    state: 'waiting',
    waits: { kind: 'approval', id: approvals.play_experiment_b, hours: 160 },
    steps: [
      think('One change at a time, after A ends'),
      reads('store.experiment_list', 'A ends on Friday'),
      drafter(tasks.pad_experiment_b, 'A short description of 80 characters'),
      reviewer(drafts.play_experiment_b),
      reads('approval.request', 'The start of an experiment always asks'),
    ],
  });
  await run({
    key: 'second_wave',
    ...mrfix,
    campaign_id: campaigns.nordic,
    goal: 'Sequence: Nordic studios, second wave',
    began: since(1, '22:03'),
    worked: 10.1,
    budget: 1_000_000,
    cost: 374_000,
    state: 'waiting',
    waits: { kind: 'approval', id: approvals.second_wave, hours: 156 },
    steps: [
      think('Plan the run for the sequence “Nordic studios, second wave”'),
      reads('lead.list', '61 leads in the segment'),
      reads('suppression.check', 'None of the 61 is on the do-not-contact list'),
      [
        'hand',
        {
          type: 'outreach',
          mode: 'qualify',
          brief: { lead_id: fixedId('lead', 'granitt') },
          steps: [
            ...many(12, (n): Step => ['model', 'outreach.qualify', `Studio ${n}: whether it fits`]),
            ['model', 'decide.judge', '38 kept, 23 dropped'],
          ],
        },
        'Qualify 61 leads from public information',
      ],
      [
        'hand',
        {
          type: 'outreach',
          mode: 'write',
          brief: { lead_id: fixedId('lead', 'granitt') },
          steps: [
            reads('fact.list', '13 facts and 7 phrases'),
            reads('venue.get', 'At most 12 new people a day'),
            ['model', 'outreach.write', 'Email 1 of 3, the first one'],
            ['model', 'outreach.write', 'Emails 2 and 3, the follow-ups'],
          ],
        },
        'Write the 3 emails of the sequence',
      ],
      reads('draft.save', '3 drafts saved as version 1'),
      reviewer(drafts.example_one),
      reads('approval.request', 'It waits for a yes'),
      reads('standing.propose', 'For first emails to new Nordic studios. Only a person gives it'),
    ],
  });
  // The days before.
  await run({
    key: 'bluesky_release',
    ...hopsesh,
    goal: 'Reply on Bluesky in the thread on session hand-off',
    began: since(1, '21:50'),
    worked: 1.9,
    budget: 100_000,
    cost: 40_000,
    state: 'done',
    result: 'It left under a standing approval',
    steps: [
      think('The question asks what hopsesh does'),
      drafter(tasks.hop_thread, 'A reply of 240 characters'),
      reviewer(drafts.bluesky_reply),
      reads('approval.request', 'Inside the standing approval. The second reader agreed'),
    ],
  });
  await run({
    key: 'review_release',
    ...pad,
    goal: 'Reply to a 5-star review on Google Play',
    began: since(1, '15:05'),
    worked: 1.7,
    budget: 100_000,
    cost: 30_000,
    state: 'done',
    result: 'It left under a standing approval',
    steps: [
      think('A thank you, and one tip'),
      drafter(tasks.pad_reviews, 'A reply of two sentences'),
      reviewer(drafts.play_review_reply),
      reads('approval.request', 'Inside the standing approval. The second reader agreed'),
    ],
  });
  await run({
    key: 'mrfix_plan',
    ...mrfix,
    goal: 'What the week changes in the plan',
    turn: 'daily_turn',
    began: since(0, '06:00'),
    worked: 9,
    budget: 400_000,
    cost: 160_000,
    state: 'done',
    result: '3 items proposed, 1 changed',
    steps: [
      think('What happened since the last turn'),
      reads('reading.get', 'The last reading'),
      [
        'hand',
        {
          type: 'planner',
          brief: { product_id: products.mrfix },
          steps: [
            reads('plan.get', 'The plan as it stands'),
            reads('knowledge.search', 'What is known about comparison pages'),
            ['model', 'planner.plan', 'Three items, each with its evidence'],
          ],
        },
        'Handoff to the Planner',
      ],
      reads('plan.propose', '3 items proposed, 1 changed'),
    ],
  });
  await run({
    key: 'learner_mrfix',
    ...mrfix,
    goal: 'Read the site, the repository and two files',
    began: since(90, '09:20'),
    worked: 8,
    budget: 500_000,
    cost: 210_000,
    state: 'done',
    result: 'A profile and 14 facts proposed',
    values: { trigger: 'person', started_by: people.dana.membershipId },
    steps: [
      [
        'hand',
        {
          type: 'learner',
          brief: { source_ids: [sources.mrfix_site, sources.mrfix_repository] },
          steps: [
            ['model', 'learner.read', 'The pages of the site'],
            ['model', 'learner.read', 'The repository'],
            ['model', 'learner.profile', 'The profile'],
          ],
        },
        'Handoff to the Learner',
      ],
    ],
  });
  await run({
    key: 'learner_hopsesh',
    ...hopsesh,
    goal: 'Read what changed for 0.9',
    began: since(2, '10:00'),
    worked: 3,
    budget: 300_000,
    cost: 90_000,
    state: 'done',
    result: 'Version 2 of the profile is proposed',
    steps: [
      reads('source.list', 'The repository changed'),
      ['model', 'learner.read', 'What 0.9 adds'],
      ['model', 'learner.profile', 'Version 2'],
    ],
  });
  await run({
    key: 'stopped',
    ...pad,
    goal: 'Find ten apps that illustrators name beside Pad',
    began: since(2, '14:00'),
    worked: 2,
    budget: 200_000,
    cost: 30_000,
    state: 'stopped',
    reason: 'Omar Haddad stopped it',
    values: { stopped_by: people.omar.membershipId },
    steps: [think('Where they are named'), ['model', 'researcher.search', 'The first page of results']],
  });
  await run({
    key: 'reviewer_linkedin',
    ...mrfix,
    type: 'reviewer',
    goal: 'Look at the LinkedIn post again',
    began: since(0, '05:20'),
    worked: 1,
    budget: 100_000,
    cost: 20_000,
    state: 'done',
    values: { trigger: 'person', started_by: people.lin.membershipId, agent_id: null },
    result: 'The example names the door tag, which the fact sheet has',
    steps: [reads('draft.get', 'The post'), ['model', 'reviewer.check', 'Every claim is on the fact sheet']],
  });
  await run({
    key: 'weekly_analyst',
    ...mrfix,
    type: 'analyst',
    goal: 'What the last four weeks say',
    began: since(1, '06:10'),
    worked: 4,
    budget: 300_000,
    cost: 90_000,
    state: 'done',
    values: { agent_id: null },
    result: '4 insights and 1 revision',
    steps: [
      reads('metric.get', 'Search, answers and visits'),
      ['model', 'analyst.read', 'What moved outside its band'],
      ['model', 'analyst.revise', 'Move effort from pages to answers'],
    ],
  });
  await run({
    key: 'studio_reader',
    agent_id: agents.studio_reader,
    type: 'custom',
    product_id: products.mrfix,
    goal: 'Read the project pages of five studios',
    began: since(3, '14:30'),
    worked: 3,
    budget: 100_000,
    cost: 25_000,
    state: 'done',
    values: { trigger: 'person', started_by: people.omar.membershipId },
    result: 'Four of five show a project in the permit phase',
    steps: [
      ['model', 'custom.run', 'Studios 1 to 3'],
      ['model', 'custom.run', 'Studios 4 and 5'],
    ],
  });
  for (const [key, goal, began, cost] of [
    ['operator_store_search', 'Read where Pad stands for 12 words in the App Store', 52, 40_000],
    ['operator_reddit', 'Read r/ipad and two threads', 44, 30_000],
    ['operator_directory', 'Send the listing form to a startup directory', since(4, '11:00'), 20_000],
  ] as const) {
    const ofPad = key !== 'operator_directory';
    await run({
      key,
      ...(ofPad ? pad : hopsesh),
      type: 'operator',
      goal,
      began,
      worked: 9,
      budget: 150_000,
      cost,
      state: key === 'operator_directory' ? 'failed' : 'done',
      ...(key === 'operator_directory' ? { reason: 'Nobody took the browser over in time' } : {}),
      values: { agent_id: null },
      steps: many(6, (n) => ['model', 'operator.act', `Step ${n}`]),
    });
  }

  // What each earlier day cost, so that a month of spending has a shape.
  for (let days = 1; days < 40; days += 1) {
    if (kit.moment(days, '06:00') < kit.oldest) break;
    const weight = [0.9, 1.2, 1.1, 1.3, 1, 0.4, 0.3][days % 7] ?? 1;
    for (const [n, [agent_id, product_id, task]] of (
      [
        [agents.mrfix, products.mrfix, 'planner.plan'],
        [agents.pad, products.pad, 'listener.score'],
        [agents.hopsesh, products.hopsesh, 'drafter.write'],
        [agents.orchestrator, null, 'orchestrator.turn'],
      ] as const
    ).entries()) {
      const { provider, model, tier } = (await modelsOf(kit)).get(task) ?? {
        provider: 'anthropic',
        model: 'sample-model',
        tier: 'balanced',
      };
      const id = fixedId('run', `day ${days} ${n}`);
      const from = kit.moment(days, `0${6 + n}:00`);
      const until = new Date(from.getTime() + 7 * MINUTE);
      const cost = Math.round(([820_000, 540_000, 360_000, 160_000][n] ?? 0) * weight);
      await buildRun(kit, {
        id,
        org_id: codonic.id,
        agent_id,
        agent_type: product_id === null ? 'orchestrator' : 'supervisor',
        product_id,
        trigger: 'schedule',
        trigger_detail: { kind: 'turn', schedule: 'daily_turn' },
        state: 'done',
        budget_micros: 1_500_000,
        spent_micros: cost,
        max_steps: 60,
        steps_used: 1,
        created_at: from,
        started_at: from,
        finished_at: until,
      });
      const step = await buildRunStep(kit.later, {
        id: fixedId('run_step', `day ${days} ${n}`),
        org_id: codonic.id,
        run_id: id,
        seq: 1,
        kind: 'model_call',
        state: 'done',
        name: 'The turn of the day',
        task,
        provider,
        tier,
        input_tokens: 42_000,
        output_tokens: 3_100,
        cost_micros: cost,
        duration_ms: 7 * MINUTE,
        created_at: from,
        finished_at: until,
      });
      await buildRunContent(kit.later, {
        org_id: codonic.id,
        run_id: id,
        seq: 1,
        content: {
          request: {
            kind: 'turn',
            turn: { schedule: 'daily_turn' },
            mode: null,
            becomes: null,
            campaign_id: null,
          },
        },
        created_at: from,
      });
      await buildModelCall(kit.later, {
        org_id: codonic.id,
        run_id: id,
        run_step_id: step.id as unknown as string,
        agent_type: product_id === null ? 'orchestrator' : 'supervisor',
        product_id,
        task,
        provider,
        model,
        tier,
        route_version: 1,
        route_kind: 'fixed',
        route_reason: 'The first pair of the route',
        input_tokens: 42_000,
        output_tokens: 3_100,
        cost_micros: cost,
        duration_ms: 7 * MINUTE,
        created_at: until,
      });
    }
  }
}

const read = new WeakMap<Kit, Promise<Models>>();
function modelsOf(kit: Kit): Promise<Models> {
  const known = read.get(kit) ?? readModels(kit);
  read.set(kit, known);
  return known;
}

/** The two runs of Tidewater. */
export async function seedDriftRuns(kit: Kit): Promise<void> {
  const run = await runWriter(kit);
  const drift = { org_id: tidewater.id, agent_id: agents.driftlog, product_id: products.driftlog } as const;
  await run({
    ...drift,
    key: 'drift_plan',
    goal: 'The first plan for Driftlog',
    began: 26 * 60,
    worked: 5,
    budget: 200_000,
    cost: 70_000,
    state: 'done',
    result: '2 items proposed',
    steps: [
      reads('fact.list', '2 facts'),
      ['model', 'planner.plan', 'Two items'],
      reads('plan.propose', '2 items'),
    ],
  });
  await run({
    ...drift,
    key: 'drift_listener',
    goal: 'Read what harbour crews ask this week',
    began: 3,
    worked: 5,
    budget: 100_000,
    cost: 10_000,
    state: 'running',
    steps: [think('Two forums'), ['model', 'listener.score', 'Thread 1 of 4']],
  });
}
