/**
 * "Runs alone until", as every screen shows it: the line, the first stop with what a person can do now to move
 * it, and what has stopped already. Chapter 18a section 5, chapter 28 section 6.
 */
import { designPhrases } from '@superseo/i18n';
import { Button, Col, List, ListRow, Note, Row, SectionHead, Stack, Text } from '@superseo/ui';
import { dayMs, Horizon, HorizonBoard, type HorizonLine, isNear } from '@superseo/ui/charts';
import { useEngine } from '../define/engine.ts';
import type { DataOf } from '../define/types.ts';
import { useFrameWords } from '../shell/words.ts';
import { useRecordAddress } from './link.tsx';
import { dayIn, midnightOf, plusDays, startOfDay, weeksOf } from './moment.ts';

export type RunsAlone = DataOf<'main', 'queue.runway_get'>;
/** Live events that affect "Runs alone until" on every screen displaying the horizon. */
export const runwayEvents = [
  'runway.low',
  'standing.*',
  'approval.*',
  'decision.*',
  'pause.*',
  'connection.*',
  'mailbox.*',
  'handoff.*',
  'product.*',
] as const;
type ProductLine = RunsAlone['products'][number];
type Stream = ProductLine['streams'][number];
type FirstStop = NonNullable<RunsAlone['first_stop']>;

export interface RunsAloneProps {
  readonly data: RunsAlone;
  /** One product alone, on its own pages. */
  readonly product?: string | undefined;
  /** One line for each product under the organization's. */
  readonly board?: boolean | undefined;
}

const timeOf = (at: string) => new Date(at).getTime();

export function RunsAloneUntil({ data, product, board = false }: RunsAloneProps) {
  const { clock, words, locale } = useEngine();
  const { t } = useFrameWords();
  const { runsAloneUntil, firstStop } = designPhrases(locale.key);
  const one =
    product === undefined ? null : (data.products.find((row) => row.product_id === product) ?? null);
  const dates = one ?? data;
  const now = clock.now().getTime();
  const today = startOfDay(now, data.time_zone);
  const day = (at: string) => words.format.day(at);

  /** Whose it is, and what of it stops. A product's own page need not name the product. */
  const nameOfStop = (stop: FirstStop) => {
    const owner = data.products.find((row) => row.product_id === stop.product_id);
    return one !== null || owner === undefined
      ? stop.name
      : t('records.product_stream', { product: owner.name, stream: stop.name });
  };
  const sayStop = (stop: FirstStop) =>
    t('records.first_stop_named', { stop: firstStop(day(stop.at)), what: nameOfStop(stop) });

  const lineOf = (
    row: Pick<RunsAlone, 'runs_alone_until' | 'first_stop_at' | 'first_stop'>,
    id: string,
    isWhole: boolean,
  ): HorizonLine | null => {
    if (row.runs_alone_until === null) return null;
    const stopAt =
      isWhole && row.first_stop_at !== null ? timeOf(row.first_stop_at) : timeOf(row.runs_alone_until);
    const said = [
      runsAloneUntil(day(row.runs_alone_until)),
      ...(row.first_stop === null ? [] : [sayStop(row.first_stop)]),
    ];
    return {
      id,
      label: `${said.join('. ')}.`,
      until: { at: timeOf(row.runs_alone_until) },
      urgent: isNear(stopAt, now),
      // A product has one date, and its line ends at the mark.
      ...(isWhole && row.first_stop_at !== null ? { firstStop: { at: timeOf(row.first_stop_at) } } : {}),
    };
  };

  const line = lineOf(dates, one?.product_id ?? 'organization', one === null);
  const shown = one === null ? data.products : [one];
  const stopped = shown.flatMap((row) =>
    row.streams.filter((stream) => stream.stopped).map((stream) => ({ row, stream })),
  );
  const ends = data.products.flatMap((row) =>
    row.runs_alone_until === null ? [] : [timeOf(row.runs_alone_until)],
  );
  const end =
    Math.max(today + 7 * dayMs, ...(line === null ? [] : [line.until.at]), ...(board ? ends : [])) + dayMs;
  const captions = weeksOf(today, end).map((_, week) => {
    const on = plusDays(dayIn(now, data.time_zone), week * 7);
    return { at: midnightOf(on, data.time_zone), label: words.format.day(on) };
  });

  const boardAside = (row: Pick<RunsAlone, 'runs_alone_until' | 'first_stop'>) =>
    row.runs_alone_until === null ? undefined : (
      <Col gap={4}>
        <Text size="small" weight={600}>
          {runsAloneUntil(day(row.runs_alone_until))}
        </Text>
        {row.first_stop === null ? null : (
          <Text size="small" tone={isNear(timeOf(row.first_stop.at), now) ? 'magenta' : 'ink'}>
            {sayStop(row.first_stop)}
          </Text>
        )}
        {row.first_stop === null ? null : <Moves stop={row.first_stop} />}
      </Col>
    );

  return (
    <Stack>
      {line === null || dates.runs_alone_until === null ? (
        <Note
          title={t(stopped.length > 0 ? 'records.nothing_runs' : 'records.no_end')}
          anchor={one === null ? 'runs-alone' : `runs-alone-${one.product_id}`}
        />
      ) : board && one === null ? (
        <HorizonBoard
          now={today}
          end={end}
          captions={captions}
          lines={[
            { ...line, name: t('records.organization'), aside: boardAside(dates) },
            ...data.products.flatMap((row, place) => {
              const own = lineOf(row, row.product_id, false);
              return own === null
                ? []
                : [
                    {
                      ...own,
                      name: row.name,
                      product: place,
                      aside: boardAside(row),
                    },
                  ];
            }),
          ]}
        />
      ) : (
        <Horizon
          title={t('records.runs_alone_until')}
          date={day(dates.runs_alone_until)}
          line={line}
          now={today}
          end={end}
          captions={captions}
          anchor={one === null ? 'runs-alone' : `runs-alone-${one.product_id}`}
          {...(dates.first_stop === null ? {} : { stop: sayStop(dates.first_stop) })}
        >
          {dates.first_stop === null ? null : <Moves stop={dates.first_stop} />}
        </Horizon>
      )}
      {stopped.length === 0 ? null : (
        <Stack gap={8}>
          <SectionHead title={t('records.stopped')} level={3} />
          <List label={t('records.stopped')}>
            {stopped.map(({ row, stream }) => (
              <StoppedStream
                key={`${row.product_id} ${stream.key}`}
                product={row}
                stream={stream}
                isNamed={one === null}
              />
            ))}
          </List>
        </Stack>
      )}
    </Stack>
  );
}

const whyLabels = {
  standing_approval_ends: 'records.why.standing_approval_ends',
  approvals_run_out: 'records.why.approvals_run_out',
  budget_runs_out: 'records.why.budget_runs_out',
  sign_in_lapses: 'records.why.sign_in_lapses',
  decision_waits: 'records.why.decision_waits',
  standing_approval_paused: 'records.why.standing_approval_paused',
  mailbox_paused: 'records.why.mailbox_paused',
  outbound_paused: 'records.why.outbound_paused',
  product_paused: 'records.why.product_paused',
  sequence_paused: 'records.why.sequence_paused',
  waits_for_yes: 'records.why.waits_for_yes',
  handoff_waits: 'records.why.handoff_waits',
  connection_lost: 'records.why.connection_lost',
  connection_paused: 'records.why.connection_paused',
  sign_in_lost: 'records.why.sign_in_lost',
  account_paused: 'records.why.account_paused',
  place_paused: 'records.why.place_paused',
  place_unverified: 'records.why.place_unverified',
  budget_spent: 'records.why.budget_spent',
} as const satisfies Readonly<Record<FirstStop['why'] | NonNullable<Stream['why']>, string>>;

/** Why it stops, and the one thing that moves the date. It is offered, and never owed. */
function Moves({ stop }: { stop: FirstStop }) {
  const { t } = useFrameWords();
  return (
    <Col gap={4}>
      <Text size="small" tone="dim">
        {t(whyLabels[stop.why])}
      </Text>
      <MoveLink move={stop.move} />
    </Col>
  );
}

function MoveLink({ move }: { move: FirstStop['move'] }) {
  const addressOf = useRecordAddress();
  const address = move.record === null ? null : addressOf(move.record.kind, move.record.id);
  if (address === null) return <Text size="small">{move.words}</Text>;
  return (
    <Row>
      <Button label={move.words} size="small" href={address} />
    </Row>
  );
}

function StoppedStream({
  product,
  stream,
  isNamed,
}: {
  product: ProductLine;
  stream: Stream;
  isNamed: boolean;
}) {
  const { t } = useFrameWords();
  return (
    <ListRow
      title={
        isNamed ? t('records.product_stream', { product: product.name, stream: stream.name }) : stream.name
      }
      anchor={`stream-${stream.key}`}
      meta={
        <Text size="small" tone="dim">
          {[
            ...(stream.why === null ? [] : [t(whyLabels[stream.why])]),
            ...(stream.waits_for === null ? [] : [t('records.waits_for', { who: stream.waits_for })]),
          ].join(' ')}
        </Text>
      }
      {...(stream.move === null ? {} : { trail: <MoveLink move={stream.move} /> })}
    />
  );
}
