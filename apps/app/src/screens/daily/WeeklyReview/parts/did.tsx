/** 2. What the week brought: counts with their source and date, never a rate from one week. */
import { gapWord, type NumberGap } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { MissingNumber, SourceMark } from '@superseo/screens/records';
import { Card, Col, Kpis, Link, List, ListRow, SectionHead, Stack, Table, Text } from '@superseo/ui';
import { useProductOf, useStandingName, type Week } from './week.tsx';

const { useRead, useGo } = screenHooks('WeeklyReview');

type Value = DataOf<'main', 'metric.query'>['items'][number];
const cents = 10_000;

function Figures({ week }: { week: Week }) {
  const { t, format } = useWords();
  const { how_it_did: did, ends_on } = week;
  const from = (source: string) => <SourceMark from={[{ source, through: ends_on }]} />;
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
            t('weeklyReview.did.held_by_all', {
              check: number(did.held_by_a_check),
              reader: number(did.held_by_the_second_reader),
              writer: number(did.held_by_writer),
            }),
            t('weeklyReview.did.source.release'),
          ),
        },
        {
          key: 'wait_hours',
          label: t('weeklyReview.did.wait_hours'),
          value: (() => {
            const waitExtra = did as typeof did & {
              readonly request_wait_count?: number;
              readonly request_wait_expired_count?: number;
              readonly request_wait_withdrawn_count?: number;
            };
            if (did.request_wait_hours === null) return t('weeklyReview.did.wait_hours_none');
            const hours = format.number(did.request_wait_hours, { maximumFractionDigits: 1 });
            return waitExtra.request_wait_count !== undefined
              ? t('weeklyReview.did.wait_hours_with_count', {
                  hours,
                  count: waitExtra.request_wait_count,
                })
              : t('weeklyReview.did.wait_hours_value', { hours });
          })(),
          source: (() => {
            const waitExtra = did as typeof did & {
              readonly request_wait_expired_count?: number;
              readonly request_wait_withdrawn_count?: number;
            };
            if (
              waitExtra.request_wait_expired_count !== undefined ||
              waitExtra.request_wait_withdrawn_count !== undefined
            ) {
              return under(
                t('weeklyReview.did.wait_hours_outcomes', {
                  expired: number(waitExtra.request_wait_expired_count ?? 0),
                  withdrawn: number(waitExtra.request_wait_withdrawn_count ?? 0),
                }),
                t('weeklyReview.did.source.release'),
              );
            }
            return from(t('weeklyReview.did.source.release'));
          })(),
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
  const gapOf = (state: Value['state']): NumberGap =>
    state === 'not_connected' || state === 'turned_off' ? 'not_connected' : 'not_in_yet';
  const says = (value: number | null, state: Value['state']) =>
    value === null ? gapWord(locale, gapOf(state)) : format.number(value);
  const shown = (one: Value) => {
    if (one.value !== null) return says(one.value, one.state);
    if (one.state === 'withheld') return <MissingNumber gone={{ under: 5 }} />;
    const gap = gapOf(one.state);
    return (
      <MissingNumber
        gone={{
          gap,
          // The state may be told in the word of the gap itself, which stands there already.
          ...(one.state_text === null || one.state_text === gapWord(locale, gap)
            ? {}
            : { why: one.state_text }),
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
                text: (one) => says(one.value, one.state),
              },
              {
                key: 'previous',
                head: t('weeklyReview.did.previous'),
                numeric: true,
                cell: (one) => says(one.previous, one.state),
                text: (one) => says(one.previous, one.state),
              },
              {
                key: 'source',
                head: t('weeklyReview.did.from'),
                share: 2,
                cell: (one) => {
                  const key = productOf(one.product_id)?.key;
                  return (
                    <SourceMark
                      from={[{ source: one.source, through: one.last_day }]}
                      lineage={{
                        metric: one.metric,
                        window: `${week.week}_${week.ends_on}`,
                        ...(key === undefined ? {} : { product: key }),
                      }}
                    />
                  );
                },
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
              <SourceMark from={[{ source: t('weeklyReview.did.source.live'), through: week.ends_on }]} />
            </Stack>
          )
        }
      </Reading>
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
          figure('went_out', t('weeklyReview.did.col.went_out')),
          figure('still_up', t('weeklyReview.did.col.still_up')),
          figure('removed', t('weeklyReview.did.col.removed')),
          figure('answered', t('weeklyReview.did.col.answered')),
          figure('held', t('weeklyReview.did.col.held')),
        ]}
      />
    </Card>
  );
}

function LessonsApplied({ week }: { week: Week }) {
  const { t, format } = useWords();
  const lessons = week.how_it_did.lessons_applied;
  if (lessons.length === 0) return null;
  return (
    <Card title={t('weeklyReview.did.lessons_title')} body="flush" anchor="lessons-applied">
      <List label={t('weeklyReview.did.lessons_title')}>
        {lessons.map((lesson, index) => (
          <ListRow
            key={lesson.id}
            title={lesson.statement}
            last={index === lessons.length - 1}
            lead={
              <Text size="small" tone="dim">
                {format.day(lesson.applied_at)}
              </Text>
            }
          >
            <Stack gap={2}>
              {lesson.evidence === null ? null : (
                <Text size="small" tone="dim">
                  {t('weeklyReview.did.lessons_evidence', { text: lesson.evidence })}
                </Text>
              )}
              {lesson.instruction_item === null ? null : (
                <Text size="small" tone="dim">
                  {t('weeklyReview.did.lessons_changed', { item: lesson.instruction_item })}
                </Text>
              )}
              {lesson.prediction_check === null ? null : (
                <Text size="small" tone="dim">
                  {t('weeklyReview.did.lessons_prediction', { text: lesson.prediction_check })}
                </Text>
              )}
            </Stack>
          </ListRow>
        ))}
      </List>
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
          from: format.day(week.week),
          to: format.day(week.ends_on),
        })}
      </Text>
      <Figures week={week} />
      <Brought week={week} />
      <ByStanding week={week} />
      <Placed week={week} />
      <LessonsApplied week={week} />
    </Stack>
  );
}
