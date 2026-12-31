/** Live multi-agent progress card for Step 4 (`Onboard4Plan`) while auditors, researcher, and planner run. */
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  AgentBadge,
  Button,
  Card,
  Chip,
  Col,
  Dot,
  List,
  ListRow,
  Note,
  Progress,
  Row,
  Stack,
  Text,
  Way,
  type WayStep,
} from '@superseo/ui';
import { Contours } from '@superseo/ui/charts';
import { useEffect, useRef, useState } from 'react';

const { useGo } = screenHooks('Onboard4Plan');

type PlanData = DataOf<'main', 'plan.get'>;
type PlanningRun = NonNullable<PlanData['planning_runs']>[number];

const isActive = (state: PlanningRun['state']): boolean =>
  state === 'queued' || state === 'running' || state === 'waiting';

const formatClock = (ms: number): string => {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

const shortBadge = (agentType: string): string => {
  if (agentType === 'auditor') return 'Au';
  if (agentType === 'researcher') return 'Re';
  if (agentType === 'planner') return 'Pl';
  return 'Ag';
};

const chipStateOf = (state: PlanningRun['state']) => {
  if (state === 'done') return 'fair' as const;
  if (state === 'failed') return 'foul' as const;
  if (state === 'stopped_budget') return 'watch' as const;
  if (state === 'running') return 'sea' as const;
  return 'plain' as const;
};

const isStepRefusedOrError = (step: PlanningRun['steps'][number]): boolean =>
  step.state === 'failed' ||
  step.is_error === true ||
  (typeof step.summary === 'string' && step.summary.startsWith('Refused:'));

const stripMarkdown = (text: string): string =>
  text
    .replaceAll(/\*\*([^*]+)\*\*/g, '$1')
    .replaceAll(/__([^_]+)__/g, '$1')
    .replaceAll(/`([^`]+)`/g, '$1')
    .trim();

export function PlanningLiveCard({
  runs,
  fallbackRun,
}: {
  runs: readonly PlanningRun[];
  fallbackRun: PlanData['planner_run'];
}) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const go = useGo();

  const hasAnyActive =
    runs.some((r) => isActive(r.state)) ||
    (fallbackRun !== null && isActive(fallbackRun.state)) ||
    runs.length === 0;
  const hasStopped =
    !hasAnyActive &&
    runs.some((r) => r.state === 'failed' || r.state === 'stopped_budget' || r.state === 'stopped');
  const snapshotKey = runs.map((r) => `${r.id}:${r.state}:${r.steps_used}:${r.active_ms}`).join('|');
  const snapshotRef = useRef<{ key: string; at: number }>({ key: '__init__', at: clock.now().getTime() });
  const mountRef = useRef<number>(clock.now().getTime());
  const [tickMs, setTickMs] = useState(0);

  if (snapshotRef.current.key !== snapshotKey) {
    snapshotRef.current = { key: snapshotKey, at: clock.now().getTime() };
  }

  useEffect(() => {
    setTickMs(0);
    if (!hasAnyActive) return;
    const timer = setInterval(() => {
      setTickMs(Math.max(0, clock.now().getTime() - snapshotRef.current.at));
    }, 1000);
    return () => clearInterval(timer);
  }, [clock, hasAnyActive, snapshotKey]);

  const auditors = runs.filter((r) => r.agent_type === 'auditor');
  const researchers = runs.filter((r) => r.agent_type === 'researcher');
  const planners = runs.filter((r) => r.agent_type === 'planner');

  const stageState = (group: readonly PlanningRun[], earlierDone: boolean): WayStep['state'] => {
    if (group.some((r) => isActive(r.state))) return 'now';
    if (group.length > 0 && group.every((r) => r.state === 'done')) return 'done';
    if (group.some((r) => r.state === 'failed' || r.state === 'stopped_budget' || r.state === 'stopped')) {
      return 'failed';
    }
    if (hasStopped) return 'failed';
    return earlierDone ? 'now' : 'ahead';
  };

  const auditDone = auditors.length > 0 && auditors.every((r) => r.state === 'done');
  const researchDone = researchers.some((r) => r.state === 'done');
  const plannerRunning = planners.some((r) => isActive(r.state));
  const plannerDone = planners.some((r) => r.state === 'done');
  const plannerStopped =
    !plannerRunning &&
    !plannerDone &&
    planners.some((r) => r.state === 'failed' || r.state === 'stopped_budget' || r.state === 'stopped');

  const stages: WayStep[] = [
    { key: 'audit', label: t('onboard4Plan.live.stage.audit'), state: stageState(auditors, true) },
    {
      key: 'research',
      label: t('onboard4Plan.live.stage.research'),
      state: stageState(researchers, auditDone),
    },
    {
      key: 'select',
      label: t('onboard4Plan.live.stage.select'),
      state: plannerDone
        ? 'done'
        : plannerStopped
          ? 'failed'
          : plannerRunning
            ? 'now'
            : researchDone && !hasStopped
              ? 'now'
              : hasStopped
                ? 'failed'
                : 'ahead',
    },
    {
      key: 'write',
      label: t('onboard4Plan.live.stage.write'),
      state: plannerDone
        ? 'done'
        : plannerStopped
          ? 'failed'
          : planners.some((r) => r.steps.some((s) => s.task === 'planner.plan')) && plannerRunning
            ? 'now'
            : 'ahead',
    },
  ];

  const totalCostMicros = runs.reduce((sum, r) => sum + r.cost_micros, 0);
  const totalSteps = runs.reduce((sum, r) => sum + r.steps_used, 0);
  // Coalesce active run intervals so idle pauses before retrying never inflate elapsed time.
  const nowMs = clock.now().getTime();
  const intervals = runs
    .map((r) => {
      const start = r.started_at !== null ? Date.parse(r.started_at) : Date.parse(r.created_at);
      const end = isActive(r.state) ? nowMs : r.ended_at !== null ? Date.parse(r.ended_at) : start;
      return Number.isNaN(start) || Number.isNaN(end) ? null : ([start, Math.max(start, end)] as const);
    })
    .filter((pair): pair is readonly [number, number] => pair !== null)
    .sort((a, b) => a[0] - b[0]);
  let mergedActiveMs = 0;
  let cur: readonly [number, number] | null = null;
  for (const [start, end] of intervals) {
    if (cur === null) cur = [start, end];
    else if (start <= cur[1]) cur = [cur[0], Math.max(cur[1], end)];
    else {
      mergedActiveMs += cur[1] - cur[0];
      cur = [start, end];
    }
  }
  if (cur !== null) mergedActiveMs += cur[1] - cur[0];

  const shownElapsedMs =
    intervals.length === 0
      ? hasAnyActive
        ? Math.max(0, nowMs - mountRef.current, tickMs)
        : 0
      : mergedActiveMs;

  const doneStages = stages.filter((s) => s.state === 'done').length;
  const share = plannerDone ? 1 : Math.min(0.95, (doneStages + (hasAnyActive ? 0.35 : 0)) / stages.length);

  const headerTitle = hasStopped ? t('onboard4Plan.live.stopped_title') : t('onboard4Plan.planning.title');
  const headerSubtitle = hasStopped
    ? t('onboard4Plan.live.stopped_subtitle')
    : runs.length === 0
      ? t('onboard4Plan.live.starting')
      : t('onboard4Plan.live.subtitle');

  const stepSummary = (run: PlanningRun): string => {
    if (run.state === 'done') return t('onboard4Plan.live.finished_steps', { count: run.steps_used });
    if (isActive(run.state)) return t('onboard4Plan.live.running_steps', { count: run.steps_used });
    return t('onboard4Plan.live.stopped_steps', { count: run.steps_used });
  };

  return (
    <Stack gap={16} anchor="planner-run">
      <Card level={2} ground="card">
        <Contours>
          <Stack gap={16}>
            <Row gap={16} align="center" justify="spread" wrap>
              <Row gap={12} align="center">
                <AgentBadge name={headerTitle} short="Pl" size="large" live={hasAnyActive} beside />
                <Col gap={2}>
                  <Text weight={600}>{headerTitle}</Text>
                  <Text size="small" tone="dim">
                    {headerSubtitle}
                  </Text>
                </Col>
              </Row>
              <Row gap={20} wrap>
                <Col gap={2}>
                  <Text size="tiny" tone="faint">
                    {t('onboard4Plan.live.elapsed')}
                  </Text>
                  <Text size="figure" face="mono" weight={600}>
                    {formatClock(shownElapsedMs)}
                  </Text>
                </Col>
                <Col gap={2}>
                  <Text size="tiny" tone="faint">
                    {t('onboard4Plan.live.cost')}
                  </Text>
                  <Text size="figure" face="mono" weight={600}>
                    {format.money(totalCostMicros)}
                  </Text>
                </Col>
                <Col gap={2}>
                  <Text size="tiny" tone="faint">
                    {t('onboard4Plan.live.steps')}
                  </Text>
                  <Text size="figure" face="mono" weight={600}>
                    {format.number(totalSteps)}
                  </Text>
                </Col>
              </Row>
            </Row>

            <Progress
              label={t('onboard4Plan.live.progress')}
              share={share}
              value={t('onboard4Plan.live.steps_count', { count: totalSteps })}
              state={plannerDone ? 'fair' : hasStopped ? 'watch' : 'sea'}
            />

            <Way
              label={t('onboard4Plan.live.stages_label')}
              steps={stages}
              words={{
                done: t('onboard4Plan.steps.done'),
                now: t('onboard4Plan.steps.now'),
                ahead: t('onboard4Plan.steps.ahead'),
                failed: t('onboard4Plan.steps.failed'),
              }}
            />

            {runs.length === 0 && fallbackRun !== null ? (
              <Row gap={8}>
                <Button
                  label={t('onboard4Plan.planning.open_run')}
                  size="small"
                  icon="pulse"
                  href={go.to('RunDetail', { run: fallbackRun.id })}
                  anchor="open-planner-run"
                />
              </Row>
            ) : null}
          </Stack>
        </Contours>
      </Card>

      {runs.length > 0 ? (
        <Stack gap={12}>
          {runs.map((run) => {
            const recentSteps = [...run.steps].slice(-4).reverse();
            const hasResult =
              (run.result_summary !== null &&
                run.result_summary !== undefined &&
                run.result_summary !== '') ||
              (run.highlights !== undefined && run.highlights.length > 0);
            return (
              <Card
                key={run.id}
                level={2}
                body="flush"
                title={run.agent_name}
                note={run.target_label ?? undefined}
                actions={
                  <Row gap={8} align="center" wrap>
                    <Text size="tiny" face="mono" tone="faint">
                      {`${stepSummary(run)} · ${format.money(run.cost_micros)}`}
                    </Text>
                    <Chip state={chipStateOf(run.state)}>{run.state.replaceAll('_', ' ')}</Chip>
                    <Button
                      label={t('onboard4Plan.planning.open_run')}
                      size="small"
                      kind="ghost"
                      icon="pulse"
                      href={go.to('RunDetail', { run: run.id })}
                      anchor={`open-run-${run.id}`}
                    />
                  </Row>
                }
              >
                <Col pad={12} gap={8}>
                  <Row gap={8} align="center">
                    <AgentBadge
                      name={run.agent_name}
                      short={shortBadge(run.agent_type)}
                      live={isActive(run.state)}
                    />
                    <Text
                      size="small"
                      tone={
                        run.state === 'failed' ? 'foul' : run.state === 'stopped_budget' ? 'watch' : 'dim'
                      }
                    >
                      {run.state_reason ?? stepSummary(run)}
                    </Text>
                  </Row>

                  {hasResult ? (
                    <Note
                      state={run.state === 'done' ? 'fair' : 'plain'}
                      title={run.result_summary ?? t('onboard4Plan.live.findings_title')}
                    >
                      {run.highlights !== undefined && run.highlights.length > 0 ? (
                        <Col gap={4}>
                          {run.highlights.map((line) => (
                            <Text key={line} size="small" tone="dim">
                              {`• ${line}`}
                            </Text>
                          ))}
                        </Col>
                      ) : undefined}
                    </Note>
                  ) : null}

                  {recentSteps.length > 0 ? (
                    <Col gap={4}>
                      <Text size="tiny" tone="faint">
                        {t('onboard4Plan.live.recent_steps')}
                      </Text>
                      <List label={run.agent_name}>
                        {recentSteps.map((step, index) => {
                          const isErr = isStepRefusedOrError(step);
                          const label = step.operation ?? step.task ?? step.name;
                          return (
                            <ListRow
                              key={`${run.id}-${step.seq}`}
                              top
                              last={index === recentSteps.length - 1}
                              lead={<Dot state={isErr ? 'foul' : step.state === 'done' ? 'fair' : 'sea'} />}
                              title={label}
                              meta={step.summary !== null ? stripMarkdown(step.summary) : undefined}
                              trail={
                                step.duration_ms !== null ? (
                                  <Text size="tiny" face="mono" tone="faint">
                                    {format.duration(step.duration_ms, 'short')}
                                  </Text>
                                ) : undefined
                              }
                            />
                          );
                        })}
                      </List>
                    </Col>
                  ) : null}
                </Col>
              </Card>
            );
          })}
        </Stack>
      ) : null}
    </Stack>
  );
}
