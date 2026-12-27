/** Who did what: one row for each change and each refused call. */
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Col, Empty, Mono, Row, Stack, Table, Tag, Text } from '@superseo/ui';
import { type AuditRow, outcomeWords } from './filter.ts';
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

function Day({ day, rows }: { day: string; rows: readonly AuditRow[] }) {
  const { t, format } = useWords();
  const [{ call }, setParams] = useParams();
  const howOf = useHow();
  const throughOf = useThrough();
  return (
    <Table
      label={day}
      dense
      minWidth={880}
      rows={rows}
      keyOf={({ id }) => id}
      anchorOf={({ id }) => `row-${id}`}
      selected={call ?? undefined}
      onOpen={({ id }) => setParams({ call: id }, { push: true })}
      columns={[
        {
          key: 'operation',
          head: t('accessLog.changes.operation'),
          share: 2.2,
          text: ({ operation }) => operation,
          cell: ({ operation, record }) => (
            <Col gap={2}>
              <Mono size="small" weight={600}>
                {operation}
              </Mono>
              {record === null || record.name === '' ? null : (
                <Text size="small" tone="dim">
                  {record.name}
                </Text>
              )}
            </Col>
          ),
        },
        {
          key: 'when',
          head: t('accessLog.changes.when'),
          share: 0.7,
          text: ({ at }) => format.time(at),
          cell: ({ at }) => <Mono size="small">{format.time(at)}</Mono>,
        },
        {
          key: 'who',
          head: t('accessLog.changes.who'),
          share: 1.7,
          text: ({ caller }) => [caller.name, throughOf(caller)].filter((one) => one !== null).join(', '),
          cell: ({ caller }) => <Who caller={caller} />,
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
                <Row>
                  <OutcomeChip outcome={row.outcome} />
                </Row>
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
          cell: ({ channel }) => t(channel === null ? 'accessLog.channel.none' : channelWords[channel]),
        },
      ]}
    />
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
        <Row wrap gap={8} justify="spread">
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
                  <Col padX={16} padY={8}>
                    <Text size="small" weight={600}>
                      {day}
                    </Text>
                  </Col>
                  <Day day={day} rows={rows.filter(({ at }) => format.day(at) === day)} />
                </Stack>
              ))}
            </Stack>
          );
        }}
      </ListReading>
    </Card>
  );
}
