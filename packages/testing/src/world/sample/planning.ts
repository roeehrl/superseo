/**
 * The agents of Codonic, its plans, its campaigns and the queue of its work, in every state of chapter 21 sections 3
 * to 5. Chapter 27 section 7, the screens ProductPlan, Campaign, Inbox and Calendar.
 */
import type { PlanItems, Tasks } from '@superseo/db';
import type { Insertable } from 'kysely';
import { buildAgent, buildAgentDirective, buildAgentNote } from '../../builders/knowledge_agents.ts';
import { buildCampaign, buildPlan, buildPlanItem, buildTask } from '../../builders/plans.ts';
import { buildOpportunity } from '../../builders/venue.ts';
import { fixedId } from '../../ids.ts';
import { codonic, people } from '../index.ts';
import {
  accounts,
  agents,
  audiences,
  campaigns,
  facts,
  knowledge,
  planItems,
  products,
  tasks,
} from './ids.ts';
import { type Kit, list } from './kit.ts';
import type { Places } from './venues.ts';

const org_id = codonic.id;
const dana = people.dana.membershipId;
const omar = people.omar.membershipId;
const lin = people.lin.membershipId;

type Planned = Partial<Insertable<PlanItems>>;
type Work = Partial<Insertable<Tasks>>;
type ProductKey = 'mrfix' | 'pad' | 'hopsesh';

const plans = {
  mrfix: fixedId('plan', 'mrfix'),
  pad: fixedId('plan', 'pad'),
  hopsesh: fixedId('plan', 'hopsesh'),
} as const;

export async function seedAgents(kit: Kit): Promise<void> {
  const { moment } = kit;
  await buildAgent(kit, {
    id: agents.orchestrator,
    org_id,
    kind: 'orchestrator',
    next_turn_at: kit.ahead(1, '05:00'),
    created_at: moment(90, '09:12'),
  });
  for (const [key, days] of [
    ['mrfix', 90],
    ['pad', 70],
    ['hopsesh', 29],
  ] as const) {
    await buildAgent(kit, {
      id: agents[key],
      org_id,
      product_id: products[key],
      kind: 'supervisor',
      next_turn_at: kit.ahead(1, '06:00'),
      created_at: moment(days, '10:00'),
    });
  }
  await buildAgent(kit, {
    id: agents.studio_reader,
    org_id,
    name: 'Studio reader',
    agent_type: 'researcher',
    result_schema: {
      type: 'object',
      properties: { studio: { type: 'string' }, projects: { type: 'array', items: { type: 'string' } } },
      required: ['studio'],
    },
    created_by: omar,
    created_at: moment(12, '14:00'),
  });
}

export async function seedPlanning(kit: Kit, places: Places): Promise<void> {
  await seedCampaigns(kit, places);
  await seedPlans(kit, places);
  await seedTasks(kit, places);
  await seedNotes(kit);
}

async function seedCampaigns(kit: Kit, places: Places): Promise<void> {
  const { moment } = kit;
  const active = (days: number, by: string) => ({
    state: 'active',
    created_at: moment(days + 1, '06:10'),
    confirmed_at: moment(days, '09:30'),
    confirmed_by: by,
  });
  const at = (...held: readonly (readonly [string, string | null])[]) =>
    list(held.map(([venue_id, account_id]) => ({ venue_id, account_id })));
  await buildCampaign(kit, {
    id: campaigns.small_studios,
    org_id,
    product_id: products.mrfix,
    audience_id: audiences.small_studios,
    name: 'Small studios: QA before submission',
    short_name: 'studios-qa',
    brief: 'Show how a small studio checks a whole set, with or without us.',
    language: 'en',
    goal: '10 demos asked for by a studio in ten weeks',
    venues: at([places.linkedin, accounts.linkedin_dana], [places.own_site, null], [places.g2, null]),
    ...active(43, dana),
  });
  await buildCampaign(kit, {
    id: campaigns.nordic,
    org_id,
    product_id: products.mrfix,
    audience_id: audiences.nordic_studios,
    name: 'Nordic studios, first touch',
    short_name: 'nordic',
    brief: 'Ask studios how they check a set today. One public fact in the first line.',
    language: 'en',
    goal: '5 demos booked',
    venues: at([places.buyers, null]),
    ...active(10, dana),
  });
  await buildCampaign(kit, {
    id: campaigns.artists,
    org_id,
    product_id: products.pad,
    audience_id: audiences.artists,
    name: 'Artists without a pen display',
    short_name: 'artists',
    brief: 'They own the tablet and the pen. Show what is missing between them and the desktop app.',
    language: 'en',
    goal: '700 installs in 28 days',
    venues: at(
      [places.google_play, accounts.google_play_codonic],
      [places.app_store, accounts.app_store_codonic],
      [places.ipad, accounts.reddit_dana],
      [places.x, accounts.x_codonic],
    ),
    ...active(60, dana),
  });
  await buildCampaign(kit, {
    id: campaigns.play_reviews,
    org_id,
    product_id: products.pad,
    audience_id: audiences.teachers,
    name: 'Teachers who draw while they explain',
    short_name: 'teachers',
    brief: 'A page and a listing text for a class.',
    goal: 'Learn whether teachers install it',
    venues: at([places.google_play, accounts.google_play_codonic]),
    created_at: moment(1, '06:20'),
    answer_by: kit.ahead(1, '06:20'),
    default_action: 'wait',
  });
  await buildCampaign(kit, {
    id: campaigns.launch,
    org_id,
    product_id: products.hopsesh,
    audience_id: audiences.agent_users,
    name: '0.9 launch',
    short_name: 'launch-0-9',
    kind: 'launch',
    brief: 'A release with a desktop app, and Windows through Scoop.',
    language: 'en',
    goal: '300 cloners in 14 days',
    venues: at(
      [places.show_hn, accounts.hacker_news_dana],
      [places.bluesky, accounts.bluesky_hopsesh],
      [places.mastodon, accounts.mastodon_hopsesh],
      [places.homebrew, null],
    ),
    ...active(14, lin),
  });
  await buildCampaign(kit, {
    id: campaigns.mrfix_autumn,
    org_id,
    product_id: products.mrfix,
    audience_id: audiences.nordic_studios,
    name: 'Danish studios, pilot',
    short_name: 'danish-pilot',
    brief: 'Ten studios, one message each.',
    goal: 'Learn whether a studio answers',
    venues: at([places.buyers, null]),
    ...active(56, dana),
    state: 'finished',
    finished_at: moment(33, '16:00'),
  });
}

async function seedPlans(kit: Kit, places: Places): Promise<void> {
  const { moment, day } = kit;
  const plan = async (
    key: ProductKey,
    version: number,
    days: number,
    summary: string,
    changes: readonly (readonly [keyof typeof planItems, string, string])[],
  ) => {
    const made = (n: number, daysAgo: number, change_summary: string) => ({
      version: n,
      at: moment(daysAgo, '06:10').toISOString(),
      by: null,
      via: null,
      run_id: null,
      change_summary,
      changes: [],
    });
    await buildPlan(kit, {
      id: plans[key],
      org_id,
      product_id: products[key],
      version,
      version_at: moment(0, '06:10'),
      change_summary: summary,
      changes: list(changes.map(([item, title, change]) => ({ item_id: planItems[item], title, change }))),
      earlier_versions: list(
        Array.from({ length: version - 1 }, (_, n) =>
          made(n + 1, days - n * 7, n === 0 ? 'The first plan' : 'What the week showed, taken in'),
        ),
      ),
      left_out: list([
        {
          what: 'A “best tools” list on our own site',
          why: 'A list that ranks its own author first breaks a mechanical rule',
        },
        { what: 'Paid search', why: 'The organization set no budget for it' },
      ]),
      run_id: null,
      created_at: moment(days, '06:10'),
    });
  };
  await plan('mrfix', 4, 88, '3 items proposed, 1 changed', [
    ['pricing_page', 'Pricing page', 'proposed'],
    ['comparison', 'Publish an honest comparison with Sheetwise', 'proposed'],
    ['talk', 'Talk proposal for a regional architects’ association', 'proposed'],
    ['software_directory', 'Ask a software review directory for a listing', 'revised'],
  ]);
  await plan('pad', 3, 67, '1 item proposed', [
    ['pad_locale', 'A German listing on Google Play', 'proposed'],
  ]);
  await plan('hopsesh', 2, 27, '1 item withdrawn', [['hop_reddit', 'A post in r/opensource', 'withdrawn']]);

  let minute = 0;
  const item = (key: keyof typeof planItems, product: ProductKey, title: string, values: Planned) => {
    minute += 1;
    const { state = 'proposed' } = values;
    const proposed = state === 'proposed';
    return buildPlanItem(kit, {
      id: planItems[key],
      org_id,
      product_id: products[product],
      plan_id: plans[product],
      title,
      detail: `${title}. The work, its text and its link are prepared, and a person sees them before anything leaves.`,
      reasoning: 'The numbers of the last window and the replies of people both point at it.',
      evidence: list([
        {
          what: 'People ask this in search and in AI answers, and no page of ours answers it.',
          class: 'measured',
          date: day(3),
          url: null,
          record: null,
        },
      ]),
      rejected_alternatives: list([
        { what: 'Wait another month', why: 'The next fair reading would then come a month later.' },
      ]),
      mechanism: 'A page that answers the question is found by those who ask it.',
      how_we_will_know: 'The page is shown for the question within ten days of its release.',
      expected_effect: 'A few more visits a week from people who ask.',
      risk: 'Nobody asks it as often as it looks.',
      confidence: 'medium',
      effort_minutes: 10,
      lead_time_days: 14,
      cost_cents: 90,
      knowledge_item_ids: [knowledge.checkable_facts],
      created_at: moment(proposed ? 0 : 20, `06:${10 + (minute % 45)}`),
      ...(proposed ? { answer_by: kit.ahead(1, '06:10'), default_action: 'accept' } : {}),
      ...(state === 'accepted' || state === 'running' || state === 'done'
        ? { accepted_at: moment(19, '10:00'), accepted_by: dana }
        : {}),
      ...values,
    });
  };
  const studios = { campaign_id: campaigns.small_studios, audience_id: audiences.small_studios };
  const site = { venue_id: places.own_site, route: 'pull_request', text_tier: 'draft_ok' } as const;
  const done = (days: number, proof: string): Planned => ({
    state: 'done',
    done_at: moment(days, '15:00'),
    proof,
    accepted_at: moment(Math.min(days + 14, 88), '10:00'),
    created_at: moment(Math.min(days + 15, 88), '06:10'),
  });

  await item('crawl_basics', 'mrfix', 'Crawl basics: sitemap, canonical addresses, robots rules', {
    surface: 'search',
    ...site,
    ...done(41, 'The pull request was merged, and the sitemap was read the next day.'),
  });
  await item('demo_form', 'mrfix', 'Demo request form that records how the visitor arrived', {
    surface: 'measure',
    ...site,
    ...done(34, 'The pull request was merged. The first request came three days later.'),
  });
  await item('qa_guide', 'mrfix', 'Publish the plan set QA guide', {
    surface: 'search',
    ...studios,
    ...site,
    ...done(35, 'The guide is live and is in the index.'),
  });
  await item('pricing_page', 'mrfix', 'Pricing page', {
    surface: 'search',
    ...studios,
    ...site,
    effort_minutes: 15,
    lead_time_days: 7,
    gates: list([
      { key: 'person', says: 'The price per seat may be public', needs: 'Your answer on the price' },
    ]),
    gate_state: 'blocked_on',
    blocked_on: 'Your answer on the price',
    facts_needed: list([{ question: 'Is the price per seat public?' }]),
  });
  await item('qa_page', 'mrfix', 'Use-case page: QA before submission for a studio of five', {
    surface: 'search',
    ...studios,
    ...site,
    state: 'running',
  });
  await item('refresh_guide', 'mrfix', 'Refresh the plan set QA guide in each window', {
    surface: 'search',
    ...studios,
    ...site,
    state: 'running',
    is_weekly: true,
    lead_time_days: 28,
    knowledge_item_ids: [knowledge.one_change],
  });
  await item('comparison', 'mrfix', 'Publish an honest comparison with Sheetwise', {
    surface: 'search',
    ...studios,
    ...site,
    detail:
      'One page on mrfix.codonic.dev that compares the two for a studio of five: what each checks, what each leaves to a person, and when Sheetwise is the better choice. It opens as a pull request. Merging stays with you.',
    reasoning:
      '4 of the 9 studios that replied to the Nordic sequence asked how MrFix differs from Sheetwise, and no page of ours answers it.',
    evidence: list([
      {
        what: '212 impressions for searches with “Sheetwise alternative”, and 3 clicks. No page of ours answers them.',
        class: 'measured',
        date: day(3),
        url: null,
        record: null,
      },
      {
        what: '4 of the 9 studios that replied to the Nordic sequence asked how MrFix differs from Sheetwise.',
        class: 'counted by the Sorter',
        date: day(1),
        url: null,
        record: { kind: 'sequence', id: fixedId('sequence', 'nordic') },
      },
      {
        what: 'Named in 9% of the answers to “Sheetwise alternatives for a five person office”.',
        class: 'measured',
        date: day(3),
        url: null,
        record: { kind: 'prompt_set', id: fixedId('prompt_set', 'mrfix') },
      },
    ]),
    rejected_alternatives: list([
      {
        what: 'A “best plan review tools” list on our own site.',
        why: 'A list that ranks its own author first breaks a mechanical rule.',
      },
      { what: 'Ask an industry blog to update its comparison.', why: 'Slower, and not ours to control.' },
    ]),
    effort_minutes: 25,
    lead_time_days: 21,
    gates: list([
      {
        key: 'person',
        says: '3 facts about Sheetwise are confirmed, each with a source and a date',
        needs: '3 facts to confirm',
      },
    ]),
    gate_state: 'blocked_on',
    blocked_on: '3 facts to confirm',
    facts_needed: list([
      { question: 'What does Sheetwise check?' },
      { question: 'Which file formats does it read?' },
      { question: 'What is its smallest plan?' },
    ]),
    after_titles: ['Publish the plan set QA guide'],
  });
  await item('clash_page', 'mrfix', 'Use-case page: clashes between structural and MEP sheets', {
    surface: 'search',
    audience_id: audiences.consultancies,
    ...site,
    state: 'disputed',
    disputed_at: moment(5, '11:20'),
    disputed_by: dana,
    dispute_reason:
      'The changelog calls it a beta. I don’t want a page that promises it before it is finished.',
    gates: list([
      {
        key: 'fact_confirmed',
        says: 'The clash findings are on the fact sheet',
        needs: 'A person confirms the fact',
        record: { kind: 'fact', id: facts.clashes },
      },
    ]),
    gate_state: 'blocked_on',
    blocked_on: 'A person confirms the fact',
    facts_needed: list([{ question: 'Does MrFix find clashes?', fact_id: facts.clashes }]),
  });
  await item('baseline', 'mrfix', 'Baseline sample: 56 prompts, 8 runs each, 4 engines', {
    surface: 'answers',
    ...done(57, 'All rounds were read on four engines.'),
  });
  await item('questions_answers', 'mrfix', 'Questions and answers on the guide, as people ask them', {
    surface: 'answers',
    ...studios,
    ...site,
    ...done(28, 'The pull request was merged.'),
  });
  await item('review_pages', 'mrfix', 'Be listed on the 2 review pages every engine cites', {
    surface: 'answers',
    ...studios,
    venue_id: places.g2,
    route: 'browser',
    text_tier: 'draft_ok',
    state: 'running',
    knowledge_item_ids: [knowledge.review_directories],
    runs_how: 'yes_each',
    standing_kind: 'directory_form',
  });
  await item('agent_readiness', 'mrfix', 'Agent readiness: documents readable without scripts', {
    surface: 'answers',
    ...site,
    state: 'accepted',
    effort_minutes: 5,
    lead_time_days: 7,
  });
  await item('listen_architecture', 'mrfix', 'Listen in 6 architecture communities', {
    surface: 'communities',
    ...studios,
    state: 'running',
    is_weekly: true,
    effort_minutes: 0,
  });
  await item('thread_answers', 'mrfix', 'Answer 2 open questions in an architecture community thread', {
    surface: 'communities',
    ...studios,
    venue_id: places.reddit,
    route: 'by_hand',
    text_tier: 'assisted_draft',
    runs_how: 'by_hand',
    state: 'accepted',
    effort_minutes: 15,
    knowledge_item_ids: [knowledge.person_writes, knowledge.maker_first],
    gates: list([{ key: 'date', says: 'One answer a week', opens_on: kit.day(-1) }]),
    gate_state: 'blocked_until',
    blocked_until: kit.day(-1),
  });
  await item('linkedin_series', 'mrfix', 'LinkedIn series: four posts on plan set QA', {
    surface: 'communities',
    ...studios,
    venue_id: places.linkedin,
    route: 'api',
    text_tier: 'draft_ok',
    runs_how: 'yes_each',
    standing_kind: 'post_api',
    state: 'running',
    effort_minutes: 2,
    lead_time_days: 28,
  });
  await item('talk', 'mrfix', 'Talk proposal for a regional architects’ association', {
    surface: 'communities',
    audience_id: audiences.small_studios,
    route: 'by_hand',
    text_tier: 'brief_only',
    runs_how: 'by_hand',
    confidence: 'low',
    effort_minutes: 120,
    lead_time_days: 70,
    default_action: 'wait',
    needs_new_connection: true,
  });
  await item('tools_directory', 'mrfix', 'Listing in an architecture tools directory', {
    surface: 'communities',
    venue_id: places.capterra,
    route: 'browser',
    ...done(33, 'Seen live by the platform.'),
  });
  await item('startup_directory', 'mrfix', 'Listing in a startup directory', {
    surface: 'communities',
    venue_id: places.saashub,
    route: 'browser',
    ...done(21, 'Seen live by the platform.'),
  });
  await item('software_directory', 'mrfix', 'Ask a software review directory for a listing', {
    surface: 'communities',
    ...studios,
    venue_id: places.g2,
    route: 'browser',
    text_tier: 'draft_ok',
    runs_how: 'yes_each',
    standing_kind: 'directory_form',
    state: 'accepted',
  });
  await item('ask_customers', 'mrfix', 'Ask 5 customers for a review. No incentive', {
    surface: 'outreach',
    route: 'by_hand',
    text_tier: 'assisted_draft',
    runs_how: 'by_hand',
    state: 'accepted',
    accepted_at: moment(3, '06:10'),
    accepted_by: null,
    defaulted_at: moment(3, '06:10'),
    created_at: moment(4, '06:10'),
    effort_minutes: 30,
    lead_time_days: 21,
  });
  await item('domain_checks', 'mrfix', 'Sending domain checks and the mailbox’s slow ramp', {
    surface: 'outreach',
    knowledge_item_ids: [knowledge.slow_ramp],
    ...done(22, 'SPF, DKIM and DMARC pass.'),
  });
  await item('nordic_first', 'mrfix', 'Sequence: Nordic studios, first touch', {
    surface: 'outreach',
    campaign_id: campaigns.nordic,
    audience_id: audiences.nordic_studios,
    venue_id: places.buyers,
    route: 'api',
    text_tier: 'draft_ok',
    runs_how: 'yes_each',
    standing_kind: 'email_first',
    state: 'running',
    knowledge_item_ids: [knowledge.slow_ramp],
    lead_time_days: 9,
  });
  await item('consultancies_first', 'mrfix', 'Sequence: Engineering consultancies, first touch', {
    surface: 'outreach',
    audience_id: audiences.consultancies,
    venue_id: places.buyers,
    route: 'api',
    text_tier: 'draft_ok',
    state: 'accepted',
    effort_minutes: 6,
    gates: list([{ key: 'date', says: 'Wave one has been read', opens_on: kit.day(-20) }]),
    gate_state: 'blocked_until',
    blocked_until: kit.day(-20),
    lead_time_days: 9,
  });

  const artists = { campaign_id: campaigns.artists, audience_id: audiences.artists };
  const play = { venue_id: places.google_play, route: 'api', text_tier: 'draft_ok' } as const;
  await item('pad_experiment', 'pad', 'Listing experiments on Google Play, one at a time', {
    surface: 'stores',
    ...artists,
    ...play,
    runs_how: 'yes_each',
    state: 'running',
    lead_time_days: 14,
  });
  await item('pad_reviews', 'pad', 'Answer every review of the two stores', {
    surface: 'stores',
    ...artists,
    ...play,
    runs_how: 'alone',
    standing_kind: 'review_reply',
    state: 'running',
    is_weekly: true,
  });
  await item('pad_ipad', 'pad', 'Take part in r/ipad once a week', {
    surface: 'communities',
    ...artists,
    venue_id: places.ipad,
    route: 'by_hand',
    text_tier: 'assisted_draft',
    runs_how: 'by_hand',
    state: 'running',
    is_weekly: true,
  });
  await item('pad_locale', 'pad', 'A German listing on Google Play', {
    surface: 'stores',
    ...artists,
    ...play,
    effort_minutes: 10,
  });
  await item('pad_x', 'pad', 'Posts on X from the organization’s account', {
    surface: 'communities',
    ...artists,
    venue_id: places.x,
    route: 'api',
    runs_how: 'alone',
    standing_kind: 'post_api',
    state: 'running',
    is_weekly: true,
  });
  await item('pad_video', 'pad', 'A film of 30 seconds for the listing', {
    surface: 'stores',
    ...artists,
    ...play,
    ...done(12, 'The film is on the listing of the App Store.'),
  });

  const launch = { campaign_id: campaigns.launch, audience_id: audiences.agent_users };
  await item('hop_readme', 'hopsesh', 'A README that shows the tool in ten seconds', {
    surface: 'oss',
    ...launch,
    ...site,
    ...done(9, 'Merged. The first screen has the recording.'),
  });
  await item('hop_show_hn', 'hopsesh', 'Show HN for 0.9', {
    surface: 'communities',
    ...launch,
    venue_id: places.show_hn,
    knowledge_item_ids: [knowledge.person_writes, knowledge.maker_first],
    route: 'by_hand',
    text_tier: 'brief_only',
    runs_how: 'by_hand',
    state: 'running',
    gates: list([
      { key: 'install_tested', says: 'The install line works on 3 systems', value: 'v0.9.0' },
      { key: 'release_tagged', says: 'Release 0.9 is tagged', value: 'v0.9.0' },
    ]),
    gate_state: 'unknown',
  });
  await item('hop_notes', 'hopsesh', 'Release notes for 0.9', {
    surface: 'oss',
    ...launch,
    route: 'api',
    ...done(1, 'The notes are in the draft of the release.'),
  });
  await item('hop_bluesky', 'hopsesh', 'Answers and a weekly note on Bluesky', {
    surface: 'communities',
    ...launch,
    venue_id: places.bluesky,
    route: 'api',
    runs_how: 'alone',
    standing_kind: 'reply_api',
    state: 'running',
    is_weekly: true,
  });
  await item('hop_homebrew', 'hopsesh', 'A formula in Homebrew core', {
    surface: 'oss',
    ...launch,
    venue_id: places.homebrew,
    route: 'by_hand',
    runs_how: 'by_hand',
    state: 'accepted',
    accepted_by: lin,
  });
  await item('hop_reddit', 'hopsesh', 'A post in r/opensource', {
    surface: 'communities',
    ...launch,
    venue_id: places.opensource,
    route: 'by_hand',
    text_tier: 'brief_only',
    state: 'withdrawn',
    withdrawn_at: moment(2, '07:00'),
    withdrawn_reason: 'The place takes one release a quarter, and the last one was in November.',
  });
}

async function seedTasks(kit: Kit, places: Places): Promise<void> {
  const { moment, day } = kit;
  const found = async (
    name: string,
    product_id: string,
    venue_id: string,
    title: string,
    values: Partial<Parameters<typeof buildOpportunity>[1]>,
  ) =>
    (
      await buildOpportunity(kit, {
        id: fixedId('opportunity', name),
        org_id,
        product_id,
        venue_id,
        url: `https://www.reddit.example/comments/${name}`,
        conversation_key: `reddit:${name}`,
        title,
        extract: `${title} I tried two ways and neither did what I need.`,
        author_handle: 'u/asks-a-lot',
        language: 'en',
        posted_at: moment(1, '18:00'),
        seen_at: moment(0, '08:40'),
        created_at: moment(0, '08:40'),
        kind: 'question',
        fit: 0.82,
        scored_at: moment(0, '08:41'),
        reasons: list([{ reason: 'It asks what the product does', evidence: null }]),
        risks: list([]),
        route: 'by_hand',
        text_tier: 'assisted_draft',
        ...values,
      })
    ).id;
  const thread = await found(
    'studio-checks',
    products.mrfix,
    places.reddit,
    'How do you check a drawing set before it goes to the municipality?',
    { state: 'queued', fit: 0.91 },
  );
  const tablet = await found(
    'ipad-for-pc',
    products.pad,
    places.ipad,
    'Can my iPad be a pen tablet for a PC?',
    {
      state: 'queued',
      fit: 0.88,
    },
  );
  await found('hopsesh-move', products.hopsesh, places.bluesky, 'Is there a way to move an agent session?', {
    state: 'answered',
    route: 'api',
    url: 'https://bsky.example/profile/dev/post/3k1',
    conversation_key: 'bluesky:3k1',
    author_handle: '@dev.example',
    posted_at: moment(1, '20:30'),
    seen_at: moment(1, '21:00'),
    created_at: moment(1, '21:00'),
  });
  await found('sheetwise-or', products.mrfix, places.reddit, 'Sheetwise or something else for five people?', {
    kind: 'comparison',
    fit: 0.79,
    freshness: 'aging',
  });
  await found('render-prices', products.mrfix, places.reddit, 'What do you charge for renders?', {
    state: 'dismissed',
    dismissal_reason: 'not_a_fit',
    dismissal_note: 'It is about renders',
    dismissed_at: moment(1, '10:00'),
    dismissed_by: lin,
    fit: 0.31,
  });
  await found('old-thread', products.pad, places.ipad, 'Which stylus should I buy?', {
    state: 'expired',
    freshness: 'stale',
    stale_at: moment(4, '09:00'),
    posted_at: moment(9, '09:00'),
    seen_at: moment(8, '09:00'),
    created_at: moment(8, '09:00'),
  });
  await found(
    'teacher-asks',
    products.pad,
    places.ipad,
    'Writing on a tablet in front of a class: what works?',
    {
      fit: 0.74,
      origin: 'added',
      added_by: dana,
    },
  );
  await found('agent-sync', products.hopsesh, places.github, 'Resume a session after changing machines', {
    kind: 'issue',
    url: 'https://github.example/agent/issues/412',
    conversation_key: 'github:412',
    fit: 0.86,
    route: 'api',
  });

  const task = (key: keyof typeof tasks, product: ProductKey, kind: string, title: string, values: Work) =>
    buildTask(kit, {
      id: tasks[key],
      org_id,
      product_id: products[product],
      kind,
      title,
      reason: 'It is on the plan, and its gate is open.',
      owner_id: dana,
      created_at: moment(3, '06:30'),
      minutes: 10,
      ...values,
    });
  const waits = (days: number, time: string, queue_group: string): Work => ({
    state: 'needs_person',
    queue_group,
    needs_person_at: moment(days, time),
  });
  const studios = { campaign_id: campaigns.small_studios };

  await task(
    'linkedin_post',
    'mrfix',
    'communities.community_post',
    'LinkedIn post: how a plan review catches clashes before the site does',
    {
      ...studios,
      plan_item_id: planItems.linkedin_series,
      venue_id: places.linkedin,
      account_id: accounts.linkedin_dana,
      route: 'api',
      text_tier: 'draft_ok',
      due_date: day(0),
      ...waits(0, '05:10', 'approve'),
      minutes: 2,
    },
  );
  await task('second_wave', 'mrfix', 'outreach.release', 'Second wave to 38 more Nordic studios', {
    campaign_id: campaigns.nordic,
    plan_item_id: planItems.nordic_first,
    venue_id: places.buyers,
    route: 'api',
    record_kind: 'sequence',
    record_id: fixedId('sequence', 'second_wave'),
    due_date: day(0),
    ...waits(1, '22:14', 'approve'),
    minutes: 6,
  });
  await task(
    'nordic_replies',
    'mrfix',
    'outreach.reply',
    'Replies to 2 studios that answered the Nordic sequence',
    {
      campaign_id: campaigns.nordic,
      plan_item_id: planItems.nordic_first,
      venue_id: places.buyers,
      route: 'api',
      record_kind: 'mail_thread',
      record_id: fixedId('mail_thread', 'nordlys'),
      due_date: day(0),
      ...waits(0, '08:44', 'approve'),
      minutes: 4,
    },
  );
  await task(
    'thread_answers',
    'mrfix',
    'communities.community_reply',
    'Answer 2 open questions in an architecture community thread',
    {
      ...studios,
      plan_item_id: planItems.thread_answers,
      opportunity_id: thread,
      venue_id: places.reddit,
      account_id: accounts.reddit_dana,
      route: 'by_hand',
      text_tier: 'assisted_draft',
      due_date: day(-1),
      ...waits(0, '07:10', 'post_by_hand'),
      minutes: 15,
      gates: list([
        {
          id: fixedId('gate', 'thread pace'),
          key: 'date',
          says: 'One answer a week',
          state: 'met',
          needs: '',
          opens_on: day(0),
          value: null,
          record: null,
          evidence: 'The last answer was made nine days ago.',
          checked_at: moment(0, '07:10').toISOString(),
          answered_by: null,
        },
      ]),
      gates_checked_at: moment(0, '07:10'),
    },
  );
  await task(
    'listing_form',
    'mrfix',
    'communities.directory_submission',
    'Send the listing form to a software review directory',
    {
      ...studios,
      plan_item_id: planItems.software_directory,
      venue_id: places.g2,
      route: 'browser',
      due_date: day(-2),
      state: 'sending',
    },
  );
  await task(
    'qa_page',
    'mrfix',
    'search.page_new',
    'Use-case page: QA before submission for a studio of five',
    {
      ...studios,
      plan_item_id: planItems.qa_page,
      venue_id: places.own_site,
      route: 'pull_request',
      due_date: day(-3),
      state: 'preparing',
    },
  );
  await task(
    'read_window',
    'mrfix',
    'measure.reading',
    'Read the 28-day window and its four rounds of AI answers',
    {
      due_date: day(-6),
      minutes: 0,
      owner_id: null,
    },
  );
  await task('price_question', 'mrfix', 'search.page_new', 'Pricing page', {
    ...studios,
    plan_item_id: planItems.pricing_page,
    venue_id: places.own_site,
    route: 'pull_request',
    due_date: day(-8),
    state: 'held',
    held_reason: 'No price is on the fact sheet',
  });
  await task('unsorted_reply', 'mrfix', 'outreach.unsorted', 'A reply that no rule could sort', {
    campaign_id: campaigns.nordic,
    record_kind: 'mail_thread',
    record_id: fixedId('mail_thread', 'unsorted'),
    due_date: day(0),
    ...waits(0, '08:20', 'unblock'),
    minutes: 1,
  });
  await task('lesson_review', 'mrfix', 'knowledge.lesson_review', 'Read a lesson that is applied already', {
    record_kind: 'org_lesson',
    record_id: fixedId('org_lesson', 'proposed'),
    due_date: day(0),
    ...waits(1, '07:20', 'unblock'),
    minutes: 2,
  });
  await task('qa_guide', 'mrfix', 'search.guide_new', 'The plan set QA guide', {
    ...studios,
    plan_item_id: planItems.qa_guide,
    venue_id: places.own_site,
    route: 'pull_request',
    due_date: day(35),
    state: 'done',
    completed_at: moment(35, '15:00'),
    completed_by: dana,
    proof: { url: 'https://github.example/codonic/mrfix/pull/118' },
    created_at: moment(44, '06:30'),
  });
  await task(
    'tools_directory',
    'mrfix',
    'communities.directory_submission',
    'An architecture tools directory',
    {
      ...studios,
      plan_item_id: planItems.tools_directory,
      venue_id: places.capterra,
      route: 'browser',
      due_date: day(33),
      state: 'done',
      completed_at: moment(33, '12:00'),
      created_at: moment(40, '06:30'),
    },
  );
  await task('demo_form', 'mrfix', 'search.site_fix', 'A form that records how the visitor arrived', {
    ...studios,
    plan_item_id: planItems.demo_form,
    venue_id: places.own_site,
    route: 'pull_request',
    due_date: day(34),
    state: 'done',
    completed_at: moment(34, '15:00'),
    completed_by: omar,
    created_at: moment(42, '06:30'),
  });
  await task('forum_reply', 'mrfix', 'communities.community_reply', 'Reply in an architecture forum', {
    ...studios,
    venue_id: places.reddit,
    account_id: accounts.reddit_dana,
    route: 'by_hand',
    due_date: day(1),
    state: 'not_posted',
    not_posted_reason: 'The question asked for a price, and none is on the fact sheet',
    completed_at: moment(0, '06:05'),
  });
  await task('price_page_old', 'mrfix', 'search.page_new', 'A page about costs', {
    due_date: day(20),
    state: 'cancelled',
    cancel_reason: 'The plan changed: a pricing page takes its place',
    completed_at: moment(19, '09:00'),
    created_at: moment(30, '06:30'),
  });

  const artists = { campaign_id: campaigns.artists };
  const play = {
    venue_id: places.google_play,
    account_id: accounts.google_play_codonic,
    route: 'api',
  } as const;
  await task(
    'pad_experiment_b',
    'pad',
    'stores.listing_experiment',
    'Google Play listing: a new short description',
    {
      ...artists,
      ...play,
      plan_item_id: planItems.pad_experiment,
      record_kind: 'store_experiment',
      record_id: fixedId('store_experiment', 'short_description'),
      due_date: day(0),
      ...waits(0, '04:52', 'approve'),
      minutes: 3,
    },
  );
  await task(
    'pad_console',
    'pad',
    'stores.console_read',
    'Read the numbers Play Console shows only on screen',
    {
      ...artists,
      ...play,
      route: 'browser',
      due_date: day(0),
      ...waits(0, '08:20', 'unblock'),
      handoff_tries: 1,
      minutes: 2,
    },
  );
  await task('pad_ipad_answer', 'pad', 'communities.community_reply', 'Answer a question in r/ipad', {
    ...artists,
    plan_item_id: planItems.pad_ipad,
    opportunity_id: tablet,
    venue_id: places.ipad,
    account_id: accounts.reddit_dana,
    route: 'by_hand',
    text_tier: 'assisted_draft',
    due_date: day(0),
    ...waits(0, '06:50', 'post_by_hand'),
  });
  await task('pad_experiment_a', 'pad', 'stores.experiment_read', 'Google Play listing experiment A ends', {
    ...artists,
    ...play,
    route: 'browser',
    record_kind: 'store_experiment',
    record_id: fixedId('store_experiment', 'screenshots'),
    due_date: day(-3),
    owner_id: null,
  });
  await task('pad_reviews', 'pad', 'stores.review_reply', 'Reply to a 5-star review on Google Play', {
    ...artists,
    ...play,
    plan_item_id: planItems.pad_reviews,
    record_kind: 'store_review',
    record_id: fixedId('store_review', 'play praise'),
    due_date: day(1),
    state: 'done',
    completed_at: moment(1, '15:07'),
    owner_id: null,
  });
  await task('pad_x_post', 'pad', 'communities.community_post', 'X post: the new pressure curve editor', {
    ...artists,
    plan_item_id: planItems.pad_x,
    venue_id: places.x,
    account_id: accounts.x_codonic,
    route: 'api',
    due_date: day(-7),
    owner_id: omar,
  });
  await task('pad_video', 'pad', 'stores.listing_change', 'The film on the App Store', {
    ...artists,
    plan_item_id: planItems.pad_video,
    venue_id: places.app_store,
    account_id: accounts.app_store_codonic,
    route: 'api',
    due_date: day(12),
    state: 'done',
    completed_at: moment(12, '15:00'),
    completed_by: dana,
    created_at: moment(20, '06:30'),
  });
  await task('pad_connect', 'pad', 'measure.connect', 'Connect Setapp', {
    due_date: day(6),
    state: 'skipped',
    skip_reason: 'Pad is not sold there',
    completed_at: moment(6, '10:00'),
    completed_by: dana,
    created_at: moment(12, '06:30'),
  });

  const launch = { campaign_id: campaigns.launch };
  await task('hop_show_hn', 'hopsesh', 'communities.launch_post', 'Show HN for 0.9', {
    ...launch,
    plan_item_id: planItems.hop_show_hn,
    venue_id: places.show_hn,
    account_id: accounts.hacker_news_dana,
    route: 'by_hand',
    text_tier: 'brief_only',
    due_date: day(-2),
    due_time: '15:00',
    window_ends_at: kit.ahead(2, '18:00'),
    ...waits(0, '07:40', 'post_by_hand'),
    minutes: 40,
  });
  await task(
    'hop_launch_posts',
    'hopsesh',
    'communities.community_post',
    'Bluesky and Mastodon posts for hopsesh 0.9',
    {
      ...launch,
      venue_id: places.bluesky,
      account_id: accounts.bluesky_hopsesh,
      route: 'api',
      due_date: day(-2),
      ...waits(0, '07:26', 'approve'),
      minutes: 3,
    },
  );
  await task('hop_readme', 'hopsesh', 'oss.repo_fix', 'Two fixes in the README', {
    ...launch,
    plan_item_id: planItems.hop_readme,
    venue_id: places.own_site,
    route: 'pull_request',
    due_date: day(0),
    state: 'sending',
    owner_id: lin,
  });
  await task('hop_release_notes', 'hopsesh', 'oss.release_notes', 'Release notes for 0.9', {
    ...launch,
    plan_item_id: planItems.hop_notes,
    route: 'api',
    due_date: day(1),
    state: 'done',
    completed_at: moment(1, '16:00'),
    completed_by: lin,
  });
  await task('hop_mastodon', 'hopsesh', 'communities.standing_check', 'Mastodon removed a weekly note', {
    ...launch,
    venue_id: places.mastodon,
    account_id: accounts.mastodon_hopsesh,
    record_kind: 'account',
    record_id: accounts.mastodon_hopsesh,
    route: 'by_hand',
    due_date: day(-2),
    moved_from: day(3),
    moved_at: moment(1, '08:21'),
    moved_reason: 'Left until Thursday by Dana Reyes',
  });
  await task('hop_thread', 'hopsesh', 'communities.thread_reply', 'Answer under the thread on hand-off', {
    ...launch,
    plan_item_id: planItems.hop_bluesky,
    venue_id: places.bluesky,
    account_id: accounts.bluesky_hopsesh,
    route: 'api',
    due_date: day(1),
    state: 'done',
    completed_at: moment(1, '21:52'),
    owner_id: null,
  });
  await kit.trx
    .updateTable('opportunities')
    .set({ task_id: tasks.thread_answers })
    .where('org_id', '=', org_id)
    .where('id', '=', thread)
    .execute();
  await kit.trx
    .updateTable('opportunities')
    .set({ task_id: tasks.pad_ipad_answer })
    .where('org_id', '=', org_id)
    .where('id', '=', tablet)
    .execute();
}

async function seedNotes(kit: Kit): Promise<void> {
  const { moment } = kit;
  const notes = [
    [agents.mrfix, 'Say “plan set”, not “drawing package”.', 'agent', 4],
    [
      agents.mrfix,
      'Nordic competition deadlines fall at the end of January. Start no new sequence in the last week of the month.',
      'agent',
      7,
    ],
    [agents.mrfix, 'Demo slots are Tuesday and Thursday, 10:00 to 15:00 CET.', 'agent', 8],
    [agents.mrfix, 'We do not compare on price. If a studio asks, offer a call.', 'person', 1],
    [agents.pad, 'Never call the tablet a second screen: Pad shows no picture on it.', 'agent', 16],
    [agents.hopsesh, 'Lin merges every pull request of hopsesh.', 'person', 11],
    [agents.orchestrator, 'Dana reads the weekly review on Monday before nine.', 'agent', 14],
  ] as const;
  for (const [agent_id, body, source, days] of notes) {
    await buildAgentNote(kit, {
      org_id,
      agent_id,
      body,
      source,
      written_by: source === 'person' ? dana : null,
      created_at: moment(days, '11:30'),
    });
  }
  const directive = (product: ProductKey, kind: string, payload: Record<string, unknown>, days: number) =>
    buildAgentDirective(kit, {
      org_id,
      product_id: products[product],
      kind,
      payload: payload as never,
      set_by: days === 0 ? null : dana,
      created_at: moment(days, '07:00'),
    });
  await directive('mrfix', 'budget_share', { percent: 45 }, 0);
  await directive('pad', 'budget_share', { percent: 32 }, 0);
  await directive('hopsesh', 'budget_share', { percent: 23 }, 0);
  await directive('hopsesh', 'focus', { focus: 'The launch of 0.9 on Thursday' }, 2);
  await directive('mrfix', 'ask', { question: 'Is the price per seat public?' }, 1);
}
