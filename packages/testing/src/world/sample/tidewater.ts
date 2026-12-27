/**
 * The other organization. One person makes one product, Driftlog, with which the crews of harbours write down what
 * they see at a buoy. It has a little of each thing and shares no name with Codonic, so a row that crosses the wall
 * is seen at once. The platform has raised no flag on it.
 */
import { buildConnection, buildConnectionSecret } from '../../builders/connections_browser.ts';
import { buildApproval, buildLink, buildPlacement } from '../../builders/draft.ts';
import {
  buildAgent,
  buildBudget,
  buildInstruction,
  buildInstructionVersion,
  buildOrgLesson,
} from '../../builders/knowledge_agents.ts';
import { buildFile } from '../../builders/mcp_events_platform.ts';
import { buildInsight, buildLinkClick, buildRevision } from '../../builders/measurement.ts';
import {
  buildLead,
  buildLeadEvent,
  buildLeadPerson,
  buildMailbox,
  buildMailMessage,
  buildMailThread,
} from '../../builders/outreach.ts';
import { buildCampaign, buildPlan, buildPlanItem, buildTask } from '../../builders/plans.ts';
import {
  buildAudience,
  buildFact,
  buildNeverSay,
  buildProduct,
  buildProductProfile,
  buildProductSource,
} from '../../builders/product.ts';
import { buildWrittenDraft } from '../../builders/sample_drafts.ts';
import {
  buildNotification,
  buildNotificationDelivery,
  buildNotificationSchedule,
} from '../../builders/tenancy.ts';
import { fixedId } from '../../ids.ts';
import { people, tidewater } from '../index.ts';
import { seedDriftAnswers } from './answers.ts';
import { writeThread } from './desk.ts';
import {
  agents,
  approvals,
  audiences,
  campaigns,
  connections,
  drafts,
  facts,
  insights,
  instructions,
  leads,
  lessons,
  links,
  mailboxes,
  mailThreads,
  notifications,
  placements,
  planItems,
  products,
  revisions,
  sources,
  tasks,
  threads,
} from './ids.ts';
import { type Kit, list } from './kit.ts';
import { change, referenceOf, slotsFor } from './learning.ts';
import { seedSource } from './numbers.ts';
import { seedDriftRuns } from './runs.ts';
import { driftMails, keyOf } from './stored.ts';
import type { Places } from './venues.ts';

const org_id = tidewater.id;
const product_id = products.driftlog;
const ravi = people.ravi.membershipId;
const own = { org_id, product_id } as const;
const site = 'https://driftlog.tidewater.example';

export async function seedTidewater(kit: Kit, places: Places): Promise<void> {
  await seedDriftlog(kit);
  await seedDriftPlan(kit, places);
  await seedDriftRuns(kit);
  await seedDriftWork(kit, places);
  await seedDriftMail(kit);
  await seedDriftNumbers(kit);
  await seedDriftAnswers(kit);
  await kit.flush();
  await seedDriftLearning(kit);
  await seedDriftDesk(kit);
}

async function seedDriftlog(kit: Kit): Promise<void> {
  const { moment } = kit;
  await buildProduct(kit, {
    id: product_id,
    org_id,
    key: 'driftlog',
    name: 'Driftlog',
    type: 'business_platform',
    languages: ['en'],
    state: 'planned',
    weekly_minutes: 30,
    sample_day: 'wednesday',
    created_by: ravi,
    created_at: moment(28, '06:00'),
    state_changed_at: moment(26, '07:10'),
  });
  await buildProductSource(kit, {
    ...own,
    id: sources.driftlog_site,
    url: site,
    created_at: moment(28, '06:01'),
  });
  await buildProductSource(kit, {
    ...own,
    id: sources.driftlog_repository,
    kind: 'repository',
    repository: 'tidewater/driftlog',
    created_at: moment(28, '06:02'),
  });
  await buildProductProfile(kit, {
    ...own,
    version: 1,
    state: 'confirmed',
    one_line: 'A log of harbour buoys that works without a signal',
    description:
      'A crew writes down what it sees at a buoy, and the log goes to the office when there is a signal.',
    proposed_type: 'business_platform',
    surfaces: ['search', 'answers', 'outreach'],
    confidence: '0.900',
    confirmed_at: moment(27, '08:00'),
    confirmed_by: ravi,
    created_at: moment(28, '06:40'),
  });
  for (const [id, statement, place] of [
    [facts.driftlog_buoys, 'Driftlog keeps the log of every buoy of a harbour.', '/'],
    [facts.driftlog_offline, 'It works on the water without a signal.', '/offline'],
  ] as const) {
    await buildFact(kit, {
      ...own,
      id,
      statement,
      source_id: sources.driftlog_site,
      source_url: `${site}${place}`,
      source_place: place,
      state: 'confirmed',
      confirmed_at: moment(27, '08:02'),
      confirmed_by: ravi,
      created_at: moment(28, '06:41'),
    });
  }
  await buildNeverSay(kit, {
    ...own,
    value: 'replaces the harbour master',
    state: 'confirmed',
    confirmed_at: moment(27, '08:05'),
    confirmed_by: ravi,
    created_at: moment(28, '06:42'),
  });
  await buildAudience(kit, {
    ...own,
    id: audiences.harbour_crews,
    name: 'Crews of small harbours',
    state: 'confirmed',
    confirmed_at: moment(27, '08:06'),
    confirmed_by: ravi,
    created_at: moment(28, '06:43'),
  });
  await buildAgent(kit, {
    id: agents.tidewater,
    org_id,
    kind: 'orchestrator',
    next_turn_at: kit.ahead(1, '03:00'),
    created_at: moment(28, '06:00'),
  });
  await buildAgent(kit, {
    ...own,
    id: agents.driftlog,
    kind: 'supervisor',
    next_turn_at: kit.ahead(1, '03:30'),
    created_at: moment(28, '06:00'),
  });
  await buildBudget(kit, {
    org_id,
    subject: 'organization',
    period: 'day',
    amount_micros: 1_500_000,
    set_by: ravi,
    created_at: moment(28, '06:05'),
  });
  await buildInstruction(kit, {
    id: instructions.drift,
    ...own,
    layer: 'product',
    created_at: moment(27, '08:10'),
  });
  const version = fixedId('instruction_version', `${instructions.drift} 1`);
  await buildInstructionVersion(kit, {
    id: version,
    org_id,
    instruction_id: instructions.drift,
    version: 1,
    state: 'current',
    items: [
      { id: 'drift-1', version: 1, text: 'Say “crew”, never “users”.', source: { kind: 'person' } },
    ] as never,
    summary: 'The first rule',
    created_by: ravi,
    made_current_at: moment(27, '08:11'),
    made_current_by: ravi,
    created_at: moment(27, '08:10'),
  });
  await kit.trx
    .updateTable('instructions')
    .set({ current_version_id: version })
    .where('id', '=', instructions.drift)
    .execute();

  const connect = async (id: string, values: Partial<Parameters<typeof buildConnection>[1]>) => {
    await buildConnection(kit, {
      id,
      org_id,
      owner_id: ravi,
      state: 'healthy',
      state_at: moment(27, '09:00'),
      connected_at: moment(27, '09:00'),
      connected_by: ravi,
      last_checked_at: moment(0, '04:00'),
      last_ok_at: moment(0, '04:00'),
      next_check_at: kit.ahead(1, '04:00'),
      created_at: moment(27, '08:58'),
      ...values,
    } as Parameters<typeof buildConnection>[1]);
    if (values.credential_kind === 'app_installation') return;
    await buildConnectionSecret(kit, {
      org_id,
      connection_id: id,
      slot: 'read',
      set_at: moment(27, '09:00'),
      set_by: ravi,
    });
  };
  await connect(connections.tidewater_github, {
    provider: 'github',
    kind: 'source',
    label: 'GitHub App',
    credential_kind: 'app_installation',
    external_id: '70550144',
    external_name: 'tidewater',
    selected_resources: ['tidewater/driftlog'],
  });
  await connect(connections.tidewater_search, {
    provider: 'google_search_console',
    kind: 'numbers',
    label: 'Google Search Console',
    external_id: people.ravi.email,
    external_name: people.ravi.email,
    selected_resources: [`${site}/`],
  });
  await connect(connections.tidewater_gmail, {
    provider: 'gmail',
    kind: 'mail',
    label: 'ravi@harbour.tidewater.example',
    external_id: 'ravi@harbour.tidewater.example',
    external_name: 'ravi@harbour.tidewater.example',
    state: 'lost',
    state_reason: 'The access was taken back at Google',
    state_at: moment(1, '04:20'),
    first_refused_at: moment(1, '03:20'),
    last_ok_at: moment(2, '04:00'),
    last_error: 'The access was taken back at Google',
    next_check_at: null,
  });
}

async function seedDriftPlan(kit: Kit, places: Places): Promise<void> {
  const { moment, day } = kit;
  await buildCampaign(kit, {
    ...own,
    id: campaigns.harbours,
    audience_id: audiences.harbour_crews,
    name: 'Harbours that log on paper',
    short_name: 'harbours',
    brief: 'Show a crew how a round of the buoys is logged with wet hands.',
    language: 'en',
    goal: '3 harbours that try it for a month',
    venues: list([
      { venue_id: places.own_site, account_id: null },
      { venue_id: places.buyers, account_id: null },
    ]),
    state: 'active',
    confirmed_at: moment(26, '07:10'),
    confirmed_by: ravi,
    created_at: moment(27, '09:20'),
  });
  const plan = await buildPlan(kit, {
    ...own,
    version: 1,
    change_summary: 'The first plan',
    version_at: moment(26, '06:40'),
    created_at: moment(26, '06:40'),
  });
  const item = (id: string, values: Partial<Parameters<typeof buildPlanItem>[1]>) =>
    buildPlanItem(kit, {
      ...own,
      id,
      plan_id: plan.id,
      campaign_id: campaigns.harbours,
      audience_id: audiences.harbour_crews,
      created_at: moment(26, '06:40'),
      ...values,
    });
  await item(planItems.drift_guide, {
    surface: 'search',
    title: 'A guide to a round of the buoys',
    venue_id: places.own_site,
    reasoning: 'Crews search for a template of the round, and find a spreadsheet of 2009.',
    route: 'pull_request',
    text_tier: 'draft_ok',
    runs_how: 'yes_each',
    state: 'done',
    accepted_at: moment(26, '07:12'),
    accepted_by: ravi,
    done_at: moment(17, '07:30'),
  });
  await item(planItems.drift_list, {
    surface: 'outreach',
    title: 'Ten harbours with a public list of their buoys',
    venue_id: places.buyers,
    reasoning: 'A harbour that publishes its buoys has somebody who keeps the list.',
    effort_minutes: 20,
    answer_by: kit.ahead(2, '06:00'),
    default_action: 'wait',
  });
  await buildTask(kit, {
    ...own,
    id: tasks.drift_guide,
    campaign_id: campaigns.harbours,
    plan_item_id: planItems.drift_guide,
    kind: 'search.guide_new',
    title: 'Publish the guide to a round of the buoys',
    reason: 'Crews search for a template of the round',
    route: 'pull_request',
    state: 'done',
    due_date: day(17),
    completed_at: moment(17, '07:30'),
    completed_by: ravi,
    created_at: moment(26, '07:13'),
  });
  await buildTask(kit, {
    ...own,
    id: tasks.drift_thread,
    campaign_id: campaigns.harbours,
    kind: 'outreach.reconnect',
    title: 'Reconnect ravi@harbour.tidewater.example',
    reason: 'Google took the access back, and replies are not read',
    minutes: 2,
    owner_id: ravi,
    state: 'needs_person',
    queue_group: 'unblock',
    needs_person_at: moment(1, '04:20'),
    due_date: day(0),
    created_at: moment(1, '04:20'),
  });
}

async function seedDriftWork(kit: Kit, places: Places): Promise<void> {
  const { moment } = kit;
  await buildLink(kit, {
    ...own,
    id: links.drift,
    campaign_id: campaigns.harbours,
    destination: `${site}/guides/round`,
    tag: 'round-guide',
    created_at: moment(17, '07:00'),
  });
  for (const [ago, clicks] of [
    [16, 4],
    [15, 3],
    [9, 2],
    [2, 5],
  ] as const) {
    await buildLinkClick(kit.later, { ...own, link_id: links.drift, day: kit.day(ago), clicks });
  }
  const text = 'A round of the buoys, step by step, with a sheet that you can print.';
  const guide = fixedId('draft_version', 'drift_guide 1');
  await buildWrittenDraft(kit, {
    ...own,
    id: drafts.drift_guide,
    venue_id: places.own_site,
    campaign_id: campaigns.harbours,
    task_id: tasks.drift_guide,
    link_id: links.drift,
    text_kind: 'article',
    route: 'pull_request',
    language: 'en',
    title: 'A round of the buoys',
    state: 'sent',
    sent_at: moment(17, '07:20'),
    created_at: moment(18, '06:30'),
    versions: [
      {
        id: guide,
        body: text,
        facts_used: list([{ claim: 'without a signal', fact_id: facts.driftlog_offline }]),
        created_at: moment(18, '06:30'),
      },
    ],
  });
  await buildWrittenDraft(kit, {
    ...own,
    id: drafts.drift_post,
    venue_id: places.linkedin,
    campaign_id: campaigns.harbours,
    text_kind: 'post',
    route: 'by_hand',
    language: 'en',
    title: 'What a crew writes down at a buoy',
    created_at: moment(0, '04:30'),
    versions: [
      {
        id: fixedId('draft_version', 'drift_post 1'),
        body: 'Light, position, chain, birds. That is what a crew writes down at a buoy, with wet gloves on.',
        created_at: moment(0, '04:30'),
      },
    ],
  });
  const place = { id: places.own_site, network: 'own_site', community: null };
  await buildApproval(kit, {
    ...own,
    id: approvals.drift_post,
    campaign_id: campaigns.harbours,
    task_id: tasks.drift_guide,
    draft_version_id: guide,
    venue_id: places.own_site,
    route: 'pull_request',
    text_kind: 'article',
    state: 'used',
    created_at: moment(18, '06:40'),
    expires_at: moment(11, '06:40'),
    decided_at: moment(17, '07:05'),
    decided_by: ravi,
    decided_session_id: fixedId('session', 'ravi'),
    decided_channel: 'app',
    use_by: moment(14, '07:05'),
    used_at: moment(17, '07:20'),
    sends_done: 1,
    payload: {
      action: 'post',
      draft_version_id: guide,
      venue: place,
      account: null,
      route: 'pull_request',
      answers_url: null,
      record: null,
      language: 'en',
      title: 'A round of the buoys',
      text,
      fields: {},
      change_set: null,
      link: { id: links.drift, url: `${site}/guides/round?ref=round-guide` },
      images: [],
      send_at: null,
    },
  });
  await buildPlacement(kit, {
    ...own,
    id: placements.drift_guide,
    campaign_id: campaigns.harbours,
    task_id: tasks.drift_guide,
    venue_id: places.own_site,
    draft_version_id: guide,
    approval_id: approvals.drift_post,
    route: 'pull_request',
    url: `${site}/guides/round`,
    pr_number: 12,
    pr_state: 'merged',
    state: 'live',
    posted_at: moment(17, '07:20'),
    live_verified_at: moment(17, '07:30'),
    verified_by: 'listener',
    last_checked_at: moment(0, '04:10'),
    next_check_at: kit.ahead(1, '04:10'),
    created_at: moment(17, '07:20'),
  });
  await kit.trx
    .updateTable('links')
    .set({ placement_id: placements.drift_guide })
    .where('id', '=', links.drift)
    .execute();
}

async function seedDriftMail(kit: Kit): Promise<void> {
  const { moment } = kit;
  for (const [name, text] of Object.entries(driftMails)) {
    await buildFile(kit, {
      id: fixedId('file', `drift mail ${name}`),
      org_id,
      kind: 'capture',
      state: 'ready',
      name: 'A mail',
      r2_key: keyOf('mail', `${name}.txt`, org_id),
      content_type: 'text/plain; charset=utf-8',
      size_bytes: Buffer.byteLength(text),
      ready_at: moment(2, '08:00'),
      created_at: moment(2, '08:00'),
    });
  }
  await buildMailbox(kit, {
    id: mailboxes.ravi_harbour,
    org_id,
    owner_member_id: ravi,
    connection_id: connections.tidewater_gmail,
    address: 'ravi@harbour.tidewater.example',
    sender_name: people.ravi.name,
    state: 'reconnect_needed',
    state_before: 'ramping',
    state_reason: 'The access was taken back at Google',
    state_changed_at: moment(1, '04:20'),
    ramp_started_at: moment(20, '05:00'),
    ramp_step: 2,
    cap_today: 5,
    cap_ceiling: 10,
    created_at: moment(27, '09:00'),
  });
  await buildLead(kit, {
    ...own,
    id: leads.drift_marina,
    campaign_id: campaigns.harbours,
    name: 'Skerry Marina',
    domain: 'skerry-marina.example',
    source_url: 'https://skerry-marina.example/buoys',
    stage: 'replied',
    created_at: moment(12, '05:00'),
  });
  const person = await buildLeadPerson(kit, {
    org_id,
    lead_id: leads.drift_marina,
    name: 'Isla Fraser',
    email: 'isla@skerry-marina.example',
    email_source_url: 'https://skerry-marina.example/crew',
    email_read_at: moment(12, '05:00'),
    created_at: moment(12, '05:00'),
  });
  await buildLeadEvent(kit, {
    org_id,
    lead_id: leads.drift_marina,
    actor_kind: 'agent',
    happened_at: moment(12, '05:00'),
    created_at: moment(12, '05:00'),
  });
  await buildLeadEvent(kit, {
    org_id,
    lead_id: leads.drift_marina,
    kind: 'reply_received',
    reply_kind: 'interested',
    actor_kind: 'recipient',
    happened_at: moment(2, '07:41'),
    created_at: moment(2, '07:41'),
  });
  await buildMailThread(kit, {
    id: mailThreads.drift,
    org_id,
    mailbox_id: mailboxes.ravi_harbour,
    lead_id: leads.drift_marina,
    lead_person_id: person.id,
    subject: 'The log of your buoys',
    state: 'needs_answer',
    last_message_at: moment(2, '07:41'),
    created_at: moment(3, '06:10'),
  });
  await buildMailMessage(kit, {
    org_id,
    thread_id: mailThreads.drift,
    direction: 'outbound',
    from_address: 'ravi@harbour.tidewater.example',
    body_file_id: fixedId('file', 'drift mail first'),
    happened_at: moment(3, '06:10'),
    created_at: moment(3, '06:10'),
  });
  await buildMailMessage(kit, {
    org_id,
    thread_id: mailThreads.drift,
    from_address: 'isla@skerry-marina.example',
    body_file_id: fixedId('file', 'drift mail reply'),
    happened_at: moment(2, '07:41'),
    created_at: moment(2, '07:41'),
  });
}

const seedDriftNumbers = (kit: Kit): Promise<void> =>
  seedSource(kit, {
    key: 'driftlog search',
    org_id,
    product_id,
    source: 'google_search_console',
    connection_id: connections.tidewater_search,
    target: `${site}/`,
    at: '04:40',
    zone: 'America/Los_Angeles',
    lag: 2,
    numbers: {
      'search.clicks': { now: 64, before: 31 },
      'search.impressions': { now: 2_140, before: 1_480 },
    },
  });

async function seedDriftLearning(kit: Kit): Promise<void> {
  const { moment } = kit;
  await buildInsight(kit, {
    ...own,
    id: insights.drift,
    campaign_id: campaigns.harbours,
    surface: 'search',
    kind: 'change',
    sentence: 'The guide brought {clicks} clicks, and {before} in the 28 days before.',
    slots: await slotsFor(kit, {
      clicks: ['search.clicks', product_id, 'now'],
      before: ['search.clicks', product_id, 'before'],
    }),
    evidence: [referenceOf(kit, 'search.clicks', product_id)],
    confidence: 'likely',
    confidence_reason: 'One page, two windows.',
    created_at: moment(1, '05:20'),
  });
  await buildRevision(kit, {
    ...own,
    id: revisions.drift,
    campaign_id: campaigns.harbours,
    subject: 'A second guide, for the winter',
    insight_ids: [insights.drift],
    diff: {
      added: [],
      removed: [],
      changed: [{ what: 'Guides', from: '1 a quarter', to: '2 a quarter' }],
    } as never,
    reasoning: 'The first guide is read, and crews ask what changes when the buoys are taken in.',
    created_at: moment(1, '05:30'),
  });
  await kit.trx
    .updateTable('insights')
    .set({ revision_id: revisions.drift })
    .where('id', '=', insights.drift)
    .execute();
  await buildOrgLesson(kit, {
    ...own,
    id: lessons.drift,
    statement: 'A harbour that publishes its buoys answers a first email.',
    evidence: [{ kind: 'lead', id: leads.drift_marina }] as never,
    rests_on_outside_text: true,
    outside_source: 'The mail of a harbour',
    prediction: 'Two of the next ten harbours answer.',
    change: change({ product_id, text: 'Write first to harbours with a public list of buoys.' }),
    answer_by: kit.ahead(5, '05:00'),
    default_action: 'wait',
    expires_at: kit.ahead(27, '05:00'),
    created_at: moment(1, '05:40'),
  });
}

async function seedDriftDesk(kit: Kit): Promise<void> {
  const { moment } = kit;
  await writeThread(
    kit,
    {
      id: threads.drift,
      org_id,
      product_id,
      owner_identity_id: people.ravi.identityId,
      agent_id: agents.driftlog,
      agent_type: 'supervisor',
      title: 'Which harbours first?',
    },
    moment(4, '06:00'),
    [
      ['person', 'Which harbours do we write to first?', 0],
      ['agent', 'The ten that publish a list of their buoys. The list waits in the plan.', 1],
    ],
  );
  await buildNotification(kit, {
    id: notifications.drift,
    org_id,
    event: 'mailbox.access_lost',
    record_kind: 'mailbox',
    record_id: mailboxes.ravi_harbour,
    urgency: 'stop',
    belongs_to: ravi,
    params: {
      address: 'ravi@harbour.tidewater.example',
      name: 'ravi@harbour.tidewater.example',
      cause: 'Google took the access back',
      event_number: 1,
    } as never,
    created_at: moment(1, '04:20'),
  });
  await buildNotificationDelivery(kit, {
    org_id,
    notification_id: notifications.drift,
    membership_id: ravi,
    channel: 'in_app',
    step: 'first',
    due_at: moment(1, '04:20'),
    sent_at: moment(1, '04:20'),
    created_at: moment(1, '04:20'),
  });
  await buildNotificationSchedule(kit, {
    org_id,
    membership_id: ravi,
    digest_at: '06:30',
    created_at: moment(27, '08:30'),
  });
}
