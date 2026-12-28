/** The next eight weeks: when each gate opens, what an item waits for, and how long the world then takes. */
import { useEngine, useWords } from '@superseo/screens/define';
import { dayIn, plusDays } from '@superseo/screens/records';
import { Card, Stack, Text, useTheme } from '@superseo/ui';
import {
  clamp,
  DataTable,
  Drawing,
  dayMs,
  diamond,
  fitText,
  type Lane,
  Legend,
  label,
  labelWidth,
  line,
  linearScale,
  type Shape,
  SurveyMark,
  spacedOut,
  strokes,
  tones,
  useWidth,
  wrapText,
} from '@superseo/ui/charts';
import { useMemo } from 'react';
import { View } from 'react-native';
import { type Plan, useItemWords } from './plan.ts';

const weeks = 8;
/** A drawing of more is no drawing: the list under it has every item. */
const mostLanes = 12;

const timeOf = (day: string) => Date.parse(`${day}T00:00:00.000Z`);
const order = { proposed: 0, disputed: 1, accepted: 2, running: 3, done: 4, withdrawn: 5 } as const;

/** The Monday of the week that a day is in. */
const mondayOf = (day: string): string => plusDays(day, -((new Date(timeOf(day)).getUTCDay() + 6) % 7));

interface GateRow extends Lane {
  readonly badge?: string;
}

function GatesDrawing({
  says,
  from,
  to,
  ticks,
  lanes,
  todayAt,
  todayLabel,
  legend,
  words,
  survey,
  form,
}: {
  says: string;
  from: number;
  to: number;
  ticks: readonly { at: number; label: string }[];
  lanes: readonly GateRow[];
  todayAt: number;
  todayLabel: string;
  legend: readonly { label: string; tone: 'ours' | 'ink'; mark: 'diamond' | 'bar' | 'open-bar' }[];
  words: { lane: string; what: string };
  survey: { from: readonly { source: string; date?: string }[] };
  form: 'drawing' | 'words';
}) {
  const [width, onLayout] = useWidth(1100);
  const { shapes, height } = useMemo(() => {
    const labelCol = clamp(width * 0.34, 210, 340);
    const rightEdge = width - 16;
    const x = linearScale([from, to], [labelCol, rightEdge]);
    const at = (value: number) => clamp(x.at(value), labelCol, rightEdge);
    const headY = 20;
    const todayBand = 20;
    const top = headY + todayBand;
    const rowHeight = 52;
    const outHeight = top + lanes.length * rowHeight + 8;
    const chosen = spacedOut(
      ticks.map((tick) => x.at(tick.at)),
      ticks.map((tick) => labelWidth(tick.label)),
      12,
      [labelCol, rightEdge],
    );
    const todayX = at(todayAt);
    const todayTextWidth = labelWidth(todayLabel) + 12;
    const todayLeft = clamp(
      todayX - todayTextWidth / 2,
      labelCol,
      Math.max(labelCol, rightEdge - todayTextWidth),
    );

    const outShapes: Shape[] = [
      strokes(
        ticks.map((tick) => [
          [at(tick.at), headY],
          [at(tick.at), outHeight],
        ]),
        { stroke: 'line', width: 1 },
      ),
      ...chosen.flatMap((index) => {
        const tick = ticks[index];
        if (tick === undefined) return [];
        const half = labelWidth(tick.label) / 2;
        return [
          label(tick.label, clamp(x.at(tick.at), labelCol + half, rightEdge - half), 13, {
            anchor: 'middle',
          }),
        ];
      }),
      ...lanes.flatMap((lane, index): Shape[] => {
        const rowTop = top + index * rowHeight;
        const centerY = rowTop + 22;
        const room = labelCol - 18;
        const titleLines = wrapText(lane.name, room, { size: 12, strong: true }, 2);
        const startY = titleLines.length === 1 ? centerY - 2 : rowTop + 15;
        const detailY = startY + titleLines.length * 14;
        const pieces = lane.pieces ?? [];
        const events = lane.events ?? [];
        const noteAnchorX = Math.max(...pieces.map((p) => at(p.to)), ...events.map((e) => at(e.at)), todayX);
        const notePlaceStart = noteAnchorX + 12 < rightEdge - 96;
        return [
          {
            kind: 'group',
            id: `lane-${lane.id}`,
            shapes: [
              ...titleLines.map(
                (text, lineIndex): Shape => ({
                  kind: 'text',
                  x: 0,
                  y: startY + lineIndex * 14,
                  text,
                  size: 12,
                  strong: true,
                  fill: 'ink',
                }),
              ),
              ...(lane.detail === undefined
                ? []
                : [
                    label(
                      fitText(lane.detail, room, { size: 11, face: 'mono' }),
                      0,
                      Math.min(detailY, rowTop + rowHeight - 8),
                      {
                        fill: 'ink3',
                      },
                    ),
                  ]),
              ...pieces.map((piece): Shape => {
                const a = at(piece.from);
                const b = at(piece.to);
                const paint = tones[piece.tone];
                if (piece.kind === 'thin' || piece.kind === 'dashed') {
                  return line(
                    [
                      [a, centerY],
                      [b, centerY],
                    ],
                    { stroke: paint.mark, width: 1.5, ...(piece.kind === 'dashed' ? { dash: [3, 4] } : {}) },
                  );
                }
                return {
                  kind: 'rect',
                  x: a,
                  y: centerY - 6,
                  w: Math.max(b - a, 14),
                  h: 12,
                  r: 3,
                  fill: piece.kind === 'bar' ? paint.mark : paint.wash,
                  ...(piece.kind === 'open' ? { stroke: paint.mark, width: 1.25 } : {}),
                };
              }),
              ...events.map((event): Shape => {
                const ex = at(event.at);
                const paint = tones[event.tone];
                return event.kind === 'diamond'
                  ? diamond(ex, centerY, 7, { fill: paint.mark, stroke: 'card', width: 1.5 })
                  : {
                      kind: 'circle',
                      x: ex,
                      y: centerY,
                      r: 5.5,
                      fill: paint.mark,
                      stroke: 'card',
                      width: 1.5,
                    };
              }),
              ...(lane.badge === undefined
                ? []
                : [
                    label(
                      fitText(
                        lane.badge,
                        notePlaceStart ? rightEdge - noteAnchorX - 14 : noteAnchorX - labelCol - 14,
                        { size: 11, face: 'mono' },
                      ),
                      notePlaceStart
                        ? Math.min(noteAnchorX + 10, rightEdge - 4)
                        : Math.max(noteAnchorX - 10, labelCol + 4),
                      centerY + 4,
                      {
                        anchor: notePlaceStart ? 'start' : 'end',
                        fill: 'ink2',
                        halo: 'card',
                      },
                    ),
                  ]),
            ],
          },
          line(
            [
              [0, rowTop + rowHeight - 0.5],
              [width, rowTop + rowHeight - 0.5],
            ],
            { stroke: 'line', width: 1 },
          ),
        ];
      }),
      line(
        [
          [todayX, headY + 14],
          [todayX, outHeight],
        ],
        { stroke: tones.ours.mark, width: 1.5, dash: [4, 3] },
      ),
      {
        kind: 'rect',
        x: todayLeft,
        y: headY + 2,
        w: todayTextWidth,
        h: 16,
        r: 4,
        fill: tones.ours.wash,
        stroke: tones.ours.mark,
        width: 1,
      },
      label(todayLabel, todayLeft + todayTextWidth / 2, headY + 13, {
        anchor: 'middle',
        fill: tones.ours.text,
      }),
    ];

    return { shapes: outShapes, height: outHeight };
  }, [from, to, ticks, lanes, todayAt, todayLabel, width]);

  if (form === 'words') {
    return (
      <Stack gap={8} anchor="gates-drawing" label={says}>
        <Text tone="dim">{says}</Text>
        <SurveyMark {...survey} />
      </Stack>
    );
  }

  return (
    <Stack gap={8} anchor="gates-drawing" label={says}>
      <Legend entries={legend} />
      <View onLayout={onLayout} style={{ minHeight: height, overflow: 'hidden' }}>
        <Drawing shapes={shapes} width={width} height={height} label={says} />
      </View>
      <DataTable
        caption={says}
        shown={false}
        columns={[{ head: words.lane }, { head: words.what }]}
        rows={lanes.map(({ id, name, detail, pieces = [], events = [], badge }) => ({
          id,
          cells: [
            detail === undefined ? name : `${name}, ${detail}`,
            [...pieces, ...events]
              .map(({ label: text }) => text)
              .concat(badge ? [badge] : [])
              .join('. '),
          ],
        }))}
      />
      <SurveyMark {...survey} />
    </Stack>
  );
}

export function Gates({ plan }: { plan: Plan }) {
  const { t, format } = useWords();
  const { clock, platform } = useEngine();
  const { width } = useTheme();
  const { gate, lead } = useItemWords();
  const today = dayIn(clock.now().getTime(), platform.device.timeZone);
  const first = mondayOf(today);
  const from = timeOf(first);
  const to = from + weeks * 7 * dayMs;
  const now = timeOf(today);
  const ahead = plan.items
    .filter(({ state, gate_state }) => {
      const isOpen =
        state === 'proposed' || state === 'accepted' || state === 'running' || state === 'disputed';
      return isOpen && (gate_state !== 'open' || state === 'proposed');
    })
    .toSorted((one, other) => order[one.state] - order[other.state]);
  const shown = ahead.slice(0, mostLanes);

  const lanes = shown.map((item): GateRow => {
    const { gate_state, blocked_until, lead_time_days, state } = item;
    const opens = blocked_until === null ? now : Math.max(now, timeOf(blocked_until));
    const isAsked = gate_state === 'blocked_on' || (gate_state === 'open' && state === 'proposed');
    const defaultSpanDays = lead_time_days ?? 7;
    const ends = opens + defaultSpanDays * dayMs;
    const badge =
      blocked_until !== null
        ? t('productPlan.gates.opens', { day: format.day(blocked_until) })
        : lead_time_days !== null
          ? lead(lead_time_days)
          : isAsked
            ? t('productPlan.gates.needs_answer')
            : t('productPlan.gates.ready');
    return {
      id: item.id,
      name: item.title,
      detail: gate(item),
      badge,
      pieces: [
        ...(opens > now
          ? [
              {
                from: now,
                to: opens,
                tone: 'quiet' as const,
                kind: 'dashed' as const,
                label: t('productPlan.gates.waits', { day: format.day(blocked_until ?? today) }),
              },
            ]
          : []),
        ...(opens >= to
          ? []
          : [
              {
                from: opens,
                to: Math.min(Math.max(ends, opens + 3 * dayMs), to),
                tone: isAsked ? ('ours' as const) : ('ink' as const),
                kind: isAsked ? ('open' as const) : ('bar' as const),
                label:
                  lead_time_days === null
                    ? badge
                    : t(isAsked ? 'productPlan.gates.lead_after' : 'productPlan.gates.lead', {
                        time: lead(lead_time_days),
                      }),
              },
            ]),
      ],
      events:
        opens >= to
          ? []
          : [
              {
                id: item.id,
                at: opens,
                tone: isAsked ? ('ours' as const) : ('ink' as const),
                kind: gate_state === 'open' ? ('dot' as const) : ('diamond' as const),
                label: gate(item),
              },
            ],
    };
  });
  if (shown.length === 0) return null;
  const asked = shown.filter(({ gate_state }) => gate_state === 'blocked_on').length;
  const dated = shown.filter(({ gate_state }) => gate_state === 'blocked_until').length;
  return (
    <Card
      title={t('productPlan.gates.title')}
      level={2}
      anchor="gates"
      footer={
        <Text size="small" tone="dim">
          {[
            t('productPlan.gates.about'),
            ...(ahead.length > shown.length
              ? [t('productPlan.gates.more', { count: ahead.length - shown.length })]
              : []),
          ].join(' ')}
        </Text>
      }
    >
      <GatesDrawing
        says={t('productPlan.gates.label', {
          count: shown.length,
          from: format.day(first),
          to: format.day(plusDays(first, weeks * 7 - 1)),
          asked: format.number(asked),
          dated: format.number(dated),
        })}
        from={from}
        to={to}
        ticks={Array.from({ length: weeks }, (_, week) => ({
          at: from + week * 7 * dayMs,
          label: format.day(plusDays(first, week * 7)),
        }))}
        todayAt={now}
        todayLabel={t('productPlan.gates.today')}
        lanes={lanes}
        legend={[
          { label: t('productPlan.gates.needs_you'), tone: 'ours', mark: 'diamond' },
          { label: t('productPlan.gates.by_day'), tone: 'ink', mark: 'diamond' },
          { label: t('productPlan.gates.lead_time'), tone: 'ink', mark: 'bar' },
          { label: t('productPlan.gates.once'), tone: 'ours', mark: 'open-bar' },
        ]}
        words={{ lane: t('productPlan.item'), what: t('productPlan.gates.what') }}
        survey={{
          from: [
            {
              source: t('productPlan.version', { version: format.number(plan.plan?.version ?? 1) }),
              ...(plan.plan === null ? {} : { date: format.day(plan.plan.made.at) }),
            },
          ],
        }}
        form={width === 'phone' ? 'words' : 'drawing'}
      />
    </Card>
  );
}
