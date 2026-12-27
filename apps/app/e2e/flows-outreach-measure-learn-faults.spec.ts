/**
 * End-to-end tests for flows 6, 7, 11, and 12 of chapter 26 section 11:
 *   - Flow 6: outreach lifecycle, reply sorting, drafted answer release, opt-out suppression, bounce burst
 *   - Flow 7: measuring collector replay, insight with source numbers, revision acceptance updating the plan
 *   - Flow 11: learning proposal, comparison grading, instruction version applied and rolled back
 *   - Flow 12: provider fallback in trace, exhausted daily budget leaving sorter running, retried write
 *     deduplication at the fake network, and runner-offline cloud fallback vs runner_only
 */
import { guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import {
  buildBrowserProfile,
  buildBrowserSession,
  buildRunner,
} from '../../../packages/testing/src/builders/connections_browser.ts';
import { buildModelCall } from '../../../packages/testing/src/builders/knowledge_agents.ts';
import { buildInsight, buildMetricSource } from '../../../packages/testing/src/builders/measurement.ts';
import { buildMailbox } from '../../../packages/testing/src/builders/outreach.ts';
import { buildCampaign, buildTask } from '../../../packages/testing/src/builders/plans.ts';
import { buildAudience, buildFact, buildProduct } from '../../../packages/testing/src/builders/product.ts';
import { buildAccount, buildVenue } from '../../../packages/testing/src/builders/venue.ts';
import { layerOf, seedLayers } from '../../../services/api/test/routes/main/instruction/world.ts';
import { mailVenue, optOut } from '../../../services/api/test/routes/main/outreach/world.ts';
import { json, type Trx } from '../../../services/db/src/index.ts';
import { connectProvider } from '../../../services/worker/src/testing.ts';
import { deliveryReport } from '../../../services/worker/test/mailbox_reading/gmail.ts';
import { setGoogleApp } from '../../../services/worker/test/mailbox_reading/world.ts';
import { type SiteNumbers, searchConsole } from '../../../services/worker/test/search_numbers/google.ts';
import {
  createSendingGmail,
  type SendingGmail,
} from '../../../services/worker/test/sequence_mail/outside.ts';
import { overWaits } from '../../../services/worker/test/sequence_mail/world.ts';
import {
  codonic,
  days,
  endsWell,
  expect,
  hours,
  minutes,
  type Platform,
  people,
  test,
} from './support/index.ts';

const org_id = codonic.id;
const notFound: typeof fetch = async () => Response.json({ error: 'not_found' }, { status: 404 });

let routeOutside: typeof fetch = notFound;
test.use({ platformOptions: { outside: (input, init) => routeOutside(input, init) } });

const inDb = <Result>(platform: Platform, work: (trx: Trx) => Promise<Result>) =>
  platform.app.owner.transaction({ kind: 'job', app: 'app' }, work);

const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });

const sorterAnswer = (quote: string, threadId: string, readAt: string) => ({
  output: {
    kind: 'interested' as const,
    detail: 'asks_question' as const,
    between: [] as string[],
    confidence: 0.94,
    words: {
      quote,
      from: 'reply',
      source: `thread:${threadId}`,
      read_at: readAt,
    },
    return_date: null,
    later_date: null,
    named_colleague: null,
    is_complaint: false,
    is_hostile: false,
  },
});

const passingClaims = { output: { claims: [] as unknown[] } };
const passingReview = { output: { result: 'pass' as const, problems: [] as unknown[] } };

async function connectSendingMailbox(
  platform: Platform,
  gmail: SendingGmail,
  address: string,
  domain: string,
) {
  await setGoogleApp(platform.app);
  gmail.state.address = address;
  const connection_id = await connectProvider(platform.app, {
    org_id,
    provider: 'gmail',
    credential: { access_token: 'fake-access-token', refresh_token: 'fake-refresh-token' },
    values: { kind: 'mail', external_id: address, external_name: address },
  });
  const mailbox = await buildMailbox(platform.app.build, {
    org_id,
    connection_id,
    owner_member_id: people.dana.membershipId,
    address,
    domain,
    sender_name: 'Dana Reyes',
    state: 'sending',
    checked_at: platform.app.clock.now(),
    sync_history_id: gmail.point(),
    last_synced_at: platform.app.clock.now(),
    cap_today: 12,
  });
  return { mailbox, connection_id };
}

async function syncMailbox(platform: Platform, mailboxId: string) {
  await platform.worker.add(
    'mail.sync',
    { org_id, mailbox_id: mailboxId },
    { key: `mail.sync:${mailboxId}`, queue: `mailbox:${mailboxId}` },
  );
  await platform.settle();
}

/** Drives `platform.settle()` while advancing the test clock for in-call retry waits (e.g. `overloaded`). */
async function syncMailboxWithClock(platform: Platform, mailboxId: string) {
  await platform.worker.add(
    'mail.sync',
    { org_id, mailbox_id: mailboxId },
    { key: `mail.sync:${mailboxId}`, queue: `mailbox:${mailboxId}` },
  );
  await overWaits(platform.app, platform.settle());
}

async function setSwitch(platform: Platform, key: string, isOn: boolean) {
  await inDb(platform, async (trx) => {
    const existing = await trx
      .selectFrom('feature_switches')
      .select('id')
      .where('key', '=', key)
      .where('org_id', 'is', null)
      .executeTakeFirst();
    if (existing !== undefined) {
      await trx
        .updateTable('feature_switches')
        .set({ is_on: isOn, reason: 'E2E flow test' })
        .where('id', '=', existing.id)
        .execute();
    } else {
      await trx
        .insertInto('feature_switches')
        .values({ key, is_on: isOn, org_id: null, reason: 'E2E flow test' })
        .execute();
    }
  });
}

/**
 * Flow 6: leads, qualifying, sequence approved once, nine days of sends, a reply classified by Sorter,
 * a drafted answer released through the UI, an opt-out suppressing globally across campaigns, and a
 * burst of hard bounces pausing the mailbox itself.
 */
test('flow 6: outreach lifecycle with reply sorting, answer release, global opt-out, and bounce pause', async ({
  open,
  platform,
}) => {
  const { app, fakes } = platform;
  const gmail = createSendingGmail(app.clock);
  routeOutside = gmail.reach;
  try {
    await mailVenue(app);
    const product = await buildProduct(app.build, { org_id, key: 'mrfix', name: 'MrFix', state: 'planned' });
    const audience = await buildAudience(app.build, {
      org_id,
      product_id: product.id,
      name: 'Nordic studios',
      state: 'confirmed',
    });
    const { mailbox } = await connectSendingMailbox(
      platform,
      gmail,
      'dana@codonic-out.example',
      'codonic-out.example',
    );

    const studioDefs = [
      {
        name: 'Nordlys Arkitekter',
        domain: 'nordlys-e2e.example',
        person: 'Ingrid Solbakken',
        email: 'ingrid@nordlys-e2e.example',
        claim: 'Published a note on municipal plan-set revisions in Bergen.',
        line: 'I read your note about plan-set revisions in Bergen.',
      },
      {
        name: 'Vindfang Arkitekter',
        domain: 'vindfang-e2e.example',
        person: 'Marit Solberg',
        email: 'marit@vindfang-e2e.example',
        claim: 'Shared a checklist for permit drawing handoffs in Tromso.',
        line: 'Your checklist for permit drawing handoffs caught my eye.',
      },
      {
        name: 'Granitt Tegnestue',
        domain: 'granitt-e2e.example',
        person: 'Soren Bakke',
        email: 'soren@granitt-e2e.example',
        claim: 'Works with three outside engineers on each housing set.',
        line: 'You mentioned coordinating three outside engineers on each set.',
      },
      {
        name: 'Havblik Studio',
        domain: 'havblik-e2e.example',
        person: 'Freja Holm',
        email: 'freja@havblik-e2e.example',
        claim: 'Sends coordinated PDF drawing sets to local councils.',
        line: 'Your team sends coordinated drawing sets to local councils.',
      },
    ] as const;

    const qualifiedLeads = [];
    for (const entry of studioDefs) {
      const added = await app.as.member.ok('lead.add', {
        product_id: product.id,
        audience_id: audience.id,
        name: entry.name,
        kind: 'buyer',
        domain: entry.domain,
        source_url: `https://${entry.domain}/about`,
        source: 'person',
      });
      await app.as.member.ok('lead.person_add', {
        lead_id: added.lead.id,
        name: entry.person,
        role: 'Partner',
        email: entry.email,
        email_source_url: `https://${entry.domain}/contact`,
        is_primary: true,
      });
      const qualified = await app.as.member.ok('lead.qualify', {
        lead_id: added.lead.id,
        fit_summary: entry.claim,
        facts: [
          {
            claim: entry.claim,
            evidence: {
              quote: entry.claim,
              from: 'page',
              source: `https://${entry.domain}/journal`,
            },
            used_for: 'signal',
          },
        ],
        contact: {
          route: 'email',
          address: entry.email,
          source_url: `https://${entry.domain}/contact`,
          shown_as: 'contact_page',
          name: entry.person,
          role: 'Partner',
        },
      });
      expect(qualified.qualified).toBe(true);
      const fullLead = await app.as.member.ok('lead.get', { lead_id: added.lead.id });
      const factId = fullLead.facts[0]?.id;
      expect(factId).toBeTruthy();
      qualifiedLeads.push({
        id: added.lead.id,
        name: entry.name,
        person: entry.person,
        email: entry.email,
        factId: String(factId),
        line: entry.line,
      });
    }

    const [replyLead, optOutLead, bounceLeadOne, bounceLeadTwo] = qualifiedLeads as [
      (typeof qualifiedLeads)[number],
      (typeof qualifiedLeads)[number],
      (typeof qualifiedLeads)[number],
      (typeof qualifiedLeads)[number],
    ];

    // Defer unconfigured daily platform cron jobs beyond this 10-day window (startPlatform configures no
    // browser fetcher, NimerPay app, Search Status Dashboard, or scripted analyst runs).
    await inDb(platform, (trx) => {
      const value = json({
        'research.scan': '0 0 1 6 *',
        'billing.catalogue': '0 0 1 6 *',
        'collect.search_status': '0 0 1 6 *',
        'run.analyst_daily': '0 0 1 6 *',
      });
      const changed_at = app.clock.now();
      return trx
        .insertInto('platform_settings')
        .values({ key: 'job.schedules', value, changed_at })
        .onConflict((conflict) => conflict.column('key').doUpdateSet({ value, changed_at }))
        .execute();
    });
    // Script guard checks before sequence enrollment because `outreach.sequence_enroll` queues `draft.run_checks`.
    // Each script repeats its last answer, so it also covers the drafted reply later in this flow.
    fakes.model.anthropic.script('guard.claims', passingClaims);
    fakes.model.gemini.script('reviewer.check', passingReview);
    fakes.model.anthropic.script('reviewer.check', passingReview);

    // Create a 3-step, 9-day sequence (day 0, day 4, day 9) across all days of the week.
    const sequence = await app.as.member.ok('outreach.sequence_create', {
      product_id: product.id,
      lead_kind: 'buyer',
      name: 'Nordic studios, first touch',
      mailbox_id: mailbox.id,
      cap_per_day: 5,
      sending_hours: { days: [1, 2, 3, 4, 5, 6, 7], from: '07:00', to: '20:00' },
      opt_out_line: optOut,
      steps: [
        {
          subject: 'A note for {{lead_name}}',
          body: 'Hi {{first_name}},\n\n{{personal_line}}\n\nWe make a sheet checker for small studios. Would a quick look help?',
          wait_days: 0,
        },
        {
          body: 'Hi {{first_name}}, following up in case my earlier note got buried. One line back is enough.',
          wait_days: 4,
        },
        {
          body: 'Last note from me, {{first_name}}. Let me know if checking drawing sets ever becomes a priority.',
          wait_days: 5,
        },
      ],
    });
    await app.as.member.ok('outreach.sequence_enroll', {
      sequence_id: sequence.id,
      people: qualifiedLeads.map((lead) => ({
        lead_id: lead.id,
        personal_line: lead.line,
        lead_fact_id: lead.factId,
      })),
    });

    // Ask for release through SequenceDetail UI, then approve once as owner.
    const page = await open(people.dana, { at: `/sequences/${sequence.id}` });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByTestId('ask-release').click();
    await page.getByTestId('start-sequence-submit').click();
    // `pending_approval` keeps the modal open to show the waiting note (`ActAnswer` anchor `waits`).
    await expect(page.getByTestId('start-sequence-modal').getByTestId('waits')).toBeVisible();
    const seqApproval = await inDb(platform, (trx) =>
      trx
        .selectFrom('approvals')
        .select('id')
        .where('org_id', '=', org_id)
        .where('record_id', '=', sequence.id)
        .orderBy('created_at', 'desc')
        .limit(1)
        .executeTakeFirst(),
    );
    expect(seqApproval?.id).toBeTruthy();
    await app.approve(String(seqApproval?.id));
    expect(await app.runApproved(String(seqApproval?.id))).toMatchObject({ status: 'ok' });

    // Jump past each due window in one step inside [07:00, 20:00) Europe/Berlin, then step 3 × 10m to clear
    // the 3–8m per-mailbox gap in `pace.ts` without driving sweep-queued `mail.check_sending` (which has no
    // DNS in createTestWorker) to retry exhaustion (max 5 tries).
    const advanceAndSend = async (jumpMs: number) => {
      await platform.advance(jumpMs, jumpMs);
      for (let i = 0; i < 4; i += 1) await platform.advance(minutes(10), minutes(10));
    };

    // Day 0 -> next morning (09:00 CET): step 1 sends to all 4 qualified leads.
    await advanceAndSend(hours(23));
    expect(gmail.sending.sent).toHaveLength(4);

    // Day 4 (10:30 CET): step 2 sends to all 4 qualified leads.
    await advanceAndSend(days(4) + hours(1));
    expect(gmail.sending.sent).toHaveLength(8);

    // Lead 1 replies with interest before step 3; Sorter classifies it.
    const lead1First = gmail.sending.sent.find((mail) => mail.to.includes(replyLead.email));
    expect(lead1First).toBeDefined();
    const lead1Thread = await inDb(platform, (trx) =>
      trx
        .selectFrom('mail_threads')
        .select('id')
        .where('org_id', '=', org_id)
        .where('lead_id', '=', replyLead.id)
        .limit(1)
        .executeTakeFirst(),
    );
    expect(lead1Thread?.id).toBeTruthy();
    const replyQuote = 'Could you share pricing for a small studio?';
    gmail.put({
      threadId: String(lead1First?.threadId),
      from: `${replyLead.person} <${replyLead.email}>`,
      answers: lead1First?.headers['Message-ID'],
      text: `Thanks for writing. ${replyQuote}`,
    });
    fakes.model.anthropic.script(
      'sorter.classify',
      sorterAnswer(replyQuote, String(lead1Thread?.id), app.clock.now().toISOString()),
    );
    await syncMailbox(platform, mailbox.id);
    expect(await app.find('leads', replyLead.id)).toMatchObject({ stage: 'replied' });
    expect(await app.find('mail_threads', String(lead1Thread?.id))).toMatchObject({ state: 'needs_answer' });

    // Check LeadDetail shows the replied stage.
    await page.goto(new URL(`/leads/${replyLead.id}`, page.url()).href);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(replyLead.name);
    await expect(page.getByText('Replied').first()).toBeVisible();

    // Draft an answer and run guardrail checks (scripted above), then release it through Inbox UI.
    await app.as.member.ok('thread.reply_draft', {
      thread_id: String(lead1Thread?.id),
      body: 'Thanks for replying. Happy to walk through a sample set and share pricing on a short call.',
    });
    await platform.settle();

    await page.goto(new URL(`/inbox/${lead1Thread?.id}`, page.url()).href);
    await expect(page.getByTestId('open-thread')).toContainText(replyQuote);
    await page.getByTestId('approve-and-send').click();
    await expect(page.getByTestId('fingerprint')).toBeVisible();
    await page.getByTestId('give-yes').click();
    await expect(page.getByTestId('given')).toBeVisible();
    await platform.settle();
    const sentBeforeDay9 = gmail.sending.sent.length;
    expect(sentBeforeDay9).toBe(9);

    // Day 9 (12:00 CET): step 3 goes to leads 2, 3, and 4 — never to lead 1 who already replied.
    await advanceAndSend(days(5) + hours(1));
    const step3ToLead1 = gmail.sending.sent
      .slice(sentBeforeDay9)
      .filter((mail) => mail.to.includes(replyLead.email));
    expect(step3ToLead1).toEqual([]);
    expect(gmail.sending.sent.length).toBe(12);

    // Deliver opt-out reply from lead 2 and verify global suppression across campaigns.
    const lead2First = gmail.sending.sent.find((mail) => mail.to.includes(optOutLead.email));
    gmail.put({
      threadId: String(lead2First?.threadId),
      from: `${optOutLead.person} <${optOutLead.email}>`,
      answers: lead2First?.headers['Message-ID'],
      text: 'Please unsubscribe me.',
    });
    await syncMailbox(platform, mailbox.id);
    const suppressedRows = await inDb(platform, (trx) =>
      trx
        .selectFrom('suppression')
        .select(['value', 'source'])
        .where('org_id', '=', org_id)
        .where('value', '=', optOutLead.email)
        .execute(),
    );
    expect(suppressedRows).toHaveLength(1);

    const secondCampaign = await buildCampaign(app.build, {
      org_id,
      product_id: product.id,
      audience_id: audience.id,
      state: 'active',
      name: 'Second wave',
    });
    const secondSequence = await app.as.member.ok('outreach.sequence_create', {
      product_id: product.id,
      campaign_id: secondCampaign.id,
      lead_kind: 'buyer',
      name: 'Second wave sequence',
      mailbox_id: mailbox.id,
      cap_per_day: 5,
      opt_out_line: optOut,
      steps: [{ subject: 'Another note', body: 'Hi {{first_name}}, checking in again.', wait_days: 0 }],
    });
    const secondEnroll = await app.as.member.ok('outreach.sequence_enroll', {
      sequence_id: secondSequence.id,
      people: [
        { lead_id: optOutLead.id, personal_line: 'Second campaign line.', lead_fact_id: optOutLead.factId },
      ],
    });
    expect(secondEnroll.added).toEqual([]);
    expect(secondEnroll.left_out).toHaveLength(1);

    // Deliver a burst of 2 hard bounces on the same day (pauseCounts.hard_bounce.pause_in_day === 2).
    for (const lead of [bounceLeadOne, bounceLeadTwo]) {
      const first = gmail.sending.sent.find((mail) => mail.to.includes(lead.email));
      gmail.put({
        threadId: String(first?.threadId),
        answers: first?.headers['Message-ID'],
        ...deliveryReport(lead.email, { status: '5.1.1', said: '550 5.1.1 No such user' }),
      });
    }
    await syncMailbox(platform, mailbox.id);
    expect(await app.find('mailboxes', mailbox.id)).toMatchObject({ state: 'paused_itself' });

    await page.goto(new URL(`/mailboxes?mailbox=${mailbox.id}`, page.url()).href);
    await expect(page.getByText(optOutLead.email)).toBeVisible();
    await expect(page.getByTestId(`mailbox-${mailbox.id}`)).toBeVisible();

    await endsWell(platform, {
      operations: [
        'lead.add',
        'lead.person_add',
        'lead.qualify',
        'outreach.sequence_create',
        'outreach.sequence_enroll',
        'outreach.sequence_start',
        'thread.reply_draft',
        'thread.reply_send',
        'approval.give',
      ],
      events: [
        'lead.qualified',
        'thread.reply_sorted',
        'approval.requested',
        'approval.approved',
        'lead.suppressed',
        'mailbox.paused_itself',
      ],
      tasks: ['sorter.classify', 'guard.claims', 'reviewer.check'],
      secrets: [],
    });
  } finally {
    routeOutside = notFound;
  }
});

/**
 * Flow 7: run a collector against recorded Search Console responses, save an insight resting on those
 * numbers, propose a revision, verify Revision displays the source numbers, and accept it on the UI.
 */
test('flow 7: collector replay flows through insight and revision acceptance to update the plan', async ({
  open,
  platform,
}) => {
  const { app } = platform;
  const site = 'https://codonic.example';
  const guide = `${site}/guide`;
  const recorded: SiteNumbers = {
    'web overall': {
      '2026-11-28': { total: [40, 800, 9], rows: { query: [[['plan set qa'], 15, 300, 9]] } },
      '2026-12-20': { total: [20, 400, 9], rows: { query: [[['plan set qa'], 8, 160, 9]] } },
      '2027-01-08': {
        total: [40, 1600, 8.5],
        branded: [16, 24],
        rows: {
          query: [[['plan set qa'], 16, 160, 1.2]],
          page: [[[guide], 28, 1200, 8]],
          country: [[['nor'], 40, 1600, 8.5]],
          device: [[['DESKTOP'], 40, 1600, 8.5]],
          'query,page': [[['plan set qa', guide], 16, 160, 1.2]],
          'query,page,country,device': [[['plan set qa', guide, 'nor', 'DESKTOP'], 16, 160, 1.2]],
        },
      },
      '2027-01-10': {
        total: [15, 270, 7],
        branded: [null, 15],
        rows: { query: [[['plan set qa'], 6, 150, 9]], page: [[[guide], 15, 270, 7]] },
      },
    },
  };
  const responder = searchConsole(recorded);
  routeOutside = async (input, init) => {
    const url = new URL(String(input));
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>;
    const answered = responder({ method: init?.method ?? 'GET', url, body });
    if (answered === undefined) return jsonResponse({ error: 'not_found' }, 404);
    return jsonResponse(answered.json, answered.status ?? 200, answered.headers);
  };
  try {
    const product = await buildProduct(app.build, { org_id, key: 'mrfix', name: 'MrFix', state: 'planned' });
    const audience = await buildAudience(app.build, {
      org_id,
      product_id: product.id,
      name: 'Small studios',
      state: 'confirmed',
    });
    const campaign = await buildCampaign(app.build, {
      org_id,
      product_id: product.id,
      audience_id: audience.id,
      state: 'active',
      name: 'Guide funnel',
    });
    const connection_id = await connectProvider(app, {
      org_id,
      provider: 'google_search_console',
      credential: { access_token: 'gsc-token-e2e', refresh_token: 'gsc-refresh-e2e' },
      values: {
        granted_resources: json([{ ref: site, name: site, kind: 'site' }]) as never,
        selected_resources: [site],
      },
    });
    const source = await buildMetricSource(app.build, {
      org_id,
      product_id: product.id,
      source: 'search_console',
      target: site,
      connection_id,
    });

    await app.as.admin.ok('metric.collect', { metric_source_id: source.id });
    await platform.settle();

    const collectorRun = await inDb(platform, (trx) =>
      trx
        .selectFrom('collector_runs')
        .select('state')
        .where('org_id', '=', org_id)
        .where('metric_source_id', '=', source.id)
        .limit(1)
        .executeTakeFirst(),
    );
    expect(collectorRun?.state).toBe('ok');
    const queried = await app.as.viewer.ok('metric.query', {
      product_id: product.id,
      metrics: ['search.clicks'],
    });
    expect(queried.items).toMatchObject([{ value: 75 }]);

    const lineage = `search.clicks?product=${product.id}&from=2026-12-20&to=2027-01-10`;
    const insight = await app.as.member.ok('insight.save', {
      product_id: product.id,
      campaign_id: campaign.id,
      surface: 'search',
      kind: 'change',
      sentence: 'Search Console recorded {now} clicks across the funnel guides.',
      slots: [{ slot: 'now', lineage, value: 'now' }],
      evidence: [lineage],
      confidence: 'possible',
      confidence_reason: 'Counted from collected search rows.',
      mechanism: 'Clear guide pages answer technical queries.',
    });
    const revision = await app.as.member.ok('revision.propose', {
      campaign_id: campaign.id,
      product_id: product.id,
      subject: 'Expand the plan-set QA guide funnel',
      insight_ids: [insight.id],
      reasoning: 'Collected search clicks show studios already land on the QA guide.',
      expected_effect: 'More studios move from search clicks to the guide checklist.',
      risk: 'Slightly less time on new blog posts.',
      diff: {
        added: [
          {
            what: 'Add checklist link to the QA guide',
            from: null,
            to: 'Link the downloadable checklist at the top of the guide.',
            part: 'setting',
            venue_id: null,
            task_id: null,
            fact_ids: [],
            route: null,
            text_tier: null,
            due_date: null,
            minutes: null,
          },
        ],
        removed: [],
        changed: [],
      },
    });

    const page = await open(people.dana, { at: `/insights/${insight.id}` });
    await expect(page.getByTestId('insight-detail')).toContainText('75');

    await page.goto(new URL(`/revisions/${revision.id}`, page.url()).href);
    await expect(page.getByTestId('reasoning')).toContainText('75');
    await expect(page.getByTestId('diff')).toContainText('Add checklist link to the QA guide');
    await page.getByTestId('accept').click();
    await expect(page.getByTestId('told')).toBeVisible();

    expect(await app.find('revisions', revision.id)).toMatchObject({ state: 'accepted' });
    expect(await app.find('insights', insight.id)).toMatchObject({ state: 'acted' });

    await endsWell(platform, {
      operations: ['metric.collect', 'insight.save', 'revision.propose', 'revision.accept'],
      events: ['insight.saved', 'revision.proposed', 'revision.accepted'],
      tasks: [],
      secrets: ['gsc-token-e2e', 'gsc-refresh-e2e'],
    });
  } finally {
    routeOutside = notFound;
  }
});

/**
 * Flow 11: propose a lesson from measured results, pass its comparison grade, accept it so the
 * instruction version advances, then roll it back on Lessons and verify the earlier wording returns.
 */
test('flow 11: learning lesson is proposed, graded, applied to instructions, and rolled back', async ({
  open,
  platform,
}) => {
  const { app, fakes } = platform;
  await seedLayers(app);
  const product = await buildProduct(app.build, { org_id, key: 'pad', name: 'Pad', state: 'planned' });
  const { layer, version: initialVersion } = await layerOf(app, { product_id: product.id }, ['Be brief.']);
  const insight = await buildInsight(app.build, {
    org_id,
    product_id: product.id,
    confidence: 'measured',
    sentence: 'Answers that name one other option stayed up.',
  });

  // `eval.grade` routes to `gemini` first, then `anthropic`.
  fakes.model.gemini.script('eval.grade', {
    output: { supports: true, reason: 'Three of three measured answers stayed up.' },
  });
  const proposed = await app.as.member.ok('lesson.propose', {
    product_id: product.id,
    statement: 'Answers that name one other option stay up.',
    insight_ids: [insight.id],
    evidence: [],
    change: {
      layer: 'product',
      do: 'add',
      text: 'Name one other option.',
    },
    prediction: 'Future replies stay up across the next reading.',
  });
  await platform.settle();
  expect(await app.find('org_lessons', proposed.id)).toMatchObject({
    state: 'proposed',
    grade_supports: true,
  });

  const page = await open(people.dana, { at: `/lessons/${proposed.id}` });
  await expect(page.getByTestId('lesson-detail')).toContainText(
    'Answers that name one other option stay up.',
  );
  await page.getByTestId('accept').click();
  await expect(page.getByTestId('told')).toBeVisible();

  const applied = await app.as.viewer.ok('instruction.get', {
    agent_type: 'drafter',
    product_id: product.id,
  });
  expect(applied.blocks.find((block) => block.layer === 5)?.text).toBe(
    '- Be brief.\n- Name one other option.',
  );
  expect((await app.find('instruction_versions', initialVersion.id))?.state).toBe('superseded');
  const afterAccept = await app.as.viewer.ok('instruction.version_list', { instruction_id: layer.id });
  expect(afterAccept.items[0]?.version).toBe(2);

  await page.getByTestId('rollback').click();
  await page.getByTestId('field-rollback-reason').fill('It did not hold on the next reading.');
  await page.getByTestId('rollback-submit').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('rollback-modal')).toBeHidden();
  await expect(page.getByTestId('told')).toContainText('Lesson rolled back.');

  expect(await app.find('org_lessons', proposed.id)).toMatchObject({ state: 'rolled_back' });
  const restored = await app.as.viewer.ok('instruction.get', {
    agent_type: 'drafter',
    product_id: product.id,
  });
  expect(restored.blocks.find((block) => block.layer === 5)?.text).toBe('- Be brief.');
  const afterRollback = await app.as.viewer.ok('instruction.version_list', { instruction_id: layer.id });
  expect(afterRollback.items[0]?.version).toBe(3);

  await endsWell(platform, {
    operations: ['lesson.propose', 'lesson.accept', 'lesson.rollback'],
    events: ['lesson.proposed', 'lesson.applied', 'lesson.rolled_back'],
    tasks: ['eval.grade'],
    secrets: [],
  });
});

/**
 * Flow 12 (a): primary model provider fails mid-run, so the router falls back to Gemini and records
 * the fallback in both `model_calls` and the `RunDetail` trace.
 */
test('flow 12a: model provider failure triggers fallback pair recorded in trace', async ({
  open,
  platform,
}) => {
  const { app, fakes } = platform;
  const gmail = createSendingGmail(app.clock);
  routeOutside = gmail.reach;
  try {
    await mailVenue(app);
    const product = await buildProduct(app.build, { org_id, key: 'mrfix', name: 'MrFix', state: 'planned' });
    const { mailbox } = await connectSendingMailbox(
      platform,
      gmail,
      'fallback@codonic-out.example',
      'codonic-out.example',
    );
    const added = await app.as.member.ok('lead.add', {
      product_id: product.id,
      name: 'Lyngmo Studio',
      kind: 'buyer',
      domain: 'lyngmo-e2e.example',
      source_url: 'https://lyngmo-e2e.example',
      source: 'person',
      people: [
        {
          name: 'Maja Lyngmo',
          role: 'Partner',
          email: 'maja@lyngmo-e2e.example',
          email_source_url: 'https://lyngmo-e2e.example/contact',
          is_primary: true,
        },
      ],
    });
    const seq = await app.as.member.ok('outreach.sequence_create', {
      product_id: product.id,
      lead_kind: 'buyer',
      name: 'Fallback sequence',
      mailbox_id: mailbox.id,
      cap_per_day: 5,
      opt_out_line: optOut,
      steps: [{ subject: 'Hello', body: 'Hi {{first_name}}, quick question.', wait_days: 0 }],
    });
    const mailThread = await app.build.row('mail_threads', {
      org_id,
      mailbox_id: mailbox.id,
      lead_id: added.lead.id,
      lead_person_id: added.lead.person?.id ?? null,
      sequence_id: seq.id,
      gmail_thread_id: 'fb0001',
      subject: 'Hello',
      state: 'awaiting_reply',
    });
    await app.build.row('mail_messages', {
      org_id,
      thread_id: mailThread.id,
      gmail_message_id: 'fb0001',
      direction: 'outbound',
      headers: { 'message-id': '<fb0001@mail.example>' },
      happened_at: app.build.at(-hours(2)),
    });
    gmail.put({
      id: 'fb0001',
      threadId: 'fb0001',
      at: app.build.at(-hours(2)),
      from: mailbox.address,
      headers: { To: 'maja@lyngmo-e2e.example', 'Message-ID': '<fb0001@mail.example>' },
      labels: ['SENT'],
    });
    await inDb(platform, (trx) =>
      trx
        .updateTable('mailboxes')
        .set({ sync_history_id: gmail.point() })
        .where('id', '=', mailbox.id)
        .execute(),
    );

    const quote = 'Could we review this next Tuesday?';
    gmail.put({
      threadId: 'fb0001',
      from: 'Maja Lyngmo <maja@lyngmo-e2e.example>',
      answers: '<fb0001@mail.example>',
      text: `Yes, interested. ${quote}`,
    });
    fakes.model.anthropic.fail('sorter.classify', 'overloaded', { times: 10 });
    fakes.model.gemini.script(
      'sorter.classify',
      sorterAnswer(quote, mailThread.id, app.clock.now().toISOString()),
    );

    await syncMailboxWithClock(platform, mailbox.id);
    const sorterRun = await inDb(platform, (trx) =>
      trx
        .selectFrom('runs')
        .select(['id', 'state'])
        .where('org_id', '=', org_id)
        .where('agent_type', '=', 'sorter')
        .orderBy('created_at', 'desc')
        .limit(1)
        .executeTakeFirst(),
    );
    expect(sorterRun).toMatchObject({ state: 'done' });
    const calls = await inDb(platform, (trx) =>
      trx
        .selectFrom('model_calls')
        .select(['provider', 'outcome', 'route_reason'])
        .where('org_id', '=', org_id)
        .where('task', '=', 'sorter.classify')
        .orderBy('created_at')
        .execute(),
    );
    expect(calls.some((call) => call.provider === 'anthropic' && call.outcome === 'overloaded')).toBe(true);
    expect(calls.some((call) => call.provider === 'gemini' && call.outcome === 'ok')).toBe(true);

    const page = await open(people.dana, { at: `/runs/${sorterRun?.id}` });
    // RunDetail selects step 1 (`thread.get` tool call) by default; select the `sorter.classify` model step.
    await page.getByRole('button', { name: /sorter\.classify/ }).click();
    await expect(page.getByTestId('step-used')).toContainText('gemini');
    await expect(page.getByTestId('step-used')).toContainText('Earlier tries');
    await expect(page.getByTestId('step-used')).toContainText('anthropic · fast — overloaded');

    await endsWell(platform, {
      operations: ['lead.add', 'outreach.sequence_create'],
      events: ['thread.reply_sorted'],
      tasks: ['sorter.classify'],
      secrets: [],
    });
  } finally {
    routeOutside = notFound;
  }
});

/**
 * Flow 12 (b): with daily budget spent down into the 5% reserve, a non-reserved agent run ends as
 * `stopped_budget` while incoming replies still sort via `sorter.classify`.
 */
test('flow 12b: exhausted daily budget stops normal runs while sorter still classifies from reserve', async ({
  open,
  platform,
}) => {
  const { app, fakes } = platform;
  const gmail = createSendingGmail(app.clock);
  routeOutside = gmail.reach;
  try {
    await mailVenue(app);
    const product = await buildProduct(app.build, { org_id, key: 'mrfix', name: 'MrFix', state: 'planned' });
    await app.build.row('budgets', {
      org_id,
      subject: 'organization',
      period: 'day',
      amount_micros: 1_000_000,
    });
    // Leave 1 micro below the 95% non-reserve ceiling so run.analyst_daily starts a real analyst run
    // that immediately stops with stopped_budget, while sorter.classify still draws from the 5% reserve.
    await buildModelCall(app.build, {
      org_id,
      product_id: product.id,
      agent_type: 'analyst',
      task: 'analyst.read',
      provider: 'anthropic',
      tier: 'most_capable',
      outcome: 'ok',
      cost_micros: 949_999,
      input_tokens: 1_000,
      output_tokens: 500,
    });
    await platform.worker.add(
      'run.analyst_daily',
      { org_id, product_id: product.id },
      { key: `run.analyst_daily:${product.id}` },
    );
    await platform.settle();
    const analystRun = await inDb(platform, (trx) =>
      trx
        .selectFrom('runs')
        .select(['id', 'state'])
        .where('org_id', '=', org_id)
        .where('product_id', '=', product.id)
        .where('agent_type', '=', 'analyst')
        .orderBy('created_at', 'desc')
        .limit(1)
        .executeTakeFirst(),
    );
    expect(analystRun).toMatchObject({ state: 'stopped_budget' });

    const { mailbox } = await connectSendingMailbox(
      platform,
      gmail,
      'budget@codonic-out.example',
      'codonic-out.example',
    );
    const added = await app.as.member.ok('lead.add', {
      product_id: product.id,
      name: 'Kvist Studio',
      kind: 'buyer',
      domain: 'kvist-e2e.example',
      source_url: 'https://kvist-e2e.example',
      source: 'person',
      people: [
        {
          name: 'Jonas Berg',
          role: 'Partner',
          email: 'jonas@kvist-e2e.example',
          email_source_url: 'https://kvist-e2e.example/contact',
          is_primary: true,
        },
      ],
    });
    const seq = await app.as.member.ok('outreach.sequence_create', {
      product_id: product.id,
      lead_kind: 'buyer',
      name: 'Budget reserve sequence',
      mailbox_id: mailbox.id,
      cap_per_day: 5,
      opt_out_line: optOut,
      steps: [{ subject: 'Quick check', body: 'Hi {{first_name}}, quick check.', wait_days: 0 }],
    });
    const mailThread = await app.build.row('mail_threads', {
      org_id,
      mailbox_id: mailbox.id,
      lead_id: added.lead.id,
      lead_person_id: added.lead.person?.id ?? null,
      sequence_id: seq.id,
      gmail_thread_id: 'bd0001',
      subject: 'Quick check',
      state: 'awaiting_reply',
    });
    await app.build.row('mail_messages', {
      org_id,
      thread_id: mailThread.id,
      gmail_message_id: 'bd0001',
      direction: 'outbound',
      headers: { 'message-id': '<bd0001@mail.example>' },
      happened_at: app.build.at(-hours(1)),
    });
    gmail.put({
      id: 'bd0001',
      threadId: 'bd0001',
      at: app.build.at(-hours(1)),
      from: mailbox.address,
      headers: { To: 'jonas@kvist-e2e.example', 'Message-ID': '<bd0001@mail.example>' },
      labels: ['SENT'],
    });
    await inDb(platform, (trx) =>
      trx
        .updateTable('mailboxes')
        .set({ sync_history_id: gmail.point() })
        .where('id', '=', mailbox.id)
        .execute(),
    );

    const quote = 'Please send details next week.';
    gmail.put({
      threadId: 'bd0001',
      from: 'Jonas Berg <jonas@kvist-e2e.example>',
      answers: '<bd0001@mail.example>',
      text: quote,
    });
    fakes.model.anthropic.script(
      'sorter.classify',
      sorterAnswer(quote, mailThread.id, app.clock.now().toISOString()),
    );
    await syncMailbox(platform, mailbox.id);
    expect(await app.find('mail_threads', mailThread.id)).toMatchObject({ state: 'needs_answer' });

    const page = await open(people.dana, { at: `/runs/${analystRun?.id}` });
    await expect(page.getByTestId('stop-reason')).toBeVisible();
    await page.goto(new URL(`/inbox/${mailThread.id}`, page.url()).href);
    await expect(page.getByTestId('open-thread')).toContainText(quote);

    await endsWell(platform, {
      operations: ['lead.add', 'outreach.sequence_create'],
      events: ['run.stopped_budget', 'thread.reply_sorted'],
      tasks: ['sorter.classify'],
      secrets: [],
    });
  } finally {
    routeOutside = notFound;
  }
});

/**
 * Flow 12 (c): an outward dev.to write whose response is interrupted after acceptance is reconciled
 * on retry without creating a second article at the fake network.
 */
test('flow 12c: interrupted worker write is reconciled on retry with no duplicate outward post', async ({
  platform,
}) => {
  const { app } = platform;
  const articles: { id: number; title: string; body_markdown: string; at: string }[] = [];
  let cutNext = true;
  let postCount = 0;

  routeOutside = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.host === 'dev.to' && url.pathname === '/api/articles' && request.method === 'POST') {
      const { article } = (await request.json()) as {
        article: { title: string; body_markdown: string };
      };
      postCount += 1;
      const id = postCount;
      articles.push({ id, ...article, at: app.clock.now().toISOString() });
      if (cutNext) {
        cutNext = false;
        throw new TypeError('fetch failed');
      }
      return jsonResponse({ id, url: `https://dev.to/codonic/article-${id}` });
    }
    if (url.host === 'dev.to' && url.pathname === '/api/users/me') {
      return jsonResponse({ id: 1, username: 'codonic', name: 'Codonic', joined_at: 'Jan 1, 2026' });
    }
    if (url.host === 'dev.to' && url.pathname.startsWith('/api/articles/me')) {
      const isFirst = (url.searchParams.get('page') ?? '1') === '1';
      return jsonResponse(
        (isFirst ? articles : []).map(({ id, title, body_markdown, at }) => ({
          id,
          title,
          body_markdown,
          published: true,
          published_at: at,
          published_timestamp: at,
          url: `https://dev.to/codonic/article-${id}`,
          canonical_url: `https://dev.to/codonic/article-${id}`,
          comments_count: 0,
          public_reactions_count: 0,
          page_views_count: 0,
          tag_list: [],
          user: { username: 'codonic', name: 'Codonic' },
        })),
      );
    }
    return jsonResponse({ error: 'not_found' }, 404);
  };
  try {
    const product = await buildProduct(app.build, {
      org_id,
      key: 'hopsesh',
      name: 'hopsesh',
      state: 'planned',
    });
    const connection_id = await connectProvider(app, {
      org_id,
      provider: 'dev_to',
      credential: { api_key: 'fake-devto-key-e2e' },
      values: { external_id: 'devto-e2e' },
    });
    const whole = await buildVenue(app.build, { network: 'dev_to' });
    const place = await buildVenue(app.build, {
      network: 'dev_to',
      community: 'codonic-e2e',
      text_tier: 'draft_ok',
      verify_state: 'verified',
      post_route: 'api',
      reply_route: 'api',
    });
    const account = await buildAccount(app.build, {
      org_id,
      venue_id: whole.id,
      connection_id,
      owner_id: people.dana.membershipId,
      handle: 'codonic-e2e',
    });
    const task = await buildTask(app.build, {
      org_id,
      product_id: product.id,
      venue_id: place.id,
      state: 'preparing',
    });
    await buildFact(app.build, {
      org_id,
      product_id: product.id,
      state: 'confirmed',
      statement: 'hopsesh keeps coding session history local.',
    });
    const draft = await app.build.row('drafts', {
      org_id,
      product_id: product.id,
      venue_id: place.id,
      task_id: task.id,
      account_id: account.id,
      state: 'ready',
      route: 'api',
      text_kind: 'post',
      title: 'A local session note',
    });
    const version = await app.build.row('draft_versions', {
      org_id,
      draft_id: draft.id,
      version: 1,
      author_kind: 'platform_agent',
      author_agent_type: 'drafter',
      check_state: 'passed',
      body: 'I built hopsesh to keep coding session history local.',
    });
    for (const { key } of guardrailChecks) {
      await app.build.row('guardrail_checks', {
        org_id,
        product_id: product.id,
        draft_version_id: version.id,
        check_key: key,
        result: 'pass',
      });
    }

    const asked = await app.as.member.call('approval.request', { draft_version_id: version.id });
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    const approvalId = asked.approval.id;
    // Call `approval.give` through the API pipeline (rather than `app.approve`) so its audit row is recorded
    // and the approved request runs in the same transaction.
    await app.as.owner.ok('approval.give', {
      approval_id: approvalId,
      fingerprint: asked.approval.fingerprint,
    });
    await platform.settle();
    expect(postCount).toBe(1);
    expect(articles).toHaveLength(1);
    expect(await app.find('approvals', approvalId)).toMatchObject({ sending_since: expect.any(Date) });

    // Advance past the retry wait: reconciliation finds the existing article and posts nothing twice.
    await platform.advance(minutes(15));
    expect(postCount).toBe(1);
    expect(articles).toHaveLength(1);
    expect(await app.find('approvals', approvalId)).toMatchObject({ state: 'used' });
    const placements = await inDb(platform, (trx) =>
      trx
        .selectFrom('placements')
        .select('url')
        .where('org_id', '=', org_id)
        .where('approval_id', '=', approvalId)
        .execute(),
    );
    expect(placements).toEqual([{ url: 'https://dev.to/codonic/article-1' }]);

    await endsWell(platform, {
      operations: ['approval.request', 'approval.give'],
      events: ['approval.requested', 'approval.approved', 'approval.used', 'placement.recorded'],
      tasks: [],
      secrets: ['fake-devto-key-e2e'],
    });
  } finally {
    routeOutside = notFound;
  }
});

/**
 * Flow 12 (d): when a runner stays offline past 5 minutes, a `runner_first` account with a ready cloud
 * profile falls back to waiting for a cloud slot, while a `runner_only` account keeps waiting on its
 * runner. Note: `startPlatform` wires `fakes.browser` (no live broker/runner WebSocket container), so
 * this verifies the real `runner_offline` timer sweep (`services/api/src/domain/machines/finders.ts`).
 */
test('flow 12d: runner offline past 5 minutes moves runner_first to cloud while runner_only waits', async ({
  platform,
}) => {
  const { app } = platform;
  await setSwitch(platform, 'cloud_signed_in', true);
  const product = await buildProduct(app.build, { org_id, key: 'pad', name: 'Pad', state: 'planned' });
  const venue = await buildVenue(app.build, { network: 'google_play' });
  const offlineSince = app.clock.now();
  const runner = await buildRunner(app.build, {
    org_id,
    label: 'Office Mac mini',
    state: 'enrolled',
    online_since: null,
    offline_since: offlineSince,
  });

  const makeAccountWithProfiles = async (
    handle: string,
    runsOn: 'runner_first' | 'runner_only',
    ownerId: string,
  ) => {
    const account = await buildAccount(app.build, {
      org_id,
      venue_id: venue.id,
      owner_id: ownerId,
      handle,
      runs_on: runsOn,
    });
    await buildBrowserProfile(app.build, {
      org_id,
      account_id: account.id,
      place: 'runner',
      runner_id: runner.id,
      state: 'ready',
      signed_in_at: offlineSince,
    });
    await buildBrowserProfile(app.build, {
      org_id,
      account_id: account.id,
      place: 'cloud',
      runner_id: null,
      state: 'ready',
      file_key: `cloud-${account.id}`,
      wrapped_key: Buffer.alloc(32, 2),
      signed_in_at: offlineSince,
    });
    const session = await buildBrowserSession(app.build, {
      org_id,
      product_id: product.id,
      account_id: account.id,
      kind: 'signed_in',
      state: 'queued',
      waits_for: 'runner',
      goal: `Read console for ${handle}`,
    });
    return { account, session };
  };

  const cloudCapable = await makeAccountWithProfiles(
    'play-cloud-capable',
    'runner_first',
    people.dana.membershipId,
  );
  const runnerOnly = await makeAccountWithProfiles(
    'play-runner-only',
    'runner_only',
    people.omar.membershipId,
  );

  // Before 5 minutes, both sessions stay waiting for the offline runner.
  await platform.advance(minutes(4), minutes(1));
  expect(await app.find('browser_sessions', cloudCapable.session.id)).toMatchObject({
    state: 'queued',
    waits_for: 'runner',
  });
  expect(await app.find('browser_sessions', runnerOnly.session.id)).toMatchObject({
    state: 'queued',
    waits_for: 'runner',
  });

  // Past 5 minutes, `runner_offline` moves only `runner_first` to `cloud_slot`.
  await platform.advance(minutes(2), minutes(1));
  expect(await app.find('browser_sessions', cloudCapable.session.id)).toMatchObject({
    state: 'queued',
    waits_for: 'cloud_slot',
    runner_offline_since: offlineSince,
  });
  expect(await app.find('browser_sessions', runnerOnly.session.id)).toMatchObject({
    state: 'queued',
    waits_for: 'runner',
  });

  await endsWell(platform, {
    operations: [],
    events: [],
    tasks: [],
    secrets: [],
  });
});
