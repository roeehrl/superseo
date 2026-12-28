/**
 * What went out for Codonic, what waits for a yes and what never left: drafts in every state of chapter 21 section 6,
 * approvals and standing approvals in every state of sections 7 and 8, the placements that came of them and their
 * links. The screens Draft, Approvals, ApprovalDetail, StandingApprovals and Placements.
 */
import { buildApproval, buildLink, buildPlacement, buildStandingApproval } from '../../builders/draft.ts';
import { buildLinkClick } from '../../builders/measurement.ts';
import { buildWrittenDraft, type WrittenDraft } from '../../builders/sample_drafts.ts';
import { buildOpportunity } from '../../builders/venue.ts';
import { fixedId } from '../../ids.ts';
import { codonic, loginIdOf, people } from '../index.ts';
import {
  accounts,
  approvals,
  audiences,
  campaigns,
  drafts,
  facts,
  files,
  knowledge,
  leads,
  links,
  mailboxes,
  mailThreads,
  placements,
  products,
  runs,
  sequences,
  sources,
  standing,
  storeExperiments,
  tasks,
} from './ids.ts';
import type { Kit } from './kit.ts';
import { secondWave, type Written } from './outreach.ts';
import { emails, optOutLine } from './texts.ts';
import type { PlaceKey, Places } from './venues.ts';

const org_id = codonic.id;
const dana = people.dana.membershipId;
const omar = people.omar.membershipId;
const lin = people.lin.membershipId;
const danasAgent = loginIdOf(people.dana.identityId, 'operate');
const DAY = 86_400_000;

type DraftKey = keyof typeof drafts;
type Text = Omit<WrittenDraft, 'org_id' | 'product_id' | 'venue_id' | 'versions'> & {
  readonly product: 'mrfix' | 'pad' | 'hopsesh';
  readonly place: PlaceKey;
  readonly days: number;
  readonly time: string;
  readonly body?: string;
  readonly versions?: WrittenDraft['versions'];
  readonly by?: 'agent' | 'person' | 'coding_agent';
};

const versionOf = (key: DraftKey, version = 1) => fixedId('draft_version', `${key} ${version}`);

/** What the texts say. The clicks of a reader go through the link that each one carries. */
const texts = {
  linkedin:
    'A door tag says D-14 on the plan and D-41 in the schedule. Nobody sees it until the frame arrives on site.\n\nMost small studios have no one whose job is QA. The set goes out when the deadline says so. I make MrFix: it reviews a plan set before submission and returns findings a reviewer accepts or returns.\n\nWe wrote down how small studios check a set, with or without us: mrfix.codonic.dev/guides/plan-set-qa',
  bluesky_launch:
    'hopsesh 0.9 is out. Start a coding-agent session on your laptop, continue it on your desktop or in another agent. New: a desktop app, and Windows through Scoop. I make it. It is open source.',
  mastodon_launch:
    'Released hopsesh 0.9 today. It moves a coding-agent session to another machine, or to another agent, without losing your place. This release adds the desktop app and a Scoop bucket. I am the maker and I will answer questions here.',
  note: 'Weekly note from hopsesh. Release 0.9 is planned for Thursday, with a desktop app and a Scoop bucket. If you run coding agents on two machines, hopsesh carries a session from one to the other. I am the maker.',
  bluesky_reply:
    'hopsesh does that: it writes the session to a file that the other machine picks up, in the same agent or in another one. I make it, and it is open source. What are you moving between?',
  bluesky_thread:
    'Three ways to move a coding-agent session to another machine, and what each one loses on the way. The third is mine.',
  short: 'Turn your tablet into a pressure-sensitive pen tablet for Mac or PC. Free.',
  ipad: 'Yes. You need the tablet, its pen and something that carries the pen’s pressure to the computer. I make one such app, Pad. Whichever you take: put both devices on the same 5 GHz network first, that is what most lag comes from.',
} as const;

/** How many days ago the weekly note went out on Bluesky, and the two answers under it. */
const daysOfNotes = [18, 12, 15] as const;
/** Where people asked under that note what the two answers are about. */
const askedUnderNote = [
  'https://bsky.example/profile/noor/post/2n1',
  'https://bsky.example/profile/tim/post/2n2',
] as const;

export async function seedDrafts(kit: Kit, places: Places): Promise<void> {
  const { moment } = kit;
  const write = (key: DraftKey, given: Text) => {
    const { product, place, days, time, body, versions, by = 'agent', ...values } = given;
    const created_at = moment(days, time);
    return buildWrittenDraft(kit, {
      id: drafts[key],
      org_id,
      product_id: products[product],
      venue_id: places[place],
      language: 'en',
      created_at,
      ...(values.state === 'sent' ? { sent_at: created_at } : {}),
      ...values,
      versions: versions ?? [
        {
          id: versionOf(key),
          created_at,
          body: body ?? 'A text.',
          ...(by === 'agent'
            ? {}
            : by === 'person'
              ? { author_kind: 'person', author_id: dana }
              : { author_kind: 'person_agent', author_id: dana, author_via_login_id: danasAgent }),
        },
      ],
    });
  };
  const studios = { product: 'mrfix', campaign_id: campaigns.small_studios } as const;
  const artists = { product: 'pad', campaign_id: campaigns.artists } as const;
  const launch = { product: 'hopsesh', campaign_id: campaigns.launch } as const;
  const used = (...entries: readonly (readonly [string, string])[]) =>
    entries.map(([claim, fact_id]) => ({ claim, fact_id })) as never;

  // The one that the pictures show first: three versions, and a phrase that no fact carries.
  await write('linkedin_post', {
    ...studios,
    place: 'linkedin',
    days: 0,
    time: '05:02',
    account_id: accounts.linkedin_dana,
    task_id: tasks.linkedin_post,
    route: 'api',
    title: 'How a plan review catches clashes before the site does',
    link_id: links.guide_linkedin,
    state: 'flagged',
    review_rounds: 1,
    versions: [
      {
        id: versionOf('linkedin_post', 1),
        created_at: moment(0, '05:02'),
        run_id: runs.linkedin,
        body: 'MrFix finds what is wrong in a plan set before it goes out. It reviews every sheet and returns findings. Try it on one project.',
        note: 'First draft, from the brief of the campaign and 5 facts.',
        checks: {
          reviewer: {
            result: 'fail',
            provider: 'gemini',
            flags: [
              {
                id: 'reads-like-an-advert',
                flag: 'reviewer_note',
                words: 'MrFix finds what is wrong in a plan set',
                text: 'The opening reads like an advert. Start with the thing that goes wrong, then say who you are.',
                rule: { id: 'reviewer', version: '1' },
                level: 'fail',
                can_override: true,
              },
            ] as never,
          },
        },
      },
      {
        id: versionOf('linkedin_post', 2),
        created_at: moment(0, '05:08'),
        run_id: runs.linkedin,
        body: texts.linkedin,
        note: 'Opens with what goes wrong on site, as the Reviewer asked.',
        facts_used: used(
          ['It reviews a plan set before submission', facts.reviews_a_set],
          ['It returns findings a reviewer accepts or returns', facts.finding_links],
          ['Most small studios have no one whose job is QA', facts.studios_3_to_20],
        ),
      },
      {
        id: versionOf('linkedin_post', 3),
        author_kind: 'person',
        author_id: dana,
        created_at: moment(0, '08:42'),
        body: texts.linkedin.replace(
          'accepts or returns.',
          'accepts or returns, and it cuts review time in half.',
        ),
        note: 'One line of my own, one new claim.',
        facts_used: used(['It reviews a plan set before submission', facts.reviews_a_set]),
        checks: {
          fact_sheet: {
            result: 'fail',
            first_failed_at: moment(0, '08:42'),
            flags: [
              {
                id: 'cuts-review-time',
                flag: 'no_fact',
                words: 'cuts review time in half',
                text: 'No confirmed fact says this. Remove it, or add the fact with its source.',
                rule: { id: 'fact_sheet', version: '1' },
                level: 'fail',
                can_override: false,
              },
            ] as never,
          },
          reviewer: {
            result: 'not_run',
            not_run_reason: 'It reads the text once the other seven checks are settled',
          },
        },
      },
    ],
  });
  await write('play_experiment_b', {
    ...artists,
    place: 'google_play',
    days: 0,
    time: '04:50',
    account_id: accounts.google_play_codonic,
    task_id: tasks.pad_experiment_b,
    route: 'api',
    text_kind: 'listing_text',
    title: 'Google Play short description, experiment B',
    state: 'waiting_approval',
    versions: [
      {
        id: versionOf('play_experiment_b'),
        run_id: runs.experiment_b,
        created_at: moment(0, '04:50'),
        fields: { short_description: texts.short },
        facts_used: used(['Pressure-sensitive', facts.pad_pressure]),
      },
    ],
  });
  await write('launch_posts', {
    ...launch,
    place: 'bluesky',
    days: 0,
    time: '07:24',
    account_id: accounts.bluesky_hopsesh,
    task_id: tasks.hop_launch_posts,
    route: 'api',
    title: 'hopsesh 0.9 on Bluesky',
    state: 'waiting_approval',
    body: texts.bluesky_launch,
    by: 'coding_agent',
  });
  await write('launch_mastodon', {
    ...launch,
    place: 'mastodon',
    days: 0,
    time: '07:25',
    account_id: accounts.mastodon_hopsesh,
    task_id: tasks.hop_launch_posts,
    route: 'api',
    title: 'hopsesh 0.9 on Mastodon',
    state: 'ready',
    body: texts.mastodon_launch,
    by: 'coding_agent',
  });
  await write('show_hn_brief', {
    ...launch,
    place: 'show_hn',
    days: 0,
    time: '07:39',
    account_id: accounts.hacker_news_dana,
    task_id: tasks.hop_show_hn,
    route: 'by_hand',
    kind: 'brief',
    title: 'Show HN for 0.9',
    versions: [
      {
        id: versionOf('show_hn_brief'),
        run_id: runs.show_hn,
        author_agent_type: 'drafter',
        created_at: moment(0, '07:39'),
        brief: {
          structure: [
            'Who you are, and that you made it',
            'The problem, and where you ran into it yourself',
            'How it works, with the detail a developer would ask for',
            'What it does not do yet. Say it before someone else does',
            'How to try it with no sign-up. One install line',
            'An open question: what feedback you want',
          ],
          timing: 'Between 15:00 and 17:00 UTC, once the release is tagged',
          do_not: ['No capitals for emphasis', 'No request for votes', 'No text that a program wrote'],
          gates: ['The install line works on three systems', 'Release 0.9 is tagged'],
          why: 'The place wants a person’s own words, so there is no draft',
          knowledge_item_id: knowledge.person_writes,
        },
      },
    ],
  });
  await write('studio_answer', {
    ...studios,
    place: 'reddit',
    days: 0,
    time: '07:08',
    account_id: accounts.reddit_dana,
    task_id: tasks.thread_answers,
    route: 'by_hand',
    text_kind: 'reply',
    title: 'Reply in a drawing forum',
    answers_url: 'https://www.reddit.example/comments/studio-checks',
    versions: [
      {
        id: versionOf('studio_answer'),
        run_id: runs.price_drafts,
        created_at: moment(0, '07:08'),
        body: 'We ask every studio we meet how they do it. Most compare the sheet list with the title blocks first, then the door schedule with the plan. I make MrFix, which does those two for a whole set. Whichever way: do it two days before, not the night before.',
        facts_used: used(['It checks across sheets', facts.checks_across]),
        claims_left_out: [
          { claim: 'What a seat costs', why: 'No price is on the fact sheet', question_id: null },
        ] as never,
      },
    ],
  });
  await write('studio_answer_two', {
    ...studios,
    place: 'reddit',
    days: 0,
    time: '07:09',
    account_id: accounts.reddit_dana,
    task_id: tasks.thread_answers,
    route: 'by_hand',
    text_kind: 'reply',
    title: 'Reply in a BIM managers’ forum',
    body: 'It reads PDF, so it does not matter which tool drew the sheets. I make it, so take this as one voice.',
  });
  await write('qa_page', {
    ...studios,
    place: 'own_site',
    days: 0,
    time: '08:30',
    task_id: tasks.qa_page,
    route: 'pull_request',
    text_kind: 'page',
    title: 'QA before submission for a studio of five',
    state: 'drafting',
    repository_source_id: sources.mrfix_repository,
    versions: [
      {
        id: versionOf('qa_page'),
        created_at: moment(0, '08:30'),
        checks: null,
        change_set: [
          {
            path: 'site/use-cases/studio-of-five.md',
            before: null,
            after: '# QA before submission for a studio of five\n\nNobody here has QA in their title.',
            language: 'en',
          },
        ],
      },
    ],
  });
  await write('approved_text', {
    ...artists,
    place: 'x',
    days: 1,
    time: '16:00',
    account_id: accounts.x_codonic,
    route: 'api',
    title: 'A pen for one euro',
    state: 'approved',
    body: 'A pen tip lasts longer when the pressure curve is softer. That is all this post is about.',
  });
  await write('bluesky_reply', {
    ...launch,
    place: 'bluesky',
    days: 1,
    time: '21:52',
    account_id: accounts.bluesky_hopsesh,
    task_id: tasks.hop_thread,
    route: 'api',
    text_kind: 'reply',
    title: 'Reply in the thread on session hand-off',
    answers_url: 'https://bsky.example/profile/dev/post/3k1',
    link_id: links.bluesky,
    state: 'sent',
    body: texts.bluesky_reply,
  });
  await write('play_review_reply', {
    ...artists,
    place: 'google_play',
    days: 1,
    time: '15:07',
    account_id: accounts.google_play_codonic,
    task_id: tasks.pad_reviews,
    route: 'api',
    text_kind: 'review_reply',
    title: 'Reply to a 5-star review on Google Play',
    state: 'sent',
    body: 'Thank you. If you draw large: the curve editor has a softer start for that.',
  });
  await write('mastodon_note', {
    ...launch,
    place: 'mastodon',
    days: 3,
    time: '13:05',
    account_id: accounts.mastodon_hopsesh,
    route: 'api',
    text_kind: 'weekly_note',
    title: 'Weekly note: what is in 0.9, and when',
    state: 'sent',
    body: texts.note,
  });
  await write('x_curve', {
    ...artists,
    place: 'x',
    days: 6,
    time: '10:40',
    account_id: accounts.x_codonic,
    task_id: tasks.pad_x_post,
    route: 'api',
    title: 'The new pressure curve editor',
    state: 'sent_back',
    body: 'Pad has a new editor for the pressure curve.',
  });
  await write('devto_article', {
    ...launch,
    place: 'dev_to',
    days: 8,
    time: '09:50',
    account_id: accounts.dev_to_codonic,
    route: 'api',
    text_kind: 'article',
    title: 'Moving a session between two agents',
    versions: [
      {
        id: versionOf('devto_article', 1),
        created_at: moment(8, '09:50'),
        body: 'What a session is made of, and what of it can move.',
      },
      {
        id: versionOf('devto_article', 2),
        created_at: moment(8, '10:01'),
        author_kind: 'person',
        author_id: dana,
        body: 'What a session is made of, and what of it can move. And what cannot.',
      },
    ],
  });
  await write('forum_price', {
    ...studios,
    place: 'reddit',
    days: 0,
    time: '06:02',
    account_id: accounts.reddit_dana,
    task_id: tasks.forum_reply,
    route: 'by_hand',
    text_kind: 'reply',
    title: 'Reply in an architecture forum',
    state: 'discarded',
    discarded_at: moment(0, '06:05'),
    discarded_by: dana,
    versions: [
      {
        id: versionOf('forum_price'),
        run_id: runs.forum_refused,
        created_at: moment(0, '06:02'),
        body: 'It costs $49 for each seat.',
        checks: {
          fact_sheet: {
            result: 'fail',
            flags: [
              {
                id: 'price',
                flag: 'no_fact',
                words: '$49 for each seat',
                text: 'No price is on the fact sheet',
                rule: { id: 'fact_sheet', version: '1' },
                level: 'fail',
                can_override: false,
              },
            ] as never,
          },
        },
      },
    ],
  });
  await write('readme_fix', {
    ...launch,
    place: 'own_site',
    days: 0,
    time: '08:55',
    task_id: tasks.hop_readme,
    route: 'pull_request',
    text_kind: 'page',
    title: 'Two fixes in the README',
    state: 'sent',
    repository_source_id: sources.hopsesh_repository,
    versions: [
      {
        id: versionOf('readme_fix'),
        run_id: runs.readme_audit,
        author_agent_type: 'auditor',
        created_at: moment(0, '08:55'),
        change_set: [
          {
            path: 'README.md',
            before: 'brew install hopsesh',
            after: 'brew install codonic/tap/hopsesh',
            language: 'en',
          },
        ],
      },
    ],
  });
  await write('pad_promo', {
    ...artists,
    place: 'app_store',
    days: 14,
    time: '22:10',
    account_id: accounts.app_store_codonic,
    route: 'api',
    text_kind: 'listing_text',
    title: 'App Store promotional text for the holidays',
    state: 'stale',
    stale_reason: 'The holidays are over',
    stale_at: moment(7, '22:14'),
    versions: [
      {
        id: versionOf('pad_promo'),
        created_at: moment(14, '22:10'),
        fields: { promotional_text: 'A new tablet under the tree? It is a pen tablet too.' },
      },
    ],
  });
  await write('x_plain', {
    ...artists,
    place: 'x',
    days: 2,
    time: '12:10',
    account_id: accounts.x_codonic,
    route: 'api',
    title: 'Where three painting apps keep their pressure setting',
    state: 'sent',
    body: 'Where three painting apps keep their pressure setting: brush panel, preferences, and one of them under the pen icon.',
  });
  await write('ipad_answer', {
    ...artists,
    place: 'ipad',
    days: 0,
    time: '06:48',
    account_id: accounts.reddit_dana,
    task_id: tasks.pad_ipad_answer,
    route: 'by_hand',
    text_kind: 'reply',
    title: 'Answer: can my iPad be a pen tablet for a PC?',
    answers_url: 'https://www.reddit.example/comments/ipad-for-pc',
    link_id: links.reddit,
    body: texts.ipad,
  });
  await write('mastodon_fix', {
    ...launch,
    place: 'mastodon',
    days: 7,
    time: '09:30',
    account_id: accounts.mastodon_hopsesh,
    route: 'api',
    title: 'Notes on the 0.8.2 fix',
    state: 'sent',
    body: '0.8.2 fixes a session that could not be read when its folder had a space in its name.',
  });
  await write('old_comparison', {
    ...studios,
    place: 'own_site',
    days: 25,
    time: '10:00',
    route: 'pull_request',
    text_kind: 'page',
    title: 'A comparison of three review tools',
    state: 'stale',
    stale_reason: 'A fact it rests on was retired',
    stale_at: moment(9, '10:00'),
    body: 'Three tools, and what each of them reads.',
  });
  await write('bluesky_thread', {
    ...launch,
    place: 'bluesky',
    days: 1,
    time: '08:58',
    account_id: accounts.bluesky_hopsesh,
    route: 'api',
    text_kind: 'thread',
    title: 'Bluesky thread on session hand-off',
    state: 'sent',
    body: texts.bluesky_thread,
  });
  for (const [n, key] of (['bluesky_note', 'hopsesh_reply_one', 'hopsesh_reply_two'] as const).entries()) {
    await write(key, {
      ...launch,
      place: 'bluesky',
      days: daysOfNotes[n] as number,
      time: '10:00',
      account_id: accounts.bluesky_hopsesh,
      route: 'api',
      text_kind: n === 0 ? 'weekly_note' : 'reply',
      ...(n === 0 ? {} : { answers_url: askedUnderNote[n - 1] as string }),
      title: ['The week at hopsesh', 'What a session file holds', 'Which agents it reads'][n] as string,
      state: 'sent',
      body: [
        texts.note,
        'It holds the messages, the files that were open and the working folder. I make it.',
        'Three of them today, and the format is open. I make it.',
      ][n] as string,
    });
  }
  for (const [n, key] of (['review_one', 'review_two', 'review_three'] as const).entries()) {
    await write(key, {
      ...artists,
      place: 'google_play',
      days: 11 + n,
      time: '09:00',
      account_id: accounts.google_play_codonic,
      route: 'api',
      text_kind: 'review_reply',
      title: `Reply to a ${n === 0 ? 4 : 5}-star review`,
      state: 'sent',
      body: [
        'Thank you. The lag you see goes away on a 5 GHz network.',
        'Thank you. A friend who draws is the best place to tell it.',
        'Thank you. The shortcut you miss is under the pen icon.',
      ][n] as string,
    });
  }
  for (const [n, key] of (['x_one', 'x_two', 'x_three'] as const).entries()) {
    await write(key, {
      ...artists,
      place: 'x',
      days: 13 + n * 4,
      time: '11:00',
      account_id: accounts.x_codonic,
      route: 'api',
      title: ['One layer, three pens', 'A left hand and a tablet', 'Ink on glass'][n] as string,
      state: 'sent',
      body: [
        'One layer, three pens, no undo.',
        'Left-handed? Turn the tablet, not the picture.',
        'Ink on glass feels slow at first. It is the hand.',
      ][n] as string,
    });
  }
}

/** What waits for the leads and the mailboxes: an answer to a studio, and the first emails of three. */
export async function seedMailDrafts(kit: Kit, places: Places): Promise<void> {
  const { moment } = kit;
  const mail = {
    org_id,
    product_id: products.mrfix,
    campaign_id: campaigns.nordic,
    venue_id: places.buyers,
    mailbox_id: mailboxes.dana_reach,
    route: 'api',
    language: 'en',
  } as const;
  const answers = [
    [
      'nordlys_answer',
      'nordlys',
      'Re: Plan checks before submission at Nordlys',
      'Hi Ingrid,\n\nHere is the plan for Thursday at 14:00, half an hour. You bring one of your own sets and we run a review on it while you watch.\n\nAn outside reviewer can read the findings through a shared link, without a seat. On Norwegian sheet titles I can’t promise anything yet, so let’s try it on your set.\n\nDana',
      'ready',
      0,
      '08:44',
    ],
    [
      'vindfang_answer',
      'vindfang',
      'Re: Plan checks before submission at Vindfang',
      'Hi Marit,\n\nIt reads PDF, so it does not matter which tool drew the sheets. Shall we look at the one that came back?\n\nDana',
      'waiting_approval',
      0,
      '08:13',
    ],
    [
      'studio_formats',
      'linje_nord',
      'Re: Plan checks before submission at Linje Nord',
      'Hi Tuva,\n\nYes: what your engineer sends as PDF is read with the rest of the set. Friday at ten it is.\n\nDana',
      'sent',
      4,
      '14:12',
    ],
  ] as const;
  for (const [key, lead, title, body, state, days, time] of answers) {
    await buildWrittenDraft(kit, {
      ...mail,
      id: drafts[key],
      title,
      text_kind: 'email_answer',
      state,
      mail_thread_id: mailThreads[lead],
      lead_person_id: fixedId('lead_person', lead),
      ...(key === 'nordlys_answer' ? { task_id: tasks.nordic_replies } : {}),
      created_at: moment(days, time),
      ...(state === 'sent' ? { sent_at: moment(days, time) } : {}),
      versions: [{ id: versionOf(key), body, author_agent_type: 'outreach', created_at: moment(days, time) }],
    });
    if (state === 'sent') continue;
    await kit.trx
      .updateTable('mail_threads')
      .set({ draft_id: drafts[key], ...(state === 'waiting_approval' ? { state: 'answer_waiting' } : {}) })
      .where('org_id', '=', org_id)
      .where('id', '=', mailThreads[lead])
      .execute();
  }
  for (const [n, key] of (['example_one', 'example_two', 'example_three'] as const).entries()) {
    const [lead, name, person] = [
      ['kvist', 'Kvist & Vinkel Arkitektkontor', 'Elsa'],
      ['sju_soyler', 'Sju Søyler Arkitekter', 'Henrik'],
      ['holmen', 'Holmen Tegnestue', 'Anders'],
    ][n] as [string, string, string];
    await buildWrittenDraft(kit, {
      ...mail,
      id: drafts[key],
      title: emails.subject,
      text_kind: 'email_first',
      lead_person_id: fixedId('lead_person', lead),
      state: 'ready',
      created_at: moment(1, `22:0${7 + n}`),
      versions: [
        {
          id: versionOf(key),
          run_id: runs.second_wave,
          author_agent_type: 'outreach',
          created_at: moment(1, `22:0${7 + n}`),
          body: `Hi ${person},\n\nI saw on your site that ${name} takes sets through the municipal application.\n\n${emails.first}\n\nDana Reyes, Codonic\n${optOutLine}`,
        },
      ],
    });
  }
}

type StandingKey = keyof typeof standing;

export async function seedStanding(kit: Kit, places: Places): Promise<void> {
  const { moment, ahead } = kit;
  const sessions = await sessionsOf(kit);
  const examples = (...keys: DraftKey[]) =>
    keys.map((key) => ({ draft_version_id: versionOf(key) })) as never;
  const given = (days: number, by: string) => ({
    created_at: moment(days, '08:30'),
    given_at: moment(days, '09:00'),
    given_by: by,
    given_session_id: sessions.get(by) ?? null,
    starts_at: moment(days, '09:00'),
  });
  const scope = (key: StandingKey, values: Parameters<typeof buildStandingApproval>[1]) =>
    buildStandingApproval(kit, { id: standing[key], ...values });
  const hopsesh = { org_id, product_id: products.hopsesh } as const;
  const pad = { org_id, product_id: products.pad } as const;
  const posts = { text_kinds: ['reply', 'weekly_note'], campaign: campaigns.launch };

  await scope('hopsesh_bluesky', {
    ...hopsesh,
    ...given(8, dana),
    kind: 'reply_api',
    venue_id: places.bluesky,
    account_id: accounts.bluesky_hopsesh,
    scope: posts,
    caps: { per_week: 4 },
    budget_cents: 300,
    spent_cents: 52,
    ends_at: ahead(20, '00:00'),
    state: 'active',
    examples: examples('bluesky_note', 'hopsesh_reply_one', 'hopsesh_reply_two'),
    proposed_reason: 'Three replies like these were approved as they were written.',
  });
  await scope('pad_reviews', {
    ...pad,
    ...given(8, dana),
    kind: 'review_reply',
    venue_id: places.google_play,
    account_id: accounts.google_play_codonic,
    scope: {
      listing: { store: 'google_play', product_source_id: sources.pad_play },
      star_range: { from: 4, to: 5 },
      review_kinds: ['praise', 'question'],
    },
    caps: { per_day: 5 },
    budget_cents: 500,
    spent_cents: 88,
    ends_at: ahead(20, '00:00'),
    state: 'active',
    examples: examples('review_one', 'review_two', 'review_three'),
    proposed_reason: 'Every reply to a review of 4 and 5 stars was approved as it was written.',
  });
  await scope('pad_x', {
    ...pad,
    ...given(5, omar),
    kind: 'post_api',
    venue_id: places.x,
    account_id: accounts.x_codonic,
    scope: { text_kinds: ['post'], campaign: campaigns.artists },
    caps: { per_week: 3 },
    budget_cents: 300,
    spent_cents: 27,
    ends_at: ahead(23, '00:00'),
    state: 'active',
    examples: examples('x_one', 'x_two', 'x_three'),
  });
  await scope('hopsesh_mastodon', {
    ...hopsesh,
    ...given(8, dana),
    kind: 'post_api',
    venue_id: places.mastodon,
    account_id: accounts.mastodon_hopsesh,
    scope: posts,
    caps: { per_week: 2 },
    budget_cents: 300,
    spent_cents: 31,
    ends_at: ahead(20, '00:00'),
    state: 'paused',
    trip: 'removed',
    trip_record_kind: 'placement',
    trip_record_id: placements.mastodon_note,
    paused_at: moment(3, '16:40'),
    pause_reason: 'The place took down something that it released',
    examples: examples('mastodon_fix', 'bluesky_note', 'hopsesh_reply_one'),
  });
  await scope('mrfix_email', {
    org_id,
    product_id: products.mrfix,
    kind: 'email_first',
    venue_id: places.buyers,
    mailbox_id: mailboxes.dana_reach,
    scope: {
      campaign: campaigns.nordic,
      lead_kind: 'buyer',
      audience_rule: {
        audience_id: audiences.nordic_studios,
        traits: ['3 to 20 people', 'Norway, Sweden, Denmark or Finland', 'architecture studio'],
        roles: ['partner', 'project architect'],
        disqualifiers: ['a customer', 'was written to before'],
      },
    },
    caps: { per_day: 12 },
    budget_cents: 1_200,
    ends_at: ahead(27, '00:00'),
    proposed_run_id: runs.second_wave,
    examples: examples('example_one', 'example_two', 'example_three'),
    proposed_reason: 'Wave one was approved as it was written, and 9 of 36 studios answered.',
    created_at: moment(1, '22:14'),
  });
  await scope('old_dev_to', {
    ...hopsesh,
    ...given(45, dana),
    kind: 'post_api',
    venue_id: places.dev_to,
    account_id: accounts.dev_to_codonic,
    scope: { text_kinds: ['article'], campaign: null },
    caps: { per_week: 1 },
    budget_cents: 200,
    spent_cents: 24,
    ends_at: moment(17, '00:00'),
    state: 'ended',
    ended_at: moment(17, '00:00'),
    end_reason: 'Its last day came, and nobody renewed it',
    examples: examples('bluesky_note', 'hopsesh_reply_one', 'hopsesh_reply_two'),
  });
  await scope('declined_reddit', {
    ...pad,
    kind: 'browser_post',
    venue_id: places.ipad,
    account_id: accounts.reddit_dana,
    scope: { text_kinds: ['reply'], campaign: null },
    state: 'declined',
    declined_at: moment(10, '09:20'),
    declined_by: dana,
    decline_reason: 'I answer there myself',
    created_at: moment(11, '09:00'),
  });
}

/** The session under which each person said yes, by the membership. */
async function sessionsOf(kit: Kit): Promise<ReadonlyMap<string, string>> {
  const rows = await kit.trx
    .selectFrom('sessions')
    .innerJoin('memberships', 'memberships.identity_id', 'sessions.identity_id')
    .select(['sessions.id', 'memberships.id as membership_id'])
    .where('sessions.app', '=', 'app')
    .execute();
  return new Map(rows.map(({ id, membership_id }) => [membership_id, id]));
}

export async function seedApprovals(kit: Kit, places: Places, written: readonly Written[]): Promise<void> {
  const { moment, ahead } = kit;
  const sessions = await sessionsOf(kit);
  const decided = (days: number, time: string, by: string, channel = 'app') => ({
    decided_at: moment(days, time),
    decided_by: by,
    decided_session_id: sessions.get(by) ?? fixedId('session', by),
    decided_channel: channel,
  });
  const drafted = await kit.trx
    .selectFrom('drafts')
    .innerJoin('draft_versions', 'draft_versions.draft_id', 'drafts.id')
    .innerJoin('venues', 'venues.id', 'drafts.venue_id')
    .leftJoin('accounts', 'accounts.id', 'drafts.account_id')
    .leftJoin('links', 'links.id', 'drafts.link_id')
    .select([
      'drafts.id as draft_id',
      'draft_versions.id as version_id',
      'drafts.product_id',
      'drafts.campaign_id',
      'drafts.task_id',
      'drafts.venue_id',
      'venues.network',
      'venues.community',
      'drafts.account_id',
      'accounts.handle',
      'drafts.route',
      'drafts.text_kind',
      'drafts.title',
      'drafts.answers_url',
      'drafts.language',
      'draft_versions.body',
      'draft_versions.fields',
      'draft_versions.change_set',
      'links.id as link_id',
      'links.url',
    ])
    .where('drafts.org_id', '=', org_id)
    .execute();

  type Values = Partial<Parameters<typeof buildApproval>[1]>;
  /** A request for the text of a draft, with the payload that the release step makes of it. */
  const ofDraft = async (
    key: keyof typeof approvals,
    draft: DraftKey,
    version: number,
    action: string,
    at: Date,
    values: Values,
    more: { record?: { kind: string; id: string }; send_at?: Date } = {},
  ) => {
    const row = drafted.find(({ version_id }) => version_id === versionOf(draft, version));
    if (row === undefined) throw new Error(`No version ${version} of ${draft}`);
    await buildApproval(kit, {
      id: approvals[key],
      org_id,
      product_id: row.product_id,
      campaign_id: row.campaign_id,
      task_id: row.task_id,
      draft_version_id: row.version_id,
      venue_id: row.venue_id,
      account_id: row.account_id,
      route: row.route,
      text_kind: row.text_kind,
      standing_kind:
        action === 'review_reply'
          ? 'review_reply'
          : action === 'listing_change'
            ? 'listing_change'
            : action === 'reply'
              ? 'reply_api'
              : 'post_api',
      created_at: at,
      expires_at: new Date(at.getTime() + 7 * DAY),
      ...values,
      payload: {
        action,
        draft_version_id: row.version_id,
        venue: { id: row.venue_id, network: row.network, community: row.community },
        account: row.account_id === null ? null : { id: row.account_id, handle: row.handle ?? '' },
        route: row.route,
        answers_url: row.answers_url,
        record: more.record ?? null,
        language: row.language,
        title: row.title,
        text: row.body,
        fields: row.fields,
        change_set: row.change_set,
        link: row.link_id === null ? null : { id: row.link_id, url: row.url ?? '' },
        images: [],
        send_at: more.send_at?.toISOString() ?? null,
      },
    });
  };
  const sent = (at: Date, values: Values = {}): Values => ({
    state: 'used',
    used_at: at,
    use_by: new Date(at.getTime() + 3 * DAY),
    sends_done: 1,
    ...values,
  });

  // The four that wait, and the two that were answered and have not left.
  await waitingWave(kit, places, written);
  await ofDraft(
    'linkedin_post',
    'linkedin_post',
    2,
    'post',
    moment(0, '05:10'),
    {
      waits_because: 'no_standing',
      asked_run_id: runs.linkedin,
      asked_note: 'The third post of the series. It is your own profile, so each one asks.',
    },
    { send_at: ahead(1, '08:30') },
  );
  await buildApproval(kit, {
    id: approvals.play_experiment_b,
    org_id,
    product_id: products.pad,
    campaign_id: campaigns.artists,
    task_id: tasks.pad_experiment_b,
    draft_version_id: versionOf('play_experiment_b'),
    record_kind: 'store_experiment',
    record_id: storeExperiments.short_description,
    operation: 'store.experiment_start',
    venue_id: places.google_play,
    account_id: accounts.google_play_codonic,
    route: 'browser',
    waits_because: 'never_standing',
    asked_run_id: runs.experiment_b,
    created_at: moment(0, '04:52'),
    expires_at: ahead(7, '04:52'),
    payload: {
      experiment_id: storeExperiments.short_description,
      product_id: products.pad,
      store: 'google_play',
      store_item_id: 'dev.codonic.pad',
      source_id: sources.pad_play,
      locale: 'en-US',
      element: 'short_description',
      route: 'browser',
      connection_id: null,
      account: { id: accounts.google_play_codonic, handle: 'play@codonic.dev' },
      field: 'short_description',
      current_text: 'Use your tablet as a drawing tablet for your computer.',
      variant: { name: 'B', text: texts.short, app_icon_name: null, assets: [] },
      share_percent: 50,
      size_that_matters: 'Two points more of the visitors install',
      confidence_level: 0.95,
      start_on: kit.day(-6),
      send_at: ahead(6, '00:00').toISOString(),
      days: { read_after: 14, most: 28 },
    },
  });
  await ofDraft(
    'launch_posts',
    'launch_posts',
    1,
    'post',
    moment(0, '07:26'),
    {
      waits_because: 'agent_text',
      asked_by_kind: 'person_agent',
      asked_by: dana,
      asked_via_login_id: danasAgent,
    },
    { send_at: ahead(2, '09:00') },
  );
  await ofDraft('approved_waiting', 'approved_text', 1, 'post', moment(1, '16:05'), {
    state: 'approved',
    waits_because: 'no_standing',
    ...decided(1, '17:10', omar),
    use_by: ahead(2, '17:10'),
    leaves_at: ahead(1, '11:00'),
  });

  // What was decided. Each kind of end is there once.
  await ofDraft(
    'bluesky_thread',
    'bluesky_thread',
    1,
    'post',
    moment(1, '08:20'),
    sent(moment(1, '09:12'), decided(1, '08:58', dana)),
  );
  await ofDraft(
    'mastodon_fix',
    'mastodon_fix',
    1,
    'post',
    moment(7, '08:50'),
    sent(moment(7, '09:30'), decided(7, '09:29', omar)),
  );
  await ofDraft('x_curve', 'x_curve', 1, 'post', moment(6, '10:45'), {
    state: 'sent_back',
    ...decided(6, '11:20', omar),
    decision_note: 'Too close to last week’s post. Lead with the curve.',
  });
  await ofDraft('pad_promo', 'pad_promo', 1, 'listing_change', moment(14, '22:14'), {
    state: 'expired',
    expired_at: moment(7, '22:14'),
  });
  await ofDraft('devto_article', 'devto_article', 1, 'post', moment(8, '09:55'), {
    state: 'void',
    ...decided(8, '10:00', dana, 'phone'),
    voided_at: moment(8, '10:02'),
    void_detail: { reason: 'The text was edited after the yes' },
  });
  await ofDraft('refused_post', 'mastodon_note', 1, 'post', moment(4, '12:00'), {
    state: 'cancelled',
    cancelled_at: moment(4, '12:30'),
    cancelled_by: lin,
    cancel_reason: 'The same note was asked for again on the next day',
  });
  await buildApproval(kit, {
    id: approvals.listing_form,
    org_id,
    product_id: products.mrfix,
    campaign_id: campaigns.small_studios,
    task_id: tasks.listing_form,
    operation: 'approval.request',
    standing_kind: 'directory_form',
    venue_id: places.g2,
    route: 'browser',
    created_at: moment(5, '15:10'),
    expires_at: ahead(2, '15:10'),
    state: 'approved',
    ...decided(5, '16:45', dana),
    use_by: ahead(2, '16:45'),
    payload: {
      action: 'directory_form',
      draft_version_id: versionOf('studio_answer_two'),
      venue: { id: places.g2, network: 'g2', community: null },
      account: null,
      route: 'browser',
      answers_url: null,
      record: null,
      language: 'en',
      title: 'MrFix at a software review directory',
      text: null,
      fields: {
        name: 'MrFix',
        tagline: 'Plan reviews for small studios',
        website: 'https://mrfix.codonic.dev',
      },
      change_set: null,
      link: null,
      images: [],
      send_at: null,
    },
  });
  await buildApproval(kit, {
    id: approvals.export_all,
    org_id,
    operation: 'org.export_start',
    kind: 'breakpoint',
    breakpoint: 'export_everything',
    waits_because: 'breakpoint',
    asked_by_kind: 'person_agent',
    asked_by: dana,
    asked_via_login_id: danasAgent,
    created_at: moment(20, '10:00'),
    expires_at: moment(13, '10:00'),
    ...sent(moment(20, '10:22'), decided(20, '10:21', dana)),
    payload: { product_id: products.mrfix },
  });

  // What left by itself, under a standing approval.
  const alone = (standing_approval_id: string, at: Date): Values => ({
    kind: 'standing',
    waits_because: null,
    expires_at: null,
    standing_approval_id,
    second_reader: 'agreed',
    leaves_at: at,
    ...sent(at),
  });
  await ofDraft(
    'bluesky_reply',
    'bluesky_reply',
    1,
    'reply',
    moment(1, '21:52'),
    alone(standing.hopsesh_bluesky, moment(1, '21:52')),
  );
  await ofDraft(
    'play_review_reply',
    'play_review_reply',
    1,
    'review_reply',
    moment(1, '15:07'),
    alone(standing.pad_reviews, moment(1, '15:07')),
    { record: { kind: 'store_review', id: fixedId('store_review', 'play praise') } },
  );
  await ofDraft(
    'mastodon_note',
    'mastodon_note',
    1,
    'post',
    moment(3, '13:05'),
    alone(standing.hopsesh_mastodon, moment(3, '13:05')),
  );
  await ofDraft(
    'x_plain',
    'x_plain',
    1,
    'post',
    moment(2, '12:10'),
    alone(standing.pad_x, moment(2, '12:10')),
  );
  for (const [n, key] of (['bluesky_note', 'hopsesh_reply_one', 'hopsesh_reply_two'] as const).entries()) {
    const days = daysOfNotes[n] as number;
    const at = moment(days, '10:00');
    await ofDraft(key, key, 1, n === 0 ? 'post' : 'reply', at, sent(at, decided(days, '10:00', dana)));
  }
  for (const [n, key] of (['review_one', 'review_two', 'review_three'] as const).entries()) {
    const at = moment(11 + n, '09:00');
    await ofDraft(key, key, 1, 'review_reply', at, sent(at, decided(11 + n, '09:00', dana)), {
      record: { kind: 'store_review', id: fixedId('store_review', `play ${key}`) },
    });
  }
  for (const [n, key] of (['x_one', 'x_two', 'x_three'] as const).entries()) {
    const at = moment(13 + n * 4, '11:00');
    await ofDraft(key, key, 1, 'post', at, sent(at, decided(13 + n * 4, '11:00', omar)));
  }

  // The three sequences that were let go once.
  for (const [key, sequence_id, days, by] of [
    ['wave_one', sequences.nordic, 8, dana],
    ['press', sequences.trade_press, 6, omar],
    ['danish_pilot', sequences.danish, 42, dana],
  ] as const) {
    const isPress = key === 'press';
    await buildApproval(kit, {
      id: approvals[key],
      org_id,
      product_id: products.mrfix,
      campaign_id: isPress ? null : campaigns.nordic,
      record_kind: 'sequence',
      record_id: sequence_id,
      operation: 'outreach.sequence_start',
      standing_kind: isPress ? null : 'email_first',
      venue_id: isPress ? places.editors : places.buyers,
      mailbox_id: isPress ? mailboxes.omar_reach : mailboxes.dana_reach,
      route: 'api',
      waits_because: isPress ? 'never_standing' : 'no_standing',
      created_at: moment(days + 1, '16:00'),
      expires_at: moment(Math.max(days - 6, 0), '16:00'),
      sends_total: isPress ? 9 : 38,
      ...sent(moment(days, '06:48'), { ...decided(days, '06:48', by), sends_done: isPress ? 8 : 36 }),
      payload: wavePayload(kit, sequence_id, key === 'press' ? [] : written.slice(0, 12), isPress),
    });
  }
}

/** The two answers to studios, one that waits and one that Lin said yes to on a phone. */
export async function seedMailApprovals(kit: Kit, places: Places): Promise<void> {
  const { moment, ahead } = kit;
  const sessions = await sessionsOf(kit);
  const drafted = await kit.trx
    .selectFrom('drafts')
    .innerJoin('draft_versions', 'draft_versions.draft_id', 'drafts.id')
    .select(['draft_versions.id as version_id', 'drafts.title', 'draft_versions.body'])
    .where('drafts.org_id', '=', org_id)
    .where('drafts.mail_thread_id', 'is not', null)
    .execute();
  await buildApproval(kit, {
    id: approvals.vindfang_answer,
    org_id,
    product_id: products.mrfix,
    campaign_id: campaigns.nordic,
    draft_version_id: versionOf('vindfang_answer'),
    record_kind: 'mail_thread',
    record_id: mailThreads.vindfang,
    operation: 'thread.reply_send',
    standing_kind: 'email_answer',
    venue_id: places.buyers,
    mailbox_id: mailboxes.dana_reach,
    route: 'api',
    asked_run_id: runs.mrfix_replies,
    created_at: moment(0, '08:14'),
    expires_at: ahead(7, '08:14'),
    payload: answerOf(
      'vindfang_answer',
      'vindfang',
      'Marit S.',
      'Vindfang Arkitekter',
      'marit@vindfang.example',
      drafted,
    ),
  });
  await kit.trx
    .updateTable('mail_threads')
    .set({ approval_id: approvals.vindfang_answer })
    .where('org_id', '=', org_id)
    .where('id', '=', mailThreads.vindfang)
    .execute();
  await buildApproval(kit, {
    id: approvals.studio_formats,
    org_id,
    product_id: products.mrfix,
    campaign_id: campaigns.nordic,
    draft_version_id: versionOf('studio_formats'),
    record_kind: 'mail_thread',
    record_id: mailThreads.linje_nord,
    operation: 'thread.reply_send',
    standing_kind: 'email_answer',
    venue_id: places.buyers,
    mailbox_id: mailboxes.dana_reach,
    route: 'api',
    created_at: moment(4, '13:40'),
    expires_at: ahead(3, '13:40'),
    state: 'used',
    used_at: moment(4, '14:12'),
    use_by: moment(1, '14:12'),
    sends_done: 1,
    decided_at: moment(4, '14:12'),
    decided_by: lin,
    decided_session_id: sessions.get(lin) ?? fixedId('session', lin),
    decided_channel: 'phone',
    payload: answerOf(
      'studio_formats',
      'linje_nord',
      'Tuva Berg',
      'Linje Nord Arkitektur',
      'tuva@linje-nord.example',
      drafted,
    ),
  });
}

/** The payload of a sequence: every person and every email. */
function wavePayload(kit: Kit, sequence_id: string, folk: readonly Written[], isPress = false) {
  const texts_ = isPress ? [emails.press] : [emails.first, emails.second, emails.third];
  return {
    sequence_id,
    product_id: products.mrfix,
    lead_kind: isPress ? 'editor' : 'buyer',
    mailbox: isPress
      ? { id: mailboxes.omar_reach, address: 'omar@reach.codonic.dev', sender_name: 'Omar Haddad' }
      : { id: mailboxes.dana_reach, address: 'dana@reach.codonic.dev', sender_name: 'Dana Reyes' },
    steps: texts_.map((body, n) => ({
      position: n + 1,
      subject: n === 0 ? emails.subject : null,
      body,
      wait_days: [0, 4, 5][n] ?? 0,
    })),
    people: folk.map((one) => ({
      person_id: one.person_id,
      name: one.person,
      lead: { id: one.lead_id, name: one.name },
      address: one.address,
      personal_line: emails.lineOf(one.why),
      fact: { id: one.fact_id, claim: one.why, source_url: `https://${one.address.split('@')[1]}/about` },
    })),
    cap_per_day: isPress ? 4 : 12,
    not_before: kit.ahead(1, '07:00').toISOString(),
    not_after: kit.ahead(16, '16:00').toISOString(),
    sending_hours: { days: [1, 2, 3, 4, 5], from: '08:00', to: '11:30' },
    stop_rules: [
      'A reply ends it for that person. An automatic reply holds them until they are back',
      'A bounce or an unsubscribe ends it for that person, and the do-not-contact list holds for everybody',
      'A reply from a colleague ends it for everybody at the same company',
    ],
    opt_out_line: optOutLine,
    messages: folk.flatMap((one, n) =>
      texts_.map((_, step) => ({
        enrollment_id: fixedId('sequence_enrollment', `${sequence_id} ${n}`),
        position: step + 1,
        to: one.address,
        subject: step === 0 ? emails.subject : null,
        body: emails.whole(step + 1, one),
      })),
    ),
  };
}

const waitingWave = (kit: Kit, places: Places, written: readonly Written[]) =>
  buildApproval(kit, {
    id: approvals.second_wave,
    org_id,
    product_id: products.mrfix,
    campaign_id: campaigns.nordic,
    task_id: tasks.second_wave,
    record_kind: 'sequence',
    record_id: sequences.second_wave,
    operation: 'outreach.sequence_start',
    standing_kind: 'email_first',
    venue_id: places.buyers,
    mailbox_id: mailboxes.dana_reach,
    route: 'api',
    asked_run_id: runs.second_wave,
    asked_note: '38 more studios, by the same rule as wave one.',
    sends_total: 114,
    created_at: kit.moment(1, '22:14'),
    expires_at: kit.ahead(6, '22:14'),
    payload: wavePayload(kit, sequences.second_wave, secondWave(written)),
  });

function answerOf(
  key: DraftKey,
  lead: 'vindfang' | 'linje_nord',
  person: string,
  name: string,
  to: string,
  drafted: readonly { readonly version_id: string; readonly title: string; readonly body: string | null }[],
) {
  const row = drafted.find(({ version_id }) => version_id === versionOf(key));
  return {
    draft_version_id: versionOf(key),
    thread_id: mailThreads[lead],
    answers_message_id: fixedId('mail_message', lead),
    mailbox: { id: mailboxes.dana_reach, address: 'dana@reach.codonic.dev', sender_name: 'Dana Reyes' },
    person: { id: fixedId('lead_person', lead), name: person },
    lead: { id: leads[lead], name },
    to,
    subject: row?.title ?? '',
    body: row?.body ?? '',
  };
}

export async function seedLinks(kit: Kit): Promise<void> {
  const { moment } = kit;
  const link = (
    key: keyof typeof links,
    product_id: string,
    tag: string,
    destination: string,
    days: number,
    values = {},
  ) =>
    buildLink(kit, {
      id: links[key],
      org_id,
      product_id,
      tag,
      destination,
      url: `${destination}?utm_content=${tag}`,
      parameters: { utm_content: tag },
      created_at: moment(days, '09:00'),
      ...values,
    });
  const guide = 'https://mrfix.codonic.dev/guides/plan-set-qa';
  const hopsesh = 'https://hopsesh.codonic.dev/';
  const pad = 'https://pad.codonic.dev/';
  await link('guide_linkedin', products.mrfix, 'pl-6d3a', guide, 0, {
    campaign_id: campaigns.small_studios,
    task_id: tasks.linkedin_post,
    minted_run_id: runs.linkedin,
  });
  await link('guide_forum', products.mrfix, 'pl-41b6', guide, 13, { campaign_id: campaigns.small_studios });
  await link('linkedin_first', products.mrfix, 'pl-3c0e', guide, 4, { campaign_id: campaigns.small_studios });
  await link('directory', products.mrfix, 'pl-7f10', 'https://mrfix.codonic.dev/', 33);
  await link('bluesky', products.hopsesh, 'pl-8f2a', hopsesh, 1, { campaign_id: campaigns.launch });
  await link('reddit', products.pad, 'pl-21aa', pad, 5, { campaign_id: campaigns.artists });
  await link('app_store_blog', products.pad, 'pad-blog', 'https://apps.apple.com/app/id6480012345', 40, {
    form: 'store_token',
    store: 'app_store',
    channel: 'blog',
    url: 'https://apps.apple.com/app/apple-store/id6480012345?ct=pad-blog&mt=8',
  });
  await link(
    'play_blog',
    products.pad,
    'pad-blog',
    'https://play.google.com/store/apps/details?id=dev.codonic.pad',
    40,
    {
      form: 'store_token',
      store: 'google_play',
      channel: 'blog',
      url: 'https://play.google.com/store/apps/details?id=dev.codonic.pad&referrer=utm_source%3Dpad-blog',
    },
  );
  await link('short_demo', products.mrfix, 'demo', 'https://mrfix.codonic.dev/demo', 30, {
    form: 'short',
    short_host: 'go.codonic.dev',
    url: 'https://go.codonic.dev/demo',
    minted_by: dana,
  });
  await link('retired', products.mrfix, 'pl-0001', 'https://mrfix.codonic.dev/old', 60, {
    retired_at: moment(20, '10:00'),
    retired_by: omar,
  });
}

export async function seedPlacements(kit: Kit, places: Places): Promise<void> {
  const { moment } = kit;
  const placed = async (
    key: keyof typeof placements | null,
    days: number,
    time: string,
    values: Partial<Parameters<typeof buildPlacement>[1]> & { product_id: string; venue_id: string },
  ) => {
    const at = moment(days, time);
    const { state = 'live', route = 'api' } = values;
    const seen = new Date(Math.min(at.getTime() + 300_000, kit.now.getTime() - 1_000));
    const by = route === 'by_hand' ? 'person' : route === 'api' ? 'api' : 'listener';
    return buildPlacement(kit, {
      ...(key === null ? {} : { id: placements[key] }),
      org_id,
      posted_at: at,
      created_at: at,
      ...(state === 'live' || state === 'removed'
        ? {
            live_verified_at: seen,
            verified_by: by,
            last_checked_at: moment(0, '06:00'),
            next_check_at: state === 'live' ? kit.ahead(1, '06:00') : null,
            checks: [{ at: seen.toISOString(), found: true, by, note: null }] as never,
          }
        : { next_check_at: kit.at(3_600_000) }),
      ...(route === 'by_hand' ? { posted_by: dana, recorded_by: dana } : {}),
      ...values,
      state,
      route,
    });
  };
  const hopsesh = { product_id: products.hopsesh, campaign_id: campaigns.launch } as const;
  const mrfix = { product_id: products.mrfix, campaign_id: campaigns.small_studios } as const;
  const pad = { product_id: products.pad, campaign_id: campaigns.artists } as const;
  await placed('bluesky_thread', 1, '09:12', {
    ...hopsesh,
    venue_id: places.bluesky,
    account_id: accounts.bluesky_hopsesh,
    draft_version_id: versionOf('bluesky_thread'),
    approval_id: approvals.bluesky_thread,
    url: 'https://bsky.example/profile/hopsesh/post/3m1',
    provider_ref: '3m1',
    live_text: texts.bluesky_thread,
    differs_from_approved: false,
    capture: files.capture,
    replies_checked_at: moment(0, '08:00'),
    replies_until: kit.ahead(1, '09:12'),
  });
  await placed('bluesky_reply', 1, '21:52', {
    ...hopsesh,
    task_id: tasks.hop_thread,
    venue_id: places.bluesky,
    account_id: accounts.bluesky_hopsesh,
    draft_version_id: versionOf('bluesky_reply'),
    approval_id: approvals.bluesky_reply,
    url: 'https://bsky.example/profile/hopsesh/post/3m2',
    provider_ref: '3m2',
    live_text: texts.bluesky_reply,
    differs_from_approved: false,
  });
  await placed('play_review', 1, '15:07', {
    ...pad,
    task_id: tasks.pad_reviews,
    venue_id: places.google_play,
    account_id: accounts.google_play_codonic,
    draft_version_id: versionOf('play_review_reply'),
    approval_id: approvals.play_review_reply,
    url: 'https://play.google.com/store/apps/details?id=dev.codonic.pad&reviewId=play-praise',
    is_promotional: false,
  });
  await placed('mastodon_note', 3, '13:05', {
    ...hopsesh,
    venue_id: places.mastodon,
    account_id: accounts.mastodon_hopsesh,
    draft_version_id: versionOf('mastodon_note'),
    approval_id: approvals.mastodon_note,
    url: 'https://mastodon.example/@hopsesh/1101',
    provider_ref: '1101',
    state: 'removed',
    removed_at: moment(3, '16:31'),
    removed_by_whom: 'The moderators of the instance',
    removed_reason:
      'Removed as advertising. Release announcements are welcome here. A weekly note that tells people what to install is not.',
    removed_rule: 'No advertising',
  });
  await placed('x_plain', 2, '12:10', {
    ...pad,
    venue_id: places.x,
    account_id: accounts.x_codonic,
    draft_version_id: versionOf('x_plain'),
    approval_id: approvals.x_plain,
    url: 'https://x.com/codonic/status/1901',
    is_promotional: false,
  });
  await placed('mastodon_fix', 7, '09:30', {
    ...hopsesh,
    venue_id: places.mastodon,
    account_id: accounts.mastodon_hopsesh,
    draft_version_id: versionOf('mastodon_fix'),
    approval_id: approvals.mastodon_fix,
    url: 'https://mastodon.example/@hopsesh/1042',
  });
  await placed('linkedin_first', 4, '14:02', {
    ...mrfix,
    venue_id: places.linkedin,
    account_id: accounts.linkedin_dana,
    url: 'https://www.linkedin.com/feed/update/701',
  });
  await placed('linkedin_second', 12, '08:30', {
    ...mrfix,
    venue_id: places.linkedin,
    account_id: accounts.linkedin_dana,
    url: 'https://www.linkedin.com/feed/update/688',
  });
  await placed('studio_forum', 7, '17:20', {
    ...mrfix,
    route: 'by_hand',
    venue_id: places.reddit,
    account_id: accounts.reddit_dana,
    url: 'https://www.reddit.example/comments/plan-qa/1',
    state: 'removed',
    removed_at: moment(6, '08:00'),
    removed_by_whom: 'A moderator',
    removed_reason: 'Links to a tool are for the monthly thread',
  });
  await placed('reddit_answer', 5, '18:10', {
    ...pad,
    route: 'by_hand',
    venue_id: places.ipad,
    account_id: accounts.reddit_dana,
    url: 'https://www.reddit.example/comments/pencil-pressure/4',
    suggestion_distance: '0.420',
  });
  await placed('qa_guide', 35, '15:00', {
    ...mrfix,
    task_id: tasks.qa_guide,
    route: 'pull_request',
    venue_id: places.own_site,
    url: 'https://github.com/codonic/mrfix/pull/118',
    pr_number: 118,
    pr_state: 'merged',
    indexnow_asked_at: moment(35, '15:20'),
    indexnow_notices: [
      {
        url: 'https://mrfix.codonic.dev/guides/plan-set-qa',
        at: moment(35, '15:20').toISOString(),
        answer: 'accepted',
      },
    ] as never,
  });
  await placed('readme_pull_request', 0, '08:58', {
    ...hopsesh,
    task_id: tasks.hop_readme,
    draft_version_id: versionOf('readme_fix'),
    route: 'pull_request',
    venue_id: places.own_site,
    url: 'https://github.com/codonic/hopsesh/pull/77',
    pr_number: 77,
    pr_state: 'open',
    state: 'recorded',
  });
  await placed('tools_directory', 33, '12:00', {
    ...mrfix,
    task_id: tasks.tools_directory,
    route: 'browser',
    venue_id: places.capterra,
    url: 'https://www.capterra.com/p/mrfix',
  });
  await placed('startup_directory', 21, '12:00', {
    ...mrfix,
    route: 'browser',
    venue_id: places.saashub,
    url: 'https://www.saashub.com/mrfix',
  });
  await placed('devto', 14, '10:12', {
    ...hopsesh,
    venue_id: places.dev_to,
    account_id: accounts.dev_to_codonic,
    url: 'https://dev.to/codonic/one-session-two-agents',
  });
  await placed(null, 9, '10:00', {
    ...pad,
    route: 'by_hand',
    venue_id: places.product_hunt,
    account_id: accounts.product_hunt_dana,
    url: 'https://www.producthunt.com/posts/pad/comments/9',
    state: 'not_found',
    missed_checks: 2,
    first_missed_at: moment(8, '10:00'),
  });
  for (const [n, key] of (['bluesky_note', 'hopsesh_reply_one', 'hopsesh_reply_two'] as const).entries()) {
    await placed(n === 0 ? 'bluesky_note' : null, daysOfNotes[n] as number, '10:00', {
      ...hopsesh,
      venue_id: places.bluesky,
      account_id: accounts.bluesky_hopsesh,
      draft_version_id: versionOf(key),
      approval_id: approvals[key],
      url: `https://bsky.example/profile/hopsesh/post/2k${n}`,
    });
  }
  for (const [n, key] of (['x_one', 'x_two', 'x_three'] as const).entries()) {
    await placed(null, 13 + n * 4, '11:00', {
      ...pad,
      venue_id: places.x,
      account_id: accounts.x_codonic,
      draft_version_id: versionOf(key),
      approval_id: approvals[key],
      url: `https://x.com/codonic/status/18${n}`,
      is_promotional: n !== 1,
    });
  }

  for (const [link, placement] of [
    ['bluesky', 'bluesky_reply'],
    ['linkedin_first', 'linkedin_first'],
    ['guide_forum', 'qa_guide'],
    ['directory', 'tools_directory'],
    ['reddit', 'reddit_answer'],
  ] as const) {
    await kit.trx
      .updateTable('links')
      .set({ placement_id: placements[placement] })
      .where('org_id', '=', org_id)
      .where('id', '=', links[link])
      .execute();
  }
  const clicks = [
    [links.guide_forum, products.mrfix, 13, 96],
    [links.linkedin_first, products.mrfix, 4, 44],
    [links.directory, products.mrfix, 33, 120],
    [links.bluesky, products.hopsesh, 1, 31],
    [links.reddit, products.pad, 5, 58],
    [links.app_store_blog, products.pad, 40, 88],
    [links.play_blog, products.pad, 40, 61],
    [links.short_demo, products.mrfix, 30, 52],
  ] as const;
  for (const [link_id, product_id, days, total] of clicks) {
    let left: number = total;
    for (let ago: number = days; ago >= 0 && left > 0; ago -= 1) {
      // Most of what a post brings comes on its first days.
      const some = ago === 0 ? left : Math.max(Math.ceil(left * (days > 20 ? 0.09 : 0.45)), 1);
      await buildLinkClick(kit.later, {
        org_id,
        link_id,
        product_id,
        day: kit.day(ago),
        clicks: some,
        clicks_automatic: some > 9 ? 1 : 0,
      });
      left -= some;
    }
  }
}

/** What people wrote under what went out. Chapter 13 section 3.4, `placement.reply_list`. */
export async function seedReplies(kit: Kit, places: Places): Promise<void> {
  const { moment } = kit;
  const said = async (
    key: string,
    placement: keyof typeof placements,
    product_id: string,
    venue_id: string,
    at: Date,
    reply_kind: string,
    extract: string,
    values: Partial<Parameters<typeof buildOpportunity>[1]> = {},
  ) =>
    buildOpportunity(kit, {
      id: fixedId('opportunity', key),
      org_id,
      product_id,
      venue_id,
      placement_id: placements[placement],
      origin: 'reply',
      kind: 'reply',
      reply_kind,
      url: `https://place.example/replies/${key.replaceAll(' ', '-')}`,
      conversation_key: `reply:${key}`,
      extract,
      author_handle: 'asks-a-lot',
      language: 'en',
      posted_at: at,
      seen_at: at,
      created_at: at,
      ...values,
    });
  await said(
    'reply lag',
    'reddit_answer',
    products.pad,
    places.ipad,
    moment(4, '09:20'),
    'question',
    'Does the pressure survive on a hotel network, or do I need my own router?',
  );
  // The thread that the released answer is in began under the organization's own post, and so did the two that the
  // examples of the standing approval answer: only there is a reply by itself Draft ok (13 section 5.3).
  await said(
    'reply move',
    'bluesky_thread',
    products.hopsesh,
    places.bluesky,
    moment(1, '20:30'),
    'question',
    'Is there a way to move an agent session? I start on the laptop and want to go on at my desk.',
    { state: 'answered', url: 'https://bsky.example/profile/dev/post/3k1', author_handle: '@dev.example' },
  );
  for (const [n, words] of [
    'What is in a session file? I would like to know before I copy one to the office.',
    'Which agents can it read today?',
  ].entries()) {
    await said(
      `reply note ${n + 1}`,
      'bluesky_note',
      products.hopsesh,
      places.bluesky,
      moment(daysOfNotes[n + 1] as number, '08:10'),
      'question',
      words,
      {
        state: 'answered',
        url: askedUnderNote[n] as string,
        author_handle: ['@noor.example', '@tim.example'][n] as string,
      },
    );
  }
  await said(
    'reply thanks',
    'bluesky_reply',
    products.hopsesh,
    places.bluesky,
    moment(0, '06:31'),
    'thanks',
    'That did it, thank you. Two machines, one session.',
    { state: 'answered' },
  );
  await said(
    'reply moderator',
    'mastodon_note',
    products.hopsesh,
    places.mastodon,
    moment(3, '16:38'),
    'moderator_note',
    'We take down posts that tell people what to install. Notes about what you changed are welcome.',
  );
}
