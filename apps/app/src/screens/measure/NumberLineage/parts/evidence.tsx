/** Raw rows, manual entries, transformation steps, and collector runs for NumberLineage. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import type { OutsideTexts, ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import { Button, Card, Chip, Empty, Note, RouteChip, Row, Stack, Table, Text } from '@superseo/ui';
import { type LineageData, runStateKeys } from './lineage.ts';

const { useGo, useAct } = screenHooks('NumberLineage');

const runChipState = {
  queued: 'plain',
  running: 'sea',
  ok: 'fair',
  failed: 'foul',
} as const;

export function RunsCard({
  runsRead,
  totalInWindow,
}: {
  runsRead: ReadPages<DataOf<'main', 'metric.runs'>>;
  totalInWindow: number;
}) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Card
      title={t('numberLineage.runs.title')}
      level={2}
      note={t('numberLineage.runs.count', { count: totalInWindow })}
      body="flush"
      anchor="collector-runs"
      actions={
        <Button
          label={t('numberLineage.all_runs')}
          size="small"
          kind="ghost"
          iconEnd="right"
          href={go.to('Runs', {})}
          anchor="all-runs"
        />
      }
      footer={
        <Stack gap={4}>
          {runsRead.items.length < totalInWindow ? (
            <Text size="tiny" tone="dim">
              {t('numberLineage.runs.showing', {
                shown: runsRead.items.length,
                total: totalInWindow,
              })}
            </Text>
          ) : null}
          <Text size="small" tone="dim">
            {t('numberLineage.runs.footer')}
          </Text>
        </Stack>
      }
    >
      <ListReading read={runsRead} empty={<Empty icon="clock">{t('numberLineage.runs.empty')}</Empty>}>
        {(items) => (
          <Table
            label={t('numberLineage.runs.title')}
            rows={items}
            keyOf={({ id }) => id}
            anchorOf={({ id }) => `run-${id}`}
            columns={[
              {
                key: 'run',
                head: t('numberLineage.runs.col_run'),
                share: 1.2,
                cell: (run) => (
                  <Stack gap={2}>
                    <Text size="small" face="mono">
                      {format.dateTime(run.created_at)}
                    </Text>
                    {run.attempt > 1 ? (
                      <Text size="tiny" tone="faint">
                        {t('numberLineage.runs.try', { n: run.attempt })}
                      </Text>
                    ) : null}
                  </Stack>
                ),
              },
              {
                key: 'source',
                head: t('numberLineage.runs.col_source'),
                share: 1.5,
                cell: (run) => (
                  <Stack gap={2}>
                    <Text size="small" weight={600}>
                      {run.source_name}
                    </Text>
                    <RouteChip route={run.route}>{run.route}</RouteChip>
                  </Stack>
                ),
              },
              {
                key: 'days',
                head: t('numberLineage.runs.col_days'),
                share: 1,
                cell: (run) => (
                  <Text size="small">
                    {run.covered_from && run.covered_to
                      ? t('numberLineage.date_range', {
                          from: format.day(run.covered_from),
                          to: format.day(run.covered_to),
                        })
                      : t('numberLineage.fresh.none')}
                  </Text>
                ),
              },
              {
                key: 'rows',
                head: t('numberLineage.runs.col_rows'),
                numeric: true,
                share: 0.7,
                cell: (run) => (
                  <Text size="small" face="mono">
                    {format.number(run.rows_read)}
                  </Text>
                ),
              },
              {
                key: 'state',
                head: t('numberLineage.runs.col_state'),
                share: 1,
                cell: (run) => (
                  <Stack gap={4}>
                    <Chip state={runChipState[run.state]}>{t(runStateKeys[run.state])}</Chip>
                    {run.failed && run.route === 'browser' ? (
                      <Button
                        label={t('numberLineage.all_runs')}
                        size="small"
                        kind="ghost"
                        href={go.to('Runs', {})}
                      />
                    ) : null}
                  </Stack>
                ),
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}

export function StepsCard({ steps }: { steps: LineageData['steps'] }) {
  const { t } = useWords();
  return (
    <Card
      title={t('numberLineage.steps.title')}
      level={2}
      note={t('numberLineage.steps.note')}
      anchor="steps"
    >
      {steps.length === 0 ? (
        <Text size="small" tone="dim">
          {t('numberLineage.steps.empty')}
        </Text>
      ) : (
        <Stack gap={12}>
          {steps.map((step, index) => (
            <Row key={`${index}-${step.text}`} wrap gap={12}>
              <Text size="small" face="mono" tone="faint">
                {index + 1}
              </Text>
              <Text size="small">{step.text}</Text>
              {step.count === null ? null : (
                <Text size="small" face="mono" tone="dim">
                  {t('numberLineage.steps.rows', { count: step.count })}
                </Text>
              )}
            </Row>
          ))}
        </Stack>
      )}
    </Card>
  );
}

export function RawRowsCard({
  lineage,
  outside,
  onDownloaded,
}: {
  lineage: LineageData;
  outside: OutsideTexts;
  onDownloaded: (says: string) => void;
}) {
  const { t, format } = useWords();
  const { platform } = useEngine();
  const fetchFile = useAct('file.get', {
    onDone: (file) => {
      if (file.link !== null) {
        void platform.files.save({
          name: file.name,
          contentType: file.content_type,
          link: file.link,
        });
        onDownloaded(t('numberLineage.downloaded', { name: file.name }));
      }
    },
  });

  const isWithheld = lineage.value.state === 'withheld';
  const personDays = lineage.parts.flatMap((part) => part.days.filter((day) => day.entered_by !== null));

  return (
    <Card title={t('numberLineage.rows.title')} level={2} note={t('numberLineage.rows.about')} anchor="rows">
      <Stack gap={12}>
        {isWithheld ? (
          <Note
            state="watch"
            title={t('numberLineage.rows.withheld', {
              floor: format.number(lineage.definition.floor ?? 5),
            })}
            anchor="rows-withheld"
          />
        ) : (
          <>
            {personDays.length > 0 ? (
              <Stack gap={8}>
                <Text weight={600}>{t('numberLineage.rows.entered_title')}</Text>
                {personDays.map((day) => (
                  <Stack key={day.id} gap={2}>
                    <Text size="small">
                      {t('numberLineage.rows.entered_by', {
                        name: day.entered_by?.name ?? t('numberLineage.rows.unknown_actor'),
                        at: format.dateTime(day.fetched_at),
                      })}
                    </Text>
                    {day.note === null ? null : (
                      <Text size="small" tone="dim">
                        {day.note}
                      </Text>
                    )}
                  </Stack>
                ))}
              </Stack>
            ) : null}

            {lineage.raw.length === 0 && outside.length === 0 ? (
              <Text size="small" tone="dim">
                {t('numberLineage.rows.empty')}
              </Text>
            ) : (
              <Stack gap={12}>
                {lineage.raw.map((item) => (
                  <Stack key={item.run_id} gap={8}>
                    <Row wrap gap={8}>
                      <Text weight={600}>{item.source}</Text>
                      {item.size_bytes === null ? null : (
                        <Text size="tiny" face="mono" tone="faint">
                          {t('numberLineage.rows.size', { bytes: format.number(item.size_bytes) })}
                        </Text>
                      )}
                      <Text size="tiny" tone="faint">
                        {t('numberLineage.rows.shown', { count: item.rows_shown })}
                      </Text>
                      {item.links_expire_at === null ? null : (
                        <Text size="tiny" tone="faint">
                          {t('numberLineage.rows.expires', { at: format.dateTime(item.links_expire_at) })}
                        </Text>
                      )}
                    </Row>
                    {item.deleted_at !== null ? (
                      <Text size="small" tone="dim">
                        {t('numberLineage.rows.deleted', { at: format.dateTime(item.deleted_at) })}
                      </Text>
                    ) : (
                      <Row wrap gap={8}>
                        {item.files.map((file) => (
                          <Button
                            key={file.name}
                            label={t('numberLineage.download_file', { name: file.name })}
                            size="small"
                            icon="download"
                            onPress={() =>
                              void platform.files.save({
                                name: file.name,
                                contentType: 'application/octet-stream',
                                link: file.link,
                              })
                            }
                          />
                        ))}
                      </Row>
                    )}
                  </Stack>
                ))}

                {outside.map((text, index) => (
                  <Outside key={`${text.source}-${index}`} text={text} anchor={`outside-${index}`} />
                ))}
              </Stack>
            )}

            <ActAnswer act={fetchFile} label={t('numberLineage.rows.download')} />

            {lineage.records.length > 0 ? (
              <Stack gap={8}>
                <Text weight={600}>{t('numberLineage.rows.records_title')}</Text>
                <Table
                  label={t('numberLineage.rows.records_title')}
                  rows={lineage.records.slice(0, 20)}
                  keyOf={({ id }) => id}
                  columns={[
                    {
                      key: 'kind',
                      head: t('numberLineage.rows.record_col_kind'),
                      cell: (rec) => <Text size="small">{rec.kind}</Text>,
                    },
                    {
                      key: 'at',
                      head: t('numberLineage.rows.record_col_at'),
                      cell: (rec) => (
                        <Text size="small" face="mono">
                          {format.dateTime(rec.at)}
                        </Text>
                      ),
                    },
                    {
                      key: 'value',
                      head: t('numberLineage.rows.record_col_value'),
                      numeric: true,
                      cell: (rec) => (
                        <Text size="small" face="mono">
                          {rec.value === null ? t('numberLineage.hero.missing') : format.number(rec.value)}
                        </Text>
                      ),
                    },
                    {
                      key: 'dl',
                      head: t('numberLineage.rows.download'),
                      quiet: true,
                      cell: (rec) =>
                        rec.kind === 'file' ? (
                          <ActButton
                            act={fetchFile}
                            input={{ file_id: rec.id }}
                            label={t('numberLineage.rows.download')}
                            size="small"
                            icon="download"
                            elsewhere
                            anchor={`download-record-${rec.id}`}
                          />
                        ) : null,
                    },
                  ]}
                />
              </Stack>
            ) : null}
          </>
        )}
      </Stack>
    </Card>
  );
}
