/** Every chart of the kit, in each of its states. The numbers are those of the sample organization's mockups. */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import {
  type BarLane,
  BarLanes,
  Chart,
  type ChartProps,
  Contours,
  Dots,
  dayMs,
  Gap,
  Graticule,
  Horizon,
  HorizonBoard,
  type HorizonLine,
  Lanes,
  Legend,
  type Petal,
  Rose,
  Sounding,
  Spark,
  Split,
  SurveyMark,
} from '../src/charts/index.ts';
import { Text } from '../src/text/index.ts';

export interface Piece {
  id: string;
  title: string;
  node: ReactNode;
  /** The width it is shown at, where the narrow form is the point. */
  width?: number;
}

const today = Date.UTC(2027, 0, 12);
const day = (index: number) => today + index * dayMs;
const inUtc = (options: Intl.DateTimeFormatOptions) => {
  const { format } = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' });
  return (at: number) => format(at).replace(',', '');
};
const short = inUtc({ day: 'numeric', month: 'short' });
const long = inUtc({ weekday: 'short', day: 'numeric', month: 'short' });
const thousands = (value: number) => String(Math.round(value)).replace(/\B(?=(\d{3})+$)/g, ',');
const search = { from: [{ source: 'Search Console', date: 'to 9 Jan' }] };

const clicks = [
  { x: day(-91), y: 610 },
  { x: day(-84), y: 640 },
  { x: day(-77), y: 655 },
  { x: day(-70), y: 700 },
  { x: day(-63), y: 690 },
  { x: day(-56), y: 742 },
  { x: day(-49), y: null },
  { x: day(-42), y: 780 },
  { x: day(-35), y: 805 },
  { x: day(-28), y: 760 },
  { x: day(-21), y: 690 },
  { x: day(-14), y: 850 },
  { x: day(-7), y: 940, hollow: true },
];

export const weekly: ChartProps = {
  label:
    'Clicks from Google to MrFix rose from 610 to 940 a week in 13 weeks. The week of 24 November has no data.',
  series: [
    { id: 'clicks', label: 'Clicks', kind: 'line', tone: 'ours', values: clicks },
    {
      id: 'before',
      label: 'The 13 weeks before',
      kind: 'line',
      tone: 'quiet',
      dashed: true,
      values: clicks.map(({ x }, index) => ({ x, y: 520 + index * 9 })),
    },
  ],
  x: { format: short },
  y: { format: thousands },
  marks: [
    { id: 'guide', at: day(-63), label: 'Guide to plan QA' },
    { id: 'launch', at: day(-60), label: 'Launch' },
    { id: 'post', at: day(-14), label: 'Post on checks', tone: 'ours' },
  ],
  spans: [
    { from: day(-52), to: day(-46), kind: 'gap', label: 'no data' },
    { from: day(-22), to: day(-12), kind: 'aside', label: 'holidays' },
  ],
  words: { at: 'Week', gap: 'No data', noted: 'What went out', hollow: 'Not final yet' },
  none: { says: 'Not in yet', why: 'The first numbers come the day after the connection.' },
  survey: search,
};

const share: ChartProps = {
  label:
    'MrFix is named in 22% of the answers of four engines, with a range from 15 to 30. Three weeks ago it was 14%.',
  series: [
    {
      id: 'mrfix',
      label: 'MrFix',
      kind: 'line',
      tone: 'ours',
      values: [
        { x: day(-28), y: 0.14, low: 0.08, high: 0.21 },
        { x: day(-21), y: 0.17, low: 0.11, high: 0.25 },
        { x: day(-14), y: 0.19, low: 0.12, high: 0.27 },
        { x: day(-7), y: 0.22, low: 0.15, high: 0.3 },
      ],
    },
    {
      id: 'sheetwise',
      label: 'Sheetwise',
      kind: 'line',
      tone: 'ink',
      dashed: true,
      values: [0.41, 0.39, 0.42, 0.4].map((y, index) => ({
        x: day(-28 + index * 7),
        y,
        low: y - 0.07,
        high: y + 0.07,
      })),
    },
  ],
  x: { format: short },
  y: { format: (value) => `${Math.round(value * 100)}%`, max: 0.6 },
  rules: [{ at: 0.35, label: 'Goal 35%', tone: 'quiet' }],
  words: { at: 'Week', gap: 'Not sampled' },
  none: { says: 'Not in yet', why: 'The first numbers come the day after the connection.' },
  survey: { from: [{ source: 'Answers of four engines', date: 'to 10 Jan' }], note: 'sample of 56 prompts' },
};

const cost: ChartProps = {
  label: 'Codonic has spent $41.30 of $120 in January. The most on one day was $5.10, on 6 January.',
  series: [
    {
      id: 'models',
      label: 'Models',
      kind: 'bar',
      tone: 'agent',
      values: [2.1, 2.9, 3.4, 2.2, 1.9, 4.2, 3.1, 2.8, 0.6, 0.4, 3.3].map((y, index) => ({
        x: day(index - 11),
        y,
        hollow: index === 10,
      })),
    },
    {
      id: 'data',
      label: 'Data',
      kind: 'bar',
      tone: 'quiet',
      values: [0.6, 0.8, 0.9, 0.7, 0.5, 0.9, 1.1, 0.8, 0.2, 0.1, 0.9].map((y, index) => ({
        x: day(index - 11),
        y,
      })),
    },
  ],
  x: { format: short },
  y: { format: (value) => `$${value.toFixed(2)}` },
  words: { at: 'Day', gap: 'None', hollow: 'Today, not over yet' },
  none: { says: 'Not in yet', why: 'The first numbers come the day after the connection.' },
  survey: { from: [{ source: 'Our own records', date: 'to 11 Jan' }] },
};

const area: ChartProps = {
  ...cost,
  label: 'The queue was empty for most of the day and held 48 jobs at noon.',
  series: [
    {
      id: 'queue',
      label: 'Jobs waiting',
      kind: 'area',
      tone: 'agent',
      values: [2, 4, 3, 9, 22, 48, 31, 12, 6, 3].map((y, index) => ({ x: index, y })),
    },
  ],
  x: { format: (value) => `${String(value + 7).padStart(2, '0')}:00` },
  y: { format: String, whole: true },
};

const points: ChartProps = {
  ...weekly,
  label: 'Positions of the guide for its query, by day. It moved from 41 to 9.',
  series: [
    {
      id: 'position',
      label: 'Checks',
      kind: 'points',
      tone: 'ours',
      values: [41, 38, 40, 29, 22, 24, 15, 12, 11, 9].map((y, index) => ({
        x: day(index - 10),
        y,
        hollow: index === 9,
      })),
    },
  ],
  y: { format: String, log: true },
  marks: [],
  spans: [],
  notes: [{ x: day(-4), y: 15, text: 'On page two', detail: '8 Jan' }],
};

const organization: HorizonLine = {
  id: 'organization',
  label:
    'Codonic runs alone until Monday 1 February. The first stop is on Thursday 14 January, for the email outreach of MrFix.',
  until: { at: day(20), label: 'Mon 1 Feb' },
  firstStop: { at: day(2), label: 'First stop: email outreach' },
};
const product: HorizonLine = {
  id: 'specsheet',
  label: 'Specsheet runs alone until Wednesday 20 January, and would run until 27 January with one yes.',
  until: { at: day(8), label: 'First stop' },
  wouldRun: [{ at: day(15), label: 'with one yes' }, { at: day(19) }],
  byHand: [{ at: day(5) }],
};
const near: HorizonLine = {
  ...product,
  id: 'mrfix',
  label: 'MrFix stops tomorrow, Wednesday 13 January.',
  until: { at: day(1), label: 'First stop' },
  wouldRun: [],
  byHand: [],
};
const captions = [0, 7, 14, 20].map((index) => ({
  at: day(index),
  label: index === 0 ? 'Today' : long(day(index)),
}));
const span = { now: day(0), end: day(21) };

const petals: Petal[] = [
  {
    id: 'search',
    name: 'Search',
    value: 940,
    says: '940',
    unit: 'clicks',
    before: 690,
    change: { says: '+36%', tone: 'fair' },
    detail: 'Average position 14.2',
    survey: { source: 'Search Console', date: 'to 9 Jan' },
    onPress: () => undefined,
  },
  {
    id: 'ai_answers',
    name: 'AI answers',
    value: 220,
    says: '22%',
    unit: 'of answers',
    before: 140,
    change: { says: '+8 points', tone: 'fair' },
    detail: 'Range 15 to 30',
    survey: { source: 'Sample of 56 prompts', date: 'to 10 Jan' },
    onPress: () => undefined,
  },
  {
    id: 'communities',
    name: 'Communities',
    value: 38,
    says: '38',
    unit: 'visits',
    before: 52,
    change: { says: '14 fewer', tone: 'quiet' },
    survey: { source: 'Analytics', date: 'to 11 Jan' },
    onPress: () => undefined,
  },
  {
    id: 'outreach',
    name: 'Outreach',
    value: 9,
    says: '9',
    unit: 'replies',
    before: 4,
    change: { says: '5 more', tone: 'quiet' },
    detail: 'Of 38 emails',
    survey: { source: 'Our own records', date: 'today' },
    onPress: () => undefined,
  },
  {
    id: 'directories',
    name: 'Directories',
    value: null,
    gap: 'Analytics is not connected, so visits from directories are not known.',
  },
  {
    id: 'social',
    name: 'Social',
    value: 120,
    says: '120',
    unit: 'visits',
    before: 118,
    change: { says: 'no change', tone: 'quiet' },
    survey: { source: 'Analytics', date: 'to 11 Jan' },
    onPress: () => undefined,
  },
];

const roseAs = (form: 'drawing' | 'words' | 'table') => (
  <Rose
    form={form}
    label="How MrFix is found in six ways. Search brings the most, 940 clicks. Directories have no data."
    petals={petals}
    format={thousands}
    words={{ surface: 'Surface', now: 'These 28 days', before: 'The 28 days before', gap: 'No data' }}
  />
);

const lanesAs = (form: 'drawing' | 'words' | 'table') => (
  <Lanes
    form={form}
    label="What ran alone in week 2, from 11 to 17 January, in three lanes."
    from={day(-1)}
    to={day(6)}
    ticks={Array.from({ length: 7 }, (_, index) => ({ at: day(index - 1), label: long(day(index - 1)) }))}
    shade={[{ from: day(4), to: day(6) }]}
    rules={[{ at: day(0), label: 'now', tone: 'ours' }]}
    lanes={[
      {
        id: 'replies',
        name: 'Replies',
        detail: 'r/bim',
        product: 1,
        pieces: [
          { from: day(-1), to: day(5), tone: 'agent', kind: 'bar', label: 'Allowed from 11 to 16 January' },
        ],
        events: [
          {
            id: 'a',
            at: day(-0.5),
            tone: 'agent',
            kind: 'dot',
            label: 'Went out on 11 January',
            shown: true,
          },
          { id: 'b', at: day(1.4), tone: 'ours', kind: 'ring', label: 'Held on 13 January' },
        ],
      },
      {
        id: 'posts',
        name: 'Posts on the site with a long name',
        product: 2,
        pieces: [
          { from: day(0), to: day(3), tone: 'ink', kind: 'open', label: 'Waits for Dana' },
          { from: day(3), to: day(6), tone: 'quiet', kind: 'dashed', label: 'Not planned' },
        ],
        events: [
          { id: 'c', at: day(3), tone: 'foul', kind: 'square', label: 'Stopped by a rule', shown: true },
        ],
      },
      {
        id: 'email',
        name: 'Email',
        product: 3,
        pieces: [{ from: day(-1), to: day(6), tone: 'quiet', kind: 'thin', label: 'No emails' }],
        events: [
          {
            id: 'd',
            at: day(5.6),
            tone: 'agent',
            kind: 'diamond',
            label: 'Decided on 17 January',
            shown: true,
          },
          { id: 'e', at: day(2), tone: 'ink', kind: 'tick', label: 'Checked' },
        ],
      },
    ]}
    legend={[
      { label: 'Went out', tone: 'agent', mark: 'dot' },
      { label: 'Held', tone: 'ours', mark: 'ring' },
    ]}
    words={{ lane: 'Stream', what: 'What happened' }}
    survey={{ from: [{ source: 'Our own records', date: 'to 12 Jan' }] }}
  />
);

const hour = 3_600_000;
const hoursOf = (counts: readonly (number | null)[]) =>
  counts.map((y, index) => ({ x: today + (index - 13) * hour, y }));
const work: readonly BarLane[] = [
  {
    id: 'people',
    name: 'People',
    detail: '88 calls',
    tone: 'ink',
    values: hoursOf([8, 2, 6, 9, 9, 11, 8, 3, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 9, 12, 7]),
  },
  {
    id: 'platform',
    name: 'The platform’s agents',
    detail: '1,045 calls',
    tone: 'agent',
    values: hoursOf([
      29, 36, 47, 55, 38, 41, 30, 22, 18, 16, 44, 52, 35, 28, 31, 64, 72, 88, 96, 71, 42, 30, 33, 27,
    ]),
  },
  {
    id: 'refused',
    name: 'Refused',
    detail: '4 calls',
    tone: 'foul',
    values: hoursOf([...Array.from({ length: 21 }, () => 0), 1, 1, 2]),
  },
];
const barLanesAs = (form: 'drawing' | 'words' | 'table', lanes = work) => (
  <BarLanes
    form={form}
    label="In 24 hours the platform’s agents made most of the calls, with a peak at 05:00. People work by day. Four calls were refused."
    lanes={lanes}
    x={{ format: inUtc({ hour: '2-digit', minute: '2-digit' }) }}
    y={{ format: thousands }}
    rules={[{ at: today - hour / 2, label: 'Tue 12 Jan' }]}
    words={{ at: 'Hour', gap: 'Not in yet' }}
    none={{ says: 'Not in yet' }}
    survey={{
      from: [{ source: 'Call log and audit log', date: 'to 10:30' }],
      note: 'each lane has its own scale',
    }}
  />
);

const soundings = (
  <View style={{ gap: 12 }}>
    <Sounding
      value={0.22}
      low={0.15}
      high={0.3}
      most={0.6}
      says="22%"
      range="15–30"
      label="MrFix is named in 22% of 1,792 answers, range 15 to 30"
    />
    <Sounding
      value={0.4}
      low={0.33}
      high={0.47}
      most={0.6}
      says="40%"
      range="33–47"
      tone="quiet"
      label="Sheetwise is named in 40%, range 33 to 47"
    />
    <Sounding value={0.375} most={1} says="3 of 8" tone="agent" label="3 of 8 checks were right" />
  </View>
);

export const pieces: readonly Piece[] = [
  { id: 'line', title: 'Line, with a gap, marks and another window', node: <Chart {...weekly} /> },
  { id: 'range', title: 'Line with the range of a sample, and a goal', node: <Chart {...share} /> },
  { id: 'bars', title: 'Bars on one another', node: <Chart {...cost} /> },
  { id: 'area', title: 'Area', node: <Chart {...area} height={180} /> },
  { id: 'points', title: 'Points on a log scale, with a note', node: <Chart {...points} /> },
  {
    id: 'chart-empty',
    title: 'A chart with no data yet',
    node: (
      <Chart
        {...weekly}
        label="No data has arrived yet."
        marks={[]}
        spans={[]}
        series={[
          {
            id: 'clicks',
            label: 'Clicks',
            kind: 'line',
            tone: 'ours',
            values: clicks.map(({ x }) => ({ x, y: null })),
          },
        ]}
      />
    ),
  },
  { id: 'chart-table', title: 'The same as a table', node: <Chart {...weekly} form="table" /> },
  {
    id: 'chart-words',
    title: 'The same in words, on a phone',
    node: <Chart {...weekly} form="words" />,
    width: 360,
  },
  { id: 'chart-phone', title: 'Drawn on a phone', node: <Chart {...weekly} />, width: 360 },
  {
    id: 'spark',
    title: 'Sparks',
    node: (
      <View style={{ flexDirection: 'row', gap: 24 }}>
        <Spark values={[4, 6, 5, 8, 9, 12, 14]} label="Rising from 4 to 14" />
        <Spark
          values={[8, 7, null, null, 6, 7, 5]}
          tone="quiet"
          label="Falling from 8 to 5, with two days of no data"
        />
        <Spark values={[]} label="No data" />
      </View>
    ),
  },
  { id: 'sounding', title: "Soundings: a sample, another's, and a small count", node: soundings },
  {
    id: 'split',
    title: 'A split',
    node: (
      <Split
        label="Cost by product: MrFix $1.84, Specsheet $0.92, Pinboard nothing."
        parts={[
          { id: 'a', label: 'MrFix', value: 1.84, says: '$1.84', tone: 'ours' },
          { id: 'b', label: 'Specsheet', value: 0.92, says: '$0.92' },
          { id: 'c', label: 'Pinboard', value: 0, says: '$0.00' },
        ]}
      />
    ),
  },
  {
    id: 'dots',
    title: 'A small count as dots',
    node: (
      <Dots
        label="23 stars: 17 a week ago and 6 new"
        parts={[
          { count: 17, tone: 'mute' },
          { count: 6, tone: 'ours' },
        ]}
      />
    ),
  },
  {
    id: 'horizon',
    title: 'The horizon of an organization, two days from a stop',
    node: (
      <Horizon
        title="Runs alone until"
        date="Mon 1 Feb"
        stop="First stop: Thu 14 Jan, MrFix's email outreach"
        line={organization}
        captions={captions}
        {...span}
      />
    ),
  },
  {
    id: 'horizon-near',
    title: 'The horizon of a product that stops tomorrow',
    node: (
      <Horizon
        title="Runs alone until"
        date="Wed 13 Jan"
        stop="First stop: the next batch of emails has no yes"
        line={near}
        anchor="runs-alone-mrfix"
        {...span}
      />
    ),
    width: 360,
  },
  {
    id: 'horizon-board',
    title: 'Every product over the same days',
    node: (
      <HorizonBoard
        anchor="runs-alone-board"
        captions={captions}
        {...span}
        lines={[
          { ...organization, name: 'Codonic', detail: '3 products' },
          { ...near, name: 'MrFix', product: 1, aside: <Text size="small">One yes adds 7 days</Text> },
          {
            ...product,
            name: 'Specsheet',
            product: 2,
            detail: '2 streams stopped',
            aside: <Text size="small">Wed 20 Jan</Text>,
          },
        ]}
      />
    ),
  },
  {
    id: 'horizon-stacked',
    title: 'The same on a phone',
    node: (
      <HorizonBoard
        anchor="runs-alone-phone"
        captions={captions}
        {...span}
        lines={[
          { ...organization, name: 'Codonic' },
          { ...near, name: 'MrFix', product: 1 },
        ]}
      />
    ),
    width: 360,
  },
  { id: 'rose', title: 'The exposure rose', node: roseAs('drawing') },
  { id: 'rose-phone', title: 'The rose on a phone', node: roseAs('drawing'), width: 360 },
  { id: 'rose-words', title: 'The rose in words', node: roseAs('words'), width: 360 },
  { id: 'rose-table', title: 'The rose as a table', node: roseAs('table') },
  { id: 'lanes', title: 'Lanes', node: lanesAs('drawing') },
  { id: 'lanes-words', title: 'Lanes in words', node: lanesAs('words'), width: 360 },
  { id: 'lanes-table', title: 'Lanes as a table', node: lanesAs('table') },
  { id: 'bar-lanes', title: 'Bars in lanes, each on a scale of its own', node: barLanesAs('drawing') },
  { id: 'bar-lanes-phone', title: 'Bars in lanes on a phone', node: barLanesAs('drawing'), width: 360 },
  { id: 'bar-lanes-words', title: 'Bars in lanes in words', node: barLanesAs('words'), width: 360 },
  { id: 'bar-lanes-table', title: 'Bars in lanes as a table', node: barLanesAs('table') },
  {
    id: 'bar-lanes-empty',
    title: 'Bars in lanes with no value yet',
    node: barLanesAs(
      'drawing',
      work.map((lane) => ({ ...lane, detail: undefined, values: hoursOf([null, null]) })),
    ),
  },
  {
    id: 'legend',
    title: 'A legend, with every mark',
    node: (
      <Legend
        entries={[
          { label: 'Ours', tone: 'ours' },
          { label: 'Another', tone: 'ink', mark: 'dashed' },
          { label: 'Last year', tone: 'quiet', mark: 'dotted' },
          { label: 'Range', tone: 'ours', mark: 'band' },
          { label: 'Range of another', tone: 'ink', mark: 'dashed-band' },
          { label: 'Models', tone: 'agent', mark: 'bar' },
          { label: 'Not final yet', tone: 'agent', mark: 'open-bar' },
          { label: 'Good', tone: 'fair', mark: 'dot' },
          { label: 'Held', tone: 'watch', mark: 'ring' },
          { label: 'Refused', tone: 'foul', mark: 'diamond' },
          { label: 'Stopped itself', tone: 'ours', mark: 'square' },
        ]}
      />
    ),
  },
  {
    id: 'survey-mark',
    title: 'The source and the date under a number',
    node: (
      <View style={{ gap: 8 }}>
        <SurveyMark {...search} />
        <SurveyMark
          from={[{ source: 'Analytics', date: 'to 11 Jan' }, { source: 'Our own records' }]}
          note="counts, not rates"
          opens="Open where these numbers come from"
          onPress={() => undefined}
        />
      </View>
    ),
  },
  {
    id: 'gap',
    title: 'A number that is not there',
    node: (
      <View style={{ gap: 8 }}>
        <Gap
          says="Not connected"
          why="Analytics is not connected."
          close={{ label: 'Connect it', href: '/connections' }}
        />
        <Gap says="Not in yet" why="Google reports two days late." />
      </View>
    ),
  },
  { id: 'graticule', title: 'The graticule under the top bar', node: <Graticule /> },
  {
    id: 'contours',
    title: 'Contours behind a head',
    node: (
      <Contours style={{ padding: 32 }}>
        <Text size="heading" face="title">
          MrFix
        </Text>
      </Contours>
    ),
  },
];
