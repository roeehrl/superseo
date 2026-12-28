/** Section 01: Tasks and their routes table. Chapter 18b section 5.9. */
import { screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  type Column,
  Empty,
  Link,
  Note,
  Row,
  Segments,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import {
  formatDeadline,
  type RouteShow,
  routeKindNoteWords,
  routeKindTone,
  routeKindWords,
  type TaskEntry,
  type TaskList,
  tierWords,
} from './routes.ts';

const { useParams, useGo } = screenHooks('AdminRoutes');

export function TasksCard({
  data,
  show,
  selectedTask,
  onSelectTask,
}: {
  data: TaskList;
  show: RouteShow;
  selectedTask: string | null;
  onSelectTask: (task: string) => void;
}) {
  const { t, format } = useWords();
  const [, setParams] = useParams();
  const go = useGo();
  const { tasks, counts } = data;

  const filterOptions = [
    {
      value: 'most_used' as const,
      label: t('adminRoutes.filter.most_used', { count: Math.min(9, counts.all) }),
    },
    { value: 'all' as const, label: t('adminRoutes.filter.all', { count: counts.all }) },
    {
      value: 'starting_guess' as const,
      label: t('adminRoutes.filter.starting_guess', { count: counts.starting_guess }),
    },
    { value: 'tuned' as const, label: t('adminRoutes.filter.tuned', { count: counts.tuned }) },
    { value: 'in_shadow' as const, label: t('adminRoutes.filter.in_shadow', { count: counts.in_shadow }) },
  ];

  const columns: readonly Column<TaskEntry>[] = [
    {
      key: 'task',
      head: t('adminRoutes.tasks.col_task'),
      share: 1.9,
      cell: (entry) => (
        <Stack gap={2}>
          <Text face="mono" weight={600}>
            {entry.task}
          </Text>
          <Text size="tiny" tone="dim">
            {entry.does}
          </Text>
        </Stack>
      ),
    },
    {
      key: 'chosen',
      head: t('adminRoutes.tasks.col_chosen'),
      share: 1.0,
      cell: (entry) =>
        entry.route === null ? (
          <Chip state="foul">{t('adminRoutes.state.none')}</Chip>
        ) : (
          <Stack gap={2}>
            <Chip state={routeKindTone[entry.route.kind]}>{t(routeKindWords[entry.route.kind])}</Chip>
            <Text size="tiny" tone="dim">
              {t(routeKindNoteWords[entry.route.kind])}
            </Text>
          </Stack>
        ),
    },
    {
      key: 'pairs',
      head: t('adminRoutes.tasks.col_pairs'),
      share: 1.9,
      cell: (entry) =>
        entry.route === null || entry.route.pairs.length === 0 ? (
          <Text size="small" tone="faint">
            {t('adminRoutes.state.none')}
          </Text>
        ) : (
          <Row wrap gap={4}>
            {entry.route.pairs.map((pair) => (
              <Tag
                key={`${pair.place}-${pair.provider}-${pair.model}`}
                look={pair.skipped ? 'land' : 'plain'}
              >
                {`${pair.provider_name} · ${pair.tier === null ? pair.model : t(tierWords[pair.tier])}`}
              </Tag>
            ))}
          </Row>
        ),
    },
    {
      key: 'deadline',
      head: t('adminRoutes.tasks.col_deadline'),
      share: 0.7,
      numeric: true,
      cell: (entry) => {
        if (entry.route === null) return <Text tone="faint">{t('adminRoutes.pairs.none_data')}</Text>;
        const d = formatDeadline(entry.route.deadline_ms);
        return (
          <Text face="mono" size="small">
            {d.unit === 's'
              ? t('adminRoutes.tasks.seconds', { seconds: format.number(d.value) })
              : t('adminRoutes.tasks.ms', { ms: format.number(d.value) })}
          </Text>
        );
      },
    },
    {
      key: 'retries',
      head: t('adminRoutes.tasks.col_retries'),
      share: 0.95,
      cell: (entry) => (
        <Text size="small">
          {entry.route === null
            ? t('adminRoutes.pairs.none_data')
            : entry.route.retries === 0
              ? t('adminRoutes.tasks.retries_none')
              : t('adminRoutes.tasks.retries_value', { count: entry.route.retries })}
        </Text>
      ),
    },
    {
      key: 'usage',
      head: t('adminRoutes.tasks.col_24h'),
      share: 0.65,
      numeric: true,
      cell: (entry) => (
        <Stack gap={2}>
          <Text face="mono" size="small">
            {format.number(entry.last_24_hours.calls)}
          </Text>
          <Text face="mono" size="tiny" tone="faint">
            {format.money(entry.last_24_hours.cost_micros)}
          </Text>
        </Stack>
      ),
    },
    {
      key: 'state',
      head: t('adminRoutes.tasks.col_state'),
      share: 1.1,
      cell: (entry) => (
        <Stack gap={4}>
          {entry.route === null || !entry.is_served ? (
            <Chip state="foul">{t('adminRoutes.state.not_served')}</Chip>
          ) : entry.route.is_starting_guess ? (
            <Chip state="watch">{t('adminRoutes.state.starting_guess')}</Chip>
          ) : (
            <Chip state="fair">{t('adminRoutes.state.tuned', { version: entry.route.version })}</Chip>
          )}
          {entry.shadow === null ? null : (
            <Link href={go.to('AdminEvaluations', { task: entry.task, shadow: entry.shadow.id })}>
              {entry.shadow.candidate_version === null
                ? t('adminRoutes.state.in_shadow_other')
                : t('adminRoutes.state.in_shadow', { version: entry.shadow.candidate_version })}
            </Link>
          )}
          {entry.last_24_hours.fallbacks > 0 ? (
            <Text size="tiny" tone="watch">
              {t('adminRoutes.state.fallbacks', { count: entry.last_24_hours.fallbacks })}
            </Text>
          ) : null}
          {entry.own_routes > 0 ? (
            <Text size="tiny" tone="faint">
              {t('adminRoutes.tasks.own_routes', { count: entry.own_routes })}
            </Text>
          ) : null}
        </Stack>
      ),
    },
    {
      key: 'open',
      head: t('adminRoutes.tasks.col_open'),
      quiet: true,
      share: 1.25,
      cell: (entry) => (
        <Button
          size="small"
          kind={selectedTask === entry.task ? 'ink' : 'plain'}
          label={t('adminRoutes.tasks.open_one', { task: entry.task })}
          onPress={() => onSelectTask(entry.task)}
        />
      ),
    },
  ];

  return (
    <Card
      level={2}
      title={t('adminRoutes.tasks.title')}
      anchor="tasks-card"
      actions={
        <Segments
          label={t('adminRoutes.filter.label')}
          value={show}
          onChange={(next) => setParams({ show: next })}
          options={filterOptions.map((option) => ({
            ...option,
            anchor: `filter-${option.value}`,
            call: { operation: 'model.task_list', input: { show: option.value } },
          }))}
        />
      }
      footer={
        <Stack gap={8}>
          <Note icon="lock" state="plain">
            {t('adminRoutes.tasks.second_reader_note')}
          </Note>
          <Text size="small" tone="faint">
            {t('adminRoutes.tasks.showing_part', { shown: tasks.length, all: counts.all })}
          </Text>
        </Stack>
      }
    >
      {tasks.length === 0 ? (
        <Empty icon="route">
          {show === 'all' ? t('adminRoutes.tasks.empty_all') : t('adminRoutes.tasks.empty')}
        </Empty>
      ) : (
        <Table
          label={t('adminRoutes.tasks.title')}
          columns={columns}
          rows={tasks}
          keyOf={(entry) => entry.task}
          anchorOf={(entry) => `task-${entry.task}`}
          selected={selectedTask ?? undefined}
          minWidth={1060}
        />
      )}
    </Card>
  );
}
