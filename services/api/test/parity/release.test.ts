/**
 * Parity check 16 (chapter 26 section 3): invokes all five releasable person lines through the real
 * pipeline once outside and once inside an active standing approval, and invokes all seven always-waiting
 * person lines with every standing-approval kind active.
 */
import { randomUUID } from 'node:crypto';
import { codonic, people, type TestApp } from '@superseo/api/testing';
import { type PlanLimitKey, planLimits } from '@superseo/api-contract/manifest/access';
import { standingKinds } from '@superseo/api-contract/manifest/standing-kinds';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Clock } from '@superseo/api-contract/primitives';
import { json, type Trx } from '@superseo/db';
import { createTestClock } from '@superseo/testing';
import { buildBrowserProfile, buildBrowserSession } from '@superseo/testing/builders/connections_browser';
import { buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildChatThread } from '@superseo/testing/builders/knowledge_agents';
import { buildLeadFact } from '@superseo/testing/builders/outreach';
import { buildCampaign, buildTask } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildPrompt, buildPromptSet } from '@superseo/testing/builders/search_answers';
import { buildAsset, buildStoreExperiment, buildStoreListing } from '@superseo/testing/builders/stores_oss';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { createFakeNimerPay } from '@superseo/testing/fakes/nimerpay';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { billingStateSchema } from '../../src/domain/controls/billing-shapes.ts';
import { keepCatalogue } from '../../src/domain/controls/index.ts';
import { asJob } from '../../src/domain/machines/call.ts';
import { deskFor, finishReading } from '../../src/domain/release/index.ts';
import { createPlaces } from '../routes/main/approval/world.ts';
import { buildApprovedWrite, createBrowserApp, site } from '../routes/main/browser/world.ts';
import { mailbox, mailVenue, missing, noteDraft, optOut, studio } from '../routes/main/outreach/world.ts';
import { answerDraft, asking, running } from '../routes/main/thread/world.ts';
import { alwaysWaits, canRelease } from './names.ts';

const org_id = codonic.id;
const page = `https://${site}/new`;
const posted = `https://${site}/posts/7`;
let app: TestApp;
let emailVenueId: string;
vi.setConfig({ testTimeout: 60_000 });

const billingManifest = {
  customers_are: 'organisations',
  return_urls: { sandbox: ['https://app.superseo.example/settings'], live: [] },
  plans: {
    solo: {
      name: { en: 'Solo' },
      prices: [{ seller: 'us-llc', USD: 19, tax: 'added', every: 'month' }],
      grants: [{ kind: 'plan', plan: 'solo' }],
    },
    studio: {
      name: { en: 'Studio' },
      prices: [{ seller: 'us-llc', USD: 49, tax: 'added', every: 'month' }],
      grants: [{ kind: 'plan', plan: 'studio' }],
    },
  },
};

beforeAll(async () => {
  const fallbackClock = createTestClock();
  let activeClock: Clock = fallbackClock;
  const clock: Clock = {
    now: () => activeClock.now(),
    wait: (ms, signal) => activeClock.wait(ms, signal),
  };
  const pay = createFakeNimerPay({ clock, manifest: billingManifest });
  app = await createBrowserApp({ outside: pay.fetch });
  activeClock = app.clock;
  app.fakes.browser.answer(() => ({ outcome: 'done', url: posted, step: 5 }));
  emailVenueId = (await mailVenue(app)).id;

  const { rows } = await app.database
    .pool('superseo_owner')
    .query("select id from provider_apps where provider = 'nimerpay' and host = ''");
  const connector_id = rows[0]?.id as string;
  await app.staff.owner.ok('connector.key_set', {
    connector_id,
    credential: {
      api_key: pay.credential.api_key as string,
      webhook_secret: pay.credential.webhook_secret as string,
    },
  });
  const { answer: product } = await app.main.api.ports.connectors.host.read(null, {
    provider: 'nimerpay',
    connection_id: null,
    method: 'product',
    args: {},
  });
  const { answer: catalogue } = await app.main.api.ports.connectors.host.read(null, {
    provider: 'nimerpay',
    connection_id: null,
    method: 'catalogue',
    args: {},
  });
  const { api } = app.admin;
  await asJob(
    { database: api.database, clock: app.clock, ids: api.ids, jobs: api.ports.jobs },
    { server: 'admin', orgId: null, jobKind: 'billing.catalogue' },
    (call: PortCall<Trx>) =>
      keepCatalogue(call, { product: product as never, catalogue: catalogue as never }),
  );
});
afterAll(() => app.close());

const asWorker = <Result>(work: (desk: ReturnType<typeof deskFor>) => Promise<Result>) => {
  const { api } = app.main;
  return asJob(
    { database: api.database, clock: app.clock, ids: api.ids, jobs: api.ports.jobs },
    { server: 'main', orgId: org_id, jobKind: 'release.second_reader' },
    (call) => work(deskFor(call, api.ports.machines, api.config.hard)),
  );
};

async function markChecksPassed(draftId: string) {
  const versions = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('draft_versions')
      .select(['id'])
      .where('draft_id', '=', draftId)
      .orderBy('version', 'desc')
      .limit(1)
      .execute(),
  );
  const versionId = versions[0]?.id ?? '';
  await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    await trx
      .updateTable('guardrail_checks')
      .set({ result: 'pass' })
      .where('draft_version_id', '=', versionId)
      .where('result', '=', 'pending')
      .execute();
    await trx.updateTable('drafts').set({ state: 'ready' }).where('id', '=', draftId).execute();
  });
  return versionId;
}

describe('parity check 16: live pipeline release answers', () => {
  test('the seven always-waiting person lines answer pending_approval even with every standing kind active', async () => {
    const product = await buildProduct(app.build, { org_id, key: `parity-wait-${app.build.next()}` });
    const network = `parity-net-${app.build.next()}`;
    const wholeVenue = await buildVenue(app.build, { network });
    const venue = await buildVenue(app.build, {
      network,
      community: `comm-${app.build.next()}`,
      text_tier: 'draft_ok',
      verify_state: 'verified',
      post_route: 'api',
      reply_route: 'api',
    });
    const account = await buildAccount(app.build, { org_id, venue_id: wholeVenue.id });
    const from = await mailbox(app);
    for (const { key } of standingKinds) {
      const route = key === 'browser_post' || key === 'directory_form' ? 'browser' : 'api';
      const isMail = key === 'email_first' || key === 'email_answer';
      await buildStandingApproval(app.build, {
        org_id,
        product_id: product.id,
        venue_id: isMail ? emailVenueId : venue.id,
        kind: key,
        route,
        state: 'active',
        starts_at: app.clock.now(),
        given_at: app.clock.now(),
        given_by: people.dana.membershipId,
        mailbox_id: isMail ? from.id : null,
        account_id: isMail ? null : account.id,
        examples: json([missing, missing, missing]) as never,
      });
    }

    const prompt = await buildPrompt(app.build, {
      org_id,
      product_id: product.id,
      need: 'Check a plan set',
      state: 'active',
    });
    await buildPromptSet(app.build, {
      org_id,
      product_id: product.id,
      setting: JSON.stringify({ country: 'US', language: 'en' }),
      version: 1,
      engines: ['chatgpt', 'perplexity'],
      prompt_ids: [prompt.id],
    });
    const source = await buildProductSource(app.build, {
      org_id,
      product_id: product.id,
      kind: 'store_listing',
      store: 'google_play',
      store_item_id: `item-${app.build.next()}`,
      storefront: 'us',
    });
    await buildStoreListing(app.build, {
      org_id,
      product_id: product.id,
      store: 'google_play',
      product_source_id: source.id,
      fields: json({ short_description: 'Draw on any screen' }) as never,
    });
    const shot = await buildAsset(app.build, {
      org_id,
      product_id: product.id,
      kind: 'screenshot',
      store: 'google_play',
      demo_check_result: 'pass',
    });
    const plannedExp = await buildStoreExperiment(app.build, {
      org_id,
      product_id: product.id,
      product_source_id: source.id,
      store: 'google_play',
      element: 'screenshots',
      size_that_matters: 'Ten in a hundred more installs',
      confidence_level: 90 as never,
      variants: json([{ name: 'Variant B', asset_ids: [shot.id] }]) as never,
      state: 'planned',
    });
    const runningSource = await buildProductSource(app.build, {
      org_id,
      product_id: product.id,
      kind: 'store_listing',
      store: 'google_play',
      store_item_id: `item-${app.build.next()}`,
      storefront: 'us',
    });
    await buildStoreListing(app.build, {
      org_id,
      product_id: product.id,
      store: 'google_play',
      locale: 'de-DE',
      product_source_id: runningSource.id,
      fields: json({ short_description: 'Draw on any screen' }) as never,
    });
    const runningExp = await buildStoreExperiment(app.build, {
      org_id,
      product_id: product.id,
      product_source_id: runningSource.id,
      store: 'google_play',
      locale: 'de-DE',
      element: 'screenshots',
      size_that_matters: 'Ten in a hundred more installs',
      confidence_level: 90 as never,
      variants: json([{ name: 'Variant B', asset_ids: [shot.id] }]) as never,
      state: 'running',
    });
    await buildChatThread(app.build, { org_id, owner_identity_id: people.dana.identityId });

    const noLimits = Object.fromEntries(planLimits.map(({ key }) => [key, null])) as Record<
      PlanLimitKey,
      number | null
    >;
    await app.staff.admin.ok('plan.save', {
      key: 'solo',
      name: 'SOLO',
      limits: noLimits,
      is_offered: true,
    });
    await app.staff.admin.ok('plan.save', {
      key: 'studio',
      name: 'STUDIO',
      limits: noLimits,
      is_offered: true,
    });
    await app.staff.admin.ok('plan.assign', { org_id, plan: 'solo', reason: 'Parity check 16' });
    await app.database
      .pool('superseo_owner')
      .query(`update organizations set billing_ref = 'cus_parity', billing_state = $2 where id = $1`, [
        org_id,
        JSON.stringify(
          billingStateSchema.parse({
            environment: 'sandbox',
            customer_id: 'cus_parity',
            version: 3,
            deleted: false,
            gives: 'solo',
            applied: 'solo',
            access_until: '2027-02-13T09:00:00.000Z',
            subscription: {
              id: 'sub_parity',
              item_key: 'solo',
              per: 'month',
              state: 'active',
              period_start: '2027-01-12T09:00:00.000Z',
              period_end: '2027-02-12T09:00:00.000Z',
              renews_at: '2027-02-12T09:00:00.000Z',
              access_until: '2027-02-13T09:00:00.000Z',
              cancel_at_period_end: false,
              resumes_at: null,
              ended_at: null,
              ended_reason: null,
            },
            grants: [
              {
                id: 'gr_parity',
                plan: 'solo',
                expires_at: null,
                issued_at: '2027-01-12T09:00:00.000Z',
                source_kind: 'subscription',
                source_id: 'sub_parity',
                trial: false,
              },
            ],
            kept_at: '2027-01-12T09:00:00.000Z',
            more: {
              of_version: 3,
              seller: 'us-llc',
              has_card: true,
              price: { amount_cents: 1900, currency: 'USD', tax: 'added' },
              pending_change: null,
              price_change: null,
              unpaid: null,
              read_at: '2027-01-12T09:00:00.000Z',
            },
          }),
        ),
      ]);
    const calls: Readonly<
      Record<(typeof alwaysWaits)[number], () => ReturnType<TestApp['as']['owner']['call']>>
    > = {
      'billing.cancel': () => app.as.owner.call('billing.cancel', {}),
      'billing.plan_change': () => app.as.owner.call('billing.plan_change', { plan: 'studio' }),
      'org.data_delete': () => app.as.owner.call('org.data_delete', { data_class: 'chats' }),
      'org.delete': () => app.as.owner.call('org.delete', {}),
      'sample.set_release': () => app.as.member.call('sample.set_release', { product_id: product.id }),
      'store.experiment_start': () =>
        app.as.member.call('store.experiment_start', { experiment_id: plannedExp.id }),
      'store.experiment_stop': () =>
        app.as.member.call('store.experiment_stop', { experiment_id: runningExp.id }),
    };

    for (const op of alwaysWaits) {
      const answer = await calls[op]?.();
      expect(answer, `${op}: ${JSON.stringify(answer)}`).toMatchObject({ status: 'pending_approval' });
      if (answer?.status === 'pending_approval') {
        expect(await app.find('approvals', answer.approval.id), op).toMatchObject({
          waits_because: 'never_standing',
          standing_approval_id: null,
        });
      }
    }
  });

  test('the five releasable person lines answer pending_approval outside and released with released_under inside', async () => {
    const releasedOps: string[] = [];

    // 1. approval.request
    {
      const places = await createPlaces(app);
      const outside = await places.ask();
      expect(outside.answer.status, 'approval.request outside').toBe('pending_approval');
      const standing = await places.give();
      const inside = await places.ask();
      expect(inside.answer.status, 'approval.request waiting for second reader').toBe('pending_approval');
      const { released } = await places.readAgain(inside.version.id, standing.id, 'agreed', 'In scope');
      expect(released).toHaveLength(1);
      const again = await app.agent.operate.call('approval.request', {
        draft_version_id: inside.version.id,
      });
      expect(again, 'approval.request inside').toMatchObject({
        status: 'released',
        released_under: { standing_approval_id: standing.id, approval_id: released[0] },
      });
      releasedOps.push('approval.request');
    }

    // 2. browser.act
    {
      const forum = await buildVenue(app.build, {
        hosts: [site],
        url: `https://${site}/`,
        browser_rule: json({ may_write: true, search_fields: ['Search'] }) as never,
      });
      const product = await buildProduct(app.build, { org_id });
      const account = await buildAccount(app.build, { org_id, venue_id: forum.id });
      const task = await buildTask(app.build, {
        org_id,
        product_id: product.id,
        venue_id: forum.id,
        account_id: account.id,
        kind: 'communities.community_post',
        state: 'sending',
        route: 'browser',
      });
      const profile = await buildBrowserProfile(app.build, {
        org_id,
        account_id: account.id,
        state: 'ready',
        signed_in_origins: [`https://${site}`],
      });
      const session = await buildBrowserSession(app.build, {
        org_id,
        product_id: product.id,
        account_id: account.id,
        task_id: task.id,
        profile_id: profile.id,
        state: 'running',
        allow_list: [site],
        goal: 'The post stands at an address of this host',
      });
      const input = {
        session_id: session.id,
        address: page,
        fields: [{ name: 'Title', value: 'Pad 2 is out' }],
        control: 'Post',
      };
      const operator = app.platformAgent('operator', { productId: product.id });
      const outside = await operator.call('browser.act', input);
      expect(outside.status, 'browser.act outside').toBe('pending_approval');
      const standing = await buildStandingApproval(app.build, {
        org_id,
        product_id: product.id,
        venue_id: forum.id,
        account_id: account.id,
        kind: 'browser_post',
        route: 'browser',
        state: 'active',
        starts_at: app.clock.now(),
        examples: json([randomUUID(), randomUUID(), randomUUID()]) as never,
        given_by: people.dana.membershipId,
        given_at: app.clock.now(),
      });
      const insidePayload = {
        address: page,
        account_id: account.id,
        fields: [{ name: 'Title', value: 'Pad 2 inside' }],
        control: 'Post',
        draft_version_id: null,
      };
      const row = await buildApprovedWrite(
        app,
        { venue: forum, product, account, task },
        {
          payload: insidePayload,
          kind: 'standing',
          standing_approval_id: standing.id,
          second_reader: 'agreed',
          waits_because: null,
          expires_at: null,
          decided_by: null,
          decided_at: null,
          decided_channel: null,
          decided_session_id: null,
        },
      );
      const inside = await operator.call('browser.act', {
        session_id: session.id,
        address: page,
        fields: [{ name: 'Title', value: 'Pad 2 inside' }],
        control: 'Post',
      });
      expect(inside, 'browser.act inside').toMatchObject({
        status: 'released',
        released_under: { standing_approval_id: standing.id, approval_id: row.id },
      });
      releasedOps.push('browser.act');
    }

    // 3. thread.reply_send
    {
      const product = (await buildProduct(app.build, { org_id })).id;
      const own = await running(app, product);
      const one = await asking(app, product, own, { sort_confidence: '0.9' });
      const { version } = await answerDraft(app, product, emailVenueId, one);
      const agent = app.platformAgent('supervisor', { productId: product });
      const outside = await agent.call('thread.reply_send', { thread_id: one.thread.id });
      expect(outside.status, 'thread.reply_send outside').toBe('pending_approval');
      if (outside.status === 'pending_approval') {
        await app.as.owner.ok('approval.cancel', { approval_id: outside.approval.id });
      }
      const standing = await buildStandingApproval(app.build, {
        org_id,
        product_id: product,
        venue_id: emailVenueId,
        kind: 'email_answer',
        mailbox_id: own.from.id,
        caps: { per_day: 5 },
        scope: { campaign: null, reply_details: ['asks_question'] },
        examples: json([{}, {}, {}]) as never,
        state: 'active',
        given_by: people.dana.membershipId,
        given_at: app.clock.now(),
        starts_at: app.clock.now(),
      });
      const queued = await agent.call('thread.reply_send', { thread_id: one.thread.id });
      expect(queued.status, 'thread.reply_send waiting for second reader').toBe('pending_approval');
      const { released } = await asWorker((desk) =>
        finishReading(
          desk,
          { draft_version_id: version.id, standing_approval_id: standing.id },
          { said: 'agreed' },
        ),
      );
      expect(released).toHaveLength(1);
      const inside = await agent.call('thread.reply_send', { thread_id: one.thread.id });
      expect(inside, 'thread.reply_send inside').toMatchObject({
        status: 'released',
        released_under: { standing_approval_id: standing.id, approval_id: released[0] },
      });
      releasedOps.push('thread.reply_send');
    }

    // 4 & 5. outreach.sequence_start and outreach.note_send
    {
      const product_id = (await buildProduct(app.build, { org_id, key: `parity-out-${app.build.next()}` }))
        .id;
      const rule = { traits: ['makes sites'], roles: ['Founder'], disqualifiers: [] };
      const audience = await buildAudience(app.build, { org_id, product_id, ...rule });
      const campaign = await buildCampaign(app.build, { org_id, product_id, audience_id: audience.id });
      const from = await mailbox(app, {
        checked_at: app.clock.now(),
        opt_out_host: 'mail.codonic.example',
      });
      const lead = { campaign_id: campaign.id, audience_id: audience.id };
      const noteOutside = await noteDraft(
        app,
        product_id,
        emailVenueId,
        { mailbox_id: from.id, campaign_id: campaign.id },
        { role: 'Founder' },
        lead,
      );
      expect(
        (await app.as.member.call('outreach.note_send', { draft_version_id: noteOutside.version.id })).status,
      ).toBe('pending_approval');
      const { id: seqId } = await app.as.member.ok('outreach.sequence_create', {
        product_id,
        campaign_id: campaign.id,
        lead_kind: 'buyer',
        mailbox_id: from.id,
        cap_per_day: 2,
        opt_out_line: optOut,
        steps: [
          {
            subject: 'A question',
            body: 'Hi {{first_name}},\n\n{{personal_line}}\n\nI am the maker, and I ask: would an HTML editor help?',
          },
          { body: 'Did you see my note? I am the maker.', wait_days: 4 },
        ],
      });
      const one = await studio(app, product_id, lead, { role: 'Founder' });
      await app.as.member.ok('outreach.sequence_enroll', {
        sequence_id: seqId,
        lead_id: one.lead.id,
        personal_line: 'The ferry timetable is lovely.',
        lead_fact_id: one.fact.id,
      });
      const seqDraftId = (await app.find('sequences', seqId))?.text_draft_id ?? '';
      const seqVersionId = await markChecksPassed(seqDraftId);
      const seqOutside = await app.as.member.call('outreach.sequence_start', { sequence_id: seqId });
      expect(seqOutside.status).toBe('pending_approval');
      if (seqOutside.status === 'pending_approval') {
        await app.as.owner.ok('approval.cancel', { approval_id: seqOutside.approval.id });
      }

      const standing = await buildStandingApproval(app.build, {
        org_id,
        product_id,
        venue_id: emailVenueId,
        mailbox_id: from.id,
        kind: 'email_first',
        state: 'active',
        starts_at: app.clock.now(),
        given_at: app.clock.now(),
        given_by: people.dana.membershipId,
        examples: json([missing, missing, missing]) as never,
        caps: { per_day: 5 },
        scope: {
          campaign: campaign.id,
          lead_kind: 'buyer',
          audience_rule: { audience_id: audience.id, ...rule },
        },
      } as never);

      // sequence_start inside standing approval
      const seqQueued = await app.as.member.call('outreach.sequence_start', { sequence_id: seqId });
      expect(seqQueued.status).toBe('pending_approval');
      const seqRead = await asWorker((desk) =>
        finishReading(
          desk,
          { draft_version_id: seqVersionId, standing_approval_id: standing.id },
          { said: 'agreed' },
        ),
      );
      expect(seqRead.released).toHaveLength(1);
      expect(await app.as.member.call('outreach.sequence_start', { sequence_id: seqId })).toMatchObject({
        status: 'released',
        released_under: { standing_approval_id: standing.id, approval_id: seqRead.released[0] },
      });
      releasedOps.push('outreach.sequence_start');

      // note_send inside standing approval
      const noteInside = await noteDraft(
        app,
        product_id,
        emailVenueId,
        { mailbox_id: from.id, campaign_id: campaign.id },
        { role: 'Founder' },
        lead,
      );
      await buildLeadFact(app.build, { org_id, lead_id: noteInside.lead.id });
      const noteQueued = await app.as.member.call('outreach.note_send', {
        draft_version_id: noteInside.version.id,
      });
      expect(noteQueued.status).toBe('pending_approval');
      const noteRead = await asWorker((desk) =>
        finishReading(
          desk,
          { draft_version_id: noteInside.version.id, standing_approval_id: standing.id },
          { said: 'agreed' },
        ),
      );
      expect(noteRead.released).toHaveLength(1);
      expect(
        await app.as.member.call('outreach.note_send', { draft_version_id: noteInside.version.id }),
      ).toMatchObject({
        status: 'released',
        released_under: { standing_approval_id: standing.id, approval_id: noteRead.released[0] },
      });
      releasedOps.push('outreach.note_send');
    }

    expect(releasedOps.sort()).toEqual(canRelease);
  });
});
