/** AI: tasks and routes: `/ai/routes`. Chapter 18b section 5.9. */
import { modelTaskSchema } from '@superseo/api-contract/manifest/model-tasks';
import { Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Link, PageHead, Row, Stack, Text } from '@superseo/ui';
import { DecisionModelCard } from './parts/decision.tsx';
import { RouteEditorCard } from './parts/editor.tsx';
import { CompareVersionsModal, HistoryCard } from './parts/history.tsx';
import { TasksCard } from './parts/tasks.tsx';

const { useRead, useParams, useGo } = screenHooks('AdminRoutes');

function AdminRoutes() {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const { platform } = useEngine();

  const list = useRead('model.task_list', { show: params.show }, { events: [] });
  const counts = list.data?.counts;
  const tasks = list.data?.tasks ?? [];

  const totalCalls = tasks.reduce((sum, entry) => sum + entry.last_24_hours.calls, 0);
  const totalCost = tasks.reduce((sum, entry) => sum + entry.last_24_hours.cost_micros, 0);

  const parsedParamTask = params.task === null ? null : modelTaskSchema.safeParse(params.task);
  const isInvalidTask = parsedParamTask !== null && !parsedParamTask.success;
  const activeTask = params.task !== null ? params.task : (tasks[0]?.task ?? null);

  const title =
    list.state === 'loading' && list.data == null
      ? t('screen.AdminRoutes')
      : counts == null || counts.all === 0
        ? t('adminRoutes.title.none')
        : counts.starting_guess === 0
          ? t('adminRoutes.title.all_tuned', { count: counts.all })
          : t('adminRoutes.title.some', { all: counts.all, starting: counts.starting_guess });

  const eyebrow =
    counts == null
      ? undefined
      : t('adminRoutes.eyebrow', {
          all: counts.all,
          starting: counts.starting_guess,
          tuned: counts.tuned,
          shadow: counts.in_shadow,
        });

  const handleExport = () => {
    if (list.data == null) return;
    void platform.files.save({
      name: 'model-routes.json',
      contentType: 'application/json',
      text: JSON.stringify(list.data, null, 2),
    });
  };

  return (
    <Stack gap={24}>
      <Row wrap gap={12} align="center">
        <Row wrap gap={12}>
          <Link href={go.to('AdminAI', {})}>{t('adminRoutes.nav.providers')}</Link>
          <Text size="small" weight={600}>
            {t('adminRoutes.nav.routes')}
          </Text>
          <Link href={go.to('AdminEvaluations', {})}>{t('adminRoutes.nav.evaluations')}</Link>
          <Link href={go.to('AdminRecords', { part: 'audit', group: 'model' })}>
            {t('adminRoutes.nav.records')}
          </Link>
        </Row>
        <Row wrap gap={8} align="center">
          {list.data == null ? null : (
            <Text size="small" tone="faint">
              {t('adminRoutes.actions.summary', {
                shown: tasks.length,
                calls: format.number(totalCalls),
                cost: format.money(totalCost),
              })}
            </Text>
          )}
          <Button
            size="small"
            icon="history"
            label={t('adminRoutes.actions.compare')}
            disabled={activeTask === null || isInvalidTask}
            onPress={() => {
              if (activeTask === null) return;
              const v =
                params.version ?? tasks.find((entry) => entry.task === activeTask)?.route?.version ?? 1;
              setParams({ task: activeTask, version: v, compare: Math.max(1, v - 1) });
            }}
          />
          <Button
            size="small"
            icon="download"
            label={t('adminRoutes.actions.export')}
            disabled={list.data == null}
            onPress={handleExport}
          />
        </Row>
      </Row>

      <PageHead eyebrow={eyebrow} title={title} sub={t('adminRoutes.sub')} />

      <Reading read={list}>
        {(data) => (
          <TasksCard
            data={data}
            show={params.show}
            selectedTask={isInvalidTask ? null : activeTask}
            onSelectTask={(task) => setParams({ task, version: null, compare: null })}
          />
        )}
      </Reading>

      <RouteEditorCard task={activeTask} version={params.version} isInvalidTask={isInvalidTask} />

      <DecisionModelCard
        tasks={tasks}
        onSelectTask={(task) => setParams({ task, version: null, compare: null })}
      />

      <HistoryCard selectedTask={isInvalidTask ? null : activeTask} />

      {params.compare === null || activeTask === null || isInvalidTask ? null : (
        <CompareVersionsModal
          task={activeTask}
          version={params.version}
          compare={params.compare}
          onClose={() => setParams({ compare: null })}
        />
      )}
    </Stack>
  );
}

export default defineScreen('AdminRoutes', {
  Component: AdminRoutes,
  title: (t) => t('screen.AdminRoutes'),
});
