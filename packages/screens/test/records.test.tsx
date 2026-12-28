/** The pieces that every screen draws a record with. 18a section 5. */
import { fixedId } from '@superseo/testing/ids';
import { screen as page } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ZodType, z } from 'zod';
import { ActAnswer } from '../src/answer/index.ts';
import { useActOperation } from '../src/data/use-act.ts';
import { contractOf } from '../src/define/app.ts';
import {
  ActorName,
  cleanOutsideLabel,
  DecidedWithoutYou,
  DecisionWaits,
  dayIn,
  HeldForYou,
  MissingNumber,
  midnightOf,
  Outside,
  plusDays,
  RecordLink,
  RouteMark,
  type RunsAlone,
  RunsAloneUntil,
  RunWay,
  SourceMark,
  startOfDay,
  toCsv,
  UrgencyMark,
  useStandingName,
  WentOutByItself,
} from '../src/records/index.ts';
import { weeksOf } from '../src/records/moment.ts';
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

describe('a day in a time zone', () => {
  const at = (day: string, zone: string) => new Date(midnightOf(day, zone)).toISOString();

  it('begins at its midnight, also on a day on which the clocks change', () => {
    expect(at('2027-01-12', 'Europe/Berlin')).toBe('2027-01-11T23:00:00.000Z');
    expect(at('2027-01-12', 'UTC')).toBe('2027-01-12T00:00:00.000Z');
    expect(at('2027-03-28', 'Europe/Berlin')).toBe('2027-03-27T23:00:00.000Z');
    expect(at('2027-03-29', 'Europe/Berlin')).toBe('2027-03-28T22:00:00.000Z');
    // The clocks of Auckland go back at 3 at night, which is still the day before in UTC.
    expect(at('2027-04-04', 'Pacific/Auckland')).toBe('2027-04-03T11:00:00.000Z');
    // Midnight comes twice in Havana, and the first one is the beginning.
    expect(at('2026-11-01', 'America/Havana')).toBe('2026-11-01T04:00:00.000Z');
    // Santiago has no midnight on this day: its clocks go from 23:59 to 01:00.
    expect(at('2026-09-06', 'America/Santiago')).toBe('2026-09-06T04:00:00.000Z');
  });

  it('is found from any moment of it', () => {
    expect(dayIn('2027-01-12T23:30:00.000Z', 'Europe/Berlin')).toBe('2027-01-13');
    expect(dayIn(Date.parse('2027-01-12T03:00:00.000Z'), 'America/New_York')).toBe('2027-01-11');
    // Noon of a day that has 23 hours: a sum of hours would end at 23:00 of the day before.
    const noon = Date.parse('2027-03-28T10:00:00.000Z');
    expect(new Date(startOfDay(noon, 'Europe/Berlin')).toISOString()).toBe('2027-03-27T23:00:00.000Z');
    expect(plusDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(plusDays('2027-01-01', -1)).toBe('2026-12-31');
  });
});

describe('runs alone until', () => {
  it('names the days of the organization under its line, over a change of the clocks too', async () => {
    const until = '2027-04-20T09:00:00.000Z';
    const far = { ...runs, time_zone: 'Pacific/Auckland', runs_alone_until: until };
    const { container } = await show(<RunsAloneUntil data={far} />);
    // It is Tuesday there too, and every seventh day is one.
    const captions = (container.textContent ?? '').match(/(Mon|Tue|Wed) \d+ (Jan|Feb|Mar|Apr)/g) ?? [];
    expect(captions).toContain('Tue 6 Apr');
    expect(captions).not.toContain('Mon 5 Apr');
  });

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
    const boardText = container.textContent ?? '';
    expect(boardText).toContain('The organization');
    expect(boardText).toContain('MrFix');
    expect(boardText).toContain('Pad');
    expect(boardText).toContain('Runs alone until Tue 2 Feb');
    expect(boardText).toContain('Runs alone until Wed 20 Jan');
    expect(boardText).toContain('First stop: Wed 20 Jan');
    expect(boardText).toContain('Renew it for 90 days');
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

  it('strips internal UUIDs from untrusted captions while preserving readable labels', async () => {
    expect(cleanOutsideLabel('PLACEMENT:8E700A37-1234-5678-9ABC-DEF012345678')).toBe('placement');
    expect(cleanOutsideLabel('OPPORTUNITY:D4B3DAE2-1234-5678-9ABC-DEF012345678')).toBe('opportunity');
    expect(cleanOutsideLabel('MAIL 41FACF4D-1234-5678-9ABC-DEF012345678')).toBe('mail');
    expect(cleanOutsideLabel('CONNECTION:8E700A37-1234-5678-9ABC-DEF012345678')).toBe('connection');
    expect(cleanOutsideLabel('store_review:8e700a37-1234-5678-9abc-def012345678')).toBe('store review');
    expect(cleanOutsideLabel('venue_listing:8e700a37-1234-5678-9abc-def012345678#body')).toBe(
      'venue listing',
    );
    expect(cleanOutsideLabel('finding 8e700a37-1234-5678-9abc-def012345678, https://example.com')).toBe(
      'https://example.com',
    );
    expect(cleanOutsideLabel('u/asks-a-lot')).toBe('u/asks-a-lot');
    expect(cleanOutsideLabel('Bing Webmaster Tools')).toBe('Bing Webmaster Tools');
    expect(cleanOutsideLabel('https://mrfix.codonic.dev/changelog')).toBe(
      'https://mrfix.codonic.dev/changelog',
    );
    const t0 = performance.now();
    expect(cleanOutsideLabel(' '.repeat(20_000))).toBe('');
    expect(performance.now() - t0).toBeLessThan(50);
    const drawn = await show(
      <Outside
        text={{
          from: 'Reply',
          source: 'MAIL 41FACF4D-1234-5678-9ABC-DEF012345678',
          read_at: at,
          text: 'Hello',
        }}
      />,
    );
    expect(drawn.container.textContent).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/i);
    expect(drawn.container.textContent).toContain('mail');
  });

  it('isolates untrusted text on non-web platforms while keeping raw text readable', async () => {
    const { Platform } = await import('react-native');
    const os = Object.getOwnPropertyDescriptor(Platform, 'OS');
    const mixed = { ...text, text: 'שלום world' };
    try {
      const webDrawn = await show(<Outside text={mixed} short anchor="outside-short" />);
      expect(webDrawn.getByTestId('outside-short').textContent).toBe('שלום world');
      expect(webDrawn.getByTestId('outside-short').getAttribute('dir')).toBe('auto');
      webDrawn.unmount();

      Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
      const nativeShort = await show(<Outside text={mixed} short anchor="outside-native-short" />);
      expect(nativeShort.getByTestId('outside-native-short').textContent).toBe('\u2068שלום world\u2069');
      expect(
        nativeShort.anchors.read().find((one) => 'testId' in one && one.testId === 'outside-native-short'),
      ).toMatchObject({
        text: 'שלום world',
      });
      nativeShort.unmount();

      const nativeBlock = await show(<Outside text={mixed} anchor="outside-native-block" />);
      expect(nativeBlock.getByTestId('outside-native-block').textContent).toContain('\u2068שלום world\u2069');
    } finally {
      if (os !== undefined) Object.defineProperty(Platform, 'OS', os);
    }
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

  it('undo it from a list, with its name, what the page reads besides, and an answer that stays', async () => {
    const id = fixedId('decision', 'one');
    const List = () => {
      const undo = useActOperation('decision.undo', { refresh: ['weekly.get'] }) as never;
      return (
        <>
          <DecidedWithoutYou decision={{ id, at, can_undo: true }} name="Post in r/bim" undo={undo} />
          <ActAnswer act={undo} label="Undo" done="It waits for a person again." />
        </>
      );
    };
    const drawn = await show(<List />, { 'decision.undo': undone });
    await drawn.press('Undo Post in r/bim');
    expect(drawn.api.callsOf('decision.undo' as never)).toMatchObject([{ input: { decision_id: id } }]);
    expect(page.queryByRole('button', { name: /Undo/ })).toBeNull();
    expect(drawn.container.textContent?.split('It waits for a person again.')).toHaveLength(2);
  });

  it('read again what an Undo changes on the page, beside the list of decisions', async () => {
    const id = fixedId('decision', 'one');
    const drawn = await show(
      <DecidedWithoutYou
        decision={{ id, at, can_undo: true }}
        refresh={['weekly.get', 'queue.runway_get']}
      />,
      { 'decision.undo': undone },
    );
    const refresh = vi.spyOn(drawn.engine.cache, 'refresh');
    await drawn.press('Undo');
    expect(refresh).toHaveBeenCalledWith(['decision.list', 'weekly.get', 'queue.runway_get']);
    expect(drawn.container.textContent).toContain('Undone');
  });

  it('call a standing approval by what it lets go, whose, and where', async () => {
    const Names = () => {
      const nameOf = useStandingName();
      const product = { name: 'hopsesh' };
      return (
        <>
          <p>{nameOf({ kind: 'post_api', product, place: { name: 'Bluesky' } })}</p>
          <p>{nameOf({ kind: 'directory_form', product, place: null })}</p>
          <p>{nameOf({ kind: 'email_first', product: null, place: null })}</p>
        </>
      );
    };
    const { container } = await show(<Names />);
    expect([...container.querySelectorAll('p')].map((one) => one.textContent)).toEqual([
      'Posts through the API, hopsesh in Bluesky',
      'Listings in directories, hopsesh',
      'First emails and follow-ups, a product that is no longer here',
    ]);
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

  it('maps every decision record kind, requiring product key only for product-scoped screens', async () => {
    const id = fixedId('decision', 'target');
    await show(
      <>
        <RecordLink kind="plan_item" id={id} product="mrfix">
          {'Plan item'}
        </RecordLink>
        <RecordLink kind="plan_item" id={id}>
          {'Plan item no product'}
        </RecordLink>
        <RecordLink kind="campaign" id={id} product="mrfix">
          {'Campaign'}
        </RecordLink>
        <RecordLink kind="audience" id={id} product="mrfix">
          {'Audience'}
        </RecordLink>
        <RecordLink kind="product_profile" id={id} product="mrfix">
          {'Product profile'}
        </RecordLink>
        <RecordLink kind="prompt_set" id={id} product="mrfix">
          {'Prompt set'}
        </RecordLink>
        <RecordLink kind="revision" id={id}>
          {'Revision'}
        </RecordLink>
        <RecordLink kind="org_lesson" id={id}>
          {'Org lesson'}
        </RecordLink>
      </>,
    );
    const hrefOf = (name: string) => page.getByRole('link', { name }).getAttribute('href');
    expect(hrefOf('Plan item')).toBe(`/p/mrfix/plan/${id}`);
    expect(page.queryByRole('link', { name: 'Plan item no product' })).toBeNull();
    expect(page.getByText('Plan item no product')).not.toBeNull();
    expect(hrefOf('Campaign')).toBe(`/p/mrfix/campaigns/${id}`);
    expect(hrefOf('Audience')).toBe('/p/mrfix/profile');
    expect(hrefOf('Product profile')).toBe('/p/mrfix/profile');
    expect(hrefOf('Prompt set')).toBe('/p/mrfix/answers');
    expect(hrefOf('Revision')).toBe(`/revisions/${id}`);
    expect(hrefOf('Org lesson')).toBe(`/lessons/${id}`);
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

describe('toCsv', () => {
  it('quotes RFC-4180 delimiters and doubles embedded quotes', () => {
    expect(toCsv([['plain', 'a,b', 'say "hi"', 'line1\nline2', 'cr\rline', null, undefined, 42, true]])).toBe(
      'plain,"a,b","say ""hi""","line1\nline2","cr\rline",,,42,true',
    );
  });

  it('neutralizes spreadsheet formula prefixes', () => {
    expect(toCsv([['=SUM(A1)', '+1', '-2', '@cmd', '\tlead', '\rlead']])).toBe(
      `'=SUM(A1),'+1,'-2,'@cmd,'\tlead,"'\rlead"`,
    );
  });

  it('supports CRLF line endings and quoting all cells', () => {
    expect(
      toCsv(
        [
          ['name', 'val'],
          ['a', '=1+1'],
        ],
        { lineEnding: '\r\n', quoteAll: true },
      ),
    ).toBe('"name","val"\r\n"a","\'=1+1"');
  });
});
