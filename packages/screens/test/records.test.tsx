/** The pieces that every screen draws a record with. 18a section 5. */
import { fixedId } from '@superseo/testing/ids';
import { screen as page } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { type ZodType, z } from 'zod';
import { contractOf } from '../src/define/app.ts';
import {
  ActorName,
  DecidedWithoutYou,
  DecisionWaits,
  HeldForYou,
  MissingNumber,
  Outside,
  RecordLink,
  RouteMark,
  type RunsAlone,
  RunsAloneUntil,
  RunWay,
  SourceMark,
  UrgencyMark,
  WentOutByItself,
} from '../src/records/index.ts';
import { startOfDay, weeksOf } from '../src/records/moment.ts';
import { useFrameWords } from '../src/shell/words.ts';
import { expectNoViolation } from '../src/testing/index.ts';
import { main, mainApp, mrfix, pad, pages } from './frames.tsx';
import { undone } from './yes.ts';

const at = '2027-01-12T08:00:00.000Z';
const show = (what: ReactNode, answers: object = {}) => {
  pages.Leads = () => <>{what}</>;
  return main.renderScreen('Leads', { answers: answers as never });
};
afterEach(() => {
  delete pages.Leads;
});

const stop = {
  product_id: pad,
  stream: 'posts',
  name: 'Forum posts',
  why: 'standing_approval_ends',
  at: '2027-01-20T09:00:00.000Z',
  move: { words: 'Renew it for 90 days', operation: 'standing.renew', record: null },
} as unknown as NonNullable<RunsAlone['first_stop']>;
const stream = (more: object) =>
  ({
    key: 'mail',
    name: 'Mail',
    work: 'mail',
    until: null,
    stopped: true,
    why: 'waits_for_yes',
    waits_for: 'Dana Reyes',
    venue_id: null,
    account_id: null,
    mailbox_id: null,
    move: null,
    ends: [],
    held: [],
    ...more,
  }) as unknown as RunsAlone['products'][number]['streams'][number];
const runs: RunsAlone = {
  time_zone: 'Europe/Berlin',
  runs_alone_until: '2027-02-02T09:00:00.000Z',
  first_stop_at: stop.at,
  first_stop: stop,
  products: [
    {
      product_id: mrfix,
      key: 'mrfix',
      name: 'MrFix',
      runs_alone_until: '2027-02-02T09:00:00.000Z',
      first_stop_at: null,
      first_stop: null,
      streams: [stream({})],
    },
    {
      product_id: pad,
      key: 'pad',
      name: 'Pad',
      runs_alone_until: stop.at,
      first_stop_at: stop.at,
      first_stop: stop,
      streams: [],
    },
  ],
};

describe('runs alone until', () => {
  it('has the date, the first stop by name, what moves it, and what stopped already', async () => {
    const { container } = await show(<RunsAloneUntil data={runs} />);
    const text = container.textContent ?? '';
    expect(text).toContain('2 Feb');
    expect(text).toContain('Pad');
    expect(text).toContain('Forum posts');
    expect(text).toContain('Renew it for 90 days');
    expect(text).toContain('Dana Reyes');
    expect(text.toLowerCase()).not.toContain('runway');
    await expectNoViolation(container);
  });

  it('is one line for each product on a board, and one product alone on its page', async () => {
    const { container } = await show(<RunsAloneUntil data={runs} board />);
    expect(container.textContent).toContain('MrFix');
    const one = await show(<RunsAloneUntil data={runs} product={pad} />);
    expect(one.container.textContent).toContain('20 Jan');
    expect(one.container.textContent).not.toContain('MrFix');
  });

  it('says that nothing runs, and draws no line', async () => {
    const none = { runs_alone_until: null, first_stop_at: null, first_stop: null };
    const { container } = await show(
      <RunsAloneUntil
        data={{ ...runs, ...none, products: runs.products.map((one) => ({ ...one, ...none })) }}
      />,
    );
    expect(container.querySelector('[data-testid="runs-alone"]')).not.toBeNull();
    expect(container.textContent).not.toContain('2 Feb');
  });

  it('has a sentence for every reason that the contract knows', async () => {
    const { output } = (await contractOf(mainApp, 'queue.runway_get')) as unknown as {
      output: {
        shape: Record<
          string,
          { element: { shape: Record<string, { element: { shape: { why: ZodType } } }> } }
        >;
      };
    };
    const { why } = output.shape.products?.element.shape.streams?.element.shape ?? {};
    const reasons = JSON.stringify(z.toJSONSchema(why ?? z.never())).match(/"[a-z]+(_[a-z]+)+"/g) ?? [];
    expect(reasons.length).toBeGreaterThan(10);
    const Said = () => {
      const { t } = useFrameWords();
      return reasons.map((reason) => (
        <p key={reason}>{t(`records.why.${JSON.parse(reason) as 'budget_spent'}`)}</p>
      ));
    };
    const { container } = await show(<Said />);
    expect(container.querySelectorAll('p')).toHaveLength(reasons.length);
  });

  it('counts its weeks from the day in the zone', () => {
    const now = Date.parse('2027-01-12T23:30:00.000Z');
    expect(new Date(startOfDay(now, 'Europe/Berlin')).toISOString()).toBe('2027-01-12T23:00:00.000Z');
    expect(weeksOf(0, 15 * 86_400_000).length).toBeGreaterThanOrEqual(2);
  });
});

describe('text from outside', () => {
  const text = {
    from: 'u/someone',
    source: 'reddit.com',
    read_at: at,
    text: '<b>Buy</b> at https://bad.example/x?y=1 now',
  };
  it('is plain text, and a link is shown whole before it opens', async () => {
    const drawn = await show(<Outside text={text} language="de" />);
    expect(drawn.container.querySelector('b')).toBeNull();
    expect(drawn.container.querySelector('a')).toBeNull();
    expect(drawn.container.textContent).toContain('u/someone');
    await drawn.press(/bad\.example/);
    expect(page.getByText('https://bad.example/x?y=1')).not.toBeNull();
    expect(drawn.platform.seen.opened).toEqual([]);
    await drawn.press(/bad\.example/);
    expect(drawn.platform.seen.opened).toEqual(['https://bad.example/x?y=1']);
  });
});

describe('the marks of a record', () => {
  it('say a route, who did it, and how it left', async () => {
    const standing = { id: fixedId('standing_approval', 'one'), name: 'Replies to reviews' };
    const { container } = await show(
      <>
        <RouteMark route="api" />
        <RouteMark route="by_hand" postsAsYou />
        <ActorName actor={{ id: null, name: 'Dana Reyes', via: 'a coding agent' }} />
        <WentOutByItself standing={standing} />
        <HeldForYou why="The day's cap is reached." />
        <UrgencyMark urgency="needs_you" left={{ by: { name: 'Dana Reyes' }, until: at, is_on: true }} />
        <DecisionWaits would="Accepted" answer_by={at} />
        <DecisionWaits would={null} answer_by={null} />
      </>,
    );
    const text = container.textContent ?? '';
    for (const said of [
      'Dana Reyes',
      'a coding agent',
      'Went out by itself',
      'Replies to reviews',
      'Held for you',
      "The day's cap is reached.",
      'Left by Dana Reyes until Tue 12 Jan',
      'Accepted',
    ])
      expect(text).toContain(said);
    await expectNoViolation(container);
  });

  it('undo what was decided by default, once', async () => {
    const id = fixedId('decision', 'one');
    const drawn = await show(<DecidedWithoutYou decision={{ id, at, can_undo: true }} />, {
      'decision.undo': undone,
    });
    await drawn.press('Undo');
    expect(drawn.api.callsOf('decision.undo' as never)).toMatchObject([{ input: { decision_id: id } }]);
    expect(page.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('say where a number is from, and never 0 for one that is missing', async () => {
    const { container } = await show(
      <>
        <SourceMark from={[{ source: 'Search Console', through: '2027-01-10' }]} note="sample" />
        <MissingNumber gone={{ gap: 'not_connected', connection: true } as never} />
        <MissingNumber gone={{ under: 5 }} />
      </>,
    );
    expect(container.textContent).toContain('Search Console');
    expect(container.textContent).toContain('10 Jan');
    expect(page.getByRole('link').getAttribute('href')).toBe('/connections');
    expect(container.textContent).not.toMatch(/(^|\D)0(\D|$)/);
  });

  it('open the record, and are plain text for a kind without a screen', async () => {
    await show(
      <>
        <RecordLink kind="leads" id={mrfix}>
          {'The lead'}
        </RecordLink>
        <RecordLink kind="lead" id={mrfix}>
          {'The same lead'}
        </RecordLink>
        <RecordLink kind="opportunity" id={mrfix}>
          {'The opportunity'}
        </RecordLink>
        <RecordLink kind="mail_thread" id={mrfix}>
          {'The thread'}
        </RecordLink>
        <RecordLink kind="nothing" id={mrfix}>
          {'The other'}
        </RecordLink>
      </>,
    );
    expect(page.getByRole('link', { name: 'The lead' }).getAttribute('href')).toBe(`/leads/${mrfix}`);
    const hrefOf = (name: string) => page.getByRole('link', { name }).getAttribute('href');
    // The audit log and a decision name a kind by one of its records.
    expect(hrefOf('The same lead')).toBe(`/leads/${mrfix}`);
    expect(hrefOf('The opportunity')).toContain(mrfix);
    expect(hrefOf('The thread')).toContain(mrfix);
    expect(page.queryByRole('link', { name: 'The other' })).toBeNull();
    expect(page.getByText('The other')).not.toBeNull();
  });

  it('show the way of a run from its own steps', async () => {
    const step = (seq: number, state: 'done' | 'running' | 'failed') => ({
      seq,
      name: `Step ${seq}`,
      state,
      started_at: at,
      finished_at: state === 'running' ? null : at,
      summary: null,
    });
    const { container } = await show(
      <RunWay label="This run" steps={[step(1, 'done'), step(2, 'failed'), step(3, 'running')] as never} />,
    );
    expect(page.getAllByRole('listitem')).toHaveLength(3);
    await expectNoViolation(container);
  });
});
