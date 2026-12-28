/** Section 04: Route change history and version comparison modal. Chapter 18b section 5.9. */
import { ListReading, Reading } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  type Column,
  Del,
  Empty,
  Facts,
  Field,
  Input,
  Ins,
  Link,
  Modal,
  Row,
  Segments,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import {
  changeWords,
  formatDeadline,
  type RouteDetail,
  type RouteHistoryItem,
  routeKindWords,
  tierWords,
} from './routes.ts';

const { useRead, useReadPages, useParams, useGo } = screenHooks('AdminRoutes');

function ChangeList({ item }: { item: RouteHistoryItem }) {
  const { t } = useWords();
  if (item.changes.length === 0) {
    return (
      <Text size="small" tone="faint">
        {t('adminRoutes.history.none_before')}
      </Text>
    );
  }
  return (
    <Stack gap={4}>
      {item.changes.map((chg, idx) => {
        const label =
          chg.what === 'pair'
            ? t('adminRoutes.history.change_pair', { n: (chg.place ?? 0) + 1 })
            : t(changeWords[chg.what]);
        return (
          <Row key={`${chg.what}-${chg.place ?? idx}`} wrap gap={6}>
            <Text size="small" weight={500}>
              {label}
            </Text>
            {chg.before === null ? null : <Del>{chg.before}</Del>}
            {chg.after === null ? null : <Ins>{chg.after}</Ins>}
          </Row>
        );
      })}
    </Stack>
  );
}

export function HistoryCard({ selectedTask }: { selectedTask: string | null }) {
  const { t, format } = useWords();
  const [, setParams] = useParams();
  const go = useGo();
  const [scope, setScope] = useState<'all' | 'task'>('all');

  const effectiveTask = scope === 'task' && selectedTask !== null ? selectedTask : undefined;
  const list = useReadPages(
    'model.route_history',
    {
      limit: 20,
      ...(effectiveTask === undefined ? {} : { task: effectiveTask as RouteDetail['task']['task'] }),
    },
    { events: [] },
  );

  const columns: readonly Column<RouteHistoryItem>[] = [
    {
      key: 'when',
      head: t('adminRoutes.history.col_when'),
      share: 1.05,
      cell: (item) => (
        <Stack gap={2}>
          <Text size="small" weight={500}>
            {format.dateTime(item.created_at)}
          </Text>
          {item.changed_by === null ? null : (
            <Text size="tiny" tone="faint">
              {item.changed_by}
            </Text>
          )}
        </Stack>
      ),
    },
    {
      key: 'task',
      head: t('adminRoutes.history.col_task'),
      share: 1.65,
      cell: (item) => (
        <Text face="mono" size="small">
          {item.task}
        </Text>
      ),
    },
    {
      key: 'changes',
      head: t('adminRoutes.history.col_changes'),
      share: 1.4,
      cell: (item) => <ChangeList item={item} />,
    },
    {
      key: 'gate',
      head: t('adminRoutes.history.col_gate'),
      share: 1.05,
      cell: (item) => {
        if (item.rolled_back !== null) {
          return (
            <Chip state="foul">
              {item.rolled_back.to_version === null
                ? t('adminRoutes.history.rolled_back_platform')
                : t('adminRoutes.history.rolled_back', { version: item.rolled_back.to_version })}
            </Chip>
          );
        }
        if (item.override !== null) {
          return (
            <Text size="small" tone="watch">
              {t('adminRoutes.history.gate_override', { reason: item.override.reason })}
            </Text>
          );
        }
        if (item.gate !== null) {
          return item.gate.passed ? (
            <Chip state="fair">{t('adminRoutes.history.gate_passed', { cases: item.gate.cases })}</Chip>
          ) : (
            <Chip state="foul">
              {t('adminRoutes.history.gate_failed', { count: item.gate.must_pass_failures })}
            </Chip>
          );
        }
        return (
          <Text size="small" tone="faint">
            {t('adminRoutes.history.gate_none')}
          </Text>
        );
      },
    },
    {
      key: 'version',
      head: t('adminRoutes.history.col_version'),
      cell: (item) => (
        <Tag>
          {item.compared_with === null ? `v${item.version}` : `v${item.compared_with} → v${item.version}`}
        </Tag>
      ),
    },
    {
      key: 'actions',
      head: t('adminRoutes.history.col_actions'),
      quiet: true,
      cell: (item) => (
        <Row wrap gap={4}>
          <Button
            size="small"
            kind="ghost"
            label={t('adminRoutes.history.open_version', { version: item.version })}
            onPress={() => setParams({ task: item.task, version: item.version })}
          />
          {item.compared_with === null ? null : (
            <Button
              size="small"
              kind="ghost"
              label={t('adminRoutes.history.compare_pair', { a: item.compared_with, b: item.version })}
              onPress={() =>
                setParams({ task: item.task, version: item.version, compare: item.compared_with })
              }
            />
          )}
        </Row>
      ),
    },
  ];

  return (
    <Card
      level={2}
      title={t('adminRoutes.history.title')}
      anchor="history-card"
      actions={
        <Segments
          label={t('adminRoutes.history.scope_label')}
          value={scope}
          onChange={(next) => setScope(next)}
          options={[
            { value: 'all', label: t('adminRoutes.history.scope_all') },
            {
              value: 'task',
              label: t('adminRoutes.history.scope_task'),
              disabled: selectedTask === null,
            },
          ]}
        />
      }
      footer={
        <Link href={go.to('AdminRecords', { part: 'audit', group: 'model' })}>
          {t('adminRoutes.history.all_records')}
        </Link>
      }
    >
      <ListReading read={list} empty={<Empty icon="history">{t('adminRoutes.history.empty')}</Empty>}>
        {(items) => (
          <Table
            label={t('adminRoutes.history.title')}
            columns={columns}
            rows={items}
            keyOf={(item) => item.id}
            minWidth={940}
            anchorOf={(item) =>
              effectiveTask !== undefined || item.task === selectedTask
                ? `version-${item.version}`
                : `version-${item.task}-${item.version}`
            }
          />
        )}
      </ListReading>
    </Card>
  );
}

function VersionSummary({ version, item }: { version: number; item: RouteHistoryItem | undefined }) {
  const { t, format } = useWords();
  if (item === undefined) {
    return (
      <Stack gap={6}>
        <Text size="small" weight={600}>
          {t('adminRoutes.compare.side_heading', { version })}
        </Text>
        <Text size="small" tone="faint">
          {t('adminRoutes.compare.side_missing', { version })}
        </Text>
      </Stack>
    );
  }
  const d = formatDeadline(item.deadline_ms);
  return (
    <Stack gap={8}>
      <Text size="small" weight={600}>
        {t('adminRoutes.compare.side_heading', { version: item.version })}
      </Text>
      <Facts
        items={[
          {
            key: 'kind',
            term: t('adminRoutes.compare.side_kind'),
            value: t(routeKindWords[item.kind]),
          },
          {
            key: 'pairs',
            term: t('adminRoutes.compare.side_pairs'),
            value: (
              <Row wrap gap={4}>
                {item.pairs.map((pair) => (
                  <Tag key={`${pair.place}-${pair.provider}-${pair.model}`}>
                    {`${pair.provider_name} · ${pair.tier === null ? pair.model : t(tierWords[pair.tier])}`}
                  </Tag>
                ))}
              </Row>
            ),
          },
          {
            key: 'rules',
            term: t('adminRoutes.compare.side_rules'),
            value: t('adminRoutes.compare.rules_count', { count: item.rules.length }),
          },
          {
            key: 'deadline',
            term: t('adminRoutes.compare.side_deadline'),
            value:
              d.unit === 's'
                ? t('adminRoutes.tasks.seconds', { seconds: format.number(d.value) })
                : t('adminRoutes.tasks.ms', { ms: format.number(d.value) }),
          },
          {
            key: 'retries',
            term: t('adminRoutes.compare.side_retries'),
            value:
              item.retries === 0
                ? t('adminRoutes.tasks.retries_none')
                : t('adminRoutes.tasks.retries_value', { count: item.retries }),
          },
          {
            key: 'note',
            term: t('adminRoutes.compare.side_note'),
            value: item.note || t('adminRoutes.pairs.none_data'),
          },
        ]}
      />
    </Stack>
  );
}

export function CompareVersionsModal({
  task,
  version,
  compare,
  onClose,
}: {
  task: string;
  version: number | null;
  compare: number;
  onClose: () => void;
}) {
  const { t } = useWords();
  const [, setParams] = useParams();
  const [fromText, setFromText] = useState(String(compare));
  const [toText, setToText] = useState(version === null ? '' : String(version));

  useHold('dialog', true);

  const read = useRead(
    'model.route_history',
    version === null || version === compare
      ? null
      : {
          task: task as RouteDetail['task']['task'],
          versions: [Math.min(compare, version), Math.max(compare, version)],
        },
    { events: [] },
  );

  return (
    <Modal
      open
      title={t('adminRoutes.compare.title', { task })}
      closeLabel={t('adminRoutes.compare.close')}
      onClose={onClose}
      anchor="compare-modal"
      footer={<Button label={t('adminRoutes.compare.close')} onPress={onClose} />}
    >
      <Stack gap={12}>
        <Row wrap gap={8} align="end">
          <Field label={t('adminRoutes.compare.from')}>
            <Input value={fromText} anchor="compare-from" onChange={setFromText} />
          </Field>
          <Field label={t('adminRoutes.compare.to')}>
            <Input value={toText} anchor="compare-to" onChange={setToText} />
          </Field>
          <Button
            label={t('adminRoutes.compare.apply')}
            onPress={() => {
              const a = Number.parseInt(fromText, 10);
              const b = Number.parseInt(toText, 10);
              if (/^\d+$/.test(fromText.trim()) && /^\d+$/.test(toText.trim()) && a > 0 && b > 0 && a !== b) {
                setParams({ compare: a, version: b });
              }
            }}
          />
        </Row>
        {version === null || version === compare ? (
          <Text tone="dim">{t('adminRoutes.compare.empty')}</Text>
        ) : (
          <Reading read={read}>
            {(page) => {
              const low = Math.min(compare, version);
              const high = Math.max(compare, version);
              const fromItem = page.items.find((i) => i.version === low);
              const toItem = page.items.find((i) => i.version === high);
              const target = page.items.find((i) => i.changes.length > 0) ?? toItem ?? page.items[0];
              return (
                <Stack gap={16}>
                  <Row wrap gap={16} align="start">
                    <VersionSummary version={low} item={fromItem} />
                    <VersionSummary version={high} item={toItem} />
                  </Row>
                  <Stack gap={6}>
                    <Text size="small" weight={600}>
                      {t('adminRoutes.compare.changes_heading')}
                    </Text>
                    {target === undefined || target.changes.length === 0 ? (
                      <Text tone="dim">{t('adminRoutes.compare.no_diff')}</Text>
                    ) : (
                      <ChangeList item={target} />
                    )}
                  </Stack>
                </Stack>
              );
            }}
          </Reading>
        )}
      </Stack>
    </Modal>
  );
}
