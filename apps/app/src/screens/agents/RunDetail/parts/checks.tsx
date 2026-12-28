/** Draft checks card (8 checks + separate second reader verdict). Chapter 18b section 2.3. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Note, Row, Stack, Table, Text } from '@superseo/ui';
import { checkStateWords } from './shared.ts';

const { useGo } = screenHooks('RunDetail');

const secondWords = {
  agreed: 'runDetail.checks.second_reader.agreed',
  disagreed: 'runDetail.checks.second_reader.disagreed',
  not_run: 'runDetail.checks.second_reader.not_run',
} as const;

export function ChecksCard({
  runId,
  draftRead,
  approvalRead,
}: {
  runId: string;
  draftRead: Read<DataOf<'main', 'draft.get'>>;
  approvalRead: Read<DataOf<'main', 'approval.get'>>;
}) {
  const { t } = useWords();
  const go = useGo();

  if (draftRead.state === 'idle') return null;

  const secondReader = approvalRead.state === 'ready' ? approvalRead.data.second_reader : null;

  return (
    <Card
      level={2}
      title={t('runDetail.checks.title')}
      body="flush"
      actions={
        draftRead.state === 'ready' ? (
          <Button
            size="small"
            kind="ghost"
            label={t('runDetail.checks.open_draft')}
            href={go.to('Draft', { draft: draftRead.data.id })}
          />
        ) : undefined
      }
      footer={secondReader !== null ? t('runDetail.checks.second_reader.note') : undefined}
      anchor="checks-card"
    >
      <Reading read={draftRead}>
        {(draft) => {
          const matchedVersion = draft.versions.find((v) => v.run_id === runId) ?? null;
          const currentVersion =
            matchedVersion ?? draft.versions.find((v) => v.is_current) ?? draft.versions.at(-1) ?? null;
          if (currentVersion === null) return null;
          const isFallback = matchedVersion === null;

          const checks = currentVersion.checks;
          const passed = checks.filter((c) => c.state === 'pass' || c.state === 'overridden').length;
          const total = checks.length;
          const summaryLine =
            secondReader !== null
              ? t('runDetail.checks.count_second', {
                  passed,
                  of: total,
                  said: t(secondWords[secondReader.said]),
                })
              : t('runDetail.checks.count', { passed, of: total });

          return (
            <Stack gap={12}>
              <Row wrap gap={8}>
                <Text weight={600}>{summaryLine}</Text>
                <Text size="small" tone="faint">
                  {t('runDetail.checks.version', { version: currentVersion.version })}
                </Text>
              </Row>
              {isFallback ? (
                <Note
                  state="plain"
                  title={t('runDetail.checks.version_fallback', { version: currentVersion.version })}
                />
              ) : null}
              <Table<(typeof checks)[number]>
                label={t('runDetail.checks.title')}
                rows={checks}
                keyOf={(row) => row.key}
                anchorOf={(row) => `check-${row.number}`}
                dense
                columns={[
                  {
                    key: 'num',
                    head: t('runDetail.checks.col.num'),
                    share: 0.35,
                    numeric: true,
                    cell: (row) => String(row.number),
                  },
                  {
                    key: 'name',
                    head: t('runDetail.checks.col.name'),
                    share: 1.4,
                    cell: (row) => row.name,
                  },
                  {
                    key: 'state',
                    head: t('runDetail.checks.col.state'),
                    share: 0.9,
                    text: (row) =>
                      row.state in checkStateWords
                        ? t(checkStateWords[row.state as keyof typeof checkStateWords])
                        : row.state,
                    cell: (row) => (
                      <Chip
                        state={
                          row.state === 'pass'
                            ? 'fair'
                            : row.state === 'fail'
                              ? 'foul'
                              : row.state === 'warn' || row.state === 'overridden'
                                ? 'watch'
                                : 'plain'
                        }
                      >
                        {row.state in checkStateWords
                          ? t(checkStateWords[row.state as keyof typeof checkStateWords])
                          : row.state}
                      </Chip>
                    ),
                  },
                  {
                    key: 'detail',
                    head: t('runDetail.checks.col.detail'),
                    share: 2.2,
                    cell: (row) => row.why ?? row.problems.map((p) => p.reason).join('; ') ?? '',
                  },
                ]}
              />
              {secondReader !== null ? (
                <Note
                  state={
                    secondReader.said === 'agreed'
                      ? 'fair'
                      : secondReader.said === 'disagreed'
                        ? 'watch'
                        : 'plain'
                  }
                  title={`${t('runDetail.checks.second_reader')}: ${t(secondWords[secondReader.said])}`}
                >
                  {secondReader.reason !== null ? <Text size="small">{secondReader.reason}</Text> : null}
                </Note>
              ) : null}
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
