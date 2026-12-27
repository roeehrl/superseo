/** AI: evaluations and shadow runs: `/ai/evaluations`. Chapter 18b section 5.10. */
import { Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Link, PageHead, Row, Stack, Text } from '@superseo/ui';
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

  const activeTask = params.task ?? suites[0]?.task ?? null;
  const activeRunId = params.run ?? suites.find((s) => s.task === activeTask)?.last_run?.id ?? null;

  const eyebrow =
    counts == null
      ? undefined
      : t('adminEvaluations.eyebrow', {
          suites: counts.suites,
          withCases: counts.with_cases,
          cases: counts.cases,
          running: counts.running,
        });

  const title =
    list.state === 'loading' && list.data == null
      ? t('screen.AdminEvaluations')
      : counts == null || counts.suites === 0
        ? t('adminEvaluations.title.none')
        : t('adminEvaluations.title.default', {
            withCases: counts.with_cases,
            suites: counts.suites,
            cases: counts.cases,
          });

  return (
    <Stack gap={24}>
      <Row wrap gap={12} align="center">
        <Row wrap gap={12}>
          <Link href={go.to('AdminAI', {})}>{t('adminEvaluations.nav.providers')}</Link>
          <Link href={go.to('AdminRoutes', {})}>{t('adminEvaluations.nav.routes')}</Link>
          <Text size="small" weight={600}>
            {t('adminEvaluations.nav.evaluations')}
          </Text>
          <Link href={go.to('AdminInstructions', {})}>{t('adminEvaluations.nav.instructions')}</Link>
        </Row>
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

      <ShadowCard shadowId={params.shadow} task={activeTask} />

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

      {activeTask === null && params.suite === null ? null : (
        <SuiteDetailCard task={activeTask} suiteId={params.suite} />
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
