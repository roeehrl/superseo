/**
 * What was written down while the work went on: the events with their numbers, the audit log, the calls of coding
 * agents, and who looked at what is behind a wall. Chapter 24 section 7, chapter 27 section 18, the screens
 * AccessLog, Data and AdminRecords.
 */
import {
  buildAccessEntry,
  buildAuditEntry,
  buildEvent,
  buildMcpCall,
  buildSecurityEvent,
} from '../../builders/mcp_events_platform.ts';
import { codonic, loginIdOf, people, staff, tidewater } from '../index.ts';
import {
  accounts,
  approvals,
  campaigns,
  drafts,
  facts,
  handoffs,
  insights,
  leads,
  lessons,
  links,
  mailboxes,
  mailThreads,
  placements,
  planItems,
  products,
  recordings,
  revisions,
  runs,
  sessions,
  sources,
  standing,
  storeExperiments,
  supportSessions,
  tasks,
} from './ids.ts';
import type { Kit } from './kit.ts';

type Person = (typeof people)[keyof typeof people];
const { dana, omar, lin } = people;

/** Who did it, as the columns of the logs say it. */
const by = (person: Person) => ({
  caller_kind: 'person',
  identity_id: person.identityId,
  membership_id: person.membershipId,
});
const byAgent = (person: Person) => ({
  ...by(person),
  caller_kind: 'person_agent',
  login_id: loginIdOf(person.identityId, 'operate'),
});
const byPlatform = (agent_type: string, run_id: string | null = null) => ({
  caller_kind: 'platform_agent',
  agent_type,
  run_id,
});
const byJob = (job_kind: string) => ({ caller_kind: 'job', job_kind });

type Who = ReturnType<typeof by> | ReturnType<typeof byPlatform> | ReturnType<typeof byJob>;
/** What happened: how many days ago and when, the event, its record, its product, who did it, and the state after. */
type Happened = readonly [
  days: number,
  time: string,
  name: string,
  record: readonly [kind: string, id: string],
  product_id: string | null,
  who: Who,
  states?: readonly [before: string | null, after: string],
  operation?: string,
];

const happened: readonly Happened[] = [
  [
    29,
    '08:45',
    'product.registered',
    ['product', products.hopsesh],
    products.hopsesh,
    by(lin),
    [null, 'registered'],
    'product.register',
  ],
  [
    21,
    '14:00',
    'product.archived',
    ['product', products.tabkeeper],
    products.tabkeeper,
    by(dana),
    ['planned', 'archived'],
    'product.archive',
  ],
  [
    13,
    '09:00',
    'fact.confirm',
    ['fact', facts.hopsesh_local],
    products.hopsesh,
    by(lin),
    ['proposed', 'confirmed'],
    'fact.confirm',
  ],
  [
    12,
    '11:02',
    'placement.recorded',
    ['placement', placements.studio_forum],
    products.mrfix,
    by(dana),
    [null, 'recorded'],
    'placement.record',
  ],
  [
    10,
    '09:20',
    'standing.declined',
    ['standing_approval', standing.declined_reddit],
    products.pad,
    by(dana),
    ['proposed', 'declined'],
    'standing.decline',
  ],
  [
    8,
    '09:00',
    'standing.given',
    ['standing_approval', standing.hopsesh_bluesky],
    products.hopsesh,
    by(dana),
    ['proposed', 'active'],
    'standing.give',
  ],
  [
    8,
    '09:01',
    'standing.given',
    ['standing_approval', standing.pad_reviews],
    products.pad,
    by(dana),
    ['proposed', 'active'],
    'standing.give',
  ],
  [
    8,
    '09:20',
    'revision.rejected',
    ['revision', revisions.rejected],
    products.mrfix,
    by(dana),
    ['proposed', 'rejected'],
    'revision.reject',
  ],
  [
    5,
    '09:00',
    'standing.given',
    ['standing_approval', standing.pad_x],
    products.pad,
    by(omar),
    ['proposed', 'active'],
    'standing.give',
  ],
  [
    5,
    '11:20',
    'plan_item.disputed',
    ['plan_item', planItems.clash_page],
    products.mrfix,
    by(dana),
    ['proposed', 'disputed'],
    'plan.item_dispute',
  ],
  [
    5,
    '11:22',
    'insight.disputed',
    ['insight', insights.disputed],
    products.mrfix,
    by(dana),
    ['new', 'disputed'],
    'insight.dispute',
  ],
  [
    4,
    '10:12',
    'mailbox.paused_itself',
    ['mailbox', mailboxes.omar_reach],
    products.mrfix,
    byJob('mail.health'),
    ['ramping', 'paused_itself'],
  ],
  [
    3,
    '16:40',
    'standing.paused',
    ['standing_approval', standing.hopsesh_mastodon],
    products.hopsesh,
    byJob('placement.check_live'),
    ['active', 'paused'],
  ],
  [
    3,
    '16:40',
    'placement.removed',
    ['placement', placements.mastodon_note],
    products.hopsesh,
    byJob('placement.check_live'),
    ['live', 'removed'],
  ],
  [
    2,
    '10:40',
    'decision.defaulted',
    ['revision', revisions.launch_day],
    products.hopsesh,
    byJob('decision.default'),
    ['proposed', 'accepted'],
  ],
  [
    2,
    '20:15',
    'decision.defaulted',
    ['org_lesson', lessons.weekday_notes],
    products.hopsesh,
    byJob('decision.default'),
    ['proposed', 'applied'],
  ],
  [
    2,
    '20:15',
    'lesson.applied',
    ['org_lesson', lessons.weekday_notes],
    products.hopsesh,
    byJob('decision.default'),
    ['proposed', 'applied'],
  ],
  [
    1,
    '05:40',
    'insight.saved',
    ['insight', insights.search_up],
    products.mrfix,
    byPlatform('analyst', runs.weekly_analyst),
    [null, 'new'],
    'insight.save',
  ],
  [
    1,
    '21:52',
    'standing.released',
    ['approval', approvals.hopsesh_reply_two],
    products.hopsesh,
    byJob('release.second_reader'),
    ['approved', 'used'],
  ],
  [
    1,
    '22:14',
    'approval.requested',
    ['approval', approvals.second_wave],
    products.mrfix,
    byPlatform('outreach', runs.second_wave),
    [null, 'pending'],
    'outreach.sequence_start',
  ],
  [
    0,
    '04:52',
    'approval.requested',
    ['approval', approvals.play_experiment_b],
    products.pad,
    byPlatform('drafter', runs.experiment_b),
    [null, 'pending'],
    'approval.request',
  ],
  [
    0,
    '05:10',
    'approval.requested',
    ['approval', approvals.linkedin_post],
    products.mrfix,
    byPlatform('drafter', runs.linkedin),
    [null, 'pending'],
    'approval.request',
  ],
  [
    0,
    '05:40',
    'insight.saved',
    ['insight', insights.answers_up],
    products.mrfix,
    byPlatform('analyst', runs.answers_moved),
    [null, 'new'],
    'insight.save',
  ],
  [
    0,
    '05:52',
    'revision.proposed',
    ['revision', revisions.move_effort],
    products.mrfix,
    byPlatform('analyst', runs.answers_moved),
    [null, 'proposed'],
    'revision.propose',
  ],
  [
    0,
    '06:10',
    'lesson.proposed',
    ['org_lesson', lessons.proposed],
    products.pad,
    byPlatform('analyst', runs.weekly_analyst),
    [null, 'proposed'],
    'lesson.propose',
  ],
  [
    0,
    '07:26',
    'approval.requested',
    ['approval', approvals.launch_posts],
    products.hopsesh,
    byPlatform('drafter'),
    [null, 'pending'],
    'approval.request',
  ],
  [
    0,
    '07:37',
    'task.needs_person',
    ['task', tasks.price_question],
    products.mrfix,
    byPlatform('supervisor', runs.price_drafts),
    ['running', 'needs_person'],
    'task.update',
  ],
  [
    0,
    '08:12',
    'thread.reply_sorted',
    ['mail_thread', mailThreads.vindfang],
    products.mrfix,
    byPlatform('sorter', runs.sort_replies),
    ['waiting', 'needs_answer'],
  ],
  [
    0,
    '08:12',
    'lead.replied',
    ['lead', leads.vindfang],
    products.mrfix,
    byPlatform('sorter', runs.sort_replies),
    ['in_sequence', 'replied'],
  ],
  [
    0,
    '08:14',
    'revision.accepted',
    ['revision', revisions.accepted],
    products.pad,
    by(lin),
    ['proposed', 'accepted'],
    'revision.accept',
  ],
  [
    0,
    '08:15',
    'revision.applied',
    ['revision', revisions.accepted],
    products.pad,
    by(lin),
    ['accepted', 'applied'],
    'campaign.save',
  ],
  [
    0,
    '08:36',
    'draft.version_saved',
    ['draft', drafts.linkedin_post],
    products.mrfix,
    byAgent(dana),
    undefined,
    'draft.save',
  ],
  [
    0,
    '08:40',
    'handoff.opened',
    ['handoff', handoffs.sms_code],
    products.pad,
    byPlatform('operator', runs.operator_console),
    [null, 'open'],
    'browser.handoff_open',
  ],
  [
    0,
    '08:42',
    'draft.version_saved',
    ['draft', drafts.linkedin_post],
    products.mrfix,
    by(dana),
    undefined,
    'draft.save',
  ],
  [
    0,
    '08:44',
    'fact.propose',
    ['fact', facts.price],
    products.mrfix,
    byPlatform('supervisor', runs.price_question_chat),
    [null, 'proposed'],
    'fact.propose',
  ],
];

const happenedAtTidewater: readonly Happened[] = [
  [
    26,
    '07:10',
    'campaign.confirmed',
    ['campaign', campaigns.harbours],
    products.driftlog,
    by(people.ravi),
    ['proposed', 'active'],
    'campaign.confirm',
  ],
  [
    17,
    '07:20',
    'placement.recorded',
    ['placement', placements.drift_guide],
    products.driftlog,
    byJob('send.pull_request'),
    [null, 'recorded'],
  ],
  [
    2,
    '07:42',
    'lead.replied',
    ['lead', leads.drift_marina],
    products.driftlog,
    byPlatform('sorter'),
    ['in_sequence', 'replied'],
  ],
  [
    1,
    '04:20',
    'mailbox.access_lost',
    ['mailbox', mailboxes.ravi_harbour],
    null,
    byJob('mail.sync'),
    ['ramping', 'reconnect_needed'],
  ],
];

const nameOf = new Map<string, string>([
  ...Object.values(people).map((one) => [one.membershipId, one.name] as const),
]);
const namesOf = (who: object): string =>
  'membership_id' in who && typeof who.membership_id === 'string'
    ? (nameOf.get(who.membership_id) ?? '')
    : '';

export async function seedLogs(kit: Kit): Promise<void> {
  await writeDown(kit, codonic.id, happened);
  await writeDown(kit, tidewater.id, happenedAtTidewater);
  await seedAudit(kit);
  await seedCalls(kit);
  await seedAccess(kit);
}

async function writeDown(kit: Kit, org_id: string, all: readonly Happened[]): Promise<void> {
  const { moment, later } = kit;
  for (const [days, time, name, [record_kind, record_id], product_id, who, states, operation] of all) {
    const at = moment(days, time);
    // Kept as sent, so that no worker of a test tells of them again.
    await buildEvent(later, {
      org_id,
      at,
      name,
      record_kind,
      record_id,
      product_id,
      state_before: states?.[0] ?? null,
      state_after: states?.[1] ?? null,
      operation: operation ?? null,
      ...who,
      published_at: at,
      created_at: at,
    });
    if (operation === undefined) continue;
    await buildAuditEntry(later, {
      org_id,
      at,
      operation,
      effect: ['approval.request', 'standing.give'].includes(operation) ? 'DANGER' : 'WRITE',
      record_kind,
      record_id,
      record_name: record_kind.replaceAll('_', ' '),
      product_id,
      ...who,
      person_name: namesOf(who),
      channel: who.caller_kind === 'person' ? 'app' : who.caller_kind === 'person_agent' ? 'connector' : null,
      client_name: who.caller_kind === 'person_agent' ? 'A coding agent' : '',
      outcome: operation === 'approval.request' ? 'pending_approval' : 'ok',
      created_at: at,
    });
  }
}

async function seedAudit(kit: Kit): Promise<void> {
  const { moment, later } = kit;
  const org_id = codonic.id;
  const entry = (days: number, time: string, person: Person, operation: string, values: object) => {
    const at = moment(days, time);
    return buildAuditEntry(later, {
      org_id,
      at,
      operation,
      ...by(person),
      person_name: person.name,
      created_at: at,
      ...values,
    });
  };
  await entry(40, '10:05', dana, 'instruction.activate', {
    record_kind: 'instruction',
    record_name: 'The organization’s rules',
  });
  await entry(6, '09:12', omar, 'settings.default_wait_set', {
    effect: 'DANGER',
    reason: 'A day is enough for us',
    details: { hours: 24 },
  });
  await entry(3, '10:00', omar, 'member.invite', { record_kind: 'invitation', record_name: 'an invitation' });
  await entry(1, '10:03', dana, 'connection.reconnect', { record_kind: 'connection', record_name: 'Gmail' });
  await entry(1, '16:20', dana, 'link.mint', {
    record_kind: 'link',
    record_id: links.bluesky,
    record_name: 'A link',
    product_id: products.hopsesh,
  });
  await entry(0, '08:14', lin, 'approval.give', {
    effect: 'DANGER',
    record_kind: 'approval',
    record_id: approvals.vindfang_answer,
    record_name: 'Reply to a studio in Bergen',
    product_id: products.mrfix,
    channel: 'phone',
  });
  await entry(0, '08:20', dana, 'settings.autonomy_set', {
    ...byAgent(dana),
    client_name: 'A coding agent',
    channel: 'connector',
    effect: 'DANGER',
    outcome: 'refused',
    refusal_reason: 'level',
    needed: 'administer',
  });
  // What the drafter saved, so that the catalog of operations says of draft.save that all three kinds call it.
  for (const [days, time, run_id, record_id, product_id] of [
    [2, '09:12', runs.experiment_b, drafts.play_experiment_b, products.pad],
    [1, '04:40', runs.linkedin, drafts.linkedin_post, products.mrfix],
    [0, '04:51', runs.experiment_b, drafts.play_experiment_b, products.pad],
    [0, '05:08', runs.linkedin, drafts.linkedin_post, products.mrfix],
  ] as const) {
    await entry(days, time, dana, 'draft.save', {
      ...byPlatform('drafter', run_id),
      identity_id: null,
      membership_id: null,
      person_name: '',
      channel: null,
      record_kind: 'draft',
      record_id,
      record_name: 'draft',
      product_id,
    });
  }
  await entry(0, '08:25', dana, 'task.create', {
    ...byPlatform('supervisor', runs.pad_sweep),
    identity_id: null,
    membership_id: null,
    person_name: '',
    channel: null,
    outcome: 'refused',
    refusal_reason: 'scope',
    product_id: products.pad,
  });
  await entry(0, '08:30', omar, 'store.experiment_record', {
    record_kind: 'store_experiment',
    record_id: storeExperiments.icon,
    record_name: 'The icon',
    product_id: products.pad,
    outcome: 'needs_confirm',
    effect: 'DANGER',
  });
}

/** The calls of coding agents: more on working days, and a few that were refused. */
async function seedCalls(kit: Kit): Promise<void> {
  const { moment, later } = kit;
  const tools = [
    ['superseo_read', 'queue.get', 'READ', 38],
    ['superseo_read', 'draft.get', 'READ', 22],
    ['superseo_read', 'metric.query', 'READ', 64],
    ['superseo_write', 'draft.save', 'WRITE', 88],
    ['superseo_read', 'fact.list', 'READ', 18],
    ['superseo_write', 'gui.intent_send', 'WRITE', 12],
  ] as const;
  const call = (person: Person, org_id: string, at: Date, n: number, values: object = {}) => {
    const [tool, operation, effect, ms] = tools[n % tools.length] ?? tools[0];
    const level = person === people.ravi ? 'administer' : 'operate';
    return buildMcpCall(later, {
      org_id,
      at,
      identity_id: person.identityId,
      login_id: loginIdOf(person.identityId, level),
      client_name: 'A coding agent',
      level,
      tool,
      operation,
      effect,
      duration_ms: ms + (n % 9),
      created_at: at,
      ...values,
    });
  };
  for (let days = 27; days >= 0; days -= 1) {
    const weekday = moment(days, '00:00').getUTCDay();
    const many = weekday === 0 || weekday === 6 ? 2 : 9 + (days % 4);
    for (let n = 0; n < many; n += 1) {
      const minute = String((n * 17) % 60).padStart(2, '0');
      const hour = days === 0 ? n % 8 : 8 + (n % 9);
      await call(dana, codonic.id, moment(days, `${String(hour).padStart(2, '0')}:${minute}`), n + days);
    }
    if (days % 3 === 0) await call(people.ravi, tidewater.id, moment(days, '05:10'), days);
  }
  await call(dana, codonic.id, moment(0, '08:20'), 3, {
    operation: 'settings.autonomy_set',
    effect: 'DANGER',
    outcome: 'refused',
    refusal_reason: 'level',
    needed: 'administer',
    duration_ms: 12,
  });
  await call(dana, codonic.id, moment(1, '15:30'), 3, {
    operation: 'draft.discard',
    effect: 'DANGER',
    outcome: 'needs_confirm',
  });
  // The login that administers, approved this morning.
  for (const [ago, operation, effect, outcome] of [
    [70, 'settings.get', 'READ', 'ok'],
    [66, 'connection.list', 'READ', 'ok'],
    [61, 'budget.get', 'READ', 'ok'],
    [58, 'budget.set', 'DANGER', 'needs_confirm'],
    [57, 'budget.set', 'DANGER', 'ok'],
    [41, 'member.invite', 'WRITE', 'refused'],
  ] as const) {
    await call(dana, codonic.id, new Date(kit.now.getTime() - ago * 60_000), ago, {
      login_id: loginIdOf(dana.identityId, 'administer'),
      level: 'administer',
      tool: effect === 'READ' ? 'superseo_read' : 'superseo_act',
      operation,
      effect,
      outcome,
      ...(outcome === 'refused' ? { refusal_reason: 'never' } : {}),
    });
  }
  for (const days of [6, 2, 0]) {
    const at = moment(days, '07:40');
    await buildMcpCall(later, {
      org_id: null,
      server: 'admin',
      at,
      identity_id: staff.owner.identityId,
      login_id: loginIdOf(staff.owner.identityId, 'read_only'),
      client_name: 'The platform owner’s coding agent',
      level: 'read_only',
      tool: 'admin_read',
      operation: 'review.list',
      created_at: at,
    });
  }
}

/** Who looked at mail, code, recordings and sign-in codes, and each step of a support session. */
async function seedAccess(kit: Kit): Promise<void> {
  const { moment, later } = kit;
  const org_id = codonic.id;
  const saw = (days: number, time: string, kind: string, who: object, values: object) => {
    const at = moment(days, time);
    return buildAccessEntry(later, {
      org_id,
      at,
      kind,
      ...who,
      person_name: namesOf(who),
      created_at: at,
      ...values,
    } as Parameters<typeof buildAccessEntry>[1]);
  };
  await saw(9, '03:12', 'repository_file', byPlatform('learner', runs.learner_mrfix), {
    subject: 'README.md',
    record_kind: 'product_source',
    record_id: sources.mrfix_repository,
    operation: 'product.learn',
  });
  await saw(4, '09:20', 'recording', by(omar), {
    subject: 'The reading of a store console',
    record_kind: 'recording',
    record_id: recordings.console_read,
    operation: 'browser.recording_get',
  });
  await saw(1, '09:41', 'mail_thread', byAgent(dana), {
    subject: 'A thread with a studio',
    record_kind: 'mail_thread',
    record_id: mailThreads.nordlys,
    operation: 'thread.get',
    client_name: 'A coding agent',
  });
  await saw(0, '08:13', 'mail_thread', by(lin), {
    subject: 'A thread with a studio',
    record_kind: 'mail_thread',
    record_id: mailThreads.vindfang,
    operation: 'thread.get',
  });
  await saw(0, '05:23', 'sign_in_code', byPlatform('operator', runs.console_read), {
    subject: 'Google Play',
    account_id: accounts.google_play_codonic,
    site: 'play.google.com',
    record_kind: 'browser_session',
    record_id: sessions.console_read,
  });
  const support = {
    caller_kind: 'support',
    identity_id: staff.owner.identityId,
    person_name: staff.owner.name,
  };
  const steps = [
    [2, '15:12', supportSessions.told, 'started', null],
    [2, '15:14', supportSessions.told, 'screen_opened', 'Numbers'],
    [2, '15:18', supportSessions.told, 'ended', null],
    [18, '13:40', supportSessions.wrote, 'started', null],
    [18, '13:42', supportSessions.wrote, 'writing_enabled', null],
    [18, '13:44', supportSessions.wrote, 'screen_opened', 'Campaign'],
    [18, '13:52', supportSessions.wrote, 'ended', null],
    [0, '08:50', supportSessions.open, 'started', null],
    [0, '08:51', supportSessions.open, 'screen_opened', 'Main'],
    [0, '08:53', supportSessions.open, 'screen_opened', 'Approvals'],
    [0, '08:55', supportSessions.open, 'screen_opened', 'Settings'],
  ] as const;
  for (const [days, time, support_session_id, support_step, screen] of steps) {
    await saw(days, time, 'support_session', support, {
      support_session_id,
      support_step,
      record_kind: 'support_session',
      record_id: support_session_id,
      subject: screen ?? '',
      person_name: staff.owner.name,
      ...(support_step === 'started' ? { reason: 'What a Member sees on Approvals' } : {}),
      ...(support_step === 'ended' ? { duration_seconds: 401 } : {}),
    });
  }
}

export async function seedSecurity(kit: Kit): Promise<void> {
  const events = [
    [33, 'failed_sign_ins', codonic.id, { identity_id: people.sam.identityId }],
    [
      12,
      'refresh_token_reuse',
      codonic.id,
      { identity_id: dana.identityId, login_id: loginIdOf(dana.identityId, 'read_only') },
    ],
    [
      6,
      'possible_injection',
      codonic.id,
      { record_kind: 'run', record_id: runs.forum_refused, run_id: runs.forum_refused },
    ],
    [5, 'runner_new_address', codonic.id, {}],
    [2, 'failed_sign_ins', tidewater.id, { identity_id: people.ravi.identityId }],
    [1, 'policy_refusal', null, {}],
  ] as const;
  for (const [days, kind, org_id, values] of events) {
    const at = kit.moment(days, '11:07');
    await buildSecurityEvent(kit, { org_id, kind, at, created_at: at, ...values });
  }
}
