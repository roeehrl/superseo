/**
 * The browser at work for Codonic: sessions in every state, what each did line by line, and the ones that stopped for
 * a person. Chapter 21 section 13, the screens Accounts and BrowserSession.
 */
import { buildBrowserSession, buildHandoff, buildRecording } from '../../builders/connections_browser.ts';
import { codonic, people } from '../index.ts';
import { accounts, handoffs, products, profiles, recordings, runners, runs, sessions, tasks } from './ids.ts';
import { type Kit, list } from './kit.ts';

const org_id = codonic.id;
const MINUTE = 60_000;

type Line = readonly [
  secondsIn: number,
  by: 'agent' | 'broker' | 'person',
  what: string,
  address: string,
  outcome?: 'done' | 'blocked' | 'failed',
  reason?: string,
  frame?: string,
];

export async function seedBrowser(kit: Kit): Promise<void> {
  const log = (beganMinutes: number, lines: readonly Line[]) =>
    list(
      lines.map(([seconds, by, what, address, outcome = 'done', reason = null, frame = null], n) => ({
        n: n + 1,
        at: kit.at(-beganMinutes * MINUTE + seconds * 1000).toISOString(),
        by,
        what,
        address,
        outcome,
        reason,
        cost_micros: by === 'agent' ? 4_500 : 0,
        frame,
        text: null,
      })),
    );
  const began = (minutes: number, worked?: number) => ({
    created_at: kit.at(-minutes * MINUTE - 6_000),
    queued_at: kit.at(-minutes * MINUTE - 6_000),
    starting_at: kit.at(-minutes * MINUTE - 4_000),
    running_at: kit.at(-minutes * MINUTE),
    deadline_at: kit.at(Math.max(60 - minutes, 5) * MINUTE),
    last_progress_at: kit.at(-(worked === undefined ? 0.2 : minutes - worked) * MINUTE),
    ...(worked === undefined
      ? {}
      : {
          closing_at: kit.at((worked - minutes) * MINUTE - 2_000),
          ended_at: kit.at((worked - minutes) * MINUTE),
        }),
  });
  const dayAgo = (days: number, time: string) =>
    (kit.now.getTime() - kit.moment(days, time).getTime()) / MINUTE;
  const keep = (key: keyof typeof recordings, session_id: string, values: object, minutes: number) =>
    buildRecording(kit, {
      id: recordings[key],
      org_id,
      session_id,
      started_at: kit.at(-minutes * MINUTE),
      created_at: kit.at(-minutes * MINUTE),
      ...values,
    });

  const console_ = 'https://play.google.com/console';
  await buildBrowserSession(kit, {
    id: sessions.console_read,
    org_id,
    kind: 'signed_in',
    task_id: tasks.pad_console,
    product_id: products.pad,
    run_id: runs.console_read,
    account_id: accounts.google_play_codonic,
    profile_id: profiles.play_runner,
    goal: 'Read the numbers Play Console shows only on screen',
    allow_list: ['play.google.com', 'accounts.google.com'],
    place: 'runner',
    runner_id: runners.office,
    state: 'handoff',
    challenge_count: 1,
    step_count: 13,
    blocked_count: 1,
    cost_micros: 60_000,
    ...began(31),
  });
  await keep(
    'console_read',
    sessions.console_read,
    {
      place: 'runner',
      runner_id: runners.office,
      action_log: log(31, [
        [4, 'agent', 'open', console_],
        [12, 'agent', 'look', console_, 'done', undefined, '000012'],
        [55, 'agent', 'press', `${console_}/pad/performance`],
        [201, 'agent', 'look', `${console_}/pad/conversion`, 'done', undefined, '000201'],
        [
          398,
          'agent',
          'open',
          'https://support.google.com',
          'blocked',
          'The address is not on the list of this session',
        ],
        [606, 'agent', 'look', `${console_}/pad/benchmarks`, 'done', undefined, '000606'],
        [930, 'agent', 'look', `${console_}/pad/search-terms`, 'done', undefined, '000930'],
        [1121, 'agent', 'press', `${console_}/pad/experiments`],
        [1126, 'agent', 'look', 'https://accounts.google.com/signin/challenge', 'done', undefined, '001126'],
        [
          1132,
          'broker',
          'handoff',
          'https://accounts.google.com/signin/challenge',
          'done',
          'It asks for a code by SMS',
        ],
      ]),
    },
    31,
  );
  await buildHandoff(kit, {
    id: handoffs.sms_code,
    org_id,
    session_id: sessions.console_read,
    reason: 'sms_code',
    detail: 'Google asks for a code that it sent by SMS to the phone of Dana Reyes',
    origin: 'https://accounts.google.com',
    opened_at: kit.at(-12 * MINUTE),
    created_at: kit.at(-12 * MINUTE),
    lapses_at: kit.at(48 * MINUTE),
    next_reminder_at: kit.at(8 * MINUTE),
    assigned_to: people.dana.membershipId,
  });

  await buildBrowserSession(kit, {
    id: sessions.listing_form,
    org_id,
    kind: 'open_web',
    task_id: tasks.listing_form,
    product_id: products.mrfix,
    goal: 'Send the listing form to a software review directory',
    allow_list: ['www.g2.com'],
    place: 'cloud',
    state: 'running',
    step_count: 3,
    cost_micros: 14_000,
    ...began(4),
  });
  await buildRecording(kit, {
    org_id,
    session_id: sessions.listing_form,
    place: 'cloud',
    started_at: kit.at(-4 * MINUTE),
    action_log: log(4, [
      [3, 'agent', 'open', 'https://www.g2.com/products/new'],
      [20, 'agent', 'look', 'https://www.g2.com/products/new', 'done', undefined, '000020'],
      [70, 'agent', 'type', 'https://www.g2.com/products/new'],
    ]),
  });
  await buildBrowserSession(kit, {
    id: sessions.thread_live,
    org_id,
    kind: 'open_web',
    product_id: products.pad,
    run_id: runs.pad_sweep,
    goal: 'Read 14 new threads',
    allow_list: ['www.reddit.com'],
    place: 'cloud',
    state: 'running',
    step_count: 9,
    cost_micros: 22_000,
    ...began(1.5),
  });
  await buildBrowserSession(kit, {
    id: sessions.reddit_reading,
    org_id,
    kind: 'signed_in',
    product_id: products.pad,
    run_id: runs.operator_reddit,
    account_id: accounts.reddit_dana,
    profile_id: profiles.reddit_runner,
    goal: 'Read r/ipad and two threads',
    allow_list: ['www.reddit.com'],
    place: 'runner',
    runner_id: runners.office,
    state: 'finished',
    ends_as: 'finished',
    end_reason: 'goal_met',
    challenge_count: 1,
    codes_from_authenticator: 1,
    step_count: 11,
    cost_micros: 30_000,
    ...began(44, 9),
  });
  await keep(
    'reddit_reading',
    sessions.reddit_reading,
    {
      place: 'runner',
      runner_id: runners.office,
      state: 'stored',
      file_key: 'recordings/reddit-reading',
      size_bytes: 18_400_000,
      duration_ms: 9 * MINUTE,
      ended_at: kit.at(-35 * MINUTE),
      kept_until: kit.at(30 * 24 * 60 * MINUTE),
      gaps: list([
        {
          from: kit.at(-43 * MINUTE).toISOString(),
          until: kit.at(-42.8 * MINUTE).toISOString(),
          why: 'code',
        },
      ]),
      action_log: log(44, [
        [3, 'agent', 'open', 'https://www.reddit.com/r/ipad'],
        [58, 'broker', 'code_from_authenticator', 'https://www.reddit.com/login'],
        [90, 'agent', 'look', 'https://www.reddit.com/r/ipad', 'done', undefined, '000090'],
        [200, 'agent', 'scroll', 'https://www.reddit.com/r/ipad'],
      ]),
    },
    44,
  );
  await buildBrowserSession(kit, {
    id: sessions.store_search,
    org_id,
    kind: 'open_web',
    product_id: products.pad,
    run_id: runs.operator_store_search,
    goal: 'Read where Pad stands for 12 words in the App Store',
    allow_list: ['apps.apple.com'],
    place: 'cloud',
    state: 'finished',
    ends_as: 'finished',
    end_reason: 'goal_met',
    step_count: 26,
    cost_micros: 40_000,
    ...began(52, 9),
  });
  await keep(
    'store_search',
    sessions.store_search,
    {
      place: 'cloud',
      state: 'stored',
      file_key: 'recordings/store-search',
      size_bytes: 22_000_000,
      duration_ms: 9 * MINUTE,
      ended_at: kit.at(-43 * MINUTE),
      kept_until: kit.at(30 * 24 * 60 * MINUTE),
      action_log: log(52, [
        [2, 'agent', 'open', 'https://apps.apple.com/search'],
        [15, 'agent', 'type', 'https://apps.apple.com/search'],
        [22, 'agent', 'look', 'https://apps.apple.com/search', 'done', undefined, '000022'],
      ]),
    },
    52,
  );
  const captcha = dayAgo(4, '11:00');
  await buildBrowserSession(kit, {
    id: sessions.directory_captcha,
    org_id,
    kind: 'open_web',
    product_id: products.hopsesh,
    run_id: runs.operator_directory,
    goal: 'Send the listing form to a startup directory',
    allow_list: ['directory.example'],
    place: 'cloud',
    state: 'stopped',
    ends_as: 'stopped',
    end_reason: 'handoff_lapsed',
    end_detail: 'Nobody took it over within the hour',
    step_count: 5,
    cost_micros: 20_000,
    ...began(captcha, 64),
  });
  await keep(
    'directory_captcha',
    sessions.directory_captcha,
    {
      place: 'cloud',
      state: 'deleted',
      deleted_at: kit.moment(3, '09:00'),
      deleted_by: people.omar.membershipId,
      ended_at: kit.at((64 - captcha) * MINUTE),
    },
    captcha,
  );
  await buildHandoff(kit, {
    id: handoffs.captcha,
    org_id,
    session_id: sessions.directory_captcha,
    reason: 'captcha',
    detail: 'The site shows a picture to solve',
    origin: 'https://directory.example',
    state: 'lapsed',
    opened_at: kit.at((4 - captcha) * MINUTE),
    created_at: kit.at((4 - captcha) * MINUTE),
    lapses_at: kit.at((64 - captcha) * MINUTE),
    ended_at: kit.at((64 - captcha) * MINUTE),
    reminded_at: [kit.at((24 - captcha) * MINUTE), kit.at((44 - captcha) * MINUTE)],
  });
  const last = dayAgo(8, '09:00');
  const signIn = await buildBrowserSession(kit, {
    org_id,
    kind: 'sign_in',
    account_id: accounts.google_play_codonic,
    profile_id: profiles.play_cloud,
    goal: 'Sign in to Google Play Console',
    allow_list: ['play.google.com', 'accounts.google.com'],
    place: 'cloud',
    state: 'finished',
    ends_as: 'finished',
    end_reason: 'goal_met',
    opened_by: people.dana.membershipId,
    ...began(last, 6),
  });
  await buildHandoff(kit, {
    id: handoffs.returned,
    org_id,
    session_id: signIn.id as unknown as string,
    reason: 'sign_in',
    detail: 'Sign in once, by hand',
    origin: 'https://accounts.google.com',
    state: 'returned',
    opened_at: kit.at(-last * MINUTE),
    created_at: kit.at(-last * MINUTE),
    lapses_at: kit.at((60 - last) * MINUTE),
    taken_by: people.dana.membershipId,
    taken_at: kit.at((1 - last) * MINUTE),
    ended_at: kit.at((5 - last) * MINUTE),
  });
  await buildBrowserSession(kit, {
    id: sessions.queued,
    org_id,
    kind: 'signed_in',
    product_id: products.pad,
    account_id: accounts.google_play_codonic,
    profile_id: profiles.play_runner,
    goal: 'Read the end of listing experiment A',
    allow_list: ['play.google.com'],
    waits_for: 'account',
    queued_at: kit.at(-10 * MINUTE),
    created_at: kit.at(-10 * MINUTE),
  });
  await buildBrowserSession(kit, {
    id: sessions.cancelled,
    org_id,
    kind: 'open_web',
    product_id: products.hopsesh,
    goal: 'Look at a note on Mastodon again',
    allow_list: ['mastodon.example'],
    place: 'cloud',
    state: 'failed',
    end_reason: 'browser_not_started',
    end_detail: 'The browser did not open within a minute',
    ...began(dayAgo(2, '13:10'), 1),
  });
}
