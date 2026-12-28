import { ago, type CasesOfRule, id, mail, placed, post, text } from '../given.ts';

const plain = { version: { body: 'What do you use to read long papers?' } };
const here = { venue_id: id(2), venue_name: 'r/ipad' };
const plainLink = (at: string) => ({ link: { url: at, destination: 'https://codonic.example/pad' } });
const oneOrThree = { community: { posts: 1, links: 3, days: 60 }, account_per_day: 9, account_per_week: 9 };
const withLink = { ...here, has_link: true };
const activity = (posts: number, promotional: number) => ({
  account: { activity: { days: 30, posts, promotional, read_at: ago(0, 60) } },
});
const open = { venue: { pacing: { account_per_day: 9, account_per_week: 9 } } };

export const cases = {
  account_daily_cap: {
    triggers: [text('a second promotional post in a day', post, { placements: [placed(0.5)] })],
    passes: [
      text('the last one was three days ago', post, { placements: [placed(3)] }),
      text('a post that promotes nothing', post, { ...plain, placements: [placed(0.5)] }),
    ],
  },
  account_weekly_cap: {
    triggers: [
      text('the week is full', post, { placements: [placed(2), placed(3), placed(4), placed(5), placed(6)] }),
    ],
    passes: [
      text('the week has room again', post, { placements: [placed(8), placed(9), placed(10), placed(11)] }),
    ],
  },
  account_gap: {
    triggers: [text('five minutes after another post', post, { account: { last_post_at: ago(0, 5) } })],
    passes: [
      text('two hours after it', post, { account: { last_post_at: ago(0, 120) } }),
      text("an answer in one's own thread", post, {
        draft: { is_reply: true, in_own_thread: true },
        account: { last_post_at: ago(0, 5) },
      }),
    ],
  },
  community_cap: {
    triggers: [
      text('someone of the organization posted there ten days ago', post, {
        placements: [placed(10, { ...here, account_id: id(6) })],
      }),
      text('a fourth link where three are allowed', post, {
        venue: { pacing: oneOrThree },
        draft: plainLink('https://go.codonic.example/a1'),
        placements: [placed(10, withLink), placed(20, withLink), placed(30, withLink)],
      }),
      text('a second mention where one is allowed', post, {
        venue: { pacing: oneOrThree },
        placements: [placed(10, here)],
      }),
      text('a mention after a link, where one or the other is allowed', post, {
        venue: { pacing: oneOrThree },
        placements: [placed(10, withLink)],
      }),
    ],
    passes: [
      text('fifteen days ago', post, { placements: [placed(15, here)] }),
      text('a second link where three are allowed', post, {
        venue: { pacing: oneOrThree },
        draft: plainLink('https://go.codonic.example/a1'),
        placements: [placed(10, withLink)],
      }),
    ],
  },
  promotional_share: {
    triggers: [
      text('three in ten of what it posts promote', post, {
        account: { activity: { days: 30, posts: 50, promotional: 15, read_at: ago(0, 60) } },
      }),
      text('a looser share of an entry that nobody verified', post, {
        venue: { verify_state: 'unverified', pacing: { share_percent_most: 70 } },
        ...activity(50, 30),
      }),
      text('at the line that must not be reached, with a looser one of the organization', post, {
        venue: { pacing: { share_percent_under: 25 } },
        override: { pacing: { share_percent_most: 30 } },
        ...activity(100, 25),
      }),
    ],
    passes: [
      text('one in twenty', post, {
        account: { activity: { days: 30, posts: 60, promotional: 3, read_at: ago(0, 60) } },
      }),
      text('unknown, so the default caps hold alone', post, { account: { activity: null } }),
    ],
  },
  account_restricted: {
    triggers: [text('the network restricted it', post, { account: { standing: 'restricted' } })],
    passes: [
      text('restricted, and promotes nothing', post, { ...plain, account: { standing: 'restricted' } }),
    ],
  },
  account_too_young: {
    triggers: [
      text('three days old', post, { account: { created_on: '2027-01-09' } }),
      text('a week old, where an entry that nobody verified asks for three days', post, {
        venue: { verify_state: 'unverified', account_gates: { age_days: 3 } },
        account: { created_on: '2027-01-05' },
      }),
    ],
    passes: [text('two months old', post, { account: { created_on: '2026-11-09' } })],
  },
  stopped_after_removal: {
    triggers: [
      text('a post was removed and nobody decided yet', post, {
        account: { stopped: { at: ago(1), why: 'A post of dana_builds in r/ipad was removed.' } },
      }),
    ],
    passes: [text('a person decided', post, { account: { stopped: null } })],
  },
  organization_cap: {
    triggers: [
      text('the organization allows one in 30 days', post, {
        override: { pacing: { community: { posts: 1, days: 30 } } },
        placements: [placed(20, here)],
      }),
      text('one in 7 days of its own beside four in 28 of the entry', post, {
        venue: { pacing: { community: { posts: 4, days: 28 }, account_per_day: 9, account_per_week: 9 } },
        override: { pacing: { community: { posts: 1, days: 7 } } },
        placements: [placed(2, here)],
      }),
    ],
    passes: [
      text('a looser cap of the organization changes nothing', post, {
        ...open,
        override: { pacing: { community: { posts: 9, days: 14 } } },
        placements: [placed(20, here)],
      }),
    ],
  },
  posts_as_you_pace: {
    triggers: [
      text('a second one of the day through the browser', post, {
        draft: { route: 'browser' },
        override: { autopost: true },
        placements: [placed(0.5, { ...here, route: 'browser', is_promotional: false })],
      }),
    ],
    passes: [
      text('the day after', post, {
        draft: { route: 'browser' },
        override: { autopost: true },
        placements: [placed(1.5, { ...here, route: 'browser', is_promotional: false })],
      }),
    ],
  },
  mailbox_cap: {
    triggers: [
      text('the mailbox is full today', mail, { mail: { mailbox: { cap_today: 20, planned_today: 20 } } }),
    ],
    passes: [
      text('it has room for one', mail, { mail: { mailbox: { cap_today: 20, planned_today: 19 } } }),
      text('an answer is never held back', mail, {
        mail: { kind: 'answer', position: 2, mailbox: { cap_today: 20, planned_today: 20 } },
      }),
    ],
  },
  lead_people_cap: {
    triggers: [
      text('two others at the lead were written to', mail, {
        mail: {
          others_at_lead: [
            { id: id(84), name: 'Omar' },
            { id: id(85), name: 'Lena' },
          ],
        },
      }),
    ],
    passes: [text('one other', mail, { mail: { others_at_lead: [{ id: id(84), name: 'Omar' }] } })],
  },
  already_in_sequence: {
    triggers: [
      text('in another sequence', mail, { mail: { person: { active_sequence: 'Labs in autumn' } } }),
    ],
    passes: [text('in none', mail)],
  },
  other_mailbox_wrote: {
    triggers: [
      text('another mailbox wrote to this person a year ago', mail, {
        mail: { person: { last_written_at: ago(365), other_mailbox: 'lin@codonic.example' } },
      }),
    ],
    passes: [text('this mailbox did', mail, { mail: { person: { last_written_at: ago(365) } } })],
  },
  written_too_recently: {
    triggers: [text('written to 30 days ago', mail, { mail: { person: { last_written_at: ago(30) } } })],
    passes: [
      text('a year ago', mail, { mail: { person: { last_written_at: ago(365) } } }),
      text('the second step of the same sequence', mail, {
        mail: { position: 2, person: { last_written_at: ago(4) } },
      }),
    ],
  },
} satisfies Record<string, CasesOfRule>;
