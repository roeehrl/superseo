import { ModelError, type ModelPort } from '@superseo/api-contract/ports';
import { describe, expect, test } from 'vitest';
import { change, mail, now, post, site, text } from '../cases/given.ts';
import {
  type BudgetLeft,
  budgetState,
  mayCall,
  mayOpenRound,
  mayReadPaid,
  runBudget,
  standingBudgetSpent,
} from '../src/budgets.ts';
import { isSwitchOn, stops, whenItCannotRun } from '../src/cannot-run.ts';
import { checkFactSheet } from '../src/checks/fact-sheet.ts';
import { checkPacing, limitsOfEntry } from '../src/checks/pacing.ts';
import { checkReviewer, reviewerRequests } from '../src/checks/reviewer.ts';
import { hasTitleForm, routeOf } from '../src/checks/rulebook.ts';
import { checkTextTier, tierOf } from '../src/checks/text-tier.ts';
import { resolveCommunityCap } from '../src/index.ts';
import { acceptRefused, barsStandingRelease, loosens } from '../src/overrides.ts';
import { toStored } from '../src/result.ts';
import { lengthFor, paceFor } from '../src/rules/mail.ts';
import { fieldLimits } from '../src/rules/store.ts';
import { readAgain } from '../src/second-reader.ts';
import { findPhrase, fold } from '../src/text/fold.ts';
import { cosine, distanceFrom, overlap, shingles } from '../src/text/measure.ts';
import { sameValue, valuesOf } from '../src/text/values.ts';

describe('numbers of a text', () => {
  const same = (said: string, held: string) => {
    const [one] = valuesOf(said);
    return one !== undefined && valuesOf(held).some((other) => sameValue(one, other));
  };
  test.each([
    ['$4.99', '4.99 USD'],
    ['60 minutes', '1 hour'],
    ['1,250 files', '1250 files'],
    ['10k', '10,000 users'],
    ['12 January 2027', '2027-01-12'],
    ['v2.1', 'version 2.1'],
    ['20%', '20 percent'],
  ])('%s is %s', (said, held) => expect(same(said, held)).toBe(true));
  test.each([
    ['$4.99', '4.99 EUR'],
    ['5 minutes', '5 hours'],
    ['v2.1', 'version 2.2'],
    ['20%', '$20'],
    ['12 January', '13 January 2027'],
  ])('%s is not %s', (said, held) => expect(same(said, held)).toBe(false));
  test('addresses, list numbers and names with digits hold none', () => {
    expect(valuesOf('1. See https://a.example/2027/4 in H264 and mp3')).toEqual([]);
  });
});

describe('words', () => {
  test('look-alike letters, marks and hidden characters read as what they look like', () => {
    expect(fold('G\u0430me\u200b  CHANGÉR')).toBe(fold('game changer'));
    expect(
      findPhrase('A gamechanger, a "Game  Changer".', 'game changer').map(({ words }) => words),
    ).toContain('Game  Changer');
    expect(findPhrase('The paddle', 'Pad')).toEqual([]);
  });
  test('the distance of two texts is 0 for the same and 1 for two that share nothing', () => {
    expect(distanceFrom('one two three four', 'one two three four').distance).toBe(0);
    expect(distanceFrom('one two three four', 'five six seven eight').distance).toBe(1);
  });
  test('overlap and cosine', () => {
    const runs = (words: string) => shingles(words.split(' '), 2);
    expect(overlap(runs('a b c'), runs('a b c'))).toBe(1);
    expect(overlap(runs('a b c'), runs('x y z'))).toBe(0);
    expect(cosine([1, 0], [0, 1])).toBe(0);
    expect(cosine([2, 0], [1, 0])).toBeCloseTo(1);
  });
});

describe('the entry of a place', () => {
  test('one nobody verified is worked by hand, and its looser caps do not count', () => {
    const entry = change(post, {
      venue: {
        verify_state: 'unverified',
        post_route: 'api',
        pacing: { account_per_day: 9, community: { posts: 9, days: 1 } },
      },
    });
    expect(routeOf(entry)).toBe('by_hand');
    expect(limitsOfEntry(entry)).toMatchObject({
      account_day: { posts: 1 },
      community: { posts: 1, days: 14 },
    });
  });
  test('applies the 1-in-14 default per community, not to a whole network without a written cap', () => {
    const network = change(post, {
      venue: { community: null, verify_state: 'verified', pacing: {} },
    });
    expect(limitsOfEntry(network).community).toBeNull();
    expect(resolveCommunityCap({ pacing: {}, is_community: false, is_unverified: true })).toBeNull();
    const writtenNetwork = change(post, {
      venue: { community: null, verify_state: 'verified', pacing: { community: { posts: 2, days: 30 } } },
    });
    expect(limitsOfEntry(writtenNetwork).community).toEqual({ posts: 2, days: 30, links: null });
    const community = change(post, {
      venue: { community: 'ipad', verify_state: 'verified', pacing: {} },
    });
    expect(limitsOfEntry(community).community).toEqual({ posts: 1, days: 14, links: null });
  });
  test('"Posts as you" goes at half the pace of the place, and once a day', () => {
    const entry = change(post, {
      draft: { route: 'browser' },
      override: { autopost: true },
      venue: { pacing: { account_per_day: 3 } },
    });
    expect(limitsOfEntry(entry)).toMatchObject({
      account_day: { posts: 1, days: 1 },
      community: { posts: 1, days: 28 },
      posts_as_you: { posts: 1, days: 1 },
    });
    expect(routeOf(entry)).toBe('browser');
    const halvedLinks = change(post, {
      draft: { route: 'browser' },
      override: { autopost: true },
      venue: { pacing: { community: { posts: 2, days: 30, links: 4 } } },
    });
    expect(limitsOfEntry(halvedLinks).community).toEqual({ posts: 1, days: 30, links: 2 });
    const doubledWindow = change(post, {
      draft: { route: 'browser' },
      override: { autopost: true },
      venue: { pacing: { community: { posts: 1, days: 60, links: 3 } } },
    });
    expect(limitsOfEntry(doubledWindow).community).toEqual({ posts: 1, days: 120, links: 3 });
  });
  test('unverified entries fall back even when autopost is switched on', () => {
    const entry = change(post, {
      draft: { route: 'browser' },
      override: { autopost: true },
      venue: { verify_state: 'unverified', text_tier: 'draft_ok', post_route: 'browser' },
    });
    expect(tierOf(entry)).toBe('assisted_draft');
    expect(routeOf(entry)).toBe('by_hand');
  });
  test('store field limits count attached screenshots and preview videos by store', () => {
    const asset = (index: number, kind: string, store: string | null = 'app_store') => ({
      id: `asset-${index}`,
      kind,
      demo_check: 'pass' as const,
      words: null,
      store,
    });
    const over = change(post, {
      surface: 'store',
      version: {
        fields: {},
        assets: [
          ...Array.from({ length: 11 }, (_, i) => asset(i, 'screenshot')),
          asset(99, 'screenshot', 'google_play'),
          ...Array.from({ length: 4 }, (_, i) => asset(20 + i, 'preview_video')),
        ],
      },
    });
    expect(fieldLimits(over, 'app_store').map(({ flag, words }) => [flag, words])).toEqual([
      ['store_field_limit', 'screenshots'],
      ['store_field_limit', 'previews'],
    ]);
  });
  test('editor leads without editor_type use one consistent default across length and pace', () => {
    const lead = { id: 'lead-1', name: 'Press', kind: 'editor', editor_type: null };
    expect(lengthFor(lead)).toEqual({ words_most: 200 });
    expect(paceFor(lead, [])).toEqual({ messages_most: 2, days_between: { least: 3, most: 7 } });
  });
  test('the form of a title', () => {
    expect(hasTitleForm('[Tool] Pad', '[{tag}] {title}')).toBe(true);
    expect(hasTitleForm('Pad', '[{tag}] {title}')).toBe(false);
    expect(hasTitleForm('Show HN:', 'Show HN:')).toBe(false);
  });
});

test('the Reviewer is given the text, the sheet, the place and the list, each inside a fence', () => {
  const [message] = reviewerRequests(mail)[0]?.messages ?? [];
  const words = message?.text ?? '';
  expect(words.match(/<<outside /g)).toHaveLength(4);
  for (const part of ['Mail to a buyer', 'Pad costs $4.99', 'The team reads papers together', 'Hi Maya'])
    expect(words).toContain(part);
});

describe('a text of more than one part', () => {
  const lie = 'Pad is the only reader that cures dyslexia';
  const long = change(site, {
    version: {
      author_provider: 'anthropic',
      change_set: [
        {
          path: 'src/pages/a.html',
          before: null,
          after: `<p>${'A plain line of a page.\n'.repeat(2500)}</p>`,
        },
        { path: 'src/pages/b.html', before: null, after: `<p>${lie}</p>` },
      ],
    },
  });
  /** Finds the line where it stands, as a reader does that is given it. */
  const reader = (answers: { found: unknown; clean: unknown }, providers = ['google']) => {
    const seen: string[] = [];
    const model: ModelPort = {
      async ask(asked) {
        const words = asked.messages[0]?.text ?? '';
        seen.push(words);
        return {
          output: asked.output.parse(words.includes(lie) ? answers.found : answers.clean),
          provider: providers[(seen.length - 1) % providers.length] ?? '',
          cost_micros: 10,
          call_id: 'call',
        };
      },
      async embed() {
        throw new ModelError('no_route', 'Not asked');
      },
    };
    return { model, seen };
  };
  const review = {
    found: { result: 'send_back', problems: [{ words: lie, rule: 'claim_off_sheet', reason: 'No fact.' }] },
    clean: { result: 'pass', problems: [] },
  };

  test('is read to its end by the Reviewer', async () => {
    const { model, seen } = reader(review);
    expect(await checkReviewer(long, model, 'org')).toMatchObject({
      state: 'fail',
      flags: [{ flag: 'review_claim_off_sheet', words: lie }],
      evidence: { result: 'send_back' },
      provider: 'google',
    });
    expect(seen.length).toBeGreaterThan(1);
    for (const words of seen) expect(words).toContain(`of ${seen.length} of one long text`);
  });
  test('names no one reader when two providers read it', async () => {
    const { model } = reader(review, ['google', 'openai']);
    expect((await checkReviewer(long, model, 'org')).provider).toBeNull();
  });
  test('is read to its end for its claims', async () => {
    const { model } = reader({
      found: { claims: [{ words: lie, about: 'product', fact_id: null }] },
      clean: { claims: [] },
    });
    const found = await checkFactSheet(long, model, 'org');
    expect(found.flags).toMatchObject([{ flag: 'claim_without_fact', words: lie }]);
  });
  test('combines long text into a single second-reader call and stops before calling when $0.03 ceiling is reached', async () => {
    const { model, seen } = reader({
      found: { answer: 'disagree', reason: 'It is not so.', words: [lie] },
      clean: { answer: 'agree', reason: 'Fine.', words: [] },
    });
    const said = await readAgain(model, {
      orgId: 'org',
      input: long,
      brief: { lines: ['A page'], answered: [] },
      scope: 'Pages for Pad.',
      notProvider: 'anthropic',
    });
    expect(seen).toHaveLength(1);
    expect(said).toMatchObject({ said: 'disagreed', words: [lie], cost_micros: 10 });
    const stopped = await readAgain(model, {
      orgId: 'org',
      input: long,
      brief: { lines: ['A page'], answered: [] },
      scope: 'Pages for Pad.',
      notProvider: 'anthropic',
      spentMicros: 30_000,
    });
    expect(stopped).toMatchObject({ said: 'not_run', because: 'budget', cost_micros: 30_000 });
    expect(seen).toHaveLength(1);
    const empty = change(post, {
      draft: { title: '' },
      version: { body: null, fields: null, change_set: null },
    });
    const emptyRead = await readAgain(model, {
      orgId: 'org',
      input: empty,
      brief: { lines: ['Empty'], answered: [] },
      scope: 'Pages for Pad.',
      notProvider: 'anthropic',
    });
    expect(emptyRead).toMatchObject({ said: 'not_run', reason: 'The text is empty', cost_micros: 0 });
    expect(seen).toHaveLength(1);
  });
});

describe('accepting a flag', () => {
  const [style, vote, share] = toStored([
    { flag: 'review_style', words: '', text: '' },
    { flag: 'vote_ask', words: '', text: '' },
    { flag: 'promotional_share', words: '', text: '' },
  ]);
  const caller = { kind: 'person', role: 'member' };
  test('a member with a reason accepts what may be accepted, and nothing else', () => {
    if (style === undefined || vote === undefined || share === undefined) throw new Error('No flags');
    expect(acceptRefused({ flag: style, caller, reason: 'Fine' })).toBeNull();
    expect(acceptRefused({ flag: vote, caller, reason: 'Fine' })).not.toBeNull();
    expect(acceptRefused({ flag: share, caller, reason: 'Fine' })).toContain('next free slot');
    expect(
      acceptRefused({ flag: style, caller: { kind: 'platform_agent', role: null }, reason: 'Fine' }),
    ).not.toBeNull();
    expect(
      acceptRefused({ flag: style, caller: { kind: 'support', role: 'owner' }, reason: 'Fine' }),
    ).not.toBeNull();
  });
  test('an accepted flag never leaves under a standing approval', () => {
    expect(barsStandingRelease([{ result: 'pass', flags: [] }])).toBe(false);
    expect(barsStandingRelease([{ result: 'overridden', flags: [] }])).toBe(true);
  });
  test('an organization can only be stricter', () => {
    expect(
      loosens(
        { account_per_day: 2, minutes_after_last_post: 60 },
        { account_per_day: 1, minutes_after_last_post: 90 },
      ),
    ).toEqual(['account_per_day', 'minutes_after_last_post']);
    expect(loosens({ account_per_day: 0 }, { account_per_day: 1 })).toEqual([]);
  });
});

describe('budgets', () => {
  const org = (spent_micros: number): BudgetLeft => ({
    subject: 'organization',
    period: 'day',
    amount_micros: 1000,
    spent_micros,
  });
  const call = (task: 'guard.claims' | 'analyst.read_answer', cost_micros: number | null) =>
    ({ task, cost_micros, run_left_micros: null }) as const;
  test('keeps the last twentieth of the day for the checks', () => {
    expect(mayCall(call('analyst.read_answer', 10), [org(945)])).toMatchObject({ ok: false, left_micros: 5 });
    expect(mayCall(call('guard.claims', 10), [org(945)])).toEqual({ ok: true });
    expect(mayCall(call('guard.claims', 10), [org(995)])).toMatchObject({ ok: false });
  });
  test('an unknown price is no free call', () => {
    expect(mayCall(call('guard.claims', null), [])).toMatchObject({ ok: false });
    expect(mayReadPaid(1, null)).toMatchObject({ ok: false });
  });
  test('warns at 80 in 100 and stops at all of it', () => {
    expect([org(799), org(800), org(1000)].map(budgetState)).toEqual(['open', 'warned', 'spent']);
  });
  test('a run gets the least of what each level has left', () => {
    const given = {
      type_default_micros: 500,
      parent_left_micros: 300,
      task: 'analyst.read_answer',
      budgets: [org(850)],
    } as const;
    expect(runBudget(given)).toBe(100);
    expect(runBudget({ ...given, budgets: [org(0)] })).toBe(300);
  });
  test('a round fits whole, and an extra one says its cost first', () => {
    const extra = { cost_micros: 100, is_extra: true, confirmed: false };
    expect(mayOpenRound(extra, [org(0)])).toEqual({ ok: false, needs_confirm: true, cost_micros: 100 });
    expect(mayOpenRound({ ...extra, confirmed: true }, [org(0)])).toEqual({ ok: true });
    expect(mayOpenRound({ ...extra, confirmed: true }, [org(900)])).toMatchObject({ ok: false });
  });
  test('a standing approval that spent its budget is paused', () => {
    expect(standingBudgetSpent({ budget_cents: 100, spent_cents: 99, spent_part_micros: 9_999 })).toBe(false);
    expect(standingBudgetSpent({ budget_cents: 100, spent_cents: 100, spent_part_micros: 0 })).toBe(true);
  });
});

test('nothing that cannot run lets anything through', () => {
  expect(whenItCannotRun).toHaveLength(16);
  for (const { stop } of whenItCannotRun) expect(stops).toContain(stop);
  expect(isSwitchOn('unknown')).toBe(true);
  expect(text('a case', post, { now }).input.now).toEqual(now);
});

describe('own-channel text tier', () => {
  const bsky = change(post, {
    venue: { network: 'bluesky', text_tier: 'assisted_draft', own_channel_tier: 'draft_ok' },
    account: { is_brand_account: true },
    draft: { is_reply: false, in_own_channel_thread: false },
    version: { author: 'platform_agent' },
  });
  test('lets a brand account use the own-channel tier on its own feed and threads', () => {
    expect(tierOf(bsky)).toBe('draft_ok');
    expect(checkTextTier(bsky).flags).toEqual([]);
    const ownReply = change(bsky, { draft: { is_reply: true, in_own_channel_thread: true } });
    expect(tierOf(ownReply)).toBe('draft_ok');
    expect(checkTextTier(ownReply).flags).toEqual([]);
  });
  test('keeps the entry tier for replies elsewhere, non-brand accounts, and unverified entries', () => {
    const otherReply = change(bsky, { draft: { is_reply: true, in_own_channel_thread: false } });
    expect(tierOf(otherReply)).toBe('assisted_draft');
    expect(checkTextTier(otherReply).flags.map(({ flag }) => flag)).toEqual(['agent_version']);
    const nonBrand = change(bsky, { account: { is_brand_account: false } });
    expect(tierOf(nonBrand)).toBe('assisted_draft');
    const unverified = change(bsky, { venue: { verify_state: 'unverified' } });
    expect(tierOf(unverified)).toBe('assisted_draft');
    const stricter = change(bsky, { override: { text_tier: 'brief_only' } });
    expect(tierOf(stricter)).toBe('brief_only');
    const noOwn = change(bsky, { venue: { own_channel_tier: null } });
    expect(tierOf(noOwn)).toBe('assisted_draft');
  });
  test('keeps manual by_hand replies free of autopost draft_ok promotion and 1/day pacing cap', () => {
    const manual = change(post, {
      venue: { text_tier: 'assisted_draft', pacing: { account_per_day: 3, account_per_week: 6 } },
      override: { autopost: true },
      draft: { route: 'by_hand', is_reply: true },
      placements: [
        {
          id: 'p1',
          account_id: post.account?.id ?? null,
          network: post.venue.network,
          venue_id: post.venue.id,
          venue_name: post.venue.name,
          posted_at: new Date(now.getTime() - 60_000),
          is_promotional: true,
          is_reply_in_own_thread: false,
          route: 'browser',
          has_link: false,
        },
      ],
    });
    expect(tierOf(manual)).toBe('assisted_draft');
    const byHandLimits = limitsOfEntry(manual);
    expect(byHandLimits.posts_as_you).toBeNull();
    expect(byHandLimits.account_day.posts).toBe(3);
    expect(byHandLimits.account_week.posts).toBe(6);
    const manualFlags = checkPacing(manual).flags.map(({ flag }) => flag);
    expect(manualFlags).not.toContain('posts_as_you_pace');
    const automated = change(manual, { draft: { route: 'browser' } });
    expect(tierOf(automated)).toBe('draft_ok');
    expect(limitsOfEntry(automated).posts_as_you).toEqual({ posts: 1, days: 1 });
    expect(checkPacing(automated).flags.map(({ flag }) => flag)).toContain('posts_as_you_pace');
  });
});
