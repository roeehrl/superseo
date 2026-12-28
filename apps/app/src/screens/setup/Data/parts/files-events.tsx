/** Files list (`file.list`, `file.get`, `file.delete`) and event cursor browser (`event.cursor_get`, `event.list`). Chapter 18b section 3.5. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Card, Col, Field, Input, Note, Row, Stack, Table, Tag, Text } from '@superseo/ui';
import { useState } from 'react';

const { useRead, useReadPages, useAct } = screenHooks('Data');

type FileRow = DataOf<'main', 'file.list'>['items'][number];

const formatSize = (
  bytes: number | null,
  t: ReturnType<typeof useWords>['t'],
  format: ReturnType<typeof useWords>['format'],
): string => {
  if (bytes === null) return '—';
  if (bytes < 1024) return t('data.files.size_bytes', { value: format.number(bytes) });
  if (bytes < 1024 * 1024) return t('data.files.size_kb', { value: format.number(Math.round(bytes / 1024)) });
  return t('data.files.size_mb', { value: format.number(Math.round((bytes / (1024 * 1024)) * 10) / 10) });
};

const fileKindWords = {
  export: 'data.files.kind.export',
  upload: 'data.files.kind.upload',
  capture: 'data.files.kind.capture',
  trace: 'data.files.kind.trace',
} as const satisfies Record<FileRow['kind'], string>;

export function FilesSection() {
  const { t, format } = useWords();
  const { platform } = useEngine();
  const list = useReadPages(
    'file.list',
    { limit: 20 },
    { events: ['file.*', 'org.*'], idOf: (row) => row.file_id },
  );
  const getAct = useAct('file.get', {
    onDone: (data) => {
      if (data.link !== null) {
        void platform.files.save({
          name: data.name,
          contentType: data.content_type,
          link: data.link,
        });
      }
    },
  });
  const [deletedName, setDeletedName] = useState<string | undefined>(undefined);
  const deleteAct = useAct('file.delete', {
    refresh: ['file.list', 'org.export_list'],
    onDone: (data) => setDeletedName(t('data.files.deleted', { name: data.name })),
  });

  return (
    <Card level={2} title={t('data.files.title')} note={t('data.files.sub')} anchor="files-card">
      <Stack gap={12}>
        <ActAnswer act={getAct} label={t('data.files.get')} />
        <ActAnswer act={deleteAct} label={t('data.files.delete')} done={deletedName} />
        <ListReading read={list} empty={<Text tone="dim">{t('data.files.empty')}</Text>}>
          {(items: readonly FileRow[]) => (
            <Stack gap={8}>
              <Table
                label={t('data.files.title')}
                rows={items}
                keyOf={(row) => row.file_id}
                anchorOf={(row) => `file-${row.file_id}`}
                minWidth={560}
                columns={[
                  {
                    key: 'file',
                    head: t('data.files.col.file'),
                    share: 1.7,
                    cell: (row) => (
                      <Col gap={2}>
                        <Text size="small" weight={600} lines={1}>
                          {row.name}
                        </Text>
                        <Text size="tiny" tone="faint" lines={1}>
                          {row.content_type}
                        </Text>
                      </Col>
                    ),
                  },
                  {
                    key: 'kind',
                    head: t('data.files.col.kind'),
                    share: 0.75,
                    cell: (row) => <Tag>{t(fileKindWords[row.kind])}</Tag>,
                  },
                  {
                    key: 'size',
                    head: t('data.files.col.size'),
                    share: 0.65,
                    numeric: true,
                    cell: (row) => (
                      <Text size="small" face="mono">
                        {formatSize(row.size_bytes, t, format)}
                      </Text>
                    ),
                  },
                  {
                    key: 'made',
                    head: t('data.files.col.made'),
                    share: 0.9,
                    cell: (row) => <Text size="small">{format.dateTime(row.created_at)}</Text>,
                  },
                  {
                    key: 'action',
                    head: t('data.files.col.action'),
                    share: 1.1,
                    quiet: true,
                    cell: (row) => (
                      <Row gap={4}>
                        {row.state === 'ready' ? (
                          <ActButton
                            act={getAct}
                            input={{ file_id: row.file_id }}
                            label={t('data.files.get')}
                            name={t('data.files.get_one', { name: row.name })}
                            size="small"
                            anchor={`file-get-${row.file_id}`}
                            elsewhere
                          />
                        ) : null}
                        <ActButton
                          act={deleteAct}
                          input={{ file_id: row.file_id }}
                          label={t('data.files.delete')}
                          name={t('data.files.delete_one', { name: row.name })}
                          size="small"
                          kind="ghost"
                          anchor={`file-delete-${row.file_id}`}
                          elsewhere
                        />
                      </Row>
                    ),
                  },
                ]}
              />
            </Stack>
          )}
        </ListReading>
      </Stack>
    </Card>
  );
}

export function EventsSection() {
  const { t, format } = useWords();
  const cursor = useRead('event.cursor_get', {}, { events: [] });
  const [afterInput, setAfterInput] = useState('0');
  const [appliedAfter, setAppliedAfter] = useState<number>(0);

  const events = useRead('event.list', { after: appliedAfter, limit: 20 }, { events: [] });
  const parsed = /^\d+$/.test(afterInput.trim()) ? Number(afterInput.trim()) : null;

  return (
    <Card level={2} title={t('data.events.title')} anchor="events-card">
      <Stack gap={12}>
        <Reading read={cursor}>
          {(data) => (
            <Row wrap justify="spread" gap={8}>
              <Text size="small" weight={600}>
                {t('data.events.newest')}
              </Text>
              <Text size="small" face="mono" anchor="events-newest-cursor">
                {format.number(data.cursor)}
              </Text>
            </Row>
          )}
        </Reading>
        <Text size="tiny" tone="faint">
          {t('data.events.kept')}
        </Text>
        <Row wrap align="end" gap={8}>
          <Field label={t('data.events.after')}>
            <Input value={afterInput} onChange={setAfterInput} anchor="events-after-input" maxLength={12} />
          </Field>
          <Button
            label={t('data.events.load')}
            size="small"
            anchor="events-load-button"
            disabled={parsed === null}
            call={{ operation: 'event.list', input: { after: parsed ?? 0, limit: 20 } }}
            onPress={() => {
              if (parsed !== null) setAppliedAfter(parsed);
            }}
          />
        </Row>

        <Reading read={events}>
          {(data) =>
            data.missed ? (
              <Note state="watch" title={data.text ?? t('data.events.missed')} anchor="events-missed" />
            ) : data.events.length === 0 ? (
              <Text size="small" tone="dim">
                {t('data.events.empty')}
              </Text>
            ) : (
              <Stack gap={8}>
                <Stack gap={4}>
                  {data.events.map((event) => (
                    <Row key={event.number} wrap gap={12} anchor={`event-row-${event.number}`}>
                      <Text size="tiny" face="mono">
                        {format.number(event.number)}
                      </Text>
                      <Text size="tiny" face="mono" tone="faint">
                        {format.time(event.at)}
                      </Text>
                      <Text size="small" face="mono" weight={600}>
                        {event.name}
                      </Text>
                      {event.placeholder === null ? null : (
                        <Text size="tiny" tone="faint">
                          {t('data.events.placeholder')}
                        </Text>
                      )}
                    </Row>
                  ))}
                </Stack>
                {data.more ? (
                  <Row>
                    <Button
                      label={t('data.events.show_more')}
                      size="small"
                      anchor="events-load-more"
                      onPress={() => {
                        setAfterInput(String(data.cursor));
                        setAppliedAfter(data.cursor);
                      }}
                    />
                  </Row>
                ) : null}
              </Stack>
            )
          }
        </Reading>
      </Stack>
    </Card>
  );
}
