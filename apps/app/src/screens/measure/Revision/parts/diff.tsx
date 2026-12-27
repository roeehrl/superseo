/** Campaign diff table for Revision. Chapter 18a §12.4. */

import type { DataOf } from '@superseo/screens/define';
import { useWords } from '@superseo/screens/define';
import { RouteMark, TierMark } from '@superseo/screens/records';
import { Card, Del, Ins, Row, Stack, Table, Tag, Text } from '@superseo/ui';

type RevisionFull = DataOf<'main', 'revision.get'>;
type DiffLine = RevisionFull['diff']['added'][number];

interface FlatLine {
  key: string;
  op: 'added' | 'removed' | 'changed';
  line: DiffLine;
  index: number;
}

const opSymbol = {
  added: '+',
  removed: '−',
  changed: '~',
} as const;

const opTone = {
  added: 'fair',
  removed: 'foul',
  changed: 'watch',
} as const;

const opWords = {
  added: 'revision.diff.added',
  removed: 'revision.diff.removed',
  changed: 'revision.diff.changed',
} as const;

const partWords = {
  setting: 'revision.diff.part.setting',
  place: 'revision.diff.part.place',
  task: 'revision.diff.part.task',
} as const;

export function DiffCard({ diff }: { diff: RevisionFull['diff'] }) {
  const { t, format } = useWords();
  const rows: FlatLine[] = [
    ...diff.removed.map((line, i) => ({ key: `rem-${i}`, op: 'removed' as const, line, index: i })),
    ...diff.added.map((line, i) => ({
      key: `add-${i}`,
      op: 'added' as const,
      line,
      index: diff.removed.length + i,
    })),
    ...diff.changed.map((line, i) => ({
      key: `chg-${i}`,
      op: 'changed' as const,
      line,
      index: diff.removed.length + diff.added.length + i,
    })),
  ];

  return (
    <Card
      level={2}
      title={t('revision.diff.title')}
      body="flush"
      anchor="diff"
      actions={
        <Row gap={8}>
          <Text size="small">
            <Del>{t('revision.diff.legend_removed')}</Del>
          </Text>
          <Text size="small">
            <Ins>{t('revision.diff.legend_added')}</Ins>
          </Text>
        </Row>
      }
      footer={
        <Text size="small" tone="dim">
          {t('revision.diff.footer')}
        </Text>
      }
    >
      <Table
        label={t('revision.diff.title')}
        rows={rows}
        keyOf={(row) => row.key}
        anchorOf={(row) => `change-${row.index}`}
        empty={
          <Text size="small" tone="dim">
            {t('revision.diff.empty')}
          </Text>
        }
        columns={[
          {
            key: 'op',
            head: t('revision.diff.col_change'),
            share: 0.4,
            cell: (row) => (
              <Text size="small" face="mono" weight={600} tone={opTone[row.op]}>
                {opSymbol[row.op]}
              </Text>
            ),
            text: (row) => t(opWords[row.op]),
          },
          {
            key: 'what',
            head: t('revision.diff.col_what'),
            share: 2,
            cell: (row) => (
              <Stack gap={4}>
                <Row wrap gap={6}>
                  <Text size="small" weight={600}>
                    {row.op === 'removed' ? (
                      <Del>{row.line.what}</Del>
                    ) : row.op === 'added' ? (
                      <Ins>{row.line.what}</Ins>
                    ) : (
                      row.line.what
                    )}
                  </Text>
                  <Tag>{t(partWords[row.line.part])}</Tag>
                </Row>
                {row.line.route === null && row.line.text_tier === null ? null : (
                  <Row wrap gap={6}>
                    {row.line.route === null ? null : <RouteMark route={row.line.route} />}
                    {row.line.text_tier === null ? null : <TierMark tier={row.line.text_tier} />}
                  </Row>
                )}
              </Stack>
            ),
            text: (row) => row.line.what,
          },
          {
            key: 'from',
            head: t('revision.diff.col_from'),
            share: 1.4,
            cell: (row) =>
              row.line.from === null ? (
                <Text size="small" tone="faint">
                  {t('revision.diff.none')}
                </Text>
              ) : (
                <Text size="small">
                  <Del>{row.line.from}</Del>
                </Text>
              ),
            text: (row) => row.line.from ?? t('revision.diff.none'),
          },
          {
            key: 'to',
            head: t('revision.diff.col_to'),
            share: 1.4,
            cell: (row) =>
              row.line.to === null ? (
                <Text size="small" tone="faint">
                  {t('revision.diff.none')}
                </Text>
              ) : (
                <Text size="small">
                  <Ins>{row.line.to}</Ins>
                </Text>
              ),
            text: (row) => row.line.to ?? t('revision.diff.none'),
          },
          {
            key: 'due',
            head: t('revision.diff.col_due'),
            numeric: true,
            cell: (row) =>
              row.line.due_date === null ? t('revision.diff.none') : format.day(row.line.due_date),
            text: (row) =>
              row.line.due_date === null ? t('revision.diff.none') : format.day(row.line.due_date),
          },
          {
            key: 'minutes',
            head: t('revision.diff.col_minutes'),
            numeric: true,
            cell: (row) =>
              row.line.minutes === null
                ? t('revision.diff.none')
                : t('revision.diff.minutes', { minutes: format.number(row.line.minutes) }),
            text: (row) =>
              row.line.minutes === null
                ? t('revision.diff.none')
                : t('revision.diff.minutes', { minutes: format.number(row.line.minutes) }),
          },
        ]}
      />
    </Card>
  );
}
