/** Who did what: one row for each change and each refused call. */
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Grow,
  Icon,
  type IconName,
  Link,
  Mono,
  Row,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { type Activity, type AuditRow, outcomeWords } from './filter.ts';
import { useMoment } from './moment.ts';
import { refusalWords } from './one.tsx';
import { useThrough, Who } from './who.tsx';

const { useParams, useGo } = screenHooks('AccessLog');

export type Changes = ReadPages<DataOf<'main', 'org.audit_list'>>;

export const channelWords = {
  app: 'accessLog.channel.app',
  phone: 'accessLog.channel.phone',
  approval_page: 'accessLog.channel.approval_page',
  connector: 'accessLog.channel.connector',
  ops: 'accessLog.channel.ops',
} as const satisfies Record<NonNullable<AuditRow['channel']>, string>;

const channelIcons = {
  app: 'screen',
  phone: 'phone',
  approval_page: 'shield',
  connector: 'terminal',
  ops: 'server',
} as const satisfies Record<NonNullable<AuditRow['channel']>, IconName>;

const states = {
  ok: 'fair',
  released: 'fair',
  pending_approval: 'watch',
  needs_confirm: 'watch',
  refused: 'foul',
  failed: 'foul',
} as const satisfies Record<AuditRow['outcome'], string>;

export function OutcomeChip({ outcome }: { outcome: AuditRow['outcome'] }) {
  const { t } = useWords();
  return <Chip state={states[outcome]}>{t(outcomeWords[outcome])}</Chip>;
}

/** Under whose yes it ran, what it waits for, or why it was refused. */
export function useHow(): (row: AuditRow) => string | null {
  const { t } = useWords();
  return ({ outcome, approval, refusal }) => {
    if (refusal !== null) return t(refusalWords[refusal.reason]);
    if (outcome === 'pending_approval') return t('accessLog.how.waits');
    if (approval === null) return null;
    const name = approval.given_by?.name;
    if (approval.standing_approval_id !== null)
      return name === undefined ? t('accessLog.how.standing_unknown') : t('accessLog.how.standing', { name });
    return name === undefined ? null : t('accessLog.how.by', { name });
  };
}

function DayTable({ day, rows }: { day: string; rows: readonly AuditRow[] }) {
  const { t } = useWords();
  const [{ call }, setParams] = useParams();
  const howOf = useHow();
  const throughOf = useThrough();
  const { zone, withSeconds } = useMoment();
  return (
    <Table
      label={day}
      dense
      minWidth={880}
      rows={rows}
      keyOf={({ id }) => id}
      anchorOf={({ id }) => `row-${id}`}
      selected={call ?? undefined}
      columns={[
        {
          key: 'when',
          head: t('accessLog.changes.when', { zone }),
          share: 0.8,
          text: ({ at }) => withSeconds(at),
          cell: ({ at }) => <Mono size="small">{withSeconds(at)}</Mono>,
        },
        {
          key: 'who',
          head: t('accessLog.changes.who'),
          share: 1.7,
          text: ({ caller }) => [caller.name, throughOf(caller)].filter((one) => one !== null).join(', '),
          cell: ({ caller }) => <Who caller={caller} />,
        },
        {
          key: 'operation',
          head: t('accessLog.changes.operation'),
          share: 2.2,
          text: ({ operation }) => operation,
          cell: ({ id, operation, record }) => (
            <Col gap={2}>
              <Link
                size="small"
                face="mono"
                weight={600}
                quiet
                onPress={() => setParams({ call: id }, { push: true })}
              >
                {operation}
              </Link>
              {record === null || record.name === '' ? null : (
                <Text size="small" tone="dim">
                  {record.name}
                </Text>
              )}
            </Col>
          ),
        },
        {
          key: 'effect',
          head: t('accessLog.changes.effect'),
          share: 0.8,
          text: ({ effect }) => effect ?? '',
          cell: ({ effect }) =>
            effect === null ? null : (
              <Tag look={effect === 'DANGER' ? 'ink' : effect === 'WRITE' ? 'shallows' : 'plain'}>
                {effect}
              </Tag>
            ),
        },
        {
          key: 'how',
          head: t('accessLog.changes.how'),
          share: 2,
          text: (row) => [t(outcomeWords[row.outcome]), howOf(row)].filter((one) => one !== null).join(', '),
          cell: (row) => {
            const how = howOf(row);
            return (
              <Col gap={2}>
                {/* What simply ran needs no colour. */}
                {row.outcome === 'ok' ? (
                  <Text size="small">{t(outcomeWords.ok)}</Text>
                ) : (
                  <Row>
                    <OutcomeChip outcome={row.outcome} />
                  </Row>
                )}
                {how === null ? null : (
                  <Text size="small" tone="dim">
                    {how}
                  </Text>
                )}
              </Col>
            );
          },
        },
        {
          key: 'from',
          head: t('accessLog.changes.from'),
          share: 0.8,
          text: ({ channel }) => t(channel === null ? 'accessLog.channel.none' : channelWords[channel]),
          cell: ({ channel }) => (
            <Row gap={6}>
              <Icon name={channel === null ? 'cpu' : channelIcons[channel]} size={14} tone="dim" />
              <Text size="small">
                {t(channel === null ? 'accessLog.channel.none' : channelWords[channel])}
              </Text>
            </Row>
          ),
        },
      ]}
    />
  );
}

/**
 * What the whole filter has on a day, and not only on the rows that were read. The server counts by hours of UTC, so
 * in a zone that is not whole hours away an hour is in two days, and nothing is said.
 */
function useDayCounts(activity: Activity | null): (day: string) => { all: number; refused: number } | null {
  const { format } = useWords();
  return (day) => {
    if (activity === null || activity.by_hour.some(({ hour }) => !format.time(hour).endsWith(':00')))
      return null;
    const own = activity.by_hour.filter(({ hour }) => format.day(hour) === day);
    const sum = (rows: typeof own) => rows.reduce((total, { count }) => total + count, 0);
    return { all: sum(own), refused: sum(own.filter(({ lane }) => lane === 'refused')) };
  };
}

function DayHead({ day, activity }: { day: string; activity: Activity | null }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const counts = useDayCounts(activity)(day);
  const isToday = day === format.day(clock.now());
  return (
    <Row wrap gap={8} padX={16} padY={8}>
      <Text size="small" weight={600}>
        {isToday ? t('accessLog.changes.today', { day }) : day}
      </Text>
      <Grow />
      {counts === null || counts.all === 0 ? null : (
        <Text size="small" tone="dim">
          {[
            t('accessLog.changes.on_record', { count: counts.all }),
            counts.refused === 0
              ? t('accessLog.changes.none_refused')
              : t('accessLog.changes.refused', { count: counts.refused }),
          ].join(' · ')}
        </Text>
      )}
    </Row>
  );
}

export function WhoDidWhat({ changes, isFiltered }: { changes: Changes; isFiltered: boolean }) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Card
      title={t('accessLog.changes.title')}
      note={t('accessLog.changes.note')}
      level={2}
      body="flush"
      anchor="changes"
      footer={
        <Row wrap gap={8} justify="spread" grow>
          <Text size="small" grow>
            {t('accessLog.changes.holds')}
          </Text>
          <Button
            label={t('accessLog.changes.kept')}
            size="small"
            anchor="to-kept"
            {...go.way('Data', { part: 'kept' })}
          />
        </Row>
      }
    >
      <ListReading
        read={changes}
        empty={
          <Empty anchor="no-rows">
            {t(isFiltered ? 'accessLog.changes.none_match' : 'accessLog.changes.none')}
          </Empty>
        }
      >
        {(rows) => {
          const days = [...new Set(rows.map(({ at }) => format.day(at)))];
          return (
            <Stack gap={8}>
              {days.map((day) => (
                <Stack key={day} gap={4}>
                  <DayHead day={day} activity={changes.beside?.activity ?? null} />
                  <DayTable day={day} rows={rows.filter(({ at }) => format.day(at) === day)} />
                </Stack>
              ))}
            </Stack>
          );
        }}
      </ListReading>
    </Card>
  );
}
