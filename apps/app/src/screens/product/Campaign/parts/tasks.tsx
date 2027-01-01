/** Tasks of one campaign with open / done / all filtering and route/autonomy summary. Chapter 18a §9.4. */
import { routeWord, stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ActorName, RouteMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Button, Card, Chip, Dot, Empty, Grow, Link, Row, Segments, Stack, Table, Text } from '@superseo/ui';
import { useState } from 'react';
import { type CampaignFull, type TaskItem, taskLooks } from './campaign.ts';

import { mcpWorkflow } from './mcp-workflow.ts';

const { useAct, useReadPages, useParams, useGo } = screenHooks('Campaign');

type TaskFilter = 'open' | 'done' | 'all';

const openStates = new Set<TaskItem['state']>(['scheduled', 'preparing', 'needs_person', 'held', 'sending']);
const doneStates = new Set<TaskItem['state']>(['done', 'skipped', 'not_posted', 'cancelled']);

const leavesWords = {
  by_itself: 'campaign.task.by_itself',
  approved: 'campaign.task.approved',
  needs_yes: 'campaign.task.needs_yes',
  by_hand: 'campaign.task.by_hand',
  nothing: 'campaign.task.nothing',
} as const satisfies Record<NonNullable<TaskItem['leaves']>['how'], string>;

function manualReason(row: TaskItem) {
  if (row.leaves?.how !== 'by_hand' || !openStates.has(row.state)) return null;
  switch (row.kind) {
    case 'oss.repo_settings':
      return 'campaign.task.hand_repo';
    case 'oss.list_submission':
      return 'campaign.task.hand_list';
    case 'answers.agent_directory_submission':
      return 'campaign.task.hand_directory';
    case 'communities.take_part':
      return 'campaign.task.hand_comment';
    case 'communities.venue_review':
      return 'campaign.task.hand_review';
    default:
      return null;
  }
}

function Measurement({ row }: { row: TaskItem }) {
  const { platform } = useEngine();
  const { t, format } = useWords();
  const [totals, setTotals] = useState<{ bytes: number; files: number } | null>(null);
  const save = useAct('task.update', { refresh: ['task.list'], onDone: () => setTotals(null) });
  const label = t('campaign.task.save_totals');
  const measure = platform.files.measureFolder;
  const status = row.folder_measurement;
  const counts = totals ?? status;
  return (
    <Stack gap={4}>
      {counts ? (
        <Text size="small">
          {t('campaign.task.measured', {
            bytes: format.number(counts.bytes),
            files: format.number(counts.files),
          })}
        </Text>
      ) : null}
      {!totals && status ? <Text size="tiny">{format.dateTime(status.at)}</Text> : null}
      {measure ? (
        <>
          <Text size="tiny">{t('campaign.task.local_only')}</Text>
          <Button
            kind="ghost"
            label={t('campaign.task.measure')}
            size="small"
            onPress={() => void measure().then(setTotals)}
            anchor={`measure-${row.id}`}
          />
          {totals ? (
            <ActButton
              act={save}
              label={label}
              size="small"
              input={{ task_id: row.id, folder_totals: totals }}
              elsewhere
              anchor={`save-totals-${row.id}`}
            />
          ) : null}
          <ActAnswer act={save} label={label} done={t('campaign.task.saved_totals')} />
        </>
      ) : null}
    </Stack>
  );
}

function RepositorySettings({ row }: { row: TaskItem }) {
  const { t } = useWords();
  const act = useAct('source.metadata_set', { refresh: ['task.list'] });
  const update = row.repository_settings;
  if (!update) return null;
  const { fields, error, state } = update;
  const label = t('campaign.task.apply_settings');
  return (
    <Stack gap={4}>
      <Text size="small" selectable>
        {[fields.repository, fields.description, fields.homepage, fields.topics.join(', ')].join('\n')}
      </Text>
      {error ? (
        <Text tone="watch" size="small">
          {error}
        </Text>
      ) : null}
      {state === 'done' || state === 'queued' ? (
        <Text size="small">
          {t(state === 'done' ? 'campaign.task.settings_done' : 'campaign.task.settings_queued')}
        </Text>
      ) : (
        <>
          <ActAnswer act={act} label={label} done={t('campaign.task.settings_queued')} />
          <ActButton
            label={label}
            act={act}
            input={{ task_id: row.id, ...fields }}
            anchor={`repo-settings-${row.id}`}
            elsewhere
            size="small"
          />
        </>
      )}
    </Stack>
  );
}
export function TasksCard({ product, campaign }: { product: Product; campaign: CampaignFull }) {
  const { t, format, locale } = useWords();
  const { platform } = useEngine();
  const [params, setParams] = useParams();
  const go = useGo();
  const filter: TaskFilter = params.tasks ?? 'open';

  const list = useReadPages(
    'task.list',
    { campaign_id: campaign.id, limit: 200 },
    { events: ['task.*', 'approval.*', 'draft.*', 'standing.*'] },
  );
  const isWhole = useEveryPage(list);

  const openRows = list.items.filter(({ state }) => openStates.has(state));
  const doneRows = list.items.filter(({ state }) => doneStates.has(state));
  const shown = (filter === 'open' ? openRows : filter === 'done' ? doneRows : list.items).toSorted(
    (one, other) => one.due_date.localeCompare(other.due_date),
  );

  const aloneCount = openRows.filter(
    ({ leaves }) => leaves?.how === 'by_itself' || leaves?.how === 'approved',
  ).length;
  const yesCount = openRows.filter(({ leaves }) => leaves?.how === 'needs_yes').length;
  const handCount = openRows.filter(({ leaves }) => leaves?.how === 'by_hand').length;

  const pageOf = ({ draft_id, text_tier, plan_item_id, opportunity_id }: TaskItem): string | undefined =>
    draft_id !== null
      ? go.to(text_tier === 'brief_only' ? 'Brief' : 'Draft', { draft: draft_id })
      : opportunity_id !== null
        ? go.to('Opportunities', { product: product.key, opportunity: opportunity_id })
        : plan_item_id !== null
          ? go.to('ProductPlan', { product: product.key, item: plan_item_id })
          : undefined;

  const emptyWords =
    filter === 'open'
      ? 'campaign.task.none_open'
      : filter === 'done'
        ? 'campaign.task.none_done'
        : 'campaign.task.none_all';

  return (
    <Card
      title={t('campaign.task.title')}
      level={2}
      body="flush"
      anchor="tasks"
      actions={
        <Segments<TaskFilter>
          label={t('campaign.task.filter')}
          value={filter}
          onChange={(next) => setParams({ tasks: next === 'open' ? null : next })}
          options={[
            {
              value: 'open',
              label: t('campaign.task.filter_open'),
              ...(isWhole ? { count: format.number(openRows.length) } : {}),
            },
            {
              value: 'done',
              label: t('campaign.task.filter_done'),
              ...(isWhole ? { count: format.number(doneRows.length) } : {}),
            },
            {
              value: 'all',
              label: t('campaign.task.filter_all'),
              ...(isWhole ? { count: format.number(list.items.length) } : {}),
            },
          ]}
          anchor="tasks-filter"
        />
      }
      footer={
        <Row wrap gap={12}>
          <Text size="small" tone="dim">
            {t('campaign.task.footer_done', {
              done: format.number(campaign.tasks.done),
              total: format.number(campaign.tasks.total),
            })}
          </Text>
          <Grow />
          <Link href={go.to('Main', { product: product.key })} size="small" anchor="open-today">
            {t('campaign.task.footer_today')}
          </Link>
        </Row>
      }
    >
      <Stack gap={0}>
        {isWhole && openRows.length > 0 ? (
          <Row wrap gap={16} pad={12}>
            <Row gap={6}>
              <Dot state="sea" />
              <Text size="small" tone="dim">
                {t('campaign.task.summary_alone', { value: format.number(aloneCount) })}
              </Text>
            </Row>
            <Row gap={6}>
              <Dot state="magenta" />
              <Text size="small" tone="dim">
                {t('campaign.task.summary_yes', { value: format.number(yesCount) })}
              </Text>
            </Row>
            <Row gap={6}>
              <Dot state="plain" ring />
              <Text size="small" tone="dim">
                {t('campaign.task.summary_hand', { value: format.number(handCount) })}
              </Text>
            </Row>
          </Row>
        ) : null}
        <ListReading read={list} empty={<Empty icon="calendar">{t(emptyWords)}</Empty>}>
          {() =>
            shown.length === 0 ? (
              <Empty icon="calendar">{t(emptyWords)}</Empty>
            ) : (
              <Table
                label={t('campaign.task.title')}
                rows={shown}
                keyOf={({ id }) => id}
                anchorOf={({ id }) => `task-${id}`}
                hrefOf={pageOf}
                minWidth={660}
                columns={[
                  {
                    key: 'task',
                    head: t('campaign.task.col_task'),
                    share: 3,
                    text: ({ title }) => title,
                    cell: (row) => (
                      <Stack gap={2}>
                        <Text weight={600}>{row.title}</Text>
                        {row.kind === 'communities.venue_review' &&
                        row.venue?.network === 'own_site' &&
                        openStates.has(row.state) ? (
                          <Measurement row={row} />
                        ) : null}
                        {row.kind === 'answers.agent_directory_submission' &&
                        row.venue?.network === 'mcp_registry' &&
                        openStates.has(row.state) ? (
                          <Stack gap={4}>
                            <Text size="tiny">{t('campaign.task.workflow_help')}</Text>
                            <Button
                              kind="ghost"
                              size="small"
                              anchor={`publisher-${row.id}`}
                              label={t('campaign.task.workflow')}
                              onPress={() =>
                                void platform.files.save({
                                  name: 'publish-mcp.yml',
                                  contentType: 'text/yaml',
                                  text: mcpWorkflow,
                                })
                              }
                            />
                          </Stack>
                        ) : null}
                        {row.repository_settings && openStates.has(row.state) ? (
                          <RepositorySettings row={row} />
                        ) : null}
                        {row.preparation ? (
                          <Stack gap={2}>
                            <Text size="tiny" tone="dim">
                              {t('campaign.task.prepared', { at: format.dateTime(row.preparation.at) })}
                            </Text>
                            <Text size="small" selectable>
                              {row.preparation.text}
                            </Text>
                          </Stack>
                        ) : null}
                        {row.held_reason ? (
                          <Text size="tiny" tone="watch">
                            {row.held_reason}
                          </Text>
                        ) : row.gates_unmet > 0 ? (
                          <Text size="tiny" tone="watch">
                            {t('campaign.task.gates_unmet', { count: row.gates_unmet })}
                          </Text>
                        ) : null}
                      </Stack>
                    ),
                  },
                  {
                    key: 'state',
                    head: t('campaign.task.col_state'),
                    share: 1.4,
                    text: (row) =>
                      [
                        stateWord(locale, 'tasks', row.state),
                        ...(row.leaves === null ? [] : [t(leavesWords[row.leaves.how])]),
                      ].join(', '),
                    cell: (row) => (
                      <Stack gap={2}>
                        <Chip state={taskLooks[row.state]}>{stateWord(locale, 'tasks', row.state)}</Chip>
                        {row.leaves === null ? null : (
                          <Text size="tiny" tone="faint">
                            {t(manualReason(row) ?? leavesWords[row.leaves.how])}
                          </Text>
                        )}
                      </Stack>
                    ),
                  },
                  {
                    key: 'due',
                    head: t('campaign.task.col_due'),
                    share: 0.9,
                    cell: ({ due_date }) => format.day(due_date),
                  },
                  {
                    key: 'route',
                    head: t('campaign.task.col_route'),
                    share: 1.1,
                    text: ({ route }) =>
                      route === null ? t('campaign.task.no_post') : routeWord(locale, route),
                    cell: ({ route }) =>
                      route === null ? (
                        <Text size="small" tone="faint">
                          {t('campaign.task.no_post')}
                        </Text>
                      ) : (
                        <RouteMark route={route} />
                      ),
                  },
                  {
                    key: 'who',
                    head: t('campaign.task.col_who'),
                    share: 1.2,
                    text: ({ owner }) => owner?.name ?? t('campaign.task.anyone'),
                    cell: ({ owner, state }) =>
                      owner === null ? (
                        <Text size="small" tone="dim">
                          {t(state === 'needs_person' ? 'campaign.task.anyone' : 'campaign.task.platform')}
                        </Text>
                      ) : (
                        <ActorName actor={owner} />
                      ),
                  },
                ]}
              />
            )
          }
        </ListReading>
      </Stack>
    </Card>
  );
}
