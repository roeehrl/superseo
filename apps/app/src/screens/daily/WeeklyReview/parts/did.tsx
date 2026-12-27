/** 2. What the week brought: counts with their source and date, never a rate from one week. */
import { gapWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { MissingNumber, SourceMark } from '@superseo/screens/records';
import { Card, Col, Kpis, Link, SectionHead, Stack, Table, Text, useTheme } from '@superseo/ui';
import { Chart, type Series } from '@superseo/ui/charts';
import { noon, useProductOf, useStandingName, type Week } from './week.tsx';

const { useRead, useGo } = screenHooks('WeeklyReview');

type Value = DataOf<'main', 'metric.query'>['items'][number];
const cents = 10_000;

function Figures({ week }: { week: Week }) {
  const { t, format } = useWords();
  const { how_it_did: did, ends_on } = week;
  const from = (source: string) => <SourceMark from={[{ source, through: noon(ends_on) }]} />;
  const number = (value: number) => format.number(value);
  const under = (says: string, source: string) => (
    <Col gap={4}>
      <Text size="small" tone="dim">
        {says}
      </Text>
      {from(source)}
    </Col>
  );
  return (
    <Kpis
      items={[
        {
          key: 'went_out',
          label: t('weeklyReview.did.went_out'),
          value: number(did.went_out),
          source: under(
            t('weeklyReview.did.still_up', { count: did.still_up }),
            t('weeklyReview.did.source.release'),
          ),
        },
        {
          key: 'held',
          label: t('weeklyReview.did.held'),
          value: number(did.held),
          source: under(
            t('weeklyReview.did.held_by', {
              check: number(did.held_by_a_check),
              reader: number(did.held_by_the_second_reader),
            }),
            t('weeklyReview.did.source.release'),
          ),
        },
        {
          key: 'answered',
          label: t('weeklyReview.did.answered'),
          value: number(did.answered),
          source: from(t('weeklyReview.did.source.replies')),
        },
        {
          key: 'removed',
          label: t('weeklyReview.did.removed'),
          value: number(did.removed),
          source: from(t('weeklyReview.did.source.live')),
        },
        {
          key: 'complaints',
          label: t('weeklyReview.did.complaints'),
          value: number(did.complaints),
          source: under(
            t('weeklyReview.did.warnings', { count: did.account_warnings }),
            t('weeklyReview.did.source.replies'),
          ),
        },
        {
          key: 'spent',
          label: t('weeklyReview.did.spent'),
          value: format.money(did.spent_micros),
          source: under(
            t('weeklyReview.did.of_budget', { budget: format.money(did.budget_cents * cents) }),
            t('weeklyReview.did.source.models'),
          ),
        },
      ]}
    />
  );
}

function Brought({ week }: { week: Week }) {
  const { t, format, locale } = useWords();
  const productOf = useProductOf();
  const read = useRead(
    'metric.query',
    {
      metrics: ['placement.visits', 'conversations.started'],
      window: `${week.week}_${week.ends_on}`,
      limit: 200,
    },
    { events: ['placement.*'] },
  );
  const says = (value: number | null) =>
    value === null ? gapWord(locale, 'not_in_yet') : format.number(value);
  const shown = (one: Value) => {
    if (one.value !== null) return says(one.value);
    const gap = one.state === 'not_connected' ? 'not_connected' : 'not_in_yet';
    return (
      <MissingNumber
        gone={{
          gap,
          ...(one.state_text === null ? {} : { why: one.state_text }),
          connection: one.state === 'not_connected',
        }}
      />
    );
  };
  return (
    <Card title={t('weeklyReview.did.brought')} body="flush">
      <Reading read={read}>
        {({ items }) => (
          <Table
            label={t('weeklyReview.did.brought')}
            rows={items}
            keyOf={(one) => `${one.metric} ${one.product_id} ${JSON.stringify(one.dimensions)}`}
            minWidth={560}
            empty={gapWord(locale, 'not_in_yet')}
            columns={[
              { key: 'metric', head: t('weeklyReview.did.metric'), share: 2, cell: (one) => one.name },
              {
                key: 'product',
                head: t('weeklyReview.did.product'),
                cell: (one) => productOf(one.product_id)?.name ?? '',
              },
              {
                key: 'value',
                head: t('weeklyReview.did.value'),
                numeric: true,
                cell: shown,
                text: (one) => says(one.value),
              },
              {
                key: 'previous',
                head: t('weeklyReview.did.previous'),
                numeric: true,
                cell: (one) => says(one.previous),
              },
              {
                key: 'source',
                head: t('weeklyReview.did.from'),
                share: 2,
                cell: (one) => (
                  <SourceMark
                    from={[
                      { source: one.source, through: one.last_day === null ? null : noon(one.last_day) },
                    ]}
                  />
                ),
                text: (one) => one.source,
              },
            ]}
          />
        )}
      </Reading>
    </Card>
  );
}

function Placed({ week }: { week: Week }) {
  const { t, format } = useWords();
  const read = useRead(
    'placement.list',
    { released: 'standing', posted_from: week.week, posted_to: week.ends_on, limit: 1 },
    { events: ['placement.*'] },
  );
  return (
    <Card title={t('weeklyReview.did.placed')}>
      <Reading read={read}>
        {({ summary }) =>
          summary === null ? null : (
            <Stack gap={8}>
              <Text>
                {t('weeklyReview.did.placed_says', {
                  count: summary.total,
                  live: format.number(summary.live),
                  not_found: format.number(summary.not_found),
                  removed: format.number(summary.removed),
                })}
              </Text>
              <Text>
                {summary.clicks === null
                  ? t('weeklyReview.did.no_clicks')
                  : t('weeklyReview.did.clicks', { count: summary.clicks })}
              </Text>
              <SourceMark
                from={[{ source: t('weeklyReview.did.source.live'), through: noon(week.ends_on) }]}
              />
            </Stack>
          )
        }
      </Reading>
    </Card>
  );
}

function Days({ week }: { week: Week }) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const { days } = week.how_it_did;
  const isEmpty = days.every(
    (day) => day.went_out + day.held + day.removed + day.stopped + day.decided_without === 0,
  );
  const line = (
    id: 'went_out' | 'held' | 'removed' | 'stopped' | 'decided_without',
    label: string,
    tone: Series['tone'],
  ): Series => ({
    id,
    label,
    kind: 'bar',
    tone,
    values: days.map((day) => ({ x: new Date(noon(day.date)).getTime(), y: isEmpty ? null : day[id] })),
  });
  return (
    <Card title={t('weeklyReview.did.days')}>
      <Chart
        label={t('weeklyReview.did.days')}
        form={width === 'phone' ? 'table' : 'drawing'}
        height={200}
        series={[
          line('went_out', t('weeklyReview.did.went_out'), 'agent'),
          line('held', t('weeklyReview.did.held'), 'ours'),
          line('removed', t('weeklyReview.did.removed'), 'foul'),
          line('stopped', t('weeklyReview.did.stopped'), 'watch'),
          line('decided_without', t('weeklyReview.did.decided'), 'quiet'),
        ]}
        x={{ format: (at) => format.day(new Date(at).toISOString()) }}
        y={{ format: (value) => format.number(value), whole: true }}
        words={{ at: t('weeklyReview.did.day'), gap: t('weeklyReview.did.gap') }}
        none={{ says: t('weeklyReview.did.nothing'), why: t('weeklyReview.did.nothing_why') }}
        survey={{
          from: [{ source: t('weeklyReview.did.source.release'), date: format.day(noon(week.ends_on)) }],
        }}
      />
    </Card>
  );
}

function ByStanding({ week }: { week: Week }) {
  const { t, format } = useWords();
  const go = useGo();
  const nameOf = useStandingName();
  const { standing } = week;
  const known = [...standing.working, ...standing.paused];
  const rows = week.how_it_did.by_standing;
  if (rows.length === 0) return null;
  const nameOfRow = ({ standing_approval: ref }: (typeof rows)[number]) => {
    const one = known.find(({ id }) => id === ref.id);
    return one === undefined ? ref.sentence : nameOf(one);
  };
  const figure = (key: 'went_out' | 'still_up' | 'removed' | 'answered' | 'held', head: string) => ({
    key,
    head,
    numeric: true,
    cell: (row: (typeof rows)[number]) => format.number(row[key]),
  });
  return (
    <Card title={t('weeklyReview.did.by_standing')} body="flush">
      <Table
        label={t('weeklyReview.did.by_standing')}
        rows={rows}
        keyOf={(row) => row.standing_approval.id}
        minWidth={640}
        empty={t('weeklyReview.did.nothing')}
        columns={[
          {
            key: 'scope',
            head: t('weeklyReview.did.scope'),
            share: 3,
            cell: (row) => (
              <Link href={go.to('StandingApprovalDetail', { standing: row.standing_approval.id })}>
                {nameOfRow(row)}
              </Link>
            ),
            text: nameOfRow,
          },
          figure('went_out', t('weeklyReview.did.went_out')),
          figure('still_up', t('weeklyReview.out.still_up')),
          figure('removed', t('weeklyReview.did.removed')),
          figure('answered', t('weeklyReview.did.answered')),
          figure('held', t('weeklyReview.did.held')),
        ]}
      />
    </Card>
  );
}

export function HowItDid({ week }: { week: Week }) {
  const { t, format } = useWords();
  return (
    <Stack gap={12} anchor="how-it-did" label={t('weeklyReview.did.title')}>
      <SectionHead title={t('weeklyReview.did.title')} index="02" />
      <Text tone="dim">
        {t('weeklyReview.did.about', {
          from: format.day(noon(week.week)),
          to: format.day(noon(week.ends_on)),
        })}
      </Text>
      <Figures week={week} />
      <Brought week={week} />
      <Placed week={week} />
      <ByStanding week={week} />
      <Days week={week} />
    </Stack>
  );
}
