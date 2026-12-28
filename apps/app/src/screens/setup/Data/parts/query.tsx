/** Read-only SQL query console, reporting tables, saved queries, history, and call preview. Chapter 18b section 3.5. */
import type { ObservabilityLevel, ObservabilitySubject } from '@superseo/api-contract/manifest/guardrails';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { toCsv } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Col,
  Field,
  Input,
  MainAside,
  Note,
  Row,
  Stack,
  Table,
  Tag,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

const { useRead, useReadPages, useAct } = screenHooks('Data');

type QueryResult = DataOf<'main', 'org.query_run'>;

const obsLevelWords = {
  outcomes: 'data.query.tables.level.outcomes',
  summaries: 'data.query.tables.level.summaries',
  read: 'data.query.tables.level.read',
  full: 'data.query.tables.level.full',
} as const satisfies Record<ObservabilityLevel, string>;

const obsSubjectWords = {
  safety_layers: 'data.query.tables.subject.safety_layers',
  run_trace: 'data.query.tables.subject.run_trace',
  base_instructions: 'data.query.tables.subject.base_instructions',
  playbooks: 'data.query.tables.subject.playbooks',
  shared_knowledge: 'data.query.tables.subject.shared_knowledge',
  platform_learning: 'data.query.tables.subject.platform_learning',
  evaluations: 'data.query.tables.subject.evaluations',
  model_routes: 'data.query.tables.subject.model_routes',
} as const satisfies Record<ObservabilitySubject, string>;

const cellText = (value: unknown): string => {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
};

export function QuerySection() {
  const { t, format } = useWords();
  const { platform } = useEngine();

  const [sql, setSql] = useState('');
  const [tableFilter, setTableFilter] = useState('');
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [saveName, setSaveName] = useState('');
  const [editingQueryId, setEditingQueryId] = useState<string | undefined>(undefined);
  const [showCall, setShowCall] = useState(false);
  const [lastResult, setLastResult] = useState<QueryResult | null>(null);
  const [lastRunSql, setLastRunSql] = useState<string | null>(null);

  useHold('dirty', sql.trim() !== '' && sql.trim() !== lastRunSql);

  const meta = useReadPages('org.query_list', { limit: 20 }, { events: ['org.*'] });
  const opMeta = useRead('mcp.operation_get', showCall ? { name: 'org.query_run' } : null, { events: [] });
  const runAct = useAct('org.query_run', {
    refresh: ['org.query_list'],
    onDone: (data, input) => {
      setLastResult(data);
      setLastRunSql(input.sql.trim());
    },
  });
  const saveAct = useAct('org.query_save', {
    refresh: ['org.query_list'],
    onDone: () => {
      setSaveName('');
      setEditingQueryId(undefined);
    },
  });
  const removeAct = useAct('org.query_remove', {
    refresh: ['org.query_list'],
  });

  const commonRead = {
    readAt: meta.readAt,
    placeholder: meta.placeholder,
    outside: meta.outside,
    part: meta.part,
    isKept: meta.isKept,
    notRefreshed: meta.notRefreshed,
    retry: meta.retry,
  };
  const metaRead: Read<typeof meta.beside> =
    meta.state === 'ready'
      ? { ...commonRead, state: 'ready', data: meta.beside, refusal: null, fault: null }
      : meta.state === 'refused' && meta.refusal !== null
        ? { ...commonRead, state: 'refused', data: null, refusal: meta.refusal, fault: null }
        : meta.state === 'failed' && meta.fault !== null
          ? { ...commonRead, state: 'failed', data: null, refusal: null, fault: meta.fault }
          : { ...commonRead, state: 'loading', data: null, refusal: null, fault: null };

  const saved = meta.beside?.saved ?? [];

  return (
    <Card
      level={2}
      title={t('data.query.title')}
      anchor="query-card"
      actions={<Chip state="plain">{t('data.query.readonly')}</Chip>}
      footer={
        <Text size="small" tone="dim">
          {t('data.query.foot')}
        </Text>
      }
    >
      <MainAside
        width="narrow"
        aside={
          <Stack gap={16}>
            <Stack gap={8}>
              <Field label={t('data.query.tables.label')}>
                <Input
                  value={tableFilter}
                  onChange={setTableFilter}
                  placeholder={t('data.query.tables.search')}
                  anchor="query-table-search"
                />
              </Field>
              <Reading read={metaRead}>
                {(beside) => {
                  const tables = beside?.tables ?? [];
                  const filteredTables = tables.filter((table) =>
                    table.name.toLowerCase().includes(tableFilter.trim().toLowerCase()),
                  );
                  return filteredTables.length === 0 ? (
                    <Text size="small" tone="dim">
                      {t('data.query.tables.empty')}
                    </Text>
                  ) : (
                    <ScrollView style={{ maxHeight: 280 }}>
                      <Stack gap={4}>
                        {filteredTables.map((table) => {
                          const isOpen = selectedTable === table.name;
                          return (
                            <Stack key={table.name} gap={4}>
                              <Row justify="spread" gap={8}>
                                <Button
                                  label={table.name}
                                  size="small"
                                  kind="ghost"
                                  anchor={`table-${table.name}`}
                                  onPress={() => setSelectedTable(isOpen ? null : table.name)}
                                />
                                <Text size="tiny" face="mono" tone="faint">
                                  {format.number(table.row_count)}
                                </Text>
                              </Row>
                              {isOpen ? (
                                <Col gap={2}>
                                  <Text size="tiny" tone="dim">
                                    {table.what}
                                  </Text>
                                  {table.columns.map((column) => (
                                    <Row key={column.name} justify="spread" gap={8}>
                                      <Text size="tiny" face="mono">
                                        {column.name}
                                      </Text>
                                      <Text size="tiny" tone="faint">
                                        {column.hidden === null
                                          ? column.type
                                          : t('data.query.tables.hidden', {
                                              subject: t(obsSubjectWords[column.hidden.subject]),
                                              level: t(obsLevelWords[column.hidden.level_needed]),
                                            })}
                                      </Text>
                                    </Row>
                                  ))}
                                </Col>
                              ) : null}
                            </Stack>
                          );
                        })}
                      </Stack>
                    </ScrollView>
                  );
                }}
              </Reading>
            </Stack>

            <Stack gap={8}>
              <Text size="small" weight={600}>
                {t('data.query.saved.title')}
              </Text>
              {saved.length === 0 ? (
                <Text size="small" tone="dim">
                  {t('data.query.saved.empty')}
                </Text>
              ) : (
                saved.map((item) => (
                  <Row
                    key={item.query_id}
                    justify="spread"
                    wrap
                    gap={8}
                    anchor={`saved-query-${item.query_id}`}
                  >
                    <Text size="small" weight={600}>
                      {item.name}
                    </Text>
                    <Row gap={4}>
                      <Button
                        label={t('data.query.saved.load')}
                        size="small"
                        kind="ghost"
                        anchor={`load-query-${item.query_id}`}
                        onPress={() => {
                          setSql(item.sql);
                          setSaveName(item.name);
                          setEditingQueryId(item.query_id);
                        }}
                      />
                      <ActButton
                        act={removeAct}
                        input={{ query_id: item.query_id }}
                        label={t('data.query.saved.remove_one', { name: item.name })}
                        size="small"
                        kind="ghost"
                        anchor={`remove-query-${item.query_id}`}
                        elsewhere
                      />
                    </Row>
                  </Row>
                ))
              )}
              <ActAnswer
                act={removeAct}
                label={t('data.query.saved.remove')}
                done={t('data.query.saved.removed')}
              />
            </Stack>

            <Stack gap={8}>
              <Text size="small" weight={600}>
                {t('data.query.history.title')}
              </Text>
              {meta.items.length === 0 ? (
                <Text size="small" tone="dim">
                  {t('data.query.history.empty')}
                </Text>
              ) : (
                <Stack gap={4}>
                  {meta.items.map((item) => (
                    <Row
                      key={item.id}
                      justify="spread"
                      gap={8}
                      align="center"
                      anchor={`history-query-${item.id}`}
                    >
                      <View style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
                        <Button
                          label={item.sql.length > 26 ? `${item.sql.slice(0, 26)}…` : item.sql}
                          size="small"
                          kind="ghost"
                          onPress={() => setSql(item.sql)}
                        />
                      </View>
                      <Text size="tiny" face="mono" tone={item.row_count === null ? 'foul' : 'faint'}>
                        {item.row_count === null
                          ? t('data.query.history.failed')
                          : t('data.query.history.rows', { count: item.row_count })}
                      </Text>
                    </Row>
                  ))}
                  {meta.hasMore ? (
                    <Row>
                      <Button
                        label={t('data.query.history.show_more')}
                        size="small"
                        kind="ghost"
                        anchor="query-history-more"
                        busy={meta.isReadingMore}
                        onPress={meta.more}
                      />
                    </Row>
                  ) : null}
                </Stack>
              )}
            </Stack>
          </Stack>
        }
      >
        <Stack gap={12}>
          <Field label={t('data.query.sql.label')}>
            <Textarea
              value={sql}
              onChange={setSql}
              placeholder={t('data.query.sql.placeholder')}
              anchor="query-sql"
              rows={6}
            />
          </Field>

          <Row wrap gap={8} align="end">
            <ActButton
              act={runAct}
              input={{ sql: sql.trim() }}
              label={t('data.query.run')}
              kind="ink"
              icon="play"
              anchor="query-run"
              disabled={sql.trim() === ''}
              elsewhere
            />
            <Field label={t('data.query.save.name')}>
              <Input
                value={saveName}
                onChange={setSaveName}
                placeholder={t('data.query.save.name_placeholder')}
                anchor="query-save-name"
                maxLength={120}
              />
            </Field>
            <ActButton
              act={saveAct}
              input={{
                ...(editingQueryId === undefined ? {} : { query_id: editingQueryId }),
                name: saveName.trim(),
                sql: sql.trim(),
              }}
              label={t('data.query.save.action')}
              size="small"
              anchor="query-save"
              disabled={saveName.trim() === '' || sql.trim() === ''}
              done={t('data.query.save.done')}
            />
            <Button
              label={t('data.query.result.as_call')}
              size="small"
              kind="ghost"
              anchor="query-show-call"
              onPress={() => setShowCall((open) => !open)}
            />
            {lastResult !== null && lastResult.rows.length > 0 ? (
              <Button
                label={t('data.query.result.csv')}
                size="small"
                icon="download"
                anchor="query-download-csv"
                onPress={() => {
                  void platform.files.save({
                    name: 'query-result.csv',
                    contentType: 'text/csv',
                    text: toCsv([lastResult.columns, ...lastResult.rows.map((row) => row.map(cellText))]),
                  });
                }}
              />
            ) : null}
          </Row>

          <ActAnswer act={runAct} label={t('data.query.run')} />

          {showCall ? (
            <Reading read={opMeta}>
              {(op) => (
                <Note state="plain" title={t('data.query.call.title')} anchor="query-call-note">
                  <Text size="small" face="mono">
                    {t('data.query.call.meta', {
                      method: op.method,
                      path: op.path,
                      effect: op.effect,
                      release: op.release,
                    })}
                  </Text>
                </Note>
              )}
            </Reading>
          ) : null}

          {lastResult === null ? null : lastResult.failure !== null ? (
            <Note
              state="foul"
              anchor="query-failure"
              title={
                lastResult.failure.reason === 'invalid'
                  ? t('data.query.result.nothing_ran')
                  : lastResult.failure.text
              }
            >
              <Text size="small">{lastResult.failure.text}</Text>
            </Note>
          ) : (
            <Stack gap={8}>
              <Row wrap gap={8}>
                <Tag>
                  {t('data.query.result.meta', {
                    rows: t('data.query.tables.rows', {
                      count: lastResult.row_count ?? lastResult.rows.length,
                    }),
                    ms: format.number(lastResult.duration_ms),
                    scanned: format.number(lastResult.rows_scanned),
                  })}
                </Tag>
              </Row>
              {lastResult.is_cut ? (
                <Note
                  state="watch"
                  title={t('data.query.result.cut', { how: lastResult.how_to_narrow ?? '' })}
                />
              ) : null}
              {lastResult.hidden.length === 0 ? null : (
                <Note
                  state="plain"
                  title={t('data.query.result.hidden', {
                    cols: lastResult.hidden.map((col) => `${col.table}.${col.column}`).join(', '),
                  })}
                />
              )}
              {lastResult.rows.length === 0 ? (
                <Text tone="dim">{t('data.query.result.empty')}</Text>
              ) : (
                <Stack gap={4}>
                  <Table
                    label={t('data.query.title')}
                    rows={lastResult.rows.map((cells, index) => ({
                      id: String(index),
                      cells: cells.map(cellText),
                    }))}
                    keyOf={(row) => row.id}
                    anchorOf={(row) => `result-row-${row.id}`}
                    columns={lastResult.columns.map((head, colIndex) => ({
                      key: String(colIndex),
                      head,
                      cell: (row: { id: string; cells: string[] }) => row.cells[colIndex] ?? '',
                    }))}
                  />
                </Stack>
              )}
            </Stack>
          )}
          {lastResult === null ? (
            <Stack anchor="result-row-0">
              <Text size="small" tone="dim">
                {t('data.query.result.not_run_yet')}
              </Text>
            </Stack>
          ) : null}
        </Stack>
      </MainAside>
    </Card>
  );
}
