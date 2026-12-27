/** Day-by-day search report chart and dated marks. Chapter 18a section 10.1. */
import { Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { MissingNumber, SourceMark } from '@superseo/screens/records';
import { Card, Chip, Facts, Note, Row, Stack, Text } from '@superseo/ui';
import { Chart, type Mark, type Series } from '@superseo/ui/charts';
import { toMillis } from './shared.tsx';

const { useRead, useGo } = screenHooks('ProductSearch');

type Report = DataOf<'main', 'metric.search_report'>;

const markKindWords = {
  launch: 'productSearch.chart.mark_launch',
  press: 'productSearch.chart.mark_press',
  source_break: 'productSearch.chart.mark_source_break',
  engine_release: 'productSearch.chart.mark_engine_release',
  change: 'productSearch.chart.mark_change',
  outage: 'productSearch.chart.mark_outage',
  core_update: 'productSearch.chart.mark_core_update',
} as const;

export interface DayByDayProps {
  productId: string;
  productKey: string;
  // Matches `useParams` generated window union for ProductSearch (and `NumberLineage`).
  window: '28d' | 'prev' | '6w' | '3m' | '16m' | `${string}..${string}` | `${string}_${string}`;
  report: ReturnType<typeof useRead<'metric.search_report'>>;
}

export function DayByDay({ productId, productKey, window, report }: DayByDayProps) {
  const { t, format } = useWords();
  const go = useGo();
  const data: Report | null = report.state === 'ready' ? report.data : null;
  const from = data?.window?.from;
  const to = data?.window?.to;

  const annotations = useRead(
    'metric.annotation_list',
    from !== undefined && to !== undefined ? { product_id: productId, from, to, limit: 50 } : null,
    { events: ['product.*', 'placement.*'] },
  );

  return (
    <Card level={2} title={t('productSearch.chart.title')} anchor="chart">
      <Reading read={report}>
        {(rep) => {
          if (rep.state === 'not_connected') {
            return (
              <MissingNumber
                gone={{
                  gap: 'not_connected',
                  why: t('productSearch.chart.not_connected_why'),
                  connection: true,
                }}
              />
            );
          }
          if (rep.state === 'turned_off') {
            return <MissingNumber gone={{ gap: 'not_reported', why: t('productSearch.chart.turned_off') }} />;
          }
          const rows = rep.items.filter((row) => row.key !== null);
          const clicksValues = rows.map((row) => ({
            x: toMillis(row.key ?? ''),
            y: row.numbers.clicks,
            hollow: row.is_provisional,
          }));
          const impressionsValues = rows.map((row) => ({
            x: toMillis(row.key ?? ''),
            y: row.numbers.impressions,
            hollow: row.is_provisional,
          }));
          const series: Series[] = [
            {
              id: 'clicks',
              label: t('productSearch.chart.clicks'),
              kind: 'line',
              tone: 'ours',
              values: clicksValues,
            },
            {
              id: 'impressions',
              label: t('productSearch.chart.impressions'),
              kind: 'area',
              tone: 'quiet',
              values: impressionsValues,
            },
          ];

          const allMarks = [
            ...rep.marks,
            ...(annotations.state === 'ready'
              ? annotations.data.items.filter((item) => !rep.marks.some((m) => m.id === item.id))
              : []),
          ];
          const markText = (mark: { kind: string; note: string }) => {
            if (mark.note !== '') return mark.note;
            return mark.kind in markKindWords
              ? t(markKindWords[mark.kind as keyof typeof markKindWords])
              : mark.kind.replaceAll('_', ' ');
          };
          const marks: Mark[] = allMarks.map((mark) => ({
            id: mark.id,
            at: toMillis(mark.starts_on),
            label: markText(mark),
          }));

          const totals = rep.totals;
          const underFloor = totals !== null && totals.clicks < 30;
          const winFrom = rep.window?.from ?? '';
          const winTo = rep.window?.to ?? '';
          const summaryLabel =
            totals !== null
              ? t('productSearch.chart.label', {
                  clicks: format.number(totals.clicks),
                  impressions: format.number(totals.impressions),
                  from: format.day(winFrom),
                  to: format.day(winTo),
                })
              : t('productSearch.chart.none_says');

          return (
            <Stack gap={16}>
              {rep.state === 'late' && rep.window !== null ? (
                <Note
                  state="watch"
                  title={t('productSearch.chart.late', { day: format.day(rep.window.to) })}
                />
              ) : null}
              {rep.not_final !== null ? (
                <Note
                  state="plain"
                  title={t('productSearch.chart.not_final', { day: format.day(rep.not_final.from) })}
                />
              ) : null}
              {underFloor ? <Note state="plain" title={t('productSearch.chart.under_floor')} /> : null}
              {totals !== null ? (
                <Facts
                  items={[
                    {
                      key: 'clicks',
                      term: t('productSearch.chart.clicks'),
                      value: format.number(totals.clicks),
                    },
                    {
                      key: 'impressions',
                      term: t('productSearch.chart.impressions'),
                      value: format.number(totals.impressions),
                    },
                    {
                      key: 'ctr',
                      term: t('productSearch.chart.ctr'),
                      value:
                        !underFloor && totals.click_rate !== null
                          ? format.percent(totals.click_rate, 1)
                          : '—',
                    },
                    {
                      key: 'position',
                      term: t('productSearch.chart.position'),
                      value:
                        !underFloor && totals.position !== null
                          ? format.number(totals.position, { maximumFractionDigits: 1 })
                          : '—',
                    },
                    ...(rep.queries === null
                      ? []
                      : [
                          {
                            key: 'shown',
                            term: t('productSearch.chart.queries_shown'),
                            value: format.number(rep.queries.shown),
                          },
                          ...(rep.queries.in_top20 === null
                            ? []
                            : [
                                {
                                  key: 'top20',
                                  term: t('productSearch.chart.in_top20'),
                                  value: format.number(rep.queries.in_top20),
                                },
                              ]),
                        ]),
                  ]}
                />
              ) : null}
              <Chart
                label={summaryLabel}
                series={series}
                x={{ format: (ms) => format.day(new Date(ms)) }}
                y={{ format: (v) => format.number(v), whole: true }}
                marks={marks}
                words={{
                  at: t('productSearch.chart.day'),
                  gap: t('productSearch.chart.gap'),
                  hollow: t('productSearch.chart.hollow'),
                  noted: t('productSearch.chart.noted'),
                }}
                none={{
                  says: t('productSearch.chart.none_says'),
                  why:
                    rep.state === 'no_data'
                      ? t('productSearch.chart.no_data')
                      : t('productSearch.chart.none_why'),
                }}
                survey={{
                  from: [
                    {
                      source: rep.source,
                      ...(rep.window === null ? {} : { date: format.day(rep.window.to) }),
                    },
                  ],
                  href: go.to('NumberLineage', {
                    product: productKey,
                    window: (window === '3m' || window === '16m' ? '28d' : window) as '28d',
                  }),
                }}
              />
              {rep.not_reported !== null ? (
                <Text size="small" tone="dim">
                  {rep.not_reported.share_of_clicks !== null
                    ? t('productSearch.chart.not_reported', {
                        clicks: format.number(rep.not_reported.clicks),
                        share: format.percent(rep.not_reported.share_of_clicks),
                      })
                    : t('productSearch.chart.not_reported_no_share', {
                        clicks: format.number(rep.not_reported.clicks),
                      })}
                </Text>
              ) : null}
              {allMarks.length > 0 ? (
                <Stack gap={6}>
                  <Text size="small" tone="dim">
                    {t('productSearch.chart.marks_title')}
                  </Text>
                  <Row wrap gap={8}>
                    {allMarks.map((mark) => (
                      <Chip key={mark.id} state="plain">
                        {`${format.day(mark.starts_on)} · ${markText(mark)}`}
                      </Chip>
                    ))}
                  </Row>
                </Stack>
              ) : null}
              <SourceMark
                from={[{ source: rep.source, through: rep.window?.to ?? null }]}
                lineage={{
                  product: productKey,
                  window: (window === '3m' || window === '16m' ? '28d' : window) as '28d',
                }}
              />
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
