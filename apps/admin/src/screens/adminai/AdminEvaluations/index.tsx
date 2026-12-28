/** AI: evaluations and shadow runs: `/ai/evaluations`. Chapter 18b section 5.10. */
import { modelTaskSchema } from '@superseo/api-contract/manifest/model-tasks';
import { Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Note, PageHead, Row, Stack, Tabs, Text } from '@superseo/ui';
import { useState } from 'react';
import { ComparisonResultCard } from './parts/result.tsx';
import { ShadowCard, StartShadowModal } from './parts/shadow.tsx';
import { RunSuiteModal, SuiteDetailCard, SuitesCard } from './parts/suites.tsx';
import { OnWatchCard } from './parts/watch.tsx';

const { useRead, useParams, useGo } = screenHooks('AdminEvaluations');

function AdminEvaluations() {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const [show, setShow] = useState<'most_used' | 'all'>('most_used');
  const [openModal, setOpenModal] = useState<'run' | 'shadow' | null>(null);

  const list = useRead('evaluation.list', { show }, { events: [] });
  const suites = list.data?.suites ?? [];
  const counts = list.data?.counts;

  const parsedParamTask = params.task === null ? null : modelTaskSchema.safeParse(params.task);
  const isInvalidTask = parsedParamTask !== null && !parsedParamTask.success;

  const matchedSuite = params.suite === null ? undefined : suites.find((s) => s.id === params.suite);
  const activeTask = isInvalidTask
    ? null
    : params.task !== null
      ? params.task
      : params.suite !== null
        ? (matchedSuite?.task ?? null)
        : (suites[0]?.task ?? null);

  const activeRunId =
    params.run ??
    (activeTask === null ? null : (suites.find((s) => s.task === activeTask)?.last_run?.id ?? null));

  const eyebrow =
    counts == null
      ? undefined
      : t('adminEvaluations.eyebrow', {
          suites: counts.suites,
          withCases: counts.with_cases,
          cases: counts.cases,
          running: counts.running,
        });

  const activeShadowRead = useRead(
    'model.shadow_get',
    params.shadow === null ? null : { shadow_run_id: params.shadow, requests: 1 },
    { events: [] },
  );

  const title = activeShadowRead.data?.is_running
    ? t('adminEvaluations.title.shadow', {
        task: activeShadowRead.data.task,
        sampled: format.number(activeShadowRead.data.comparison.sampled),
        needed: format.number(activeShadowRead.data.comparison.still_needed),
      })
    : list.state === 'loading' && list.data == null
      ? t('screen.AdminEvaluations')
      : counts == null || counts.suites === 0
        ? t('adminEvaluations.title.none')
        : t('adminEvaluations.title.default', {
            withCases: counts.with_cases,
            suites: counts.suites,
            cases: counts.cases,
          });

  const suiteDetailTask = isInvalidTask
    ? null
    : params.task !== null
      ? params.task
      : params.suite !== null
        ? null
        : activeTask;

  return (
    <Stack gap={24}>
      <Row wrap gap={12} align="center">
        <Tabs
          flat
          label={t('adminEvaluations.nav.label')}
          current="evaluations"
          items={[
            { key: 'providers', label: t('adminEvaluations.nav.providers'), href: go.to('AdminAI', {}) },
            { key: 'routes', label: t('adminEvaluations.nav.routes'), href: go.to('AdminRoutes', {}) },
            {
              key: 'evaluations',
              label: t('adminEvaluations.nav.evaluations'),
              href: go.to('AdminEvaluations', {}),
            },
            {
              key: 'instructions',
              label: t('adminEvaluations.nav.instructions'),
              href: go.to('AdminInstructions', {}),
            },
          ]}
        />
        <Row wrap gap={8} align="center">
          {list.data == null ? null : (
            <Text size="small" tone="faint">
              {t('adminEvaluations.actions.spent_today', {
                cost: format.money(list.data.spent_today_micros),
              })}
            </Text>
          )}
          <Button
            size="small"
            icon="play"
            label={t('adminEvaluations.actions.run_suite')}
            anchor="open-run-suite"
            disabled={suites.length === 0}
            onPress={() => setOpenModal('run')}
          />
          <Button
            size="small"
            icon="fork"
            label={t('adminEvaluations.actions.new_shadow')}
            anchor="open-new-shadow"
            disabled={suites.length === 0}
            onPress={() => setOpenModal('shadow')}
          />
        </Row>
      </Row>

      <PageHead eyebrow={eyebrow} title={title} sub={t('adminEvaluations.sub')} />

      {isInvalidTask && params.task !== null ? (
        <Note state="foul" anchor="invalid-task-note">
          {t('adminEvaluations.suite.invalid_task', { task: params.task })}
        </Note>
      ) : null}

      <ShadowCard shadowId={params.shadow} task={isInvalidTask ? null : activeTask} />

      <Reading read={list}>
        {(data) => (
          <SuitesCard
            suites={data.suites}
            show={show}
            selectedTask={activeTask}
            onShowChange={setShow}
            onSelectSuite={(entry) =>
              setParams({
                task: entry.task,
                suite: entry.id,
                run: entry.last_run?.id ?? null,
              })
            }
          />
        )}
      </Reading>

      {isInvalidTask || (suiteDetailTask === null && params.suite === null) ? null : (
        <SuiteDetailCard task={suiteDetailTask} suiteId={params.suite} />
      )}

      <ComparisonResultCard runId={activeRunId} />

      <OnWatchCard />

      {openModal === 'run' ? (
        <RunSuiteModal suites={suites} defaultTask={activeTask} onClose={() => setOpenModal(null)} />
      ) : null}

      {openModal === 'shadow' ? (
        <StartShadowModal suites={suites} defaultTask={activeTask} onClose={() => setOpenModal(null)} />
      ) : null}
    </Stack>
  );
}

export default defineScreen('AdminEvaluations', {
  Component: AdminEvaluations,
  title: (t) => t('screen.AdminEvaluations'),
});
