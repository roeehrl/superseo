/**
 * End-to-end tests for Flows 1, 2, 3, 4, and 5 of docs/design/26-testing.md section 11:
 *   1. Understand and plan: sign in, register a product, Learner reads it, answer its questions, Planner proposes a plan.
 *   2. Coding agent OAuth + PKCE sign-in at Operate, lists tools, creates a product; open /products updates live via SSE.
 *   3. Daily queue: draft passes 8 checks, release, approve, post by hand with tagged link and follow-up check; unposted task becomes not_posted.
 *   4. MCP draft -> pending_approval -> approve in browser -> wait -> placement_record, plus Drafter draft under standing approval -> released -> wait when sent.
 *   5. API post through fake Mastodon fails once, retries reusing the same idempotency key, leaving exactly one post.
 */
import { buildDraft, buildLink } from '../../../packages/testing/src/builders/draft.ts';
import { buildCampaign, buildTask } from '../../../packages/testing/src/builders/plans.ts';
import { buildAudience, buildFact, buildProduct } from '../../../packages/testing/src/builders/product.ts';
import { buildAccount, buildVenue } from '../../../packages/testing/src/builders/venue.ts';
import { createFakeMcpClient } from '../../../packages/testing/src/fakes/mcp-client.ts';
import type { FakeGenerateRequest } from '../../../packages/testing/src/fakes/model-provider.ts';
import { json } from '../../../services/db/src/index.ts';
import { connectProvider, scriptBrowser, webPage } from '../../../services/worker/src/testing.ts';
import {
  codonic,
  days,
  endsWell,
  expect,
  hours,
  minutes,
  origins,
  type Platform,
  people,
  pickAccount,
  type Someone,
  test,
} from './support/index.ts';

const mastodonHost = 'social.example';
const mastodonToken = 'fake-mastodon-token-flow-secret';
const mastodonAccountId = '42';

interface MastodonPostCall {
  readonly key: string | null;
  readonly body: Record<string, unknown>;
}

interface StoredMastodonPost {
  readonly id: string;
  readonly url: string;
  readonly text: string;
  readonly created_at: string;
}

interface FakeMastodonState {
  failuresLeft: number;
  nextId: number;
  calls: MastodonPostCall[];
  posts: StoredMastodonPost[];
}

function createFakeMastodonState(): FakeMastodonState {
  return { failuresLeft: 0, nextId: 1001, calls: [], posts: [] };
}

function resetMastodon(state: FakeMastodonState, failuresLeft = 0): void {
  state.failuresLeft = failuresLeft;
  state.nextId = 1001;
  state.calls = [];
  state.posts = [];
}

function mastodonFetch(state: FakeMastodonState): typeof fetch {
  return async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    if (url.hostname !== mastodonHost) {
      return Response.json({ error: 'not_found' }, { status: 404 });
    }
    if (request.method === 'GET' && url.pathname === '/api/v1/accounts/verify_credentials') {
      return Response.json({ id: mastodonAccountId, username: 'codonic', acct: 'codonic' });
    }
    if (request.method === 'GET' && url.pathname === '/api/v2/search') {
      return Response.json({ statuses: [] });
    }
    if (request.method === 'GET' && url.pathname === '/api/v1/notifications') {
      return Response.json([]);
    }
    if (request.method === 'GET' && url.pathname === `/api/v1/accounts/${mastodonAccountId}/statuses`) {
      return Response.json(
        state.posts.map((post) => ({
          id: post.id,
          url: post.url,
          uri: post.url,
          created_at: post.created_at,
          in_reply_to_id: null,
          visibility: 'public',
          content: `<p>${post.text}</p>`,
          spoiler_text: '',
          account: { id: mastodonAccountId, username: 'codonic', acct: 'codonic' },
        })),
      );
    }
    const sourceMatch = /^\/api\/v1\/statuses\/([^/]+)\/source$/.exec(url.pathname);
    if (request.method === 'GET' && sourceMatch !== null) {
      const found = state.posts.find((post) => post.id === sourceMatch[1]);
      if (found === undefined) return Response.json({ error: 'Record not found' }, { status: 404 });
      return Response.json({ id: found.id, text: found.text, spoiler_text: '' });
    }
    if (request.method === 'POST' && url.pathname === '/api/v1/statuses') {
      const key = request.headers.get('idempotency-key');
      const raw = await request.text();
      const body = raw === '' ? {} : (JSON.parse(raw) as Record<string, unknown>);
      state.calls.push({ key, body });
      if (state.failuresLeft > 0) {
        state.failuresLeft -= 1;
        return Response.json({ error: 'temporarily unavailable' }, { status: 503 });
      }
      const id = String(state.nextId);
      state.nextId += 1;
      const postUrl = `https://${mastodonHost}/@codonic/${id}`;
      const text = typeof body.status === 'string' ? body.status : '';
      state.posts.push({
        id,
        url: postUrl,
        text,
        created_at: new Date('2027-01-12T09:30:00Z').toISOString(),
      });
      return Response.json({ id, url: postUrl });
    }
    return Response.json({ error: 'not_found' }, { status: 404 });
  };
}

/** Scripts the same fake answer on both providers so fallback or provider-separation rules both match. */
function scriptBoth(
  platform: Platform,
  task: string,
  answer: Parameters<Platform['fakes']['model']['anthropic']['script']>[1],
): void {
  platform.fakes.model.anthropic.script(task, answer);
  platform.fakes.model.gemini.script(task, answer);
}

function scriptPassingGuardrails(platform: Platform): void {
  scriptBoth(platform, 'guard.claims', { output: { claims: [] } });
  scriptBoth(platform, 'reviewer.check', { output: { result: 'pass', problems: [] } });
  scriptBoth(platform, 'reviewer.second', {
    output: { answer: 'agree', reason: 'Clean text inside scope.', words: [] },
  });
}

function scriptLearnerAndOrchestrator(
  platform: Platform,
  options: {
    readonly sourceUrl: string;
    readonly fallbackSourceId: () => string;
    readonly oneLine: string;
    readonly description: string;
    readonly questions: readonly { question: string; claim: string; choices: readonly string[] }[];
  },
): void {
  scriptBoth(platform, 'orchestrator.turn', { text: 'No organization-level change needed.' });
  scriptBoth(platform, 'supervisor.step', { text: 'Waiting for the next step.' });
  scriptBoth(platform, 'learner.read', {
    text: `${options.oneLine} Read from ${options.sourceUrl}.`,
  });
  const profileAnswer = (request: FakeGenerateRequest) => {
    const serialized = JSON.stringify(request.messages);
    const uuidPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
    const fromCallback = options.fallbackSourceId();
    const section = serialized.slice(serialized.indexOf("The product's sources"));
    const sourceId = fromCallback !== '' ? fromCallback : (section.match(uuidPattern)?.[0] ?? '');
    return {
      output: {
        proposed_type: 'business_platform',
        type_reasons: 'It is sold as a web application for teams.',
        other_type: null,
        one_line: options.oneLine,
        one_line_from: [{ source_id: sourceId, place: options.sourceUrl }],
        description: options.description,
        description_from: [{ source_id: sourceId, place: options.sourceUrl }],
        audiences: [
          {
            name: 'Independent studios',
            description: 'Small teams that track their own notes.',
            written_from: [{ source_id: sourceId, place: options.sourceUrl }],
          },
        ],
        pricing: '',
        surfaces: ['search', 'communities'],
        claims: [
          {
            claim: options.oneLine,
            source_id: sourceId,
            place: options.sourceUrl,
            evidence: {
              from: 'page',
              source: options.sourceUrl,
              read_at: platform.app.clock.now().toISOString(),
              quote: options.oneLine,
            },
          },
        ],
        gaps: ['Pricing is not published on the home page.'],
        questions: options.questions.map((question) => ({
          question: question.question,
          claim: question.claim,
          choices: [...question.choices],
        })),
        confidence: 0.85,
        sources_read: [sourceId],
        not_read: [],
      },
    };
  };
  scriptBoth(platform, 'learner.profile', profileAnswer);
}

async function authorizeMcpClient(
  open: (someone: Someone | null, options?: { at?: string }) => Promise<import('@playwright/test').Page>,
  platform: Platform,
  someone: Someone,
) {
  const redirectUri = 'http://127.0.0.1:53682/callback';
  const agent = createFakeMcpClient({
    url: `${origins.api}/mcp`,
    fetch: platform.fetch,
    clock: platform.app.clock,
    ids: platform.app.main.api.ids,
    name: 'Flow Coding Agent',
    redirectUri,
    scope: 'superseo.operate',
    async openBrowser(address) {
      const authPage = await open(someone, { at: '/settings/operations' });
      try {
        await authPage.goto(address);
        await expect(authPage.getByRole('heading', { level: 1 })).toHaveText(
          'A coding agent wants to work in Codonic as you.',
        );
        const back = authPage.waitForRequest((request) => request.url().startsWith(redirectUri));
        await authPage.getByRole('button', { name: /Approve at Operate/ }).click();
        return (await back).url();
      } finally {
        await authPage.close();
      }
    },
  });
  await agent.signIn('superseo.operate');
  return agent;
}

function structuredOf(answer: {
  structuredContent?: Readonly<Record<string, unknown>>;
}): Record<string, unknown> {
  const body = answer.structuredContent;
  if (body === undefined) throw new Error('MCP tool returned no structuredContent');
  return body as Record<string, unknown>;
}

function requireVersionId(versionId: string | null): string {
  if (versionId === null) throw new Error('draft.save returned no version_id');
  return versionId;
}

async function connectMastodon(platform: Platform, productVenueId: string) {
  const connectionId = await connectProvider(platform.app, {
    org_id: codonic.id,
    provider: 'mastodon',
    credential: { access_token: mastodonToken },
    values: {
      host: mastodonHost,
      external_id: mastodonAccountId,
      external_name: `@codonic@${mastodonHost}`,
      scopes: ['read', 'write:statuses'],
      can_write: true,
    },
  });
  const account = await buildAccount(platform.app.build, {
    org_id: codonic.id,
    venue_id: productVenueId,
    connection_id: connectionId,
    handle: 'codonic',
    label: `@codonic@${mastodonHost}`,
    owner_id: people.dana.membershipId,
    standing: 'good',
    created_on: '2026-10-01',
    first_used_at: platform.app.build.at(-days(60)),
  });
  return { connectionId, account };
}

test('flow 1: sign in, register a product, Learner reads it, answer questions, Planner proposes a plan', async ({
  open,
  platform,
}) => {
  const siteUrl = 'https://kilnnotes.example/';
  const oneLine = 'A local-first notebook for ceramicists.';
  const planTitle = 'Publish a weekly build note on Bluesky';
  const planReason = 'Small studio owners read short weekly progress logs on Bluesky.';
  const venue = await buildVenue(platform.app.build, {
    network: 'bluesky',
    name: 'Bluesky',
    url: 'https://bsky.app',
    hosts: ['bsky.app'],
    text_tier: 'draft_ok',
    post_route: 'api',
    reply_route: 'api',
    verify_state: 'verified',
  });

  const browser = scriptBrowser(platform.app, () => ({ tree: `document "${oneLine}"` }));
  const siteOrigin = siteUrl.replace(/\/+$/, '');
  const siteHtml = `<html><body><h1>Kiln Notes</h1><p>${oneLine}</p></body></html>`;
  browser.serve(siteOrigin, webPage(siteOrigin, siteHtml));
  browser.serve(siteUrl, webPage(siteUrl, siteHtml));

  let registeredSourceId = '';
  scriptLearnerAndOrchestrator(platform, {
    sourceUrl: siteUrl,
    fallbackSourceId: () => registeredSourceId,
    oneLine,
    description: 'Kiln Notes stores firing schedules and glaze logs locally.',
    questions: [
      {
        question: 'What is the price of Kiln Notes?',
        claim: 'pricing',
        choices: ['Free', 'Paid'],
      },
    ],
  });
  scriptBoth(platform, 'auditor.check', { output: { findings: [] } });
  scriptBoth(platform, 'researcher.search', { text: 'No external pages needed.' });
  scriptBoth(platform, 'researcher.report', {
    output: {
      findings: [],
      not_found: [{ question: 'Public pricing expectations', tried: 'No pricing page is published yet.' }],
      unread: [],
    },
  });
  scriptBoth(platform, 'planner.plan', {
    output: {
      items: [
        {
          item_id: null,
          title: planTitle,
          detail: 'Share one tested firing-log lesson each week.',
          surface: 'communities',
          audience_id: null,
          venue_id: venue.id,
          route: 'api',
          text_tier: 'draft_ok',
          standing_kind: 'post_api',
          reasoning: planReason,
          knowledge_item_ids: [],
          lesson_ids: [],
          rejected_alternatives: [{ what: 'Paid ads', why: 'Too early before pricing is confirmed.' }],
          confidence: 'low',
          gates: [],
          lead_time_days: 0,
          effort_minutes: 10,
          how_we_will_know: 'Tagged link clicks and replies on each note.',
          cost_cents: 0,
          needs_new_connection: false,
          is_optional: false,
          after: [],
          open_question: null,
        },
      ],
      withdrawn: [],
      left_out: [],
      research_needed: [],
    },
  });

  // Dana signs in with Google.
  const page = await open(null, { at: '/sign-in' });
  await page.getByRole('button', { name: /Google/ }).click();
  await pickAccount(page, people.dana);
  await expect(page).not.toHaveURL(/sign-in/);

  // Register a new product from Onboard1Register.
  await page.goto('/products/new');
  await page.getByTestId('field-name').fill('Kiln Notes');
  await page.getByTestId('field-links').fill(siteUrl);
  await page.getByTestId('links-add').click();
  await expect(page.getByTestId('source-row-1')).toContainText('Reachable');
  const registeredResponse = page.waitForResponse(
    (response) => response.url().includes('/v1/product/register') && response.status() === 200,
  );
  await page.getByTestId('register-submit').click();
  const registeredBody = (await (await registeredResponse).json()) as {
    data: { product: { key: string; id: string }; sources: { id: string }[] };
  };
  registeredSourceId = registeredBody.data.sources[0]?.id ?? '';
  const productKey = registeredBody.data.product.key;
  const productId = registeredBody.data.product.id;

  await expect(page).toHaveURL(new RegExp(`/p/${productKey}/setup/learn`));
  await platform.settle();

  // Answer the Learner's question on Onboard3Profile and confirm the profile.
  await page.goto(`/p/${productKey}/setup/profile`);
  const profileRead = await platform.app.as.owner.ok('product.profile_get', { product_id: productId });
  const firstQuestionId = profileRead.open_questions[0]?.id;
  if (firstQuestionId === undefined) throw new Error('Learner proposed no open question');
  await expect(page.getByTestId(`question-${firstQuestionId}`)).toContainText(
    'What is the price of Kiln Notes?',
  );
  await page.getByTestId(`question-input-${firstQuestionId}`).fill('Free for personal use.');
  await page.getByTestId(`question-submit-${firstQuestionId}`).click();
  await expect(page.getByTestId(`question-${firstQuestionId}`)).toContainText('Free for personal use.');

  await page.getByTestId('profile-confirm').click();
  await expect(page.getByTestId('confirm')).toBeVisible();
  await page.getByTestId('confirm-yes').click();
  await expect(page).toHaveURL(new RegExp(`/p/${productKey}/setup/plan`));
  // Two 30s supervisor wakes run after profile confirmation: lookAround (auditor+researcher), then planner.
  await platform.advance(minutes(2), 30_000);
  await platform.settle();
  await expect(page.getByText(planTitle)).toBeVisible();

  // At the narrow end of desktop, all five steps must fit beside the docked Companion.
  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 1218, height: 823 });
  await page.getByTestId('companion-launcher').click();
  const companion = page.getByTestId('companion-surface');
  await expect(companion).toBeVisible();
  const steps = page.getByRole('navigation', { name: 'Steps of setting a product up' });
  const lastStep = steps.getByText('Connect what the plan needs');
  await expect(lastStep).toBeInViewport({ ratio: 1 });
  await expect
    .poll(async () => {
      const panel = await companion.boundingBox();
      const label = await lastStep.boundingBox();
      return panel && label && label.x + label.width <= panel.x;
    })
    .toBe(true);
  await page.getByTestId('companion-minimize').click();
  if (originalViewport) await page.setViewportSize(originalViewport);

  await page.getByRole('button', { name: new RegExp(`^Accept.*${planTitle}`) }).click();
  await expect.poll(async () => (await platform.app.find('products', productId))?.state).toBe('planned');
  await platform.settle();

  // Check ProductProfile and ProductPlan show the profile and the plan with reasons.
  await page.goto(`/p/${productKey}/profile`);
  await expect(page.getByTestId('profile')).toContainText(oneLine);
  await expect(page.getByTestId('profile').getByTestId('type-reasons')).toContainText(
    'sold as a web application',
  );
  await expect(page.getByTestId(`question-${firstQuestionId}`)).toContainText('Free for personal use.');

  await page.goto(`/p/${productKey}/plan`);
  await expect(page.getByTestId('record')).toContainText(planTitle);
  await expect(page.getByTestId('record')).toContainText(planReason);

  await endsWell(platform, {
    operations: [
      'product.register',
      'product.question_answer',
      'product.profile_confirm',
      'plan.item_propose',
    ],
    events: [
      'product.registered',
      'product.profile_proposed',
      'product.profile_confirmed',
      'plan_item.proposed',
    ],
    tasks: ['learner.read', 'learner.profile', 'planner.plan'],
    secrets: [],
  });
});

test('flow 2: coding agent signs in with OAuth + PKCE at Operate and creates a product seen live over SSE', async ({
  open,
  platform,
}) => {
  const siteUrl = 'https://agentmade.example/';
  const oneLine = 'A CLI tool created through an authorized coding agent.';
  const browser = scriptBrowser(platform.app, () => ({ tree: `document "${oneLine}"` }));
  browser.serve(siteUrl, webPage(siteUrl, `<html><body><p>${oneLine}</p></body></html>`));

  let registeredSourceId = '';
  scriptLearnerAndOrchestrator(platform, {
    sourceUrl: siteUrl,
    fallbackSourceId: () => registeredSourceId,
    oneLine,
    description: 'Agent Made demonstrates live SSE updates on the open products screen.',
    questions: [],
  });

  // Leave Dana's /products page open before the agent registers the product.
  const productsPage = await open(people.dana, { at: '/products' });
  await expect(productsPage.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(productsPage.getByTestId('product-agent-made')).toHaveCount(0);
  await productsPage.evaluate(() => {
    (window as unknown as { __flow2SameDocument: boolean }).__flow2SameDocument = true;
  });

  const agent = await authorizeMcpClient(open, platform, people.dana);
  const tools = await agent.listTools();
  expect(tools.map((tool) => tool.name)).toContain('superseo_product_register');

  const registered = await agent.callTool('superseo_product_register', {
    name: 'Agent Made',
    links: [siteUrl],
    idempotency_key: 'flow-2-agent-made',
  });
  expect(registered.isError ?? false).toBe(false);
  const payload = structuredOf(registered);
  expect(payload.status).toBe('ok');
  const data = payload.data as { product: { sources: { id: string }[] } };
  registeredSourceId = data.product.sources[0]?.id ?? '';

  // The new product card arrives on the already-open /products page without reloading.
  await expect(productsPage.getByTestId('product-agent-made')).toBeVisible();
  await expect(productsPage.getByTestId('product-agent-made')).toContainText('Agent Made');
  const sameDocument = await productsPage.evaluate(
    () => (window as unknown as { __flow2SameDocument?: boolean }).__flow2SameDocument === true,
  );
  expect(sameDocument).toBe(true);

  const secrets = [
    ...(agent.tokens?.access_token === undefined ? [] : [agent.tokens.access_token]),
    ...(agent.tokens?.refresh_token === undefined ? [] : [agent.tokens.refresh_token]),
  ];
  await endsWell(platform, {
    operations: ['mcp.login_approve', 'product.register'],
    events: ['login.approved', 'product.registered'],
    tasks: ['learner.read', 'learner.profile'],
    secrets,
  });
});

test('flow 3: daily queue post by hand with tagged link and follow-up check, plus unposted task ending not_posted', async ({
  open,
  platform,
}) => {
  scriptPassingGuardrails(platform);
  const { build } = platform.app;
  const product = await buildProduct(build, {
    org_id: codonic.id,
    key: 'kiln',
    name: 'Kiln',
    state: 'planned',
  });
  const audience = await buildAudience(build, {
    org_id: codonic.id,
    product_id: product.id,
    name: 'Static site builders',
    state: 'confirmed',
  });
  const campaign = await buildCampaign(build, {
    org_id: codonic.id,
    product_id: product.id,
    audience_id: audience.id,
    name: 'Kiln Launch',
    state: 'active',
  });
  const hnVenue = await buildVenue(build, {
    network: 'hacker_news',
    name: 'Hacker News',
    url: 'https://news.ycombinator.com',
    hosts: ['news.ycombinator.com'],
    text_tier: 'draft_ok',
    post_route: 'by_hand',
    reply_route: 'by_hand',
    stale_after_hours: 48,
    verify_state: 'verified',
  });
  const githubVenue = await buildVenue(build, {
    network: 'github',
    name: 'Awesome List',
    url: 'https://github.com/codonic/awesome-list',
    hosts: ['github.com'],
    text_tier: 'draft_ok',
    post_route: 'pull_request',
    reply_route: 'pull_request',
    verify_state: 'verified',
  });
  const githubAccount = await buildAccount(build, {
    org_id: codonic.id,
    venue_id: githubVenue.id,
    handle: 'kiln-maker',
    owner_id: people.dana.membershipId,
    standing: 'good',
    created_on: '2026-10-01',
    first_used_at: build.at(-days(60)),
  });
  const fact = await buildFact(build, {
    org_id: codonic.id,
    product_id: product.id,
    statement: 'Kiln exports static HTML with zero runtime dependencies.',
    state: 'confirmed',
    confirmed_by: people.dana.membershipId,
    confirmed_at: build.at(-days(10)),
  });

  const postedUrl = 'https://news.ycombinator.com/item?id=420001';
  const browser = scriptBrowser(platform.app, () => ({ tree: 'document "Kiln launch thread"' }));
  browser.serve(postedUrl, webPage(postedUrl, '<html><body><p>Kiln exports static HTML.</p></body></html>'));

  const taskPosted = await buildTask(build, {
    org_id: codonic.id,
    product_id: product.id,
    campaign_id: campaign.id,
    venue_id: hnVenue.id,
    kind: 'communities.community_reply',
    title: 'Share Kiln on Hacker News',
    reason: 'Readers asked for a zero-dependency static exporter.',
    state: 'needs_person',
    queue_group: 'post_by_hand',
    route: 'by_hand',
    text_tier: 'draft_ok',
    needs_person_at: build.at(),
    window_ends_at: build.at(days(2)),
  });
  const taggedLink = await buildLink(build, {
    org_id: codonic.id,
    product_id: product.id,
    campaign_id: campaign.id,
    task_id: taskPosted.id,
    tag: 'pl_flow3',
    destination: 'https://kiln.example/guide',
    url: 'https://kiln.example/guide?utm_source=hacker_news&utm_medium=post&utm_content=pl_flow3',
  });
  const taskUnposted = await buildTask(build, {
    org_id: codonic.id,
    product_id: product.id,
    campaign_id: campaign.id,
    venue_id: hnVenue.id,
    kind: 'communities.community_reply',
    title: 'Follow-up thread on Hacker News',
    reason: 'Optional follow-up before the thread goes stale.',
    state: 'needs_person',
    queue_group: 'post_by_hand',
    route: 'by_hand',
    text_tier: 'draft_ok',
    needs_person_at: build.at(),
    window_ends_at: build.at(hours(24)),
  });
  const taskLater = await buildTask(build, {
    org_id: codonic.id,
    product_id: product.id,
    campaign_id: campaign.id,
    venue_id: hnVenue.id,
    title: 'Next week community note',
    reason: 'Campaign continues even when optional by-hand tasks are skipped or expire.',
    state: 'scheduled',
    due_date: build.at(days(4)).toISOString().slice(0, 10),
  });

  // Save a draft via the real API so all 8 checks execute.
  const savedDraft = await platform.app.as.owner.ok('draft.save', {
    product_id: product.id,
    task_id: taskPosted.id,
    venue_id: hnVenue.id,
    kind: 'text',
    title: 'Kiln static export note',
    body: 'I built Kiln. Kiln exports static HTML with zero runtime dependencies.',
    language: 'en',
    facts_used: [{ claim: 'Kiln exports static HTML with zero runtime dependencies.', fact_id: fact.id }],
    has_disclosure: true,
  });
  await platform.settle();

  const savedDraftVersionId = requireVersionId(savedDraft.version_id);
  const checks = await platform.app.owner.transaction(
    { kind: 'job', app: 'app' },
    (trx) =>
      trx
        .selectFrom('guardrail_checks')
        .select(['check_key', 'result'])
        .where('org_id', '=', codonic.id)
        .where('draft_version_id', '=', savedDraftVersionId)
        .execute(),
    { readOnly: true },
  );
  expect(checks).toHaveLength(8);
  expect(checks.every((check) => check.result === 'pass')).toBe(true);

  // Release + approve a pull-request draft through ApprovalDetail (by_hand itself never has an approval).
  const releaseDraft = await platform.app.as.owner.ok('draft.save', {
    product_id: product.id,
    venue_id: githubVenue.id,
    account_id: githubAccount.id,
    kind: 'text',
    title: 'Add Kiln to awesome-list',
    body: 'I built Kiln. Kiln exports static HTML with zero runtime dependencies.',
    language: 'en',
    facts_used: [{ claim: 'Kiln exports static HTML with zero runtime dependencies.', fact_id: fact.id }],
    has_disclosure: true,
  });
  await platform.settle();
  const requested = await platform.app.as.owner.call('approval.request', {
    draft_version_id: requireVersionId(releaseDraft.version_id),
    account_id: githubAccount.id,
    route: 'pull_request',
  });
  expect(requested.status).toBe('pending_approval');
  if (requested.status !== 'pending_approval') throw new Error('Expected pending_approval');

  const page = await open(people.dana, { at: `/approvals/${requested.approval.id}` });
  await expect(page.getByTestId('fingerprint')).toBeVisible();
  await page.getByTestId('approve-now').click();
  await expect(page.getByTestId('confirm')).toBeVisible();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('ended')).toBeVisible();

  // Dana posts taskPosted by hand on /today and records the placement.
  await page.goto('/today');
  await expect(page.getByTestId(`task-${taskPosted.id}`)).toBeVisible();
  await page.getByTestId(`posted-${taskPosted.id}`).click();
  await page.getByTestId('ask-url').fill(postedUrl);
  await page.getByTestId('ask-act').click();
  await expect(page.getByTestId('told')).toBeVisible();
  await expect(page.getByTestId(`task-${taskPosted.id}`)).toHaveCount(0);

  const placement = await platform.app.owner.transaction(
    { kind: 'job', app: 'app' },
    (trx) =>
      trx
        .selectFrom('placements')
        .selectAll()
        .where('org_id', '=', codonic.id)
        .where('task_id', '=', taskPosted.id)
        .executeTakeFirstOrThrow(),
    { readOnly: true },
  );
  expect(placement.url).toBe(postedUrl);
  expect(placement.next_check_at).not.toBeNull();
  const linked = await platform.app.find('links', taggedLink.id);
  expect(linked?.placement_id).toBe(placement.id);

  // Move clock past taskUnposted's window in one step (like billing.spec.ts) so unconfigured daily platform
  // cron jobs do not retry to exhaustion across 100 half-hour ticks.
  await platform.advance(hours(50), hours(50));
  expect((await platform.app.find('tasks', taskUnposted.id))?.state).toBe('not_posted');
  expect((await platform.app.find('tasks', taskLater.id))?.state).toBe('scheduled');
  expect((await platform.app.find('campaigns', campaign.id))?.state).toBe('active');
  await page.goto('/today');
  await expect(page.getByTestId(`not-posted-${taskUnposted.id}`)).toBeVisible();

  await endsWell(platform, {
    operations: ['draft.save', 'approval.request', 'approval.give', 'placement.record'],
    events: ['approval.requested', 'approval.approved', 'placement.recorded', 'task.not_posted'],
    tasks: ['guard.claims', 'reviewer.check'],
    secrets: [],
  });
});

test.describe('flows 4 and 5 with fake Mastodon', () => {
  const mastodon = createFakeMastodonState();
  test.use({ platformOptions: { outside: mastodonFetch(mastodon) } });

  test.beforeEach(() => {
    resetMastodon(mastodon, 0);
  });

  test('flow 4: MCP draft -> pending_approval -> browser approve -> wait -> placement_record, plus standing approval release', async ({
    open,
    platform,
  }) => {
    scriptPassingGuardrails(platform);
    const { build } = platform.app;
    const product = await buildProduct(build, {
      org_id: codonic.id,
      key: 'pad',
      name: 'Pad',
      state: 'planned',
    });
    const mastodonVenue = await buildVenue(build, {
      network: 'mastodon',
      name: 'Mastodon',
      url: `https://${mastodonHost}`,
      hosts: [mastodonHost],
      text_tier: 'draft_ok',
      post_route: 'api',
      reply_route: 'api',
      verify_state: 'verified',
    });
    const githubVenue = await buildVenue(build, {
      network: 'github',
      name: 'Directory List',
      url: 'https://github.com/codonic/list',
      hosts: ['github.com'],
      text_tier: 'draft_ok',
      post_route: 'pull_request',
      reply_route: 'pull_request',
      verify_state: 'verified',
    });
    const { account: mastodonAccount } = await connectMastodon(platform, mastodonVenue.id);
    const githubAccount = await buildAccount(build, {
      org_id: codonic.id,
      venue_id: githubVenue.id,
      handle: 'pad-maker',
      owner_id: people.dana.membershipId,
      standing: 'good',
      created_on: '2026-10-01',
      first_used_at: build.at(-days(60)),
    });
    const fact = await buildFact(build, {
      org_id: codonic.id,
      product_id: product.id,
      statement: 'Pad stores checklists on the device.',
      state: 'confirmed',
      confirmed_by: people.dana.membershipId,
      confirmed_at: build.at(-days(15)),
    });
    const manualTask = await buildTask(build, {
      org_id: codonic.id,
      product_id: product.id,
      venue_id: githubVenue.id,
      kind: 'oss.list_submission',
      title: 'Submit Pad to directory list',
      reason: 'Directory entry prepared via MCP.',
      state: 'needs_person',
      queue_group: 'post_by_hand',
      route: 'pull_request',
      text_tier: 'draft_ok',
      needs_person_at: build.at(),
      window_ends_at: build.at(days(3)),
    });

    const agent = await authorizeMcpClient(open, platform, people.dana);

    // Part A: coding agent saves draft -> pending_approval -> Dana approves in browser -> wait -> placement_record.
    const saved = await agent.callTool('superseo_draft_save', {
      product_id: product.id,
      task_id: manualTask.id,
      venue_id: githubVenue.id,
      title: 'Pad directory entry',
      body: 'I built Pad. Pad stores checklists on the device.',
      language: 'en',
      idempotency_key: 'flow-4-draft-save',
    });
    expect(saved.isError ?? false).toBe(false);
    const savedPayload = structuredOf(saved);
    const savedData = savedPayload.data as {
      saved: boolean;
      draft: { draft_id: string; version_id: string };
    };
    expect(savedData.saved).toBe(true);
    await platform.settle();

    const pendingRelease = await agent.callTool('superseo_release_request', {
      what: 'draft',
      draft_version_id: savedData.draft.version_id,
      account_id: githubAccount.id,
      route: 'pull_request',
      idempotency_key: 'flow-4-release-manual',
    });
    expect(pendingRelease.isError ?? false).toBe(false);
    const pendingPayload = structuredOf(pendingRelease);
    expect(pendingPayload.status).toBe('pending_approval');
    const pendingApproval = pendingPayload.approval as { id: string };

    const approvalPage = await open(people.dana, { at: `/approvals/${pendingApproval.id}` });
    await expect(approvalPage.getByTestId('fingerprint')).toBeVisible();
    await approvalPage.getByTestId('approve-now').click();
    await approvalPage.getByTestId('confirm-yes').click();
    await expect(approvalPage.getByTestId('ended')).toBeVisible();
    await platform.settle();

    const waitedManual = structuredOf(
      await agent.wait({ kind: 'approval', id: pendingApproval.id, until: 'settled' }),
    );
    expect(waitedManual.data).toMatchObject({ settled: true, state: 'approved' });
    await expect(approvalPage.getByTestId('ended')).toBeVisible();

    const prUrl = 'https://github.com/codonic/list/pull/12';
    const recorded = await agent.callTool('superseo_placement_record', {
      task_id: manualTask.id,
      url: prUrl,
      idempotency_key: 'flow-4-placement-record',
    });
    expect(recorded.isError ?? false).toBe(false);
    const recordedData = structuredOf(recorded).data as {
      id?: string;
      placement?: { id?: string };
    };
    expect(recordedData.id ?? recordedData.placement?.id).toBeTruthy();

    // Part B: Drafter-written draft inside an active standing approval -> released -> advance past hold -> wait returns used.
    const examples: string[] = [];
    for (let i = 1; i <= 3; i += 1) {
      const { version } = await buildDraft(build, {
        org_id: codonic.id,
        product_id: product.id,
        venue_id: mastodonVenue.id,
        text_kind: 'weekly_note',
        body: `Pad stores checklists on the device. Note ${i}.`,
        fact_ids: [fact.id],
      });
      examples.push(version.id);
    }
    const proposed = await platform.app.as.member.ok('standing.propose', {
      product_id: product.id,
      kind: 'post_api',
      venue_id: mastodonVenue.id,
      account_id: mastodonAccount.id,
      scope: { text_kinds: ['weekly_note'], campaign_id: null },
      caps: { per_day: 1, per_week: 3 },
      budget_cents: 500,
      hold_minutes: 30,
      reason: 'Weekly product notes on Mastodon.',
      examples,
    });
    const standingId = proposed.standing_approval.id;
    await platform.app.as.owner.ok('standing.give', {
      standing_approval_id: standingId,
      fingerprint: proposed.standing_approval.fingerprint,
    });

    const drafterDraft = await build.row('drafts', {
      org_id: codonic.id,
      product_id: product.id,
      venue_id: mastodonVenue.id,
      account_id: mastodonAccount.id,
      text_kind: 'weekly_note',
      state: 'ready',
      title: 'Weekly Pad update',
    });
    const drafterVersion = await build.row('draft_versions', {
      org_id: codonic.id,
      draft_id: drafterDraft.id,
      version: 1,
      author_kind: 'platform_agent',
      author_agent_type: 'drafter',
      author_provider: 'anthropic',
      body: 'I built Pad. Weekly note: Pad stores checklists on the device.',
      has_disclosure: true,
      check_state: 'not_run',
      facts_used: json([{ claim: 'Pad stores checklists on the device.', fact_id: fact.id }]) as never,
    });
    await platform.worker.add('draft.run_checks', {
      org_id: codonic.id,
      draft_version_id: drafterVersion.id,
    });
    await platform.settle();

    // First ask starts the second reader; once settled, the standing approval releases it.
    await agent.callTool('superseo_release_request', {
      what: 'draft',
      draft_version_id: drafterVersion.id,
      account_id: mastodonAccount.id,
      route: 'api',
      idempotency_key: 'flow-4-release-standing-1',
    });
    await platform.settle();

    const releasedPayload = structuredOf(
      await agent.callTool('superseo_release_request', {
        what: 'draft',
        draft_version_id: drafterVersion.id,
        account_id: mastodonAccount.id,
        route: 'api',
        idempotency_key: 'flow-4-release-standing-2',
      }),
    );
    expect(releasedPayload.status).toBe('released');
    const releasedUnder = releasedPayload.released_under as {
      standing_approval_id: string;
      approval_id: string;
      leaves_at: string;
    };
    expect(releasedUnder.standing_approval_id).toBe(standingId);
    expect(mastodon.posts).toHaveLength(0);

    // Advance past the 30-minute hold so the sender posts to Mastodon.
    await platform.advance(minutes(35), minutes(5));
    expect(mastodon.posts).toHaveLength(1);

    const waitedStanding = structuredOf(
      await agent.wait({ kind: 'approval', id: releasedUnder.approval_id, until: 'end' }),
    );
    expect(waitedStanding.data).toMatchObject({ settled: true, state: 'used' });

    await approvalPage.goto(`/approvals/${releasedUnder.approval_id}`);
    await expect(approvalPage.getByTestId('went-out')).toBeVisible();
    await expect(approvalPage.getByTestId('placement')).toContainText(mastodon.posts[0]?.url ?? '');

    const secrets = [
      mastodonToken,
      ...(agent.tokens?.access_token === undefined ? [] : [agent.tokens.access_token]),
      ...(agent.tokens?.refresh_token === undefined ? [] : [agent.tokens.refresh_token]),
    ];
    await endsWell(platform, {
      operations: [
        'mcp.login_approve',
        'draft.save',
        'approval.request',
        'approval.give',
        'placement.record',
        'standing.propose',
        'standing.give',
      ],
      events: [
        'login.approved',
        'approval.requested',
        'approval.approved',
        'placement.recorded',
        'standing.given',
        'standing.released',
      ],
      tasks: ['guard.claims', 'reviewer.check', 'reviewer.second'],
      secrets,
    });
  });

  test('flow 5: API post fails once, worker retries reusing the same idempotency key, leaving 1 post', async ({
    open,
    platform,
  }) => {
    resetMastodon(mastodon, 1);
    scriptPassingGuardrails(platform);
    const { build } = platform.app;
    const product = await buildProduct(build, {
      org_id: codonic.id,
      key: 'hopsesh',
      name: 'hopsesh',
      state: 'planned',
    });
    const mastodonVenue = await buildVenue(build, {
      network: 'mastodon',
      name: 'Mastodon',
      url: `https://${mastodonHost}`,
      hosts: [mastodonHost],
      text_tier: 'draft_ok',
      post_route: 'api',
      reply_route: 'api',
      verify_state: 'verified',
    });
    const { account } = await connectMastodon(platform, mastodonVenue.id);
    const fact = await buildFact(build, {
      org_id: codonic.id,
      product_id: product.id,
      statement: 'hopsesh moves a coding session over SSH.',
      state: 'confirmed',
      confirmed_by: people.dana.membershipId,
      confirmed_at: build.at(-days(7)),
    });

    const savedDraft = await platform.app.as.owner.ok('draft.save', {
      product_id: product.id,
      venue_id: mastodonVenue.id,
      account_id: account.id,
      kind: 'text',
      title: 'SSH session handoff',
      body: 'I built hopsesh. hopsesh moves a coding session over SSH.',
      language: 'en',
      facts_used: [{ claim: 'hopsesh moves a coding session over SSH.', fact_id: fact.id }],
      has_disclosure: true,
    });
    await platform.settle();

    const requested = await platform.app.as.owner.call('approval.request', {
      draft_version_id: requireVersionId(savedDraft.version_id),
      account_id: account.id,
      route: 'api',
    });
    expect(requested.status).toBe('pending_approval');
    if (requested.status !== 'pending_approval') throw new Error('Expected pending_approval');

    const page = await open(people.dana, { at: `/approvals/${requested.approval.id}` });
    await page.getByTestId('approve-now').click();
    await page.getByTestId('confirm-yes').click();
    await expect(page.getByTestId('ended')).toBeVisible();
    await platform.settle();

    // First attempt failed with HTTP 503: 1 POST sent, 0 posts created, approval remains approved.
    expect(mastodon.calls).toHaveLength(1);
    expect(mastodon.posts).toHaveLength(0);
    expect((await platform.app.find('approvals', requested.approval.id))?.state).toBe('approved');

    // Advance past the 10-minute retry backoff; the retry reuses the exact same idempotency key.
    await platform.advance(minutes(15), minutes(5));
    expect(mastodon.calls).toHaveLength(2);
    expect(mastodon.calls[0]?.key).toBeTruthy();
    expect(mastodon.calls[1]?.key).toBe(mastodon.calls[0]?.key);
    expect(mastodon.posts).toHaveLength(1);
    expect((await platform.app.find('approvals', requested.approval.id))?.state).toBe('used');

    await endsWell(platform, {
      operations: ['draft.save', 'approval.request', 'approval.give'],
      events: ['approval.requested', 'approval.approved', 'placement.recorded'],
      tasks: ['guard.claims', 'reviewer.check'],
      secrets: [mastodonToken],
    });
  });
});
