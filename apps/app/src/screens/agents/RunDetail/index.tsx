/** One run, step by step. `/runs/[run]`. Chapter 18b section 2.3. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { useJobEnd } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Kpis, MainAside, Note, PageHead, Progress, Row, Stack, Text } from '@superseo/ui';
import { useEffect, useState } from 'react';
import { AroundRunCard } from './parts/around.tsx';
import { ChecksCard } from './parts/checks.tsx';
import {
  approvalStateWords,
  caughtByWords,
  extractDraftId,
  pauseScopeWords,
  runStateWords,
  shortId,
  startedFromWords,
  waitKindWords,
} from './parts/shared.ts';
import { SourceCheckCard } from './parts/source-check.tsx';
import { StepDetailCard, StepUsedCard } from './parts/step-detail.tsx';
import { StepsCard } from './parts/steps.tsx';
import { TryDifferentlyCard } from './parts/try.tsx';

const { useRead, useAct, useParams, useGo } = screenHooks('RunDetail');

function RunDetail() {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const [params, setParams] = useParams();

  const runRead = useRead('run.get', { run_id: params.run }, { events: ['run.*'] });
  const run = runRead.state === 'ready' ? runRead.data : null;
  const isLive = run !== null && (run.state === 'queued' || run.state === 'running');
  const [nowMs, setNowMs] = useState<number>(() => clock.now().getTime());

  useEffect(() => {
    if (!isLive) return;
    setNowMs(clock.now().getTime());
    const id = setInterval(() => setNowMs(clock.now().getTime()), 1000);
    return () => clearInterval(id);
  }, [clock, isLive]);

  useJobEnd({
    since: run?.created_at ?? null,
    isOpen: isLive,
    records: run === null ? [] : [{ kind: 'run', id: run.id }],
    refresh: ['run.get', 'run.step_get'],
  });

  const parsedStep = params.step !== null ? Number.parseInt(params.step, 10) : Number.NaN;
  const selectedSeq = Number.isInteger(parsedStep) ? parsedStep : (run?.steps[0]?.seq ?? null);

  const stepRead = useRead(
    'run.step_get',
    run !== null && selectedSeq !== null ? { run_id: run.id, seq: selectedSeq } : null,
    { events: ['run.*'] },
  );

  const draftId = run === null ? null : extractDraftId(run);
  const draftRead = useRead('draft.get', draftId === null ? null : { draft_id: draftId }, {
    events: ['draft.*'],
  });

  const primaryApprovalId =
    run === null
      ? null
      : run.wait?.for === 'approval' && run.wait.record !== null
        ? run.wait.record.id
        : (run.approvals.find((a) => a.state === 'pending')?.id ?? run.approvals[0]?.id ?? null);
  const approvalRead = useRead(
    'approval.get',
    primaryApprovalId === null ? null : { approval_id: primaryApprovalId },
    { events: ['approval.*'] },
  );

  const primaryApproval =
    run === null || primaryApprovalId === null
      ? null
      : (run.approvals.find((a) => a.id === primaryApprovalId) ?? null);
  const standingFromApproval =
    approvalRead.state === 'ready' ? (approvalRead.data.standing_approval?.id ?? null) : null;
  const standingFromAny =
    run === null
      ? null
      : (run.approvals.find((a) => a.standing_approval_id !== null)?.standing_approval_id ?? null);
  const standingId =
    primaryApproval !== null && primaryApproval.standing_approval_id !== null
      ? primaryApproval.standing_approval_id
      : (standingFromApproval ?? standingFromAny);
  const standingRead = useRead(
    'standing.get',
    standingId === null ? null : { standing_approval_id: standingId },
    { events: ['standing.*'] },
  );

  const stopAct = useAct('run.stop', { refresh: ['run.get', 'run.step_get'] });
  const retryAct = useAct('run.retry', {
    onDone: (data) => {
      go('RunDetail', { run: data.run_id });
    },
  });
  const exportAct = useAct('run.trace_export', {});

  const viewMode = params.view ?? 'tree';
  const formatMode = params.format ?? 'text';

  const canStop =
    run !== null && (run.state === 'queued' || run.state === 'running' || run.state === 'waiting');
  const canRetry = run !== null && run.state === 'failed';

  return (
    <Stack gap={24}>
      <Reading read={runRead}>
        {(data) => {
          const title = data.is_private
            ? t('runDetail.title.private')
            : data.content === 'no_longer_kept'
              ? t('runDetail.title.no_content', { id: shortId(data.id) })
              : (data.what ?? t('runDetail.title.default', { id: shortId(data.id) }));

          const eyebrow =
            data.started_at !== null
              ? t('runDetail.eyebrow', { id: shortId(data.id), at: format.dateTime(data.started_at) })
              : t('runDetail.eyebrow.queued', { id: shortId(data.id), at: format.dateTime(data.created_at) });

          const approval = approvalRead.state === 'ready' ? approvalRead.data : null;

          return (
            <Stack gap={24}>
              <PageHead
                eyebrow={eyebrow}
                title={title}
                sub={data.agent_name}
                actions={
                  <Row wrap gap={8}>
                    <Button
                      label={t('runDetail.back')}
                      icon="left"
                      kind="ghost"
                      href={go.to('Runs', {})}
                      anchor="back-to-runs"
                    />
                    <ActButton
                      act={exportAct}
                      input={{ run_ids: [data.id], to: 'file' }}
                      label={t('runDetail.action.export')}
                      icon="download"
                      anchor="export-trace"
                      elsewhere
                    />
                    {canRetry ? (
                      <ActButton
                        act={retryAct}
                        input={{ run_id: data.id }}
                        label={t('runDetail.action.retry')}
                        icon="refresh"
                        anchor="retry-run"
                        elsewhere
                      />
                    ) : null}
                    {canStop ? (
                      <ActButton
                        act={stopAct}
                        input={{ run_id: data.id }}
                        label={t('runDetail.action.stop')}
                        icon="stop"
                        kind="danger"
                        anchor="stop-run"
                        elsewhere
                      />
                    ) : null}
                  </Row>
                }
              />

              <ActAnswer
                act={stopAct}
                label={t('runDetail.action.stop')}
                done={
                  stopAct.now.state === 'ok'
                    ? t('runDetail.action.stop.done', { count: stopAct.now.data.stopped_run_ids.length })
                    : undefined
                }
              />
              <ActAnswer
                act={retryAct}
                label={t('runDetail.action.retry')}
                done={
                  retryAct.now.state === 'ok'
                    ? t('runDetail.action.retry.done', { id: shortId(retryAct.now.data.run_id) })
                    : undefined
                }
              />
              <ActAnswer
                act={exportAct}
                label={t('runDetail.action.export')}
                done={t('runDetail.action.export.done')}
              />
              {exportAct.now.state === 'ok' ? (
                <Row>
                  <Button
                    size="small"
                    kind="ghost"
                    label={t('runDetail.action.export.open_data')}
                    href={go.to('Data', { part: 'traces' })}
                  />
                </Row>
              ) : null}

              <Kpis
                items={[
                  {
                    key: 'state',
                    label: t('runDetail.kpi.state'),
                    value: t(runStateWords[data.state]),
                    source: data.state_reason ?? '',
                  },
                  {
                    key: 'agent',
                    label: t('runDetail.kpi.agent'),
                    value: data.agent_name,
                    unit:
                      data.subagents.length > 0
                        ? t('runDetail.kpi.agent.subagents', { count: data.subagents.length })
                        : undefined,
                    source: t('runDetail.kpi.agent.started', {
                      from: t(startedFromWords[data.started.from]),
                    }),
                  },
                  {
                    key: 'time',
                    label: t('runDetail.kpi.time'),
                    value: format.duration(
                      data.state === 'running' && data.started_at !== null
                        ? Math.max(data.active_ms, nowMs - Date.parse(data.started_at) - data.waited_ms)
                        : data.active_ms,
                      'short',
                    ),
                    source:
                      data.waited_ms > 0
                        ? t('runDetail.kpi.time.waited', {
                            duration: format.duration(data.waited_ms, 'short'),
                          })
                        : format.dateTime(data.started_at ?? data.created_at),
                  },
                  {
                    key: 'steps',
                    label: t('runDetail.kpi.steps'),
                    value: format.number(data.steps_used),
                    unit: t('runDetail.kpi.steps.unit'),
                    source: (() => {
                      const refusedCount = data.steps
                        .flatMap((s) => [s, ...s.steps])
                        .filter(
                          (s) =>
                            s.is_error === true ||
                            (typeof s.summary === 'string' && s.summary.startsWith('Refused:')),
                        ).length;
                      return refusedCount > 0
                        ? t('runDetail.kpi.steps.summary_refused', {
                            done: Math.max(0, data.steps_by_state.done - refusedCount),
                            refused: refusedCount,
                            waiting: data.steps_by_state.waiting,
                            failed: data.steps_by_state.failed,
                          })
                        : t('runDetail.kpi.steps.summary', {
                            done: data.steps_by_state.done,
                            waiting: data.steps_by_state.waiting,
                            failed: data.steps_by_state.failed,
                          });
                    })(),
                  },
                  {
                    key: 'cost',
                    label: t('runDetail.kpi.cost'),
                    value: format.money(data.cost_with_subagents_micros),
                    unit: t('runDetail.kpi.cost.of', { budget: format.money(data.budget_micros) }),
                    drawing: (
                      <Progress
                        label={t('runDetail.kpi.cost.progress')}
                        share={
                          data.budget_micros > 0 ? data.cost_with_subagents_micros / data.budget_micros : 0
                        }
                        value={t('runDetail.kpi.cost.of', { budget: format.money(data.budget_micros) })}
                        state={data.state === 'stopped_budget' ? 'watch' : 'sea'}
                      />
                    ),
                    source: t('runDetail.kpi.cost.tokens', {
                      calls: format.number(data.usage.model_calls),
                      in: format.number(data.usage.input_tokens),
                      out: format.number(data.usage.output_tokens),
                    }),
                    anchor: 'cost',
                  },
                ]}
              />

              {data.paused_by !== null ? (
                <Note
                  state="foul"
                  title={t('runDetail.banner.paused', { scope: t(pauseScopeWords[data.paused_by]) })}
                  anchor="stop-reason"
                />
              ) : null}

              {data.breakpoint_stop !== null ? (
                <Note
                  state="watch"
                  title={t('runDetail.banner.breakpoint.title', {
                    reason: t(caughtByWords[data.breakpoint_stop.caught_by]),
                  })}
                  anchor="breakpoint-stop"
                  actions={
                    <Button
                      size="small"
                      label={t('runDetail.banner.breakpoint.open')}
                      href={go.to('ApprovalDetail', { approval: data.breakpoint_stop.approval_id })}
                    />
                  }
                >
                  <Stack gap={4}>
                    <Text size="small">
                      {t('runDetail.banner.breakpoint.operation', {
                        operation: data.breakpoint_stop.operation,
                        state:
                          data.breakpoint_stop.state in approvalStateWords
                            ? t(
                                approvalStateWords[
                                  data.breakpoint_stop.state as keyof typeof approvalStateWords
                                ],
                              )
                            : data.breakpoint_stop.state,
                      })}
                    </Text>
                    {data.breakpoint_stop.decided !== null ? (
                      <Text size="small" tone="faint">
                        {data.breakpoint_stop.decided.by !== null
                          ? t('runDetail.banner.breakpoint.decided', {
                              actor: data.breakpoint_stop.decided.by.name,
                              at: format.dateTime(data.breakpoint_stop.decided.at),
                            })
                          : t('runDetail.banner.breakpoint.decided_system', {
                              at: format.dateTime(data.breakpoint_stop.decided.at),
                            })}
                      </Text>
                    ) : null}
                  </Stack>
                </Note>
              ) : null}

              {data.state === 'queued' ? (
                <Note
                  state="plain"
                  title={
                    data.queued_for === 'a_free_place'
                      ? t('runDetail.banner.queued.place')
                      : t('runDetail.banner.queued.worker')
                  }
                  anchor="stop-reason"
                />
              ) : null}

              {data.state === 'waiting' && data.wait !== null ? (
                <Note
                  state="magenta"
                  title={t('runDetail.banner.wait.title', { kind: t(waitKindWords[data.wait.for]) })}
                  anchor="stop-reason"
                  actions={
                    <Row wrap gap={8}>
                      {approval !== null ? (
                        <Button
                          size="small"
                          kind="primary"
                          label={t('runDetail.banner.wait.open_approval')}
                          href={go.to('ApprovalDetail', { approval: approval.id })}
                        />
                      ) : null}
                      {standingId !== null ? (
                        <Button
                          size="small"
                          label={t('runDetail.banner.wait.open_standing')}
                          href={go.to('StandingApprovalDetail', { standing: standingId })}
                        />
                      ) : null}
                      {data.wait.for === 'handoff' && data.wait.record !== null ? (
                        <Button
                          size="small"
                          kind="primary"
                          label={t('runDetail.banner.wait.open_session')}
                          href={go.to('BrowserSession', { session: data.wait.record.id })}
                        />
                      ) : null}
                    </Row>
                  }
                >
                  <Stack gap={4}>
                    <Text size="small">{data.wait.ends}</Text>
                    <Text size="small" tone="faint">
                      {t('runDetail.banner.wait.since', { at: format.dateTime(data.wait.since) })}
                    </Text>
                    {data.wait.until !== null ? (
                      <Text size="small" tone="faint">
                        {t('runDetail.banner.wait.until', { at: format.dateTime(data.wait.until) })}
                      </Text>
                    ) : null}
                    {approval !== null ? (
                      <Text size="small" face="mono">
                        {t('runDetail.banner.wait.approval_fingerprint', {
                          fingerprint: approval.fingerprint,
                        })}
                      </Text>
                    ) : null}
                  </Stack>
                </Note>
              ) : null}

              {data.state === 'failed' ? (
                <Note state="foul" title={t('runDetail.banner.failed.title')} anchor="stop-reason">
                  <Text size="small">{data.state_reason ?? t('runDetail.banner.failed.default')}</Text>
                </Note>
              ) : null}

              {data.state === 'stopped_budget' ? (
                <Note state="watch" title={t('runDetail.banner.budget.title')} anchor="stop-reason">
                  <Stack gap={4}>
                    {data.state_reason !== null ? <Text size="small">{data.state_reason}</Text> : null}
                    <Text size="small" tone="dim">
                      {t('runDetail.banner.budget.partial')}
                    </Text>
                  </Stack>
                </Note>
              ) : null}

              {data.state === 'stopped' ? (
                <Note state="plain" title={t('runDetail.banner.stopped.title')} anchor="stop-reason">
                  <Text size="small">
                    {data.stopped_by !== null
                      ? t('runDetail.banner.stopped.by', { actor: data.stopped_by.name })
                      : data.paused_by !== null
                        ? t('runDetail.banner.stopped.paused', {
                            scope: t(pauseScopeWords[data.paused_by]),
                          })
                        : t('runDetail.banner.stopped.system')}
                  </Text>
                </Note>
              ) : null}

              <StepsCard
                run={data}
                view={viewMode}
                onViewChange={(next) => setParams({ view: next })}
                selectedSeq={selectedSeq}
                onSelectSeq={(seq) => setParams({ step: String(seq) })}
              />

              <MainAside
                width="wide"
                aside={
                  <Stack gap={16}>
                    <StepUsedCard run={data} stepRead={stepRead} />
                    <TryDifferentlyCard runId={data.id} selectedSeq={selectedSeq} />
                    <AroundRunCard run={data} standingRead={standingRead} />
                    <SourceCheckCard />
                  </Stack>
                }
              >
                <Stack gap={16}>
                  <StepDetailCard
                    stepRead={stepRead}
                    formatMode={formatMode}
                    onFormatChange={(next) => setParams({ format: next })}
                    hasStep={selectedSeq !== null}
                  />
                  <ChecksCard runId={data.id} draftRead={draftRead} approvalRead={approvalRead} />
                </Stack>
              </MainAside>
            </Stack>
          );
        }}
      </Reading>
    </Stack>
  );
}

export default defineScreen('RunDetail', {
  Component: RunDetail,
  title: (t) => t('screen.RunDetail'),
});
