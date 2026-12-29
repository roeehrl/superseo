/** Agents: the live map. `/agents`. Chapter 18b section 2.1. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { usePreferences } from '@superseo/screens/session';
import { Button, Kpis, MainAside, Note, PageHead, Progress, Row, Stack, Text } from '@superseo/ui';
import { CostTodayCard } from './parts/cost.tsx';
import { AgentLanesCard } from './parts/lanes.tsx';
import { AgentDetailPanel } from './parts/panel.tsx';
import { PauseCard } from './parts/pause.tsx';
import { parseRangeHours, waitKindWords } from './parts/shared.ts';
import { AgentHierarchyCard } from './parts/tree.tsx';
import { OwnTypesCard } from './parts/types.tsx';
import { WaitingRunsCard } from './parts/waiting.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('Agents');

function Agents() {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const { mode } = usePreferences();
  const isPower = mode === 'power';
  const go = useGo();
  const [params, setParams] = useParams();

  const { choice: rangeChoice, hours: rangeHours } = parseRangeHours(params.range);
  const orgRead = useRead('org.get', {}, { events: ['pause.*'] });
  const agentsRead = useRead('agent.list', {}, { events: ['run.*', 'pause.*', 'product.*'] });
  const runsRead = useRead('run.list', { limit: 100, order: 'newest' }, { events: ['run.*'] });
  const waitingRead = useReadPages(
    'run.list',
    { limit: 20, states: ['waiting'], order: 'newest' },
    { events: ['run.*', 'approval.*', 'handoff.*'] },
  );
  const decisionsRead = useReadPages(
    'decision.list',
    { state: 'waiting', limit: 50 },
    { events: ['decision.*', 'run.*'] },
  );
  useEveryPage(decisionsRead);
  const budgetRead = useRead('budget.get', {}, { events: ['run.*', 'budget.*'] });
  const ledgerRead = useRead(
    'budget.ledger',
    { group_by: 'agent_type', by_day: false },
    { events: ['run.*', 'budget.*'] },
  );
  const typesRead = useRead('agent.type_list', {}, { events: ['pause.*', 'run.*'] });

  const pauseAll = useAct('org.agents_pause', {
    refresh: ['org.get', 'agent.list', 'agent.get', 'run.list'],
  });
  const resumeAll = useAct('org.agents_resume', {
    refresh: ['org.get', 'agent.list', 'agent.get', 'run.list'],
  });

  const orgPaused = orgRead.state === 'ready' ? orgRead.data.pauses.agents.is_on : false;
  const platformStops = orgRead.state === 'ready' ? orgRead.data.platform_stops : [];

  const agents = agentsRead.state === 'ready' ? agentsRead.data.items : [];
  const defaultAgentId =
    params.agent ?? agents.find((a) => a.kind === 'orchestrator')?.id ?? agents[0]?.id ?? null;
  const workingCount = agents.filter((a) => a.state === 'working').length;
  const activeSubagentCount = agents.reduce((sum, a) => sum + a.subagents.length, 0);
  const waitingCount = waitingRead.state === 'ready' ? waitingRead.items.length : 0;

  const title =
    agentsRead.state !== 'ready'
      ? t('agents.title.default')
      : t('agents.title.summary', {
          working:
            workingCount === 0
              ? t('agents.title.working.none')
              : workingCount === 1
                ? t('agents.title.working.one')
                : t('agents.title.working.other', { count: workingCount }),
          waiting:
            waitingCount === 0
              ? t('agents.title.waiting.none')
              : waitingCount === 1
                ? t('agents.title.waiting.one')
                : t('agents.title.waiting.other', { count: waitingCount }),
        });

  const nowAt = format.dateTime(agentsRead.state === 'ready' ? agentsRead.data.read_at : clock.now());
  const eyebrow = orgPaused
    ? t('agents.eyebrow.paused', { at: nowAt })
    : t('agents.eyebrow.live', { at: nowAt });

  const dayBudget =
    budgetRead.state === 'ready'
      ? budgetRead.data.budgets.find((b) => b.subject === 'organization' && b.period === 'day')
      : undefined;
  const spentDay = budgetRead.state === 'ready' ? budgetRead.data.spent.day_micros : 0;

  const waitingBreakdown = (() => {
    if (waitingRead.state !== 'ready' || waitingRead.items.length === 0) return t('agents.kpi.waiting.none');
    const byKind = new Map<string, number>();
    for (const run of waitingRead.items) {
      const key = run.wait?.for ?? 'event';
      byKind.set(key, (byKind.get(key) ?? 0) + 1);
    }
    const parts = [...byKind.entries()].map(
      ([k, count]) =>
        `${count} ${t(waitKindWords[k as keyof typeof waitKindWords] ?? 'agents.wait_kind.event')}`,
    );
    return t('agents.kpi.waiting.breakdown', { parts: format.list(parts) });
  })();

  const oldestWait =
    waitingRead.state === 'ready'
      ? waitingRead.items.reduce<string | null>((oldest, run) => {
          const since = run.wait?.since ?? null;
          if (since === null) return oldest;
          if (oldest === null || since < oldest) return since;
          return oldest;
        }, null)
      : null;

  const totalRunsToday = agents.reduce((sum, a) => sum + a.today.runs, 0);
  const totalCallsToday =
    ledgerRead.state === 'ready'
      ? ledgerRead.data.today.calls
      : agents.reduce((sum, a) => sum + a.today.model_calls, 0);

  return (
    <Stack gap={16}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        sub={t('agents.sub')}
        actions={
          <Row wrap gap={8}>
            <Button
              label={t('agents.action.runs')}
              icon="pulse"
              href={go.to('Runs', {})}
              anchor="open-runs"
            />
            {orgPaused ? (
              <ActButton
                act={resumeAll}
                input={{}}
                label={t('agents.action.resume_all')}
                icon="play"
                anchor="resume-all-agents"
                elsewhere
              />
            ) : (
              <ActButton
                act={pauseAll}
                input={{}}
                label={t('agents.action.pause_all')}
                icon="pause"
                kind="danger"
                anchor="pause-all-agents"
                elsewhere
              />
            )}
          </Row>
        }
      />

      <ActAnswer act={pauseAll} label={t('agents.action.pause_all')} />
      <ActAnswer act={resumeAll} label={t('agents.action.resume_all')} />

      {orgPaused ? (
        <Note state="foul" title={t('agents.banner.org_paused')}>
          <Text size="small">{t('agents.banner.org_paused.detail')}</Text>
          {orgRead.state === 'ready' && orgRead.data.pauses.agents.changed_at !== null ? (
            <Text size="small" tone="faint">
              {t('agents.banner.org_paused.by', {
                actor: orgRead.data.pauses.agents.changed_by?.name ?? t('agents.scope.organization'),
                at: format.dateTime(orgRead.data.pauses.agents.changed_at),
              })}
            </Text>
          ) : null}
        </Note>
      ) : null}

      {platformStops.map((stop, idx) => (
        <Note key={`${stop.stops}-${idx}`} state="foul" title={t('agents.banner.platform_stop')}>
          <Text size="small">{t('agents.banner.platform_stop.detail', { what: stop.what })}</Text>
          {stop.since !== null ? (
            <Text size="small" tone="faint">
              {t('agents.banner.platform_stop.since', { at: format.dateTime(stop.since) })}
            </Text>
          ) : null}
        </Note>
      ))}

      <Kpis
        items={[
          {
            key: 'working',
            label: t('agents.kpi.working'),
            value: agentsRead.state === 'ready' ? format.number(workingCount) : '–',
            unit:
              agentsRead.state === 'ready' && activeSubagentCount > 0
                ? t('agents.kpi.working.subagents', { count: activeSubagentCount })
                : undefined,
            source: t(isPower ? 'agents.kpi.working.source' : 'agents.kpi.working.source_simple'),
            anchor: 'figure-working',
          },
          {
            key: 'waiting',
            label: t('agents.kpi.waiting'),
            value: waitingRead.state === 'ready' ? format.number(waitingCount) : '–',
            unit:
              waitingRead.state === 'ready'
                ? t('agents.kpi.waiting.unit', { count: waitingCount })
                : undefined,
            source: (
              <Stack gap={4}>
                <Text size="small" tone="dim">
                  {waitingBreakdown}
                </Text>
                <Text size="small" tone="faint">
                  {oldestWait !== null
                    ? t('agents.kpi.waiting.oldest', { at: format.dateTime(oldestWait) })
                    : t(isPower ? 'agents.kpi.waiting.source' : 'agents.kpi.waiting.source_simple')}
                </Text>
              </Stack>
            ),
            anchor: 'figure-waiting',
          },
          {
            key: 'spent',
            label: t('agents.kpi.spent'),
            value: budgetRead.state === 'ready' ? format.money(spentDay) : '–',
            unit:
              dayBudget !== undefined
                ? t('agents.kpi.spent.of', { budget: format.money(dayBudget.amount_micros) })
                : undefined,
            drawing:
              dayBudget !== undefined && dayBudget.amount_micros > 0 ? (
                <Progress
                  label={t('agents.kpi.spent.progress')}
                  share={spentDay / dayBudget.amount_micros}
                  value={t('agents.kpi.spent.of', { budget: format.money(dayBudget.amount_micros) })}
                  state={
                    dayBudget.state === 'spent' ? 'foul' : dayBudget.state === 'warned' ? 'watch' : 'sea'
                  }
                />
              ) : undefined,
            source: t(isPower ? 'agents.kpi.spent.source' : 'agents.kpi.spent.source_simple', {
              at: format.time(budgetRead.state === 'ready' ? budgetRead.data.read_at : clock.now()),
            }),
            anchor: 'figure-spent',
          },
          {
            key: 'runs',
            label: t('agents.kpi.runs'),
            value: agentsRead.state === 'ready' ? format.number(totalRunsToday) : '–',
            source: t(isPower ? 'agents.kpi.runs.source' : 'agents.kpi.runs.source_simple', {
              at: format.time(agentsRead.state === 'ready' ? agentsRead.data.day_started_at : clock.now()),
            }),
            anchor: 'figure-runs',
          },
          {
            key: 'calls',
            label: t('agents.kpi.calls'),
            value:
              agentsRead.state === 'ready' || ledgerRead.state === 'ready'
                ? format.number(totalCallsToday)
                : '–',
            source: t(isPower ? 'agents.kpi.calls.source' : 'agents.kpi.calls.source_simple', {
              at: format.time(ledgerRead.state === 'ready' ? ledgerRead.data.read_at : clock.now()),
            }),
            anchor: 'figure-calls',
          },
        ]}
      />

      <MainAside
        width="wide"
        aside={
          <Stack gap={16}>
            <AgentDetailPanel agentId={defaultAgentId} />
            <PauseCard orgRead={orgRead} agentsRead={agentsRead} />
          </Stack>
        }
      >
        <Stack gap={16}>
          <AgentHierarchyCard
            agentsRead={agentsRead}
            selectedId={defaultAgentId}
            onSelect={(id) => setParams({ agent: id })}
          />
          <AgentLanesCard
            agentsRead={agentsRead}
            runsRead={runsRead}
            range={rangeChoice}
            hours={rangeHours}
            onRangeChange={(next) => setParams({ range: next })}
          />
          <WaitingRunsCard waitingRead={waitingRead} decisionsRead={decisionsRead} />
          <CostTodayCard
            budgetRead={budgetRead}
            ledgerRead={ledgerRead}
            runsRead={runsRead}
            dayStartedAt={agentsRead.state === 'ready' ? agentsRead.data.day_started_at : null}
          />
          <OwnTypesCard typesRead={typesRead} />
        </Stack>
      </MainAside>
    </Stack>
  );
}

export default defineScreen('Agents', {
  Component: Agents,
  title: (t) => t('screen.Agents'),
});
