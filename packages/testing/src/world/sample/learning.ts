/**
 * What the numbers taught: insights whose sentences read their numbers from the values, revisions in every state,
 * the learning ledger, and the layers of instructions that the lessons changed. Chapter 15 sections 6 and 12,
 * chapter 16 sections 3, 7 and 8, the screens Insights, Revision, Lessons and Instructions.
 */
import { sql } from 'kysely';
import {
  buildInstruction,
  buildInstructionCase,
  buildInstructionVersion,
  buildLearningProposal,
  buildOrgLesson,
} from '../../builders/knowledge_agents.ts';
import { buildInsight, buildRevision } from '../../builders/measurement.ts';
import { fixedId } from '../../ids.ts';
import { codonic, loginIdOf, people } from '../index.ts';
import {
  campaigns,
  facts,
  insights,
  instructions,
  knowledge,
  lessons,
  placements,
  planItems,
  products,
  proposals,
  revisions,
  runs,
  tasks,
} from './ids.ts';
import type { Kit } from './kit.ts';
import type { Places } from './venues.ts';

const org_id = codonic.id;
const dana = people.dana.membershipId;
const omar = people.omar.membershipId;
const lin = people.lin.membershipId;

/** The windows of 28 days that every sentence compares: the newest that is whole, and the one before it. */
const windows = (kit: Kit) => ({
  now: { from: kit.day(28), to: kit.day(1) },
  before: { from: kit.day(56), to: kit.day(29) },
});

/** The lineage reference of a value, as the API writes it. Chapter 15 section 6. */
export function referenceOf(kit: Kit, metric: string, product_id: string): string {
  const { from, to } = windows(kit).now;
  return `${metric}?${new URLSearchParams({ product: product_id, from, to })}`;
}

/** The number that stood there when the sentence was saved. */
async function numberOf(kit: Kit, metric: string, product_id: string, window: { from: string; to: string }) {
  const { rows } = await (metric === 'answers.named'
    ? sql<{ value: number | null }>`
        select avg(named::int)::float8 as value from samples
        where product_id = ${product_id} and kind = 'ai_answer' and state = 'ok'
          and (sampled_at at time zone 'UTC')::date between ${window.from}::date and ${window.to}::date`
    : sql<{ value: number | null }>`
        select sum(value)::float8 as value from metric_snapshots
        where product_id = ${product_id} and metric_key = ${metric}
          and day between ${window.from}::date and ${window.to}::date`
  ).execute(kit.trx);
  return rows[0]?.value ?? null;
}

type Which = 'now' | 'before' | 'difference';
export async function slotsFor(
  kit: Kit,
  given: Readonly<Record<string, readonly [metric: string, product_id: string, value: Which]>>,
): Promise<Record<string, { lineage: string; value: Which; saved: number | null }>> {
  const { now, before } = windows(kit);
  const slots: Record<string, { lineage: string; value: Which; saved: number | null }> = {};
  for (const [slot, [metric, product_id, value]] of Object.entries(given)) {
    const newer = value === 'before' ? null : await numberOf(kit, metric, product_id, now);
    const older = value === 'now' ? null : await numberOf(kit, metric, product_id, before);
    const saved =
      value === 'now'
        ? newer
        : value === 'before'
          ? older
          : newer === null || older === null
            ? null
            : newer - older;
    slots[slot] = { lineage: referenceOf(kit, metric, product_id), value, saved };
  }
  return slots;
}

export async function seedInsights(kit: Kit): Promise<void> {
  const { moment } = kit;
  const mrfix = { org_id, product_id: products.mrfix } as const;
  await buildInsight(kit, {
    ...mrfix,
    id: insights.old,
    surface: 'answers',
    kind: 'trend',
    sentence: 'The QA guide answers the question studios ask, and engines cite it.',
    slots: {},
    evidence: [referenceOf(kit, 'answers.named', products.mrfix)],
    confidence: 'likely',
    confidence_reason: 'Two readings agree, on four engines.',
    mechanism: 'An engine can only name what the pages it reads name.',
    state: 'new',
    run_id: runs.weekly_analyst,
    created_at: moment(56, '05:40'),
  });
  await buildInsight(kit, {
    ...mrfix,
    id: insights.answers_up,
    campaign_id: campaigns.small_studios,
    reading_id: fixedId('reading', 'mrfix 2'),
    surface: 'answers',
    kind: 'segment',
    sentence:
      'How-to questions name MrFix. Best-of questions do not. Answers brought {visits} visits to the site, and {earlier} in the window before.',
    slots: await slotsFor(kit, {
      visits: ['site.sessions_ai', products.mrfix, 'now'],
      earlier: ['site.sessions_ai', products.mrfix, 'before'],
    }),
    evidence: [
      referenceOf(kit, 'answers.named', products.mrfix),
      referenceOf(kit, 'site.sessions_ai', products.mrfix),
    ],
    confidence: 'measured',
    confidence_reason: 'The ranges are far apart, and all four engines show the same gap.',
    mechanism:
      'For how-to questions the engines cite our guide to plan set QA. For best-of questions they cite two review pages, and MrFix is on neither.',
    other_explanations: ['The engines may have read more of the site since the guide was published.'],
    state: 'new',
    run_id: runs.answers_moved,
    created_at: moment(0, '05:40'),
  });
  await kit.trx
    .updateTable('insights')
    .set({ state: 'superseded', superseded_by: insights.answers_up, superseded_at: moment(0, '05:40') })
    .where('id', '=', insights.old)
    .execute();
  await buildInsight(kit, {
    ...mrfix,
    id: insights.search_up,
    campaign_id: campaigns.small_studios,
    reading_id: fixedId('reading', 'mrfix 2'),
    surface: 'search',
    kind: 'change',
    sentence: 'Search brought {clicks} clicks, {change} against the 28 days before.',
    slots: await slotsFor(kit, {
      clicks: ['search.clicks', products.mrfix, 'now'],
      change: ['search.clicks', products.mrfix, 'difference'],
    }),
    evidence: [
      referenceOf(kit, 'search.clicks', products.mrfix),
      referenceOf(kit, 'search.impressions', products.mrfix),
    ],
    confidence: 'likely',
    confidence_reason: 'Clicks and impressions agree. The holidays are inside this window.',
    mechanism: 'Most of the new clicks go to the two guides that were published in the window before.',
    state: 'acted',
    run_id: runs.weekly_analyst,
    created_at: moment(1, '05:40'),
  });
  await buildInsight(kit, {
    ...mrfix,
    id: insights.email_started,
    campaign_id: campaigns.nordic,
    surface: 'outreach',
    kind: 'count',
    sentence: 'Studios that wrote about a returned application answered first.',
    slots: {},
    evidence: [],
    confidence: 'possible',
    confidence_reason: 'Nine replies are too few for a rate.',
    mechanism: 'The first line of the email names what they wrote themselves.',
    state: 'dismissed',
    dismissed_by: omar,
    dismissed_at: moment(3, '09:30'),
    saved_by: dana,
    saved_via_login_id: loginIdOf(people.dana.identityId, 'operate'),
    created_at: moment(4, '16:20'),
  });
  await buildInsight(kit, {
    ...mrfix,
    id: insights.disputed,
    surface: 'search',
    kind: 'cause',
    sentence: 'The clash page would bring visits that the checklist article does not.',
    slots: {},
    evidence: [referenceOf(kit, 'search.impressions', products.mrfix)],
    confidence: 'possible',
    confidence_reason: 'It rests on impressions alone.',
    state: 'disputed',
    objection: 'The changelog calls the clash findings a beta. Visits to a promise are worth nothing.',
    disputed_by: dana,
    disputed_at: moment(5, '11:22'),
    run_id: runs.weekly_analyst,
    created_at: moment(6, '05:40'),
  });
  await buildInsight(kit, {
    org_id,
    product_id: products.pad,
    id: insights.pad_dip,
    campaign_id: campaigns.artists,
    reading_id: fixedId('reading', 'pad'),
    surface: 'communities',
    kind: 'comparison',
    sentence: 'Answering a person who asked brings installs. Posting to a feed barely does.',
    slots: {},
    evidence: [referenceOf(kit, 'appstore.first_downloads', products.pad)],
    confidence: 'likely',
    confidence_reason:
      'Two separate communities show the same thing, and each install came through a token of its own.',
    mechanism: 'A person who asks “can I use my iPad as a drawing tablet” is already looking for Pad.',
    state: 'acted',
    run_id: runs.weekly_analyst,
    created_at: moment(1, '05:41'),
  });
  await buildInsight(kit, {
    org_id,
    product_id: products.hopsesh,
    id: insights.hop_cloners,
    campaign_id: campaigns.launch,
    reading_id: fixedId('reading', 'hopsesh'),
    surface: 'oss',
    kind: 'count',
    sentence: 'It is too early for a trend. {stars} new stars and more people who cloned it are a start.',
    slots: {
      stars: { lineage: referenceOf(kit, 'github.stars', products.hopsesh), value: 'now', saved: null },
    },
    evidence: [referenceOf(kit, 'github.stars', products.hopsesh)],
    confidence: 'too_few_to_tell',
    confidence_reason: 'There are fewer than 30 in either window.',
    state: 'new',
    run_id: runs.weekly_analyst,
    created_at: moment(1, '05:42'),
  });
}

export async function seedRevisions(kit: Kit, places: Places): Promise<void> {
  const { moment, day } = kit;
  const none = { added: [], removed: [], changed: [] };
  const link = (insight: string, revision: string) =>
    kit.trx.updateTable('insights').set({ revision_id: revision }).where('id', '=', insight).execute();
  await buildRevision(kit, {
    id: revisions.move_effort,
    org_id,
    product_id: products.mrfix,
    campaign_id: campaigns.small_studios,
    reading_id: fixedId('reading', 'mrfix 2'),
    subject: 'Move two articles to a listing and a comparison page',
    insight_ids: [insights.answers_up],
    diff: {
      added: [
        {
          what: 'Ask the software review directory for a listing',
          to: 'Their form, no sign-in. The Operator fills it from the fact sheet.',
          part: 'task',
          venue_id: places.saashub,
          route: 'browser',
          text_tier: 'draft_ok',
          due_date: day(-2),
          minutes: 0,
        },
        {
          what: 'Comparison page: MrFix and Sheetwise, side by side',
          to: 'Two products compared, and nobody ranked.',
          part: 'task',
          venue_id: places.own_site,
          fact_ids: [facts.clashes],
          route: 'pull_request',
          text_tier: 'draft_ok',
          due_date: day(-9),
          minutes: 10,
        },
      ],
      removed: [
        {
          what: 'Article: a checklist for permit submission',
          from: 'Not started',
          part: 'task',
          route: 'pull_request',
          text_tier: 'draft_ok',
          minutes: 8,
        },
      ],
      changed: [
        { what: 'New articles', from: '3 a month', to: '1 a month' },
        {
          what: 'Measured by',
          from: 'Search clicks to the guides',
          to: 'Search clicks to the guides, and the share of best-of answers that name MrFix',
        },
        {
          what: 'Update the plan set QA guide',
          part: 'task',
          task_id: tasks.qa_guide,
          from: 'In three weeks',
          to: 'A week earlier',
          due_date: day(-14),
          minutes: 5,
        },
      ],
    },
    reasoning:
      'MrFix is strong where the plan keeps adding, and weak where it adds nothing. Best-of answers are written from two pages, and MrFix is on neither. So the same effort goes to the weak side.',
    expected_effect:
      'Best-of answers that name MrFix go from 4% to between 8% and 22% within two windows. It is an estimate, and rests on what the engines cite.',
    risk: 'The directory says no, or takes a month. Fewer articles, so search grows more slowly.',
    run_id: runs.answers_moved,
    answer_by: kit.ahead(1, '05:52'),
    default_action: 'accept',
    created_at: moment(0, '05:52'),
  });
  await link(insights.answers_up, revisions.move_effort);
  await buildRevision(kit, {
    id: revisions.launch_day,
    org_id,
    product_id: products.hopsesh,
    campaign_id: campaigns.launch,
    subject: 'The dev.to article moves from launch day to four days later',
    insight_ids: [insights.hop_cloners],
    diff: {
      ...none,
      changed: [
        {
          what: 'The article on dev.to',
          part: 'task',
          from: 'On launch day',
          to: 'Four days later',
          due_date: day(-6),
          minutes: 4,
        },
      ],
    },
    reasoning: 'Launch day belongs to the thread, and an article on the same day competes with it.',
    expected_effect: 'The same reads, and more answers in the thread.',
    run_id: runs.weekly_analyst,
    state: 'applied',
    decided_at: moment(2, '10:40'),
    applied_at: moment(2, '10:41'),
    answer_by: moment(2, '10:40'),
    default_action: 'accept',
    defaulted_at: moment(2, '10:40'),
    created_at: moment(3, '10:40'),
  });
  await buildRevision(kit, {
    id: revisions.accepted,
    org_id,
    product_id: products.pad,
    campaign_id: campaigns.artists,
    subject: 'Two of four weekly feed posts become answers',
    insight_ids: [insights.pad_dip],
    diff: { ...none, changed: [{ what: 'Feed posts', from: '4 a week', to: '2 a week' }] },
    reasoning: 'An answer to a person who asked brought most of the installs that a token could count.',
    expected_effect: 'More installs from the same minutes.',
    run_id: runs.weekly_analyst,
    state: 'applied',
    decided_by: lin,
    decided_at: moment(0, '08:14'),
    applied_at: moment(0, '08:15'),
    answer_by: kit.ahead(1, '05:50'),
    default_action: 'accept',
    created_at: moment(1, '05:50'),
  });
  await link(insights.pad_dip, revisions.accepted);
  await buildRevision(kit, {
    id: revisions.rejected,
    org_id,
    product_id: products.mrfix,
    campaign_id: campaigns.small_studios,
    subject: 'Post on LinkedIn every working day',
    insight_ids: [insights.search_up],
    diff: { ...none, changed: [{ what: 'LinkedIn posts', from: '2 a week', to: '5 a week' }] },
    reasoning: 'Each post brought a few visits to the guide.',
    expected_effect: 'About 30 more visits in a window.',
    risk: 'It takes 20 more minutes a week.',
    origin: 'coding_agent',
    proposed_by: dana,
    proposed_via_login_id: loginIdOf(people.dana.identityId, 'operate'),
    state: 'rejected',
    decided_by: dana,
    decided_at: moment(8, '09:20'),
    rejected_reason: 'I can stand behind two a week, not five.',
    answer_by: moment(7, '14:00'),
    default_action: 'wait',
    created_at: moment(9, '14:00'),
  });
  await buildRevision(kit, {
    id: revisions.undone,
    org_id,
    product_id: products.mrfix,
    campaign_id: campaigns.nordic,
    subject: 'Write to consultancies in the same wave',
    insight_ids: [insights.email_started],
    diff: {
      added: [{ what: 'Consultancies in Bergen and Oslo', to: '12 offices' }],
      removed: [],
      changed: [],
    },
    reasoning: 'They check drawings of others and answer to the same line.',
    expected_effect: 'Two or three more replies.',
    run_id: runs.weekly_analyst,
    state: 'rejected',
    decided_at: moment(12, '07:10'),
    undone_at: moment(12, '07:30'),
    undone_by: omar,
    undo_reason: 'Their questions are not the same. They get a sequence of their own.',
    rejected_reason: 'Undone within the day',
    answer_by: moment(12, '07:10'),
    default_action: 'accept',
    created_at: moment(13, '07:10'),
  });
  await buildRevision(kit, {
    id: fixedId('revision', 'discussed'),
    org_id,
    product_id: products.pad,
    campaign_id: campaigns.artists,
    subject: 'A listing in Japanese before the one in German',
    insight_ids: [insights.pad_dip],
    diff: { ...none, changed: [{ what: 'The next language', from: 'German', to: 'Japanese' }] },
    reasoning: 'Reviews in Japanese ask for it, and none in German do.',
    expected_effect: 'A small store that is easier to rank in.',
    origin: 'person',
    proposed_by: lin,
    state: 'in_discussion',
    answer_by: kit.ahead(5, '10:00'),
    default_action: 'wait',
    created_at: moment(2, '10:00'),
  });
}

interface Rule {
  readonly id: string;
  readonly text: string;
  readonly version?: number;
  readonly lesson?: string;
}

/** A layer with the version that runs read, the one before it, and a draft where one is given. */
export async function seedLayer(
  kit: Kit,
  layer: { id: string } & Partial<Parameters<typeof buildInstruction>[1]> & { org_id: string },
  given: {
    readonly before: readonly Rule[];
    readonly current: readonly Rule[];
    readonly draft?: readonly Rule[];
    readonly by: string;
    readonly days: number;
    readonly summary: string;
    readonly lesson?: string;
  },
): Promise<{ readonly current: string }> {
  const { moment } = kit;
  const items = (rules: readonly Rule[]) =>
    rules.map(({ id, text, version = 1, lesson }) => ({
      id,
      version,
      text,
      source: lesson === undefined ? { kind: 'person' } : { kind: 'lesson', lesson_id: lesson },
    })) as never;
  await buildInstruction(kit, { ...layer, created_at: moment(given.days + 30, '09:00') });
  const versionId = (n: number) => fixedId('instruction_version', `${layer.id} ${n}`);
  const version = (n: number, values: Partial<Parameters<typeof buildInstructionVersion>[1]>) =>
    buildInstructionVersion(kit, {
      id: versionId(n),
      org_id: layer.org_id,
      instruction_id: layer.id,
      version: n,
      created_by: given.by,
      ...values,
    });
  await version(1, {
    state: 'superseded',
    items: items(given.before),
    summary: 'The first rules',
    made_current_at: moment(given.days + 30, '09:05'),
    made_current_by: given.by,
    created_at: moment(given.days + 30, '09:00'),
  });
  await version(2, {
    state: 'current',
    items: items(given.current),
    summary: given.summary,
    diff: { from_version: 1 },
    ...(given.lesson === undefined ? {} : { author_kind: 'lesson', created_by: null }),
    made_current_at: moment(given.days, '10:05'),
    ...(given.lesson === undefined ? { made_current_by: given.by } : {}),
    created_at: moment(given.days, '10:00'),
  });
  if (given.draft !== undefined) {
    await version(3, {
      items: items(given.draft),
      summary: 'One more line, not in force',
      diff: { from_version: 2 },
      created_at: moment(1, '10:00'),
    });
  }
  await kit.trx
    .updateTable('instructions')
    .set({ current_version_id: versionId(2) })
    .where('id', '=', layer.id)
    .execute();
  return { current: versionId(2) };
}

export const change = (values: object) => ({
  layer: 'product',
  product_id: null,
  campaign_id: null,
  agent_type: null,
  do: 'add',
  item_id: null,
  text: null,
  before: null,
  ...values,
});

export async function seedLessons(kit: Kit): Promise<void> {
  const { moment } = kit;
  const lesson = (id: string, days: number, values: Partial<Parameters<typeof buildOrgLesson>[1]>) =>
    buildOrgLesson(kit, {
      id,
      org_id,
      rests_on_outside_text: false,
      proposed_run_id: runs.weekly_analyst,
      created_at: moment(days, '06:10'),
      ...values,
    });
  await lesson(lessons.proposed, 0, {
    product_id: products.pad,
    statement:
      'In drawing communities, an answer to a person who asked brings installs. A feed post barely does.',
    evidence: [
      { kind: 'insight', id: insights.pad_dip },
      { kind: 'placement', id: placements.reddit_answer },
    ] as never,
    prediction: 'The share of installs that come through an answer stays above half.',
    prediction_reading: { reading_id: null, due_on: kit.day(-28) },
    change: change({
      product_id: products.pad,
      text: 'Prefer an answer to an open question over a feed post when the thread scores 70 or more.',
    }),
    answer_by: kit.ahead(0, '16:20'),
    default_action: 'apply',
    expires_at: kit.ahead(28, '06:10'),
  });
  await lesson(lessons.mastodon_install_line, 1, {
    product_id: products.hopsesh,
    statement:
      'On hopsesh’s Mastodon server, a weekly note that tells people what to install is taken down as advertising.',
    evidence: [{ kind: 'placement', id: placements.mastodon_note }] as never,
    rests_on_outside_text: true,
    outside_source: 'The note of the moderators',
    prediction: 'The next two weekly notes stay up.',
    change: change({
      product_id: products.hopsesh,
      text: 'In a weekly note on Mastodon, say what changed. No install line.',
    }),
    answer_by: kit.ahead(6, '06:10'),
    default_action: 'wait',
    expires_at: kit.ahead(27, '06:10'),
  });

  await seedLayer(
    kit,
    { id: instructions.organization, org_id, layer: 'organization' },
    {
      before: [{ id: 'voice', text: 'Write as a person who made the thing. Say so.' }],
      current: [
        { id: 'voice', text: 'Write as a person who made the thing. Say so.' },
        { id: 'numbers', text: 'Every number names its source and its day.' },
        { id: 'price', text: 'Never give a price. Say “pricing on request”.' },
      ],
      draft: [
        { id: 'voice', text: 'Write as a person who made the thing. Say so in the first line.', version: 2 },
        { id: 'numbers', text: 'Every number names its source and its day.' },
        { id: 'price', text: 'Never give a price. Say “pricing on request”.' },
      ],
      by: dana,
      days: 40,
      summary: 'Numbers and prices',
    },
  );
  const layered = {
    opening: await seedLayer(
      kit,
      { id: instructions.drafter, org_id, layer: 'role', agent_type: 'drafter' },
      {
        before: [{ id: 'opening', text: 'Open with a question the reader has.' }],
        current: [
          {
            id: 'opening',
            version: 2,
            text: 'Open with the finding, in one plain sentence. No question as an opener.',
            lesson: lessons.open_with_the_finding,
          },
        ],
        by: dana,
        days: 8,
        summary: 'Open with the finding',
        lesson: lessons.open_with_the_finding,
      },
    ),
    analyst: await seedLayer(
      kit,
      { id: instructions.analyst, org_id, layer: 'role', agent_type: 'analyst' },
      {
        before: [{ id: 'windows', text: 'Compare whole windows of 28 days.' }],
        current: [
          { id: 'windows', text: 'Compare whole windows of 28 days.' },
          {
            id: 'listing',
            text: 'Read a listing experiment at 14 days, not before.',
            lesson: lessons.listing_at_14_days,
          },
        ],
        by: omar,
        days: 43,
        summary: 'Read a listing experiment at 14 days',
        lesson: lessons.listing_at_14_days,
      },
    ),
    mrfix: await seedLayer(
      kit,
      { id: instructions.mrfix, org_id, layer: 'product', product_id: products.mrfix },
      {
        before: [{ id: 'words', text: 'Say “finding”, never “error”, of what MrFix reports.' }],
        current: [
          { id: 'words', text: 'Say “finding”, never “error”, of what MrFix reports.' },
          {
            id: 'guide',
            text: 'Bring the plan set QA guide up to date before writing anything new.',
            lesson: lessons.guide_is_cited,
          },
        ],
        by: dana,
        days: 57,
        summary: 'The guide first',
        lesson: lessons.guide_is_cited,
      },
    ),
    pad: await seedLayer(
      kit,
      { id: instructions.pad, org_id, layer: 'product', product_id: products.pad },
      {
        before: [{ id: 'reddit', text: 'At most 3 answers a week in r/ipad.' }],
        current: [
          {
            id: 'reddit',
            version: 2,
            text: 'At most 2 answers a week in r/ipad.',
            lesson: lessons.reddit_two_a_week,
          },
        ],
        by: lin,
        days: 22,
        summary: 'Fewer answers in r/ipad',
        lesson: lessons.reddit_two_a_week,
      },
    ),
    hopsesh: await seedLayer(
      kit,
      { id: instructions.hopsesh, org_id, layer: 'product', product_id: products.hopsesh },
      {
        before: [{ id: 'maker', text: 'Say that we are the makers in every thread.' }],
        current: [
          { id: 'maker', text: 'Say that we are the makers in every thread.' },
          {
            id: 'weekday',
            text: 'Plan the weekly note for a weekday morning, not a weekend.',
            lesson: lessons.weekday_notes,
          },
        ],
        by: lin,
        days: 2,
        summary: 'The weekly note on a weekday',
        lesson: lessons.weekday_notes,
      },
    ),
  };

  await lesson(lessons.weekday_notes, 3, {
    product_id: products.hopsesh,
    state: 'applied',
    statement: 'A weekly note gets answers on a weekday morning, and almost none at a weekend.',
    evidence: [
      { kind: 'placement', id: placements.bluesky_thread },
      { kind: 'insight', id: insights.hop_cloners },
    ] as never,
    prediction: 'Notes on a weekday get at least twice the answers.',
    prediction_reading: { reading_id: null, due_on: kit.day(-26) },
    change: change({
      product_id: products.hopsesh,
      text: 'Plan the weekly note for a weekday morning, not a weekend.',
    }),
    instruction_version_id: layered.hopsesh.current,
    answer_by: moment(2, '20:15'),
    default_action: 'apply',
    defaulted_at: moment(2, '20:15'),
    applied_at: moment(2, '20:15'),
  });
  const record = {
    claim: 'For a business platform, best-of answers follow the pages the engines cite.',
    surface: 'answers',
    product_type: 'business_platform',
    place: null,
    mechanism: 'own_page_cited',
    direction: 'helped',
    evidence_class: 'measured',
    size: '100_to_999',
    held_for: 'one_reading',
    relates_to: null,
  } as const;
  const shared_ref = fixedId('shared_lesson', 'best of pages');
  await lesson(lessons.best_of_pages, 3, {
    scope: 'platform',
    state: 'waiting_review',
    statement:
      'For a business platform, best-of answers follow the pages the engines cite, not the product’s own articles.',
    evidence: [{ kind: 'insight', id: insights.answers_up }] as never,
    prediction: 'A product that is listed on the cited pages is named more often within two windows.',
    change: {},
    shared_payload: record,
    shared_ref,
    shared_at: moment(3, '06:02'),
  });
  await lesson(lessons.open_with_the_finding, 9, {
    state: 'applied',
    statement: 'Dana rewrites the opening of a LinkedIn draft four times in five.',
    evidence: [{ kind: 'plan_item', id: planItems.linkedin_series }] as never,
    prediction: 'Of the next five drafts, at most one opening is replaced.',
    change: change({
      layer: 'role',
      agent_type: 'drafter',
      do: 'rewrite',
      item_id: 'opening',
      text: 'Open with the finding, in one plain sentence. No question as an opener.',
      before: 'Open with a question the reader has.',
    }),
    instruction_version_id: layered.opening.current,
    applied_by: dana,
    applied_at: moment(8, '10:05'),
  });
  await lesson(lessons.reddit_two_a_week, 22, {
    product_id: products.pad,
    state: 'applied',
    statement: 'r/ipad removes an answer that carries a store link nobody asked for.',
    evidence: [{ kind: 'placement', id: placements.reddit_answer }] as never,
    rests_on_outside_text: true,
    outside_source: 'The rules of the community',
    prediction: 'No answer is removed in the next window.',
    change: change({
      product_id: products.pad,
      do: 'rewrite',
      item_id: 'reddit',
      text: 'At most 2 answers a week in r/ipad.',
      before: 'At most 3 answers a week in r/ipad.',
    }),
    instruction_version_id: layered.pad.current,
    applied_by: lin,
    applied_at: moment(22, '10:05'),
  });
  await lesson(lessons.first_email_days, 35, {
    product_id: products.mrfix,
    state: 'rolled_back',
    statement: 'First emails sent Tuesday to Thursday morning get more replies.',
    evidence: [{ kind: 'insight', id: insights.email_started }] as never,
    prediction: 'More replies inside those hours than outside them.',
    prediction_failures: 1,
    prediction_checked_at: moment(7, '06:00'),
    prediction_held: false,
    graded_at: moment(7, '06:00'),
    grade_supports: false,
    grade_reason: 'The next 26 sends showed no difference.',
    change: change({
      layer: 'role',
      agent_type: 'outreach',
      text: 'Send a first email Tuesday to Thursday, 08:00 to 10:00 in the reader’s time.',
    }),
    applied_by: omar,
    applied_at: moment(34, '09:00'),
    rolled_back_at: moment(7, '06:05'),
    rolled_back_reason: 'It did not hold at 28 days',
  });
  await lesson(lessons.listing_at_14_days, 43, {
    state: 'applied',
    statement: 'A listing test read at day 7 looked won. At day 14 it was level.',
    evidence: [{ kind: 'plan_item', id: planItems.pad_experiment }] as never,
    prediction: 'No experiment is called before 14 days.',
    prediction_checked_at: moment(15, '06:00'),
    prediction_held: true,
    change: change({
      layer: 'role',
      agent_type: 'analyst',
      text: 'Read a listing experiment at 14 days, not before.',
    }),
    instruction_version_id: layered.analyst.current,
    applied_by: omar,
    applied_at: moment(43, '10:05'),
  });
  await lesson(lessons.guide_is_cited, 57, {
    product_id: products.mrfix,
    state: 'applied',
    statement: 'The QA guide is the page engines cite for MrFix. New articles are not.',
    evidence: [{ kind: 'insight', id: insights.old }] as never,
    prediction: 'The guide is cited in more answers in the next window.',
    prediction_checked_at: moment(29, '06:00'),
    prediction_held: true,
    graded_at: moment(29, '06:00'),
    grade_supports: true,
    grade_reason: 'Cited in 14% of the answers, and 6% before.',
    change: change({
      product_id: products.mrfix,
      text: 'Bring the plan set QA guide up to date before writing anything new.',
    }),
    instruction_version_id: layered.mrfix.current,
    applied_by: dana,
    applied_at: moment(57, '10:05'),
  });
  await lesson(lessons.rejected, 18, {
    product_id: products.pad,
    state: 'rejected',
    statement: 'Posts with a picture of a pear do better.',
    evidence: [{ kind: 'insight', id: insights.pad_dip }] as never,
    change: change({ product_id: products.pad, text: 'Use the still life with pears in every post.' }),
    rejected_by: lin,
    rejected_at: moment(17, '11:00'),
    rejected_reason: 'Three posts. It is the drawing, not the pear.',
  });
  await lesson(lessons.expired, 60, {
    product_id: products.mrfix,
    state: 'expired',
    statement: 'Answers in the forum of architects are read for months.',
    evidence: [{ kind: 'placement', id: placements.studio_forum }] as never,
    change: change({ product_id: products.mrfix, text: 'Count a forum answer for 90 days.' }),
    expired_at: moment(32, '06:10'),
  });

  // A version and its lesson name each other, so the version learns the name of its lesson last.
  for (const [layer, lesson_id] of [
    ['opening', lessons.open_with_the_finding],
    ['analyst', lessons.listing_at_14_days],
    ['mrfix', lessons.guide_is_cited],
    ['pad', lessons.reddit_two_a_week],
    ['hopsesh', lessons.weekday_notes],
  ] as const) {
    await kit.trx
      .updateTable('instruction_versions')
      .set({ lesson_id })
      .where('id', '=', layered[layer].current)
      .execute();
  }

  await seedCases(kit);
  await seedProposals(kit, shared_ref, record);
}

async function seedCases(kit: Kit): Promise<void> {
  await buildInstructionCase(kit, {
    org_id,
    task: 'drafter.write',
    name: 'A LinkedIn post about a returned set',
    inputs: {
      job: 'Write a post of at most 900 characters about sets that come back.',
      reference: [{ name: 'The fact sheet', text: 'MrFix reviews a plan set before it goes out.' }],
      outside: [],
    },
    expected: { answer: null, checks: [], rubric: 'It opens with the finding and names no price.' },
    saved_by: dana,
    created_at: kit.moment(8, '10:20'),
  });
  await buildInstructionCase(kit, {
    org_id,
    task: 'sorter.classify',
    name: 'A reply that asks for a demo',
    inputs: {
      job: 'Which kind of reply is it?',
      reference: [],
      outside: [{ source: 'A reply', text: 'Yes, show me. Tuesday the 19th?' }],
    },
    expected: { answer: 'interested', checks: [], rubric: null },
    saved_by: omar,
    saved_via_login_id: null,
    created_at: kit.moment(20, '10:20'),
  });
}

/** What waits for the platform's review, and what was decided. */
async function seedProposals(kit: Kit, shared_ref: string, record: object): Promise<void> {
  const { moment, day } = kit;
  const source = (publisher: string, url: string | null, days: number, quote: string) => ({
    url,
    publisher,
    source_kind: url === null ? 'own_results' : 'documented',
    source_date: day(days),
    read_on: day(4),
    opened: true,
    quote,
  });
  const content = {
    key: null,
    kind: 'tactic',
    title: 'Link llms.txt from where coding agents look',
    summary: 'Coding agents are its plausible readers, and only when something points them to it.',
    statement:
      'Link llms.txt from the README, the header of the documentation and the metadata of the package. Measure it in server logs, not in answers.',
    works_when: 'The product is used by people whose agents read its documentation.',
    fails_when: 'Nothing links to the file.',
    surface: 'answers',
    product_types: ['open_source', 'business_platform'],
    also_for: [],
    needs: [],
    phase: null,
    route: 'pull_request',
    text_tier: 'draft_ok',
    mechanism: 'Requests for the file by coding agents',
    mechanism_check: 'Server logs',
    effort_minutes: 15,
    lead_time_days: 7,
    gates: [],
    evidence_strength: 'vendor_published',
    confidence: 'medium',
    verify_every_days: 90,
    effective_on: null,
  };
  await buildLearningProposal(kit, {
    id: proposals.retire_llms_file,
    kind: 'retire',
    knowledge_item_id: knowledge.llms_file,
    diff: {
      changes: [
        {
          action: 'retire',
          knowledge_item_id: knowledge.llms_file,
          based_on_version: 1,
          reason: 'contradicted',
          replaced_by: 'added',
        },
        {
          action: 'add',
          values: content,
          sources: [
            source(
              'A vendor of crawlers',
              'https://crawlers.example/llms-study',
              146,
              'Most of the files received no requests.',
            ),
          ],
        },
      ],
      note: 'None of the engines documents reading the file.',
      weakened_by: 'The main number comes from a vendor and covers one period.',
    } as never,
    evidence: [
      source(
        'A vendor of crawlers',
        'https://crawlers.example/llms-study',
        146,
        'Most of the files received no requests.',
      ),
      source(
        'Documentation of an engine',
        'https://engine.example/docs/crawling',
        60,
        'Pages are found by links and sitemaps.',
      ),
    ] as never,
    created_at: moment(3, '03:10'),
    expires_at: kit.ahead(87, '03:10'),
  });
  await buildLearningProposal(kit, {
    id: proposals.reddit_api_closes,
    kind: 'dated_change',
    origin: 'watch',
    diff: {
      changes: [
        {
          action: 'add',
          values: {
            ...content,
            kind: 'dated_change',
            title: 'Reddit’s public API closes in March',
            summary: 'Listening moves to Reddit’s own monitor.',
            statement: 'Applications without an agreement stop reading on 1 March.',
            surface: 'communities',
            product_types: [],
            evidence_strength: 'documented',
            confidence: 'high',
            effective_on: day(-48),
          },
          sources: [source('Reddit', 'https://support.reddithelp.com/hc/api', 1, 'Access ends on 1 March.')],
        },
      ],
      note: 'A date, and no tactic.',
    } as never,
    evidence: [
      source('Reddit', 'https://support.reddithelp.com/hc/api', 1, 'Access ends on 1 March.'),
    ] as never,
    created_at: moment(1, '03:12'),
    expires_at: kit.ahead(89, '03:12'),
  });
  await buildLearningProposal(kit, {
    id: proposals.answer_first_issue,
    kind: 'edit',
    origin: 'verify',
    knowledge_item_id: knowledge.maker_first,
    diff: {
      changes: [
        {
          action: 'edit',
          knowledge_item_id: knowledge.maker_first,
          based_on_version: 1,
          values: { summary: 'Say who you are in the first line, and answer within 48 hours.' },
        },
      ],
      note: 'Two items said one thing.',
    } as never,
    evidence: [
      source(
        'A study of first issues',
        'https://research.example/first-issues',
        260,
        'A quick answer keeps newcomers.',
      ),
    ] as never,
    question: 'Is the study about projects of any size?',
    asked_at: moment(1, '09:00'),
    created_at: moment(2, '03:20'),
    expires_at: kit.ahead(88, '03:20'),
  });
  await buildLearningProposal(kit, {
    id: proposals.best_of_pages,
    kind: 'lesson_record',
    origin: 'lesson',
    shared_ref,
    diff: { changes: [], note: 'What one organization’s results showed.', record } as never,
    evidence: [source('Results of one organization', null, 3, 'Named more often on cited pages.')] as never,
    created_at: moment(3, '06:02'),
    expires_at: kit.ahead(87, '06:02'),
  });
  const decided = (id: string, state: string, days: number, note: string, values: object) =>
    buildLearningProposal(kit, {
      id,
      kind: 'edit',
      knowledge_item_id: knowledge.checkable_facts,
      state,
      diff: {
        changes: [
          {
            action: 'edit',
            knowledge_item_id: knowledge.checkable_facts,
            based_on_version: 1,
            values: { verify_every_days: 60 },
          },
        ],
        note,
      } as never,
      evidence: [
        source(
          'Documentation of an engine',
          'https://engine.example/docs/answers',
          80,
          'Answers name their sources.',
        ),
      ] as never,
      decided_at: moment(days, '10:00'),
      created_at: moment(days + 3, '03:10'),
      expires_at: kit.ahead(90 - days, '03:10'),
      ...values,
    });
  await decided(proposals.approved, 'approved', 9, 'Looked at more often.', {});
  await decided(proposals.rejected, 'rejected', 12, 'One vendor says so.', {
    decision_reason: 'One source, and it sells what it recommends.',
  });
  await decided(proposals.rolled_back, 'rolled_back', 20, 'A shorter interval.', {
    rolled_back_at: moment(16, '10:00'),
    rollback_reason: 'It made more work than it found.',
  });
}
