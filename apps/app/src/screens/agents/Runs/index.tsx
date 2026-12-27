/** Runs: live list of runs and step activity. `/runs`. Chapter 18b section 2.2. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, PageHead, Row, Stack } from '@superseo/ui';
import { useMemo, useState } from 'react';
import { ActivityChartCard } from './parts/activity.tsx';
import { RunningNowSection } from './parts/running.tsx';
import { parseRange } from './parts/shared.ts';
import { StartRunModal } from './parts/start.tsx';
import { AllRunsCard } from './parts/table.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('Runs');

function Runs() {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const [params, setParams] = useParams();
  const [search, setSearch] = useState('');
  const [startOpen, setStartOpen] = useState(false);

  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];
  const chosenProduct =
    params.product === null ? null : (products.find((p) => p.key === params.product) ?? null);

  const { choice: rangeChoice, ms: rangeMs } = parseRange(params.range);
  const { fromIso, toIso } = useMemo(() => {
    const end = clock.now().getTime();
    return {
      fromIso: new Date(end - rangeMs).toISOString(),
      toIso: new Date(end).toISOString(),
    };
  }, [clock, rangeMs]);

  const runningRead = useRead(
    'run.list',
    {
      limit: 20,
      states: ['running'],
      order: 'newest',
      ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }),
    },
    { events: ['run.*'] },
  );

  const activityRead = useRead(
    'run.activity',
    {
      from: fromIso,
      to: toIso,
      ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }),
    },
    { events: ['run.*'] },
  );

  const list = useReadPages(
    'run.list',
    {
      limit: 50,
      order: 'newest',
      ...(params.state === null ? {} : { states: [params.state] }),
      ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }),
      ...(params.agent === null ? {} : { agent_id: params.agent }),
      ...(params.by === 'supervisor' || params.by === 'page' || params.by === 'coding_agent'
        ? { started_from: params.by }
        : {}),
      ...(search.trim() === '' ? {} : { search: search.trim() }),
    },
    { events: ['run.*', 'approval.*', 'handoff.*'] },
  );

  const exportTraces = useAct('run.trace_export', {});

  const total = list.beside?.total ?? null;
  const counts = list.beside?.counts ?? null;
  const runningCount = counts?.running ?? 0;
  const waitingCount = counts?.waiting ?? 0;

  const title =
    total === null
      ? t('runs.title.default')
      : t('runs.title.summary', {
          total:
            total.runs === 0
              ? t('runs.title.total.none')
              : total.runs === 1
                ? t('runs.title.total.one')
                : t('runs.title.total.other', { count: total.runs }),
          running:
            runningCount === 0
              ? t('runs.title.running.none')
              : runningCount === 1
                ? t('runs.title.running.one')
                : t('runs.title.running.other', { count: runningCount }),
          waiting:
            waitingCount === 0
              ? t('runs.title.waiting.none')
              : waitingCount === 1
                ? t('runs.title.waiting.one')
                : t('runs.title.waiting.other', { count: waitingCount }),
        });

  const exportIds = list.items.slice(0, 50).map((r) => r.id);

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('runs.eyebrow.live', { at: format.dateTime(clock.now()) })}
        title={title}
        sub={t('runs.sub')}
        actions={
          <Row wrap gap={8}>
            <Button
              label={t('runs.action.start')}
              icon="play"
              kind="primary"
              anchor="open-start-run"
              onPress={() => setStartOpen(true)}
            />
            {exportIds.length > 0 ? (
              <ActButton
                act={exportTraces}
                input={{ run_ids: exportIds, to: 'file' }}
                label={t('runs.action.export')}
                icon="download"
                anchor="export-traces"
                elsewhere
              />
            ) : (
              <Button
                label={t('runs.action.export')}
                icon="download"
                disabled
                reason={t('runs.action.export.none')}
                anchor="export-traces"
              />
            )}
          </Row>
        }
      />

      <ActAnswer
        act={exportTraces}
        label={t('runs.action.export')}
        done={
          exportTraces.now.state === 'ok'
            ? t('runs.action.export.done', { count: exportTraces.now.data.files.length })
            : undefined
        }
      />
      {exportTraces.now.state === 'ok' ? (
        <Row>
          <Button
            size="small"
            kind="ghost"
            label={t('runs.action.export.open_data')}
            href={go.to('Data', { part: 'traces' })}
          />
        </Row>
      ) : null}

      <RunningNowSection runningRead={runningRead} />
      <ActivityChartCard
        activityRead={activityRead}
        range={rangeChoice}
        onRangeChange={(next) => setParams({ range: next })}
      />
      <AllRunsCard
        list={list}
        params={params}
        setParams={setParams}
        search={search}
        onSearchChange={setSearch}
      />

      {startOpen ? <StartRunModal onClose={() => setStartOpen(false)} /> : null}
    </Stack>
  );
}

export default defineScreen('Runs', {
  Component: Runs,
  title: (t) => t('screen.Runs'),
});
