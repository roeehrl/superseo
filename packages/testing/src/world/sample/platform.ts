/**
 * What the platform's own team works with: flags on outbound work, support sessions, releases, evaluation runs, a
 * shadow run, playbooks, notes about a customer, requests that need a second yes. Chapter 18b, chapter 27 section
 * 19. The knowledge that waits for review is in `learning.ts`.
 */
import { createHash } from 'node:crypto';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import {
  buildEvalRun,
  buildEvaluation,
  buildInstruction,
  buildInstructionVersion,
  buildPlaybookVersion,
} from '../../builders/knowledge_agents.ts';
import {
  buildAbuseFlag,
  buildAuditEntry,
  buildCustomerNote,
  buildFeatureSwitch,
  buildJobAck,
  buildModelRoute,
  buildPlanLimit,
  buildPlatformApproval,
  buildProviderNotice,
  buildRelease,
  buildShadowCall,
  buildShadowRun,
  buildSupportSession,
} from '../../builders/mcp_events_platform.ts';
import { buildVenueVerification } from '../../builders/venue.ts';
import { fixedId } from '../../ids.ts';
import { codonic, people, staff, tidewater } from '../index.ts';
import { abuseFlags, mailboxes, notifications, supportSessions } from './ids.ts';
import type { Kit } from './kit.ts';
import type { Places } from './venues.ts';

const owner = staff.owner.identityId;
const admin = staff.admin.identityId;
const minute = 60_000;

const digest = (words: string): string => createHash('sha256').update(words).digest('hex');

export async function seedPlatform(kit: Kit, places: Places): Promise<void> {
  await seedTrust(kit);
  await seedProviderApps(kit);
  await seedReleases(kit);
  await seedPlaybooks(kit);
  await seedEvaluations(kit);
  await seedChangedRules(kit, places);
}

/**
 * The platform's own applications at the providers, as they are once their keys were typed. The rows are those of
 * the seed `50_provider_apps.ts`. What stands for a key opens nothing: only the server's master key seals one.
 */
async function seedProviderApps({ trx, now, moment, day, ahead }: Kit): Promise<void> {
  const week = (failures: Readonly<Record<number, { at: Date; what: string }>>) =>
    [6, 5, 4, 3, 2, 1, 0].map((ago) => {
      const failed = failures[ago];
      return {
        day: day(ago),
        checks: ago === 0 ? 54 : 144,
        failures: failed === undefined ? [] : [{ at: failed.at.toISOString(), what: failed.what }],
      };
    });
  const quota = (name: string, used: number, limit: number, unit: string) => ({
    name,
    used,
    limit,
    unit,
    resets_at: ahead(1, '08:00').toISOString(),
    top: [{ org_id: codonic.id, used: Math.round(used * 0.8) }],
  });
  const apps: readonly (readonly [
    provider: string,
    set: number,
    took: number,
    quotas: ReturnType<typeof quota>[],
    failures?: Parameters<typeof week>[0],
  ])[] = [
    [
      'google',
      71,
      212,
      [
        quota('Search Console', 1_240, 50_000, 'rows today'),
        quota('Analytics', 3_100, 200_000, 'tokens today'),
        quota('YouTube', 2_350, 10_000, 'units today'),
      ],
    ],
    ['github', 71, 96, [quota('GitHub', 412, 5_000, 'requests this hour')]],
    ['x', 43, 180, [], { 3: { at: moment(3, '03:12'), what: 'It answered 503' } }],
    [
      'linkedin',
      4,
      240,
      [quota('LinkedIn', 22, 500, 'calls today')],
      { 4: { at: moment(4, '10:20'), what: 'The secret was refused with 401' } },
    ],
    ['mastodon', 36, 1_900, [quota('Mastodon', 31, 300, 'requests in 5 minutes')]],
    ['youtube', 71, 140, []],
    ['product_hunt', 36, 310, [quota('Product Hunt', 41, 900, 'points this hour')]],
    ['push', 57, 88, []],
    ['mail', 57, 104, [quota('Mail', 112, 10_000, 'messages this month')]],
    ['files', 71, 61, []],
  ];
  for (const [provider, set, last_check_ms, quota_use, failures = {}] of apps) {
    const stand_in = createHash('sha256').update(`sample key of ${provider}`).digest();
    await trx
      .updateTable('provider_apps')
      .set({
        ciphertext: stand_in,
        wrapped_key: stand_in,
        master_key_id: 'sample',
        set_at: moment(set, '10:26'),
        set_by: owner,
        health: 'answering',
        last_checked_at: new Date(now.getTime() - 4 * minute),
        last_check_ms,
        recent_checks: json(week(failures)),
        quota_use: json(quota_use),
        quota_read_at: quota_use.length === 0 ? null : new Date(now.getTime() - 4 * minute),
      })
      .where('provider', '=', provider)
      .where('host', '=', '')
      // A key that somebody typed stays.
      .where('ciphertext', 'is', null)
      .execute();
  }
}

async function seedTrust(kit: Kit): Promise<void> {
  const { moment } = kit;
  // Tidewater has none.
  await buildAbuseFlag(kit, {
    id: abuseFlags.bounces,
    org_id: codonic.id,
    kind: 'bounces',
    mailbox_id: mailboxes.omar_reach,
    counts: { hard_bounces_1d: 2 },
    level_passed: { hard_bounces_1d: 2 },
    raised_at: moment(4, '10:13'),
    created_at: moment(4, '10:13'),
  });
  await buildAbuseFlag(kit, {
    id: abuseFlags.near_duplicates,
    org_id: codonic.id,
    kind: 'outbound_volume',
    mailbox_id: mailboxes.dana_reach,
    counts: { sent_today: 14 },
    level_passed: { cap_today: 14 },
    state: 'resolved',
    raised_at: moment(16, '11:40'),
    resolved_at: moment(16, '15:05'),
    resolved_by: owner,
    note: 'The provider slowed it for an hour. It stayed inside its cap.',
    created_at: moment(16, '11:40'),
  });

  const session = (
    id: string,
    person: (typeof people)[keyof typeof people],
    started_at: Date,
    reason: string,
    ended: readonly [minutes: number, how: 'by_hand' | 'ran_out'] | null,
    values: object = {},
  ) =>
    buildSupportSession(kit, {
      id,
      identity_id: owner,
      org_id: codonic.id,
      org_name: codonic.name,
      reads_as_role: person.role,
      reads_as_membership_id: person.membershipId,
      reason,
      started_at,
      ends_at: new Date(started_at.getTime() + 30 * minute),
      ...(ended === null
        ? {}
        : {
            ended_at: new Date(started_at.getTime() + ended[0] * minute),
            how_ended: ended[1],
            ...(ended[1] === 'by_hand' ? { ended_by: owner } : {}),
          }),
      created_at: started_at,
      ...values,
    });
  await session(
    supportSessions.open,
    people.lin,
    new Date(Math.max(moment(0, '08:50').getTime(), kit.now.getTime() - 12 * minute)),
    'Checking what a Member sees on Approvals after “who may approve” changed.',
    null,
  );
  await session(
    supportSessions.told,
    people.sam,
    moment(2, '15:12'),
    'Does a Viewer see sources and dates on Numbers at phone width?',
    [6, 'by_hand'],
  );
  await session(
    supportSessions.old,
    people.omar,
    moment(8, '10:03'),
    'The runner card said “offline” after the weekend. What does an Admin see?',
    [30, 'ran_out'],
  );
  await session(
    supportSessions.wrote,
    people.omar,
    moment(18, '13:40'),
    'First test with writes: renaming a campaign and putting the name back.',
    [12, 'by_hand'],
    {
      write_enabled_at: moment(18, '13:42'),
      write_reason: 'The name was cut on the phone, and the customer asked for the old one.',
    },
  );

  await buildCustomerNote(kit, {
    org_id: codonic.id,
    note: 'The platform’s own team. Ceiling Full, because it is the owner’s own organization.',
    added_by: owner,
    created_at: moment(70, '09:00'),
  });
  await buildCustomerNote(kit, {
    org_id: tidewater.id,
    note: 'The second organization. It proves that nobody sees the rows of another.',
    added_by: admin,
    created_at: moment(30, '09:00'),
  });
  const deletion = {
    deletes: 'organization',
    org_id: tidewater.id,
    organization: tidewater.name,
    what: 'Every row and every file of the organization',
    counts: [{ kind: 'products', row_count: 1, size_bytes: null }],
  };
  await buildPlatformApproval(kit, {
    operation: 'customer.delete',
    org_id: tidewater.id,
    org_name: tidewater.name,
    input: deletion,
    asked_by: admin,
    reason: 'It was made to try the walls, and it may go once they are proved.',
    asked_at: moment(1, '14:00'),
    expires_at: kit.ahead(6, '14:00'),
    created_at: moment(1, '14:00'),
  });
  await buildPlatformApproval(kit, {
    operation: 'customer.delete',
    org_name: 'Fernhollow',
    input: { ...deletion, org_id: fixedId('organization', 'fernhollow'), organization: 'Fernhollow' },
    asked_by: admin,
    reason: 'A test organization that nobody signed in to.',
    state: 'rejected',
    asked_at: moment(20, '10:00'),
    expires_at: moment(13, '10:00'),
    decided_by: owner,
    decided_at: moment(19, '09:10'),
    decided_reason: 'Keep it until the exports were tried on it.',
    created_at: moment(20, '10:00'),
  });
  await buildProviderNotice(kit, {
    provider: 'google',
    kind: 'spam_rate',
    noticed_on: kit.day(3),
    provider_ref: 'sample-notice-1',
    org_id: codonic.id,
    mailbox_id: mailboxes.omar_reach,
    created_at: moment(3, '02:05'),
  });
  await buildProviderNotice(kit, {
    provider: 'google',
    kind: 'policy',
    noticed_on: kit.day(24),
    provider_ref: 'sample-notice-2',
    state: 'read',
    read_at: moment(23, '09:00'),
    read_by: owner,
    created_at: moment(24, '02:05'),
  });
  await buildPlanLimit(kit, {
    org_id: codonic.id,
    key: 'runs_at_once',
    value: 4,
    reason: 'Three products worked at once in the week of a launch',
    set_by: owner,
    created_at: moment(9, '10:00'),
  });
  for (const [key, value] of [
    ['products', 5],
    ['people', 10],
    ['mailboxes', 2],
    ['tracked_prompts', 300],
    ['runners', 2],
  ] as const) {
    await buildPlanLimit(kit, {
      org_id: null,
      source: 'plan',
      plan: 'internal',
      key,
      value,
      set_by: owner,
      created_at: moment(80, '09:00'),
    });
  }
  for (const [days, time, operation, effect, about_org_id, reason] of [
    [29, '10:00', 'kill.outbound', 'DANGER', null, 'A drill: nothing goes out for half an hour'],
    [29, '10:29', 'kill.outbound', 'DANGER', null, 'The drill is over'],
    [16, '15:05', 'abuse.flag_resolve', 'WRITE', codonic.id, 'It stayed inside its cap'],
    [9, '10:00', 'abuse.limit_set', 'DANGER', codonic.id, 'The week of a launch'],
    [3, '08:02', 'model.shadow_start', 'DANGER', null, 'A cheaper writer'],
    [0, '08:50', 'support.view_as_start', 'DANGER', codonic.id, 'What a Member sees on Approvals'],
  ] as const) {
    await buildAuditEntry(kit, {
      org_id: null,
      about_org_id,
      app: 'admin',
      at: moment(days, time),
      operation,
      effect,
      caller_kind: 'person',
      identity_id: owner,
      person_name: staff.owner.name,
      channel: 'app',
      outcome: 'ok',
      reason,
      created_at: moment(days, time),
    });
  }
  // A drill of four weeks ago: it was pulled, and put back.
  await buildFeatureSwitch(kit, {
    key: 'kill.outbound',
    is_on: false,
    reason: 'The drill is over',
    set_by: owner,
    set_at: moment(29, '10:29'),
    created_at: moment(29, '10:00'),
  });
  await buildJobAck(kit, {
    job_id: null,
    notification_id: notifications.mailbox_paused,
    note: 'Seen. The customer told us it stays paused.',
    acked_by: owner,
    acked_at: moment(4, '11:00'),
    created_at: moment(4, '11:00'),
  });
}

async function seedReleases(kit: Kit): Promise<void> {
  const { moment } = kit;
  const released = (
    kind: string,
    version: string,
    days: number,
    time: string,
    notes: string,
    values: object = {},
  ) =>
    buildRelease(kit, {
      kind,
      version,
      commit_sha: digest(`${kind} ${version}`).slice(0, 40),
      notes,
      released_by: owner,
      released_at: moment(days, time),
      created_at: moment(days, time),
      ...values,
    });
  await released('server', '0.20.1', 14, '16:20', 'The daily digest and its times');
  await released('server', '0.20.2', 9, '17:02', 'Two store reports with one segment each');
  await released('server', '0.20.1', 8, '09:15', 'Back: a report was read twice', {
    is_rollback: true,
    parity_passed_at: moment(14, '15:58'),
  });
  await released('server', '0.21.0', 1, '18:04', 'Who may approve is told on every request', {
    migrations: ['0190_example'],
    parity_passed_at: moment(1, '17:41'),
  });
  await released('web', '0.21.0', 1, '18:06', 'The page of the weekly review');
  await released('phone', '0.21.0', 1, '18:30', 'Notices open the exact text');
  const signed = (version: string, channel: string, days: number, state = 'offered') =>
    released(
      'runner',
      version,
      days,
      '14:20',
      state === 'withdrawn' ? 'It kept a page open too long' : 'The runner',
      {
        channel,
        state,
        images: { container: `sha256:${digest(version)}` },
        signature: Buffer.from(digest(`signature ${version}`)).toString('base64'),
        signing_key_id: 'rk-2026-a',
        ...(state === 'withdrawn' ? { withdrawn_at: moment(days - 3, '09:00'), withdrawn_by: owner } : {}),
      },
    );
  await signed('0.8.6', 'stable', 64, 'withdrawn');
  await signed('0.9.0', 'stable', 50);
  await signed('0.9.3', 'stable', 28);
  await signed('0.9.4', 'stable', 13);
  await signed('0.9.5', 'early', 3);
}

/** A live playbook for each type that a product of the sample has, where the seed of the base made none. */
async function seedPlaybooks(kit: Kit): Promise<void> {
  const { moment } = kit;
  const known = await kit.trx
    .selectFrom('playbook_versions')
    .select(['id', 'product_type', 'version', 'state'])
    .execute();
  const write = async (product_type: string, version: number, state: string, rules: readonly string[]) => {
    const layer =
      (
        await kit.trx
          .selectFrom('instructions')
          .select('id')
          .where('layer', '=', 'playbook')
          .where('product_type', '=', product_type)
          .executeTakeFirst()
      )?.id ??
      (await buildInstruction(kit, { layer: 'playbook', product_type, created_at: moment(80, '09:00') })).id;
    const written = await kit.trx
      .selectFrom('instruction_versions')
      .select((e) => e.fn.max('version').as('last'))
      .where('instruction_id', '=', layer)
      .executeTakeFirst();
    const isLive = state === 'live';
    const layerVersion = fixedId('instruction_version', `playbook ${product_type} ${version}`);
    await buildInstructionVersion(kit, {
      id: layerVersion,
      org_id: null,
      instruction_id: layer,
      version: (written?.last ?? 0) + 1,
      state: isLive ? 'current' : 'draft',
      items: rules.map((text, n) => ({ id: `rule-${n + 1}`, version: 1, text, source: 'platform' })) as never,
      summary: isLive ? 'The first version' : 'One rule more',
      author_identity_id: owner,
      ...(isLive ? { made_current_at: moment(80, '09:05') } : {}),
      created_at: moment(isLive ? 80 : 2, '09:00'),
    });
    if (isLive) {
      await kit.trx
        .updateTable('instructions')
        .set({ current_version_id: layerVersion })
        .where('id', '=', layer)
        .execute();
    }
    const id = fixedId('playbook_version', `${product_type} ${version}`);
    await buildPlaybookVersion(kit, {
      id,
      product_type,
      version,
      state,
      instruction_version_id: layerVersion,
      previous_id: known.find((row) => row.product_type === product_type && row.state === 'live')?.id ?? null,
      created_by_identity_id: owner,
      ...(isLive ? { promoted_at: moment(80, '09:05'), promoted_by_identity_id: owner } : {}),
      note: isLive ? 'The first playbook' : 'It asks for a listing before a new article',
      created_at: moment(isLive ? 80 : 2, '09:00'),
    });
  };
  const first = ['Write from what the facts say.', 'One change to a page in a window of 28 days.'];
  for (const type of ['business_platform', 'store_app', 'open_source'] as const) {
    if (!known.some((row) => row.product_type === type)) await write(type, 1, 'live', first);
  }
  const last = Math.max(
    1,
    ...known.filter((row) => row.product_type === 'business_platform').map((row) => row.version),
  );
  await write('business_platform', last + 1, 'draft', [
    ...first,
    'Before planning new articles, read which pages the engines cite for best-of questions.',
  ]);
}

const suites = [
  ['drafter.write', 'A draft against its brief', 'It opens with the finding and names no price.'],
  ['reviewer.check', 'A text with a planted fault', 'It finds the fault and names its place.'],
  ['sorter.classify', 'A reply that asks for a demo', 'It is sorted as interested.'],
] as const;

async function seedEvaluations(kit: Kit): Promise<void> {
  const { moment } = kit;
  const suiteOf = new Map<string, { id: string; keys: readonly string[] }>();
  for (const [task, about, rubric] of suites) {
    const known = await kit.trx
      .selectFrom('evaluations')
      .select(['id', 'cases'])
      .where('task', '=', task)
      .executeTakeFirst();
    if (known !== undefined) {
      const cases = known.cases as unknown as readonly { key: string }[];
      suiteOf.set(task, { id: known.id, keys: cases.map(({ key }) => key) });
      continue;
    }
    const keys = ['plain', 'long', 'from-outside'];
    const { id } = await buildEvaluation(kit, {
      id: fixedId('evaluation', task),
      task,
      rubric,
      cases: keys.map((key) => ({
        key,
        input: { job: `${about}, case ${key}.` },
        expected: {},
        graders: [{ kind: 'judge', rubric }],
        tags: key === 'plain' ? ['must_pass'] : [],
        product_type: null,
        came_from: 'by_hand',
      })) as never,
      updated_by_identity_id: owner,
      created_at: moment(60, '09:00'),
    });
    suiteOf.set(task, { id: id as unknown as string, keys });
  }

  const live = await sql<{
    id: string;
    task: string;
    version: number;
    pairs: { provider: string; model: string }[];
  }>`
    select id, task, version, pairs from model_routes where active and org_id is null`.execute(kit.trx);
  const routeOf = (task: string) => {
    const route = live.rows.find((row) => row.task === task);
    if (route === undefined) throw new Error(`The seed of the base has no route for ${task}`);
    return route;
  };
  const run = async (
    key: string,
    task: (typeof suites)[number][0],
    days: number,
    given: { lost: number; values?: object },
  ) => {
    const suite = suiteOf.get(task);
    if (suite === undefined) return;
    const [first, second = first] = routeOf(task).pairs;
    if (first === undefined || second === undefined) return;
    const side = (passed: boolean, ms: number) => ({
      passed,
      answer: null,
      tries: [0, 1, 2].map((n) => ({
        passed: passed || n === 0,
        notes: [passed ? 'It says what the rubric asks for' : 'It opens with a question'],
        costMicros: 7_800,
        ms: ms + n * 400,
      })),
    });
    const case_results = suite.keys.map((name, n) => ({
      key: name,
      mustPass: n === 0,
      candidate: side(n < suite.keys.length - given.lost, 9_600),
      baseline: side(n !== 1, 10_200),
      compared: n % 3 === 0 ? 'win' : n % 3 === 1 ? 'tie' : 'loss',
    }));
    const shareOf = (which: 'candidate' | 'baseline') =>
      (case_results.filter((one) => one[which].passed).length / case_results.length).toFixed(4);
    const count = (what: string) => case_results.filter(({ compared }) => compared === what).length;
    await buildEvalRun(kit, {
      id: fixedId('eval_run', key),
      evaluation_id: suite.id,
      task,
      candidate: { provider: second.provider, model: second.model },
      baseline: { provider: first.provider, model: first.model, route_version: routeOf(task).version },
      case_results: case_results as never,
      score: shareOf('candidate'),
      baseline_score: shareOf('baseline'),
      wins: count('win'),
      losses: count('loss'),
      ties: count('tie'),
      passed: given.lost === 0,
      won: given.lost === 0,
      cost_micros: 410_000,
      duration_ms: 312_000,
      started_by_identity_id: owner,
      finished_at: moment(days, '08:20'),
      created_at: moment(days, '08:14'),
      ...given.values,
    });
  };
  await run('drafter candidate', 'drafter.write', 3, { lost: 0 });
  await run('reviewer', 'reviewer.check', 4, { lost: 1 });
  await run('sorter', 'sorter.classify', 1, { lost: 0 });
  await run('sorter failed', 'sorter.classify', 12, {
    lost: 0,
    values: {
      failed_reason: 'The provider answered 529 for an hour',
      case_results: [],
      score: null,
      baseline_score: null,
      wins: 0,
      losses: 0,
      ties: 0,
      passed: null,
      won: null,
    },
  });

  const drafter = routeOf('drafter.write');
  const candidate = fixedId('model_route', 'drafter candidate');
  await buildModelRoute(kit, {
    id: candidate,
    org_id: null,
    task: 'drafter.write',
    version: drafter.version + 1,
    kind: 'fixed',
    pairs: [...drafter.pairs].reverse() as never,
    deadline_ms: 60_000,
    draft: true,
    active: false,
    eval_run_id: fixedId('eval_run', 'drafter candidate'),
    changed_by: owner,
    note: 'Level on quality in the saved cases, and cheaper',
    previous_id: drafter.id,
    created_at: moment(3, '07:50'),
  });
  const shadow = fixedId('shadow_run', 'drafter');
  await buildShadowRun(kit, {
    id: shadow,
    task: 'drafter.write',
    candidate_route_id: candidate,
    live_route_id: drafter.id,
    live_share: '0.5000',
    cost_ceiling_micros: 5_000_000,
    spent_micros: 1_270_000,
    started_by: owner,
    started_at: moment(3, '08:02'),
    ends_at: kit.ahead(3, '08:02'),
    created_at: moment(3, '08:02'),
  });
  const answered = await kit.trx
    .selectFrom('model_calls')
    .select(['id', 'org_id', 'created_at', 'cost_micros'])
    .where('task', '=', 'drafter.write')
    .where('is_shadow', '=', false)
    .where('created_at', '>', moment(3, '08:02'))
    .orderBy('created_at')
    .orderBy('id')
    .limit(24)
    .execute();
  for (const [n, call] of answered.entries()) {
    await buildShadowCall(kit, {
      shadow_run_id: shadow,
      org_id: call.org_id,
      live_call_id: call.id,
      live_call_at: call.created_at,
      candidate_call_id: fixedId('model_call', `shadow ${n}`),
      candidate_call_at: call.created_at,
      candidate_was_first: n % 2 === 0,
      grade: n % 3 === 0 ? 'same' : n % 3 === 1 ? 'first' : 'second',
      graded_at: call.created_at,
      cost_difference_micros: -3_100,
      ms_difference: n % 4 === 0 ? 1_900 : -600,
      created_at: call.created_at,
    });
  }
}

/** Rules of places that were read again: one change waits for a person, one was taken over. */
async function seedChangedRules(kit: Kit, places: Places): Promise<void> {
  const { moment } = kit;
  await buildVenueVerification(kit, {
    id: fixedId('venue_verification', 'mastodon'),
    venue_id: places.mastodon,
    trigger: 'removal',
    result: 'tightened',
    diff: {
      before: { gets_removed: 'A post that is only an advertisement.' },
      after: { gets_removed: 'A weekly note that tells people what to install.' },
    },
    applied_provisionally: true,
    applied_at: moment(3, '17:00'),
    finished_at: moment(3, '17:00'),
    created_at: moment(3, '16:45'),
  });
  await buildVenueVerification(kit, {
    id: fixedId('venue_verification', 'forum'),
    venue_id: places.hacker_news,
    trigger: 'schedule',
    result: 'no_change',
    finished_at: moment(6, '03:00'),
    created_at: moment(6, '02:58'),
  });
}
