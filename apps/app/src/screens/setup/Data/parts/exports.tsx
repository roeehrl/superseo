/** Exports, repeating export schedules, and metric.export. Chapter 18b section 3.5. */
import { type ExportFormat, type ExportWindowDays, exportRecords } from '@superseo/api-contract/ops/main/org';
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  DateInput,
  Field,
  Input,
  isMoment,
  Row,
  Select,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { useState } from 'react';

const { useRead, useReadPages, useAct } = screenHooks('Data');

type ExportRow = DataOf<'main', 'org.export_list'>['items'][number];
type ScheduleRow = DataOf<'main', 'org.export_schedule_list'>['items'][number];
type RecordName = NonNullable<
  Parameters<ReturnType<typeof useAct<'org.export_start'>>['act']>[0]['records']
>[number];

const stateWords = {
  preparing: 'data.exports.state.preparing',
  ready: 'data.exports.state.ready',
  failed: 'data.exports.state.failed',
  deleted: 'data.exports.state.deleted',
} as const satisfies Record<ExportRow['state'], string>;

const everyWords = {
  day: 'data.exports.schedules.every.day',
  week: 'data.exports.schedules.every.week',
  month: 'data.exports.schedules.every.month',
} as const satisfies Record<ScheduleRow['every'], string>;

const formatWords = {
  csv: 'data.exports.format.csv',
  json: 'data.exports.format.json',
  jsonl: 'data.exports.format.jsonl',
} as const satisfies Record<ExportFormat, string>;

const windowDaysValues = [7, 28, 90, 365] as const satisfies readonly ExportWindowDays[];
type ScheduleRange = 'all' | `${ExportWindowDays}` | 'from';

const windowDaysOf = (range: ScheduleRange): ExportWindowDays | null => {
  if (range === '7') return 7;
  if (range === '28') return 28;
  if (range === '90') return 90;
  if (range === '365') return 365;
  return null;
};

const scheduleWindowLabel = (
  holds: ScheduleRow['holds'],
  t: ReturnType<typeof useWords>['t'],
  format: ReturnType<typeof useWords>['format'],
): string => {
  if (holds.window_days !== null) {
    return t('data.exports.schedules.window.days', { count: holds.window_days });
  }
  if (holds.from !== null) {
    return t('data.exports.schedules.window.since', { date: format.date(holds.from) });
  }
  return t('data.exports.schedules.window.all');
};

const validRecordSet = new Set<string>(exportRecords);

const parseRecords = (raw: string): string[] =>
  raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

export function ExportsSection() {
  const { t, format } = useWords();
  const { platform } = useEngine();

  const exportsList = useReadPages(
    'org.export_list',
    { limit: 20 },
    { events: ['org.*', 'file.*'], idOf: (row) => row.file_id },
  );
  const schedulesList = useReadPages(
    'org.export_schedule_list',
    { limit: 20 },
    { events: ['org.*'], idOf: (row) => row.schedule_id },
  );

  const [numbersFormat, setNumbersFormat] = useState<'csv' | 'json'>('csv');
  const [askNumbers, setAskNumbers] = useState(false);
  const numbersRead = useRead('metric.export', askNumbers ? { format: numbersFormat } : null, { events: [] });

  const [recordsText, setRecordsText] = useState('products, drafts');
  const [exportName, setExportName] = useState('');
  const [exportFormat, setExportFormat] = useState<ExportFormat>('json');
  const [scheduleEvery, setScheduleEvery] = useState<ScheduleRow['every']>('week');
  const [scheduleRange, setScheduleRange] = useState<ScheduleRange>('all');
  const [scheduleFrom, setScheduleFrom] = useState('');

  const startAct = useAct('org.export_start', {
    refresh: ['org.export_list', 'file.list'],
    onDone: () => setExportName(''),
  });
  const scheduleAct = useAct('org.export_schedule_set', {
    refresh: ['org.export_schedule_list', 'org.export_list'],
  });
  const fileGet = useAct('file.get', {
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

  const parsedRecords = parseRecords(recordsText);
  const invalidRecords = parsedRecords.filter((name) => !validRecordSet.has(name));
  const records = parsedRecords.filter((name): name is RecordName => validRecordSet.has(name));
  const uniqueRecords = [...new Set(records)];
  const recordsValid = uniqueRecords.length > 0 && invalidRecords.length === 0;
  const csvTooMany = exportFormat === 'csv' && uniqueRecords.length > 1;
  const selectedWindowDays = windowDaysOf(scheduleRange);
  const scheduleFromValid = scheduleRange !== 'from' || isMoment('date', scheduleFrom);
  const scheduleFromInvalid =
    scheduleRange === 'from' && scheduleFrom.trim() !== '' && !isMoment('date', scheduleFrom);

  return (
    <Card level={2} title={t('data.exports.title')} anchor="exports-card">
      <Stack gap={16}>
        <Row wrap gap={8} align="end">
          <Field label={t('data.exports.numbers.format')}>
            <Select
              label={t('data.exports.numbers.format')}
              closeLabel={t('answer.close')}
              value={numbersFormat}
              options={[
                { value: 'csv' as const, label: t('data.exports.format.csv') },
                { value: 'json' as const, label: t('data.exports.format.json') },
              ]}
              anchor="metric-export-format"
              onChange={(next) => {
                setNumbersFormat(next);
                setAskNumbers(false);
              }}
            />
          </Field>
          <Button
            label={t('data.exports.numbers.action')}
            size="small"
            icon="download"
            anchor="metric-export-button"
            call={{ operation: 'metric.export', input: { format: numbersFormat } }}
            onPress={() => {
              if (askNumbers) numbersRead.retry();
              else setAskNumbers(true);
            }}
          />
        </Row>
        <Reading read={numbersRead}>
          {(data) => (
            <Row wrap gap={8} align="center">
              <Text size="small" tone="dim">
                {t('data.exports.numbers.done')}
              </Text>
              <Button
                label={data.name}
                size="small"
                kind="ink"
                anchor="metric-export-download"
                onPress={() => {
                  void platform.files.save({
                    name: data.name,
                    contentType: data.content_type,
                    link: data.link,
                  });
                }}
              />
            </Row>
          )}
        </Reading>

        <ActAnswer act={startAct} label={t('data.exports.form.start')} done={t('data.exports.started')} />
        <ActAnswer act={fileGet} label={t('data.exports.get')} />

        <ListReading read={exportsList} empty={<Text tone="dim">{t('data.exports.empty')}</Text>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('data.exports.title')}
                rows={items}
                keyOf={(row) => row.file_id}
                anchorOf={(row) => `export-${row.file_id}`}
                columns={[
                  {
                    key: 'what',
                    head: t('data.exports.col.what'),
                    cell: (row) => (
                      <Col gap={2}>
                        <Text size="small" weight={600} lines={1}>
                          {row.name}
                        </Text>
                        {row.schedule === null ? null : (
                          <Text size="tiny" tone="faint">
                            {row.schedule.name}
                          </Text>
                        )}
                      </Col>
                    ),
                  },
                  {
                    key: 'format',
                    head: t('data.exports.col.format'),
                    cell: (row) => <Tag>{row.format === null ? '—' : t(formatWords[row.format])}</Tag>,
                  },
                  {
                    key: 'when',
                    head: t('data.exports.col.when'),
                    cell: (row) => <Text size="small">{format.dateTime(row.created_at)}</Text>,
                  },
                  {
                    key: 'state',
                    head: t('data.exports.col.state'),
                    cell: (row) => (
                      <Chip state={row.state === 'failed' ? 'foul' : row.state === 'ready' ? 'fair' : 'sea'}>
                        {t(stateWords[row.state])}
                      </Chip>
                    ),
                  },
                  {
                    key: 'action',
                    head: t('data.exports.col.action'),
                    quiet: true,
                    cell: (row) =>
                      row.state === 'ready' ? (
                        <ActButton
                          act={fileGet}
                          input={{ file_id: row.file_id }}
                          label={t('data.exports.get')}
                          size="small"
                          anchor={`export-get-${row.file_id}`}
                          elsewhere
                        />
                      ) : row.state === 'failed' ? (
                        <ActButton
                          act={startAct}
                          input={{ file_id: row.file_id }}
                          label={t('data.exports.retry')}
                          size="small"
                          anchor={`export-retry-${row.file_id}`}
                          elsewhere
                        />
                      ) : null,
                  },
                ]}
              />
            </Stack>
          )}
        </ListReading>

        <Stack gap={8} anchor="export-form">
          <Text size="small" weight={600}>
            {t('data.exports.form.title')}
          </Text>
          <Row wrap align="end" gap={12}>
            <Field label={t('data.exports.form.name')}>
              <Input value={exportName} onChange={setExportName} anchor="export-name" maxLength={120} />
            </Field>
            <Field
              label={t('data.exports.form.records')}
              hint={t('data.exports.form.records_hint')}
              error={
                invalidRecords.length === 0
                  ? undefined
                  : t('data.exports.form.records_invalid', { names: invalidRecords.join(', ') })
              }
            >
              <Input value={recordsText} onChange={setRecordsText} anchor="export-records" maxLength={500} />
            </Field>
            <Field
              label={t('data.exports.form.format')}
              error={csvTooMany ? t('data.exports.form.csv_single_only') : undefined}
            >
              <Select
                label={t('data.exports.form.format')}
                closeLabel={t('answer.close')}
                value={exportFormat}
                options={[
                  { value: 'json' as const, label: t('data.exports.format.json') },
                  { value: 'jsonl' as const, label: t('data.exports.format.jsonl') },
                  { value: 'csv' as const, label: t('data.exports.format.csv') },
                ]}
                anchor="export-format"
                onChange={setExportFormat}
              />
            </Field>
            <ActButton
              act={startAct}
              input={{
                records: uniqueRecords,
                format: exportFormat,
                ...(exportName.trim() === '' ? {} : { name: exportName.trim() }),
              }}
              label={t('data.exports.form.start')}
              kind="ink"
              size="small"
              anchor="export-start"
              disabled={!recordsValid || csvTooMany}
              elsewhere
            />
          </Row>
          <Row wrap align="end" gap={12}>
            <Field label={t('data.exports.schedules.every')}>
              <Select
                label={t('data.exports.schedules.every')}
                closeLabel={t('answer.close')}
                value={scheduleEvery}
                options={[
                  { value: 'day' as const, label: t('data.exports.schedules.every.day') },
                  { value: 'week' as const, label: t('data.exports.schedules.every.week') },
                  { value: 'month' as const, label: t('data.exports.schedules.every.month') },
                ]}
                anchor="export-schedule-every"
                onChange={setScheduleEvery}
              />
            </Field>
            <Field label={t('data.exports.schedules.window.label')}>
              <Select
                label={t('data.exports.schedules.window.label')}
                closeLabel={t('answer.close')}
                value={scheduleRange}
                options={[
                  { value: 'all' as const, label: t('data.exports.schedules.window.all') },
                  ...windowDaysValues.map((days) => ({
                    value: `${days}` as const,
                    label: t('data.exports.schedules.window.days', { count: days }),
                  })),
                  { value: 'from' as const, label: t('data.exports.schedules.window.from') },
                ]}
                anchor="export-schedule-window"
                onChange={setScheduleRange}
              />
            </Field>
            {scheduleRange === 'from' ? (
              <Field
                label={t('data.exports.schedules.window.from_label')}
                error={scheduleFromInvalid ? t('data.exports.schedules.window.from_invalid') : undefined}
              >
                <DateInput value={scheduleFrom} onChange={setScheduleFrom} anchor="export-schedule-from" />
              </Field>
            ) : null}
            <ActButton
              act={scheduleAct}
              input={{
                records: uniqueRecords,
                format: exportFormat,
                every: scheduleEvery,
                ...(selectedWindowDays === null ? {} : { window_days: selectedWindowDays }),
                ...(scheduleRange === 'from' && scheduleFromValid ? { from: scheduleFrom } : {}),
                ...(exportName.trim() === '' ? {} : { name: exportName.trim() }),
              }}
              label={t('data.exports.schedules.add')}
              size="small"
              anchor="export-schedule-add"
              disabled={!recordsValid || csvTooMany || !scheduleFromValid}
              done={t('data.exports.schedules.saved')}
            />
          </Row>
        </Stack>

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('data.exports.schedules.title')}
          </Text>
          <ListReading
            read={schedulesList}
            empty={
              <Text size="small" tone="dim">
                {t('data.exports.schedules.empty')}
              </Text>
            }
          >
            {(items) => (
              <Stack gap={8}>
                {items.map((schedule) => (
                  <Row
                    key={schedule.schedule_id}
                    justify="spread"
                    wrap
                    gap={8}
                    anchor={`export-schedule-${schedule.schedule_id}`}
                  >
                    <Col gap={2}>
                      <Row gap={8} wrap>
                        <Text size="small" weight={600}>
                          {schedule.name}
                        </Text>
                        <Tag>{t(everyWords[schedule.every])}</Tag>
                        <Tag>{t(formatWords[schedule.format])}</Tag>
                        <Tag>{scheduleWindowLabel(schedule.holds, t, format)}</Tag>
                      </Row>
                      <Text size="tiny" tone="faint">
                        {t('data.exports.schedules.next', { at: format.dateTime(schedule.next_run_at) })}
                        {schedule.last_run_at === null
                          ? ''
                          : ` · ${t('data.exports.schedules.last', { at: format.dateTime(schedule.last_run_at) })}`}
                      </Text>
                    </Col>
                    <ActButton
                      act={scheduleAct}
                      input={{ schedule_id: schedule.schedule_id, end: true }}
                      label={t('data.exports.schedules.end_one', { name: schedule.name })}
                      size="small"
                      kind="ghost"
                      anchor={`export-schedule-end-${schedule.schedule_id}`}
                      done={t('data.exports.schedules.ended')}
                    />
                  </Row>
                ))}
              </Stack>
            )}
          </ListReading>
        </Stack>
      </Stack>
    </Card>
  );
}
