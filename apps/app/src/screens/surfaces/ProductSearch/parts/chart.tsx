/** Day-by-day search report chart (dual axis for clicks and impressions) and dated marks. 18a §10.1. */
import { Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { MissingNumber, SourceMark } from '@superseo/screens/records';
import { Card, Chip, type Kpi, Kpis, Note, Row, Stack, Text, useTheme, Way } from '@superseo/ui';
import {
  DataTable,
  Drawing,
  label as drawLabel,
  Legend,
  labelWidth,
  line,
  linearScale,
  niceTicks,
  type Point,
  type Shape,
  type Step,
  SurveyMark,
  spacedOut,
  strokes,
  tones,
  useWidth,
} from '@superseo/ui/charts';
import { useMemo } from 'react';
import { View } from 'react-native';
import { toMillis, toScreenWindow } from './shared.tsx';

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

interface DualRow {
  readonly x: number;
  readonly clicks: number | null;
  readonly impressions: number | null;
  readonly hollow: boolean;
}

interface BandMark {
  readonly id: string;
  readonly at: number;
  readonly indexLabel: string;
  readonly fullLabel: string;
}

function DualAxisChart({
  label,
  rows,
  marks,
  formatDay,
  formatNum,
  words,
  none,
  surveyHref,
  source,
  lastDay,
}: {
  label: string;
  rows: readonly DualRow[];
  marks: readonly BandMark[];
  formatDay: (ms: number) => string;
  formatNum: (value: number) => string;
  words: {
    clicks: string;
    impressions: string;
    day: string;
    gap: string;
    noted: string;
  };
  none: { says: string; why: string };
  surveyHref: string;
  source: string;
  lastDay: string | null;
}) {
  const { width: screenWidth } = useTheme();
  const [width, onLayout] = useWidth(920);
  const hasAny = rows.some((row) => row.clicks !== null || row.impressions !== null);

  const drawn = useMemo(() => {
    const height = 264;
    const clicksMax = Math.max(1, ...rows.map((r) => r.clicks ?? 0));
    const impressionsMax = Math.max(1, ...rows.map((r) => r.impressions ?? 0));
    const leftTicks = niceTicks(clicksMax, 4, { whole: true });
    const rightTicks = niceTicks(impressionsMax, 4, { whole: true });
    const leftTop = leftTicks.at(-1) ?? clicksMax;
    const rightTop = rightTicks.at(-1) ?? impressionsMax;

    const leftPad = Math.max(40, ...leftTicks.map((t) => labelWidth(formatNum(t)) + 12));
    const rightPad = Math.max(44, ...rightTicks.map((t) => labelWidth(formatNum(t)) + 12));
    const topPad = marks.length > 0 ? 34 : 14;
    const bottomPad = 28;
    const plotLeft = leftPad;
    const plotRight = Math.max(plotLeft + 40, width - rightPad);
    const plotBottom = height - bottomPad;

    const xs = rows.map((r) => r.x);
    const minX = xs[0] ?? 0;
    const maxX = xs.at(-1) ?? minX + 1;
    const x = linearScale([minX, maxX], [plotLeft, plotRight]);
    const yClicks = linearScale([0, leftTop], [plotBottom, topPad]);
    const yImpressions = linearScale([0, rightTop], [plotBottom, topPad]);

    const areaSteps = (() => {
      const valid = rows.filter((r): r is DualRow & { impressions: number } => r.impressions !== null);
      if (valid.length === 0) return null;
      const first = valid[0];
      const last = valid.at(-1);
      if (first === undefined || last === undefined) return null;
      const steps: Step[] = [
        ['M', x.at(first.x), plotBottom],
        ...valid.map((r): Step => ['L', x.at(r.x), yImpressions.at(r.impressions)]),
        ['L', x.at(last.x), plotBottom],
        ['Z'],
      ];
      return steps;
    })();

    const impressionPts: (Point | null)[] = rows.map((r) =>
      r.impressions === null ? null : [x.at(r.x), yImpressions.at(r.impressions)],
    );
    const clickPts: (Point | null)[] = rows.map((r) =>
      r.clicks === null ? null : [x.at(r.x), yClicks.at(r.clicks)],
    );

    const buildLineSteps = (pts: readonly (Point | null)[]): Step[] => {
      const steps: Step[] = [];
      let open = false;
      for (const pt of pts) {
        if (pt === null) {
          open = false;
          continue;
        }
        steps.push([open ? 'L' : 'M', pt[0], pt[1]]);
        open = true;
      }
      return steps;
    };

    const chosenX = spacedOut(
      rows.map((r) => x.at(r.x)),
      rows.map((r) => labelWidth(formatDay(r.x))),
      16,
      [plotLeft, plotRight],
    );

    const placedMarks = marks.map((mark, index) => {
      const mx = x.at(mark.at);
      const lane = index % 2;
      const badgeY = lane === 0 ? 11 : 24;
      return { ...mark, mx, badgeY };
    });

    const shapes: Shape[] = [
      ...placedMarks.flatMap((mark): Shape[] => [
        {
          kind: 'rect',
          x: Math.max(plotLeft, mark.mx - 10),
          y: topPad,
          w: Math.min(20, plotRight - Math.max(plotLeft, mark.mx - 10)),
          h: plotBottom - topPad,
          fill: 'wash',
        },
        line(
          [
            [mark.mx, mark.badgeY + 7],
            [mark.mx, plotBottom],
          ],
          { stroke: 'line2', width: 1, dash: [3, 3] },
        ),
      ]),
      strokes(
        leftTicks.map((tick) => [
          [plotLeft, yClicks.at(tick)],
          [plotRight, yClicks.at(tick)],
        ]),
        { stroke: 'line', width: 1 },
      ),
      ...leftTicks.map((tick) =>
        drawLabel(formatNum(tick), plotLeft - 8, yClicks.at(tick) + 3, {
          anchor: 'end',
          fill: tones.ours.text,
        }),
      ),
      ...rightTicks.map((tick) =>
        drawLabel(formatNum(tick), plotRight + 8, yImpressions.at(tick) + 3, {
          anchor: 'start',
          fill: 'ink3',
        }),
      ),
      ...(areaSteps === null ? [] : [{ kind: 'path', steps: areaSteps, fill: tones.quiet.wash } as const]),
      {
        kind: 'path',
        steps: buildLineSteps(impressionPts),
        stroke: tones.quiet.mark,
        width: 1.5,
      },
      {
        kind: 'path',
        steps: buildLineSteps(clickPts),
        stroke: tones.ours.mark,
        width: 2,
      },
      ...rows.flatMap((row): Shape[] => {
        if (row.clicks === null) return [];
        const cx = x.at(row.x);
        const cy = yClicks.at(row.clicks);
        return [
          {
            kind: 'circle',
            x: cx,
            y: cy,
            r: row.hollow ? 3 : 2.5,
            fill: row.hollow ? 'card' : tones.ours.mark,
            stroke: tones.ours.mark,
            width: 1.5,
          },
        ];
      }),
      ...placedMarks.flatMap((mark): Shape[] => [
        {
          kind: 'rect',
          x: mark.mx - 9,
          y: mark.badgeY - 8,
          w: 18,
          h: 15,
          r: 4,
          fill: 'card',
          stroke: 'ink3',
          width: 1,
        },
        drawLabel(mark.indexLabel, mark.mx, mark.badgeY + 3, {
          anchor: 'middle',
          fill: 'ink',
        }),
      ]),
      line(
        [
          [plotLeft, plotBottom],
          [plotRight, plotBottom],
        ],
        { stroke: 'line2', width: 1 },
      ),
      ...chosenX.flatMap((idx) => {
        const row = rows[idx];
        if (row === undefined) return [];
        return [drawLabel(formatDay(row.x), x.at(row.x), plotBottom + 16, { anchor: 'middle' })];
      }),
    ];

    return { height, shapes };
  }, [rows, marks, width, formatDay, formatNum]);

  if (!hasAny) {
    return (
      <Stack gap={6} anchor="chart" label={label}>
        <Text weight={600}>{none.says}</Text>
        <Text size="small" tone="dim">
          {none.why}
        </Text>
        <SurveyMark from={[{ source, ...(lastDay === null ? {} : { date: lastDay }) }]} href={surveyHref} />
      </Stack>
    );
  }

  return (
    <Stack gap={8} anchor="chart" label={label}>
      {screenWidth === 'phone' ? (
        <Text tone="dim">{label}</Text>
      ) : (
        <>
          <Legend
            entries={[
              { label: words.clicks, tone: 'ours', mark: 'line' },
              { label: words.impressions, tone: 'quiet', mark: 'band' },
            ]}
          />
          <View onLayout={onLayout} style={{ minHeight: drawn.height, overflow: 'hidden' }}>
            <Drawing shapes={drawn.shapes} width={width} height={drawn.height} label={label} />
          </View>
        </>
      )}
      <DataTable
        caption={label}
        shown={false}
        columns={[
          { head: words.day },
          { head: words.clicks, numeric: true },
          { head: words.impressions, numeric: true },
          ...(marks.length > 0 ? [{ head: words.noted }] : []),
        ]}
        rows={rows.map((row) => ({
          id: String(row.x),
          cells: [
            formatDay(row.x),
            row.clicks === null ? words.gap : formatNum(row.clicks),
            row.impressions === null ? words.gap : formatNum(row.impressions),
            ...(marks.length > 0
              ? [
                  marks
                    .filter((m) => m.at === row.x)
                    .map((m) => m.fullLabel)
                    .join('. '),
                ]
              : []),
          ],
        }))}
      />
      <SurveyMark from={[{ source, ...(lastDay === null ? {} : { date: lastDay }) }]} href={surveyHref} />
    </Stack>
  );
}

export function DayByDay({ productId, productKey, window, report }: DayByDayProps) {
  const { t, format } = useWords();
  const { clock } = useEngine();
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
          const dualRows: DualRow[] = rows.map((row) => ({
            x: toMillis(row.key ?? ''),
            clicks: row.numbers.clicks,
            impressions: row.numbers.impressions,
            hollow: row.is_provisional,
          }));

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
          const marks: BandMark[] = allMarks.map((mark, index) => ({
            id: mark.id,
            at: toMillis(mark.starts_on),
            indexLabel: format.number(index + 1),
            fullLabel: markText(mark),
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

          const kpis: Kpi[] =
            totals === null
              ? []
              : [
                  {
                    key: 'impressions',
                    label: t('productSearch.chart.impressions'),
                    value: format.number(totals.impressions),
                    source: t('productSearch.chart.kpi_impressions_note'),
                  },
                  {
                    key: 'clicks',
                    label: t('productSearch.chart.clicks'),
                    value: format.number(totals.clicks),
                    source: t('productSearch.chart.kpi_clicks_note'),
                  },
                  {
                    key: 'ctr',
                    label: t('productSearch.chart.ctr'),
                    value:
                      !underFloor && totals.click_rate !== null ? format.percent(totals.click_rate, 1) : '—',
                    source: underFloor
                      ? t('productSearch.chart.under_floor')
                      : t('productSearch.chart.kpi_ctr_note'),
                  },
                  {
                    key: 'position',
                    label: t('productSearch.chart.position'),
                    value:
                      totals.position !== null
                        ? format.number(totals.position, { maximumFractionDigits: 1 })
                        : '—',
                    source: t('productSearch.chart.kpi_position_note'),
                  },
                  {
                    key: 'queries',
                    label:
                      rep.queries?.in_top20 != null
                        ? t('productSearch.chart.in_top20')
                        : t('productSearch.chart.queries_shown'),
                    value:
                      rep.queries?.in_top20 != null
                        ? format.number(rep.queries.in_top20)
                        : rep.queries !== null
                          ? format.number(rep.queries.shown)
                          : '—',
                    source: t('productSearch.chart.kpi_queries_note'),
                  },
                ];

          const funnelLabel = t('productSearch.chart.funnel_step');
          const lineageWindow = toScreenWindow(window, rep.window, clock.now().getTime());
          const surveyHref = go.to('NumberLineage', {
            product: productKey,
            window: lineageWindow,
          });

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
              {kpis.length > 0 ? (
                <Stack gap={12}>
                  <Kpis items={kpis} />
                  {totals !== null ? (
                    <Way
                      label={t('productSearch.chart.funnel_title')}
                      words={{ done: funnelLabel, now: funnelLabel, ahead: funnelLabel, failed: funnelLabel }}
                      steps={[
                        {
                          key: 'impressions',
                          label: format.number(totals.impressions),
                          note: t('productSearch.chart.impressions'),
                          state: 'done',
                        },
                        {
                          key: 'clicks',
                          label: format.number(totals.clicks),
                          note: t('productSearch.chart.clicks'),
                          state: 'now',
                        },
                        {
                          key: 'ctr',
                          label:
                            !underFloor && totals.click_rate !== null
                              ? format.percent(totals.click_rate, 1)
                              : '—',
                          note: t('productSearch.chart.ctr'),
                          state: 'done',
                        },
                        ...(rep.queries === null
                          ? []
                          : [
                              {
                                key: 'queries',
                                label: format.number(rep.queries.in_top20 ?? rep.queries.shown),
                                note:
                                  rep.queries.in_top20 !== null
                                    ? t('productSearch.chart.in_top20')
                                    : t('productSearch.chart.queries_shown'),
                                state: 'ahead' as const,
                              },
                            ]),
                      ]}
                    />
                  ) : null}
                </Stack>
              ) : null}
              <DualAxisChart
                label={summaryLabel}
                rows={dualRows}
                marks={marks}
                formatDay={(ms) => format.day(new Date(ms))}
                formatNum={(v) => format.number(v)}
                words={{
                  clicks: t('productSearch.chart.clicks'),
                  impressions: t('productSearch.chart.impressions'),
                  day: t('productSearch.chart.day'),
                  gap: t('productSearch.chart.gap'),
                  noted: t('productSearch.chart.noted'),
                }}
                none={{
                  says: t('productSearch.chart.none_says'),
                  why:
                    rep.state === 'no_data'
                      ? t('productSearch.chart.no_data')
                      : t('productSearch.chart.none_why'),
                }}
                surveyHref={surveyHref}
                source={rep.source}
                lastDay={rep.window === null ? null : format.day(rep.window.to)}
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
                    {allMarks.map((mark, index) => (
                      <Chip key={mark.id} state="plain">
                        {`${format.number(index + 1)} · ${format.day(mark.starts_on)} · ${markText(mark)}`}
                      </Chip>
                    ))}
                  </Row>
                </Stack>
              ) : null}
              <SourceMark
                from={[{ source: rep.source, through: rep.window?.to ?? null }]}
                lineage={{
                  product: productKey,
                  window: lineageWindow,
                }}
              />
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
