/** Who works for whom: the live agent tree. Chapter 18b section 2.1. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import {
  type AgentBranch,
  AgentTree,
  Badge,
  Button,
  Card,
  Empty,
  ProductDot,
  productColor,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { type AgentRow, agentCardState, agentStateWords, pauseScopeWords, runStateWords } from './shared.ts';

const { useAct, useGo } = screenHooks('Agents');

function agentLine(
  row: AgentRow,
  t: ReturnType<typeof useWords>['t'],
  format: ReturnType<typeof useWords>['format'],
): string {
  const activeRun = row.runs[0];
  if (activeRun?.what) return activeRun.what;
  if (activeRun?.now) return activeRun.now.name;
  if (row.paused_by !== null) {
    return row.pause !== null
      ? t('agents.tree.pause_self')
      : t('agents.tree.paused_by', { scope: t(pauseScopeWords[row.paused_by]) });
  }
  if (row.last_run !== null) {
    const what = row.last_run.what ?? t(runStateWords[row.last_run.state]);
    return row.last_run.finished_at !== null
      ? t('agents.tree.last_run.at', { at: format.dateTime(row.last_run.finished_at), what })
      : t('agents.tree.last_run', { what });
  }
  return t('agents.tree.idle_line');
}

export function AgentHierarchyCard({
  agentsRead,
  selectedId,
  onSelect,
}: {
  agentsRead: Read<DataOf<'main', 'agent.list'>>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];
  const pauseAct = useAct('agent.pause', { refresh: ['agent.list', 'agent.get', 'run.list'] });
  const resumeAct = useAct('agent.resume', { refresh: ['agent.list', 'agent.get', 'run.list'] });

  const productPlace = (productId: string | null) =>
    productId === null ? undefined : products.find((p) => p.id === productId)?.place;

  return (
    <Card level={2} title={t('agents.tree.title')} footer={t('agents.tree.footer')} anchor="agent-tree-card">
      <ActAnswer act={pauseAct} label={t('agents.pause.title')} />
      <ActAnswer act={resumeAct} label={t('agents.pause.title')} />
      <Reading read={agentsRead}>
        {(data) => {
          const orchestrator = data.items.find((item) => item.kind === 'orchestrator');
          const supervisors = data.items.filter((item) => item.kind === 'supervisor');

          const toBranch = (row: AgentRow, isRoot: boolean): AgentBranch => {
            const place = productPlace(row.product_id);
            const isPaused = row.paused_by !== null;
            const subChildren: AgentBranch[] = row.subagents.map((sub) => ({
              key: sub.id,
              card: {
                name: sub.agent_name,
                line: sub.wait?.ends ?? sub.now?.name ?? sub.what ?? t(runStateWords[sub.state]),
                state:
                  sub.state === 'waiting'
                    ? 'needs'
                    : sub.state === 'running'
                      ? 'live'
                      : sub.state === 'stopped' || sub.state === 'failed'
                        ? 'stopped'
                        : 'idle',
                stateLabel: t(runStateWords[sub.state]),
                anchor: `run-${sub.id}`,
                onPress: () => onSelect(row.id),
                children: (
                  <Row wrap justify="spread" gap={8} align="center">
                    <Text size="small" face="mono" tone="faint">
                      {sub.id.slice(0, 4)}
                    </Text>
                    <Row gap={12} align="center">
                      {sub.active_ms > 0 ? (
                        <Text size="small" face="mono" tone="dim">
                          {format.duration(sub.active_ms, 'short')}
                        </Text>
                      ) : null}
                      <Text size="small" face="mono" weight={600}>
                        {format.money(sub.cost_micros)}
                      </Text>
                    </Row>
                  </Row>
                ),
              },
            }));

            const childBranches: AgentBranch[] = isRoot
              ? [...supervisors.map((sup) => toBranch(sup, false)), ...subChildren]
              : subChildren;

            const isOwnPause = row.pause !== null;
            const waitsCount = row.waits_for_person.length;
            const activeRun = row.runs[0] ?? null;

            return {
              key: row.id,
              card: {
                name: row.name,
                line: agentLine(row, t, format),
                state: agentCardState[row.state],
                stateLabel: t(agentStateWords[row.state]),
                anchor: `agent-${row.id}`,
                onPress: () => onSelect(row.id),
                children: (
                  <Stack gap={6}>
                    <Row wrap justify="spread" gap={8} align="center">
                      <Row wrap gap={8} align="center">
                        {place === undefined ? null : <ProductDot color={productColor(place)} />}
                        {row.today.runs > 0 ? (
                          <Text size="small" face="mono" tone="faint">
                            {t('agents.tree.open_runs', { count: row.today.runs })}
                          </Text>
                        ) : null}
                        {waitsCount > 0 ? (
                          <Badge hot label={t('agents.tree.waits_count', { count: waitsCount })}>
                            {t('agents.tree.waits_count', { count: waitsCount })}
                          </Badge>
                        ) : null}
                        {selectedId === row.id ? <Badge>{t('agents.panel.title')}</Badge> : null}
                      </Row>
                      <Row gap={12} align="center">
                        {activeRun !== null && activeRun.active_ms > 0 ? (
                          <Text size="small" face="mono" tone="dim">
                            {format.duration(activeRun.active_ms, 'short')}
                          </Text>
                        ) : null}
                        <Text size="small" face="mono" weight={600}>
                          {t('agents.tree.cost_today', { cost: format.money(row.today.cost_micros) })}
                        </Text>
                      </Row>
                    </Row>
                    <Row wrap gap={8}>
                      <Button
                        size="small"
                        kind={selectedId === row.id ? 'primary' : 'ghost'}
                        label={t('agents.tree.view_agent', { name: row.name })}
                        anchor={`inspect-${row.id}`}
                        onPress={() => onSelect(row.id)}
                      />
                      {isPaused && isOwnPause ? (
                        <ActButton
                          act={resumeAct}
                          input={{ agent_id: row.id }}
                          label={t('agents.tree.resume_agent', { name: row.name })}
                          size="small"
                          kind="ghost"
                          icon="play"
                          anchor={`resume-${row.id}`}
                          elsewhere
                        />
                      ) : isPaused && row.paused_by !== null ? (
                        <Button
                          size="small"
                          kind="ghost"
                          icon="play"
                          label={t('agents.tree.resume_agent', { name: row.name })}
                          disabled
                          reason={t('agents.pause.held_by_scope', {
                            scope: t(pauseScopeWords[row.paused_by]),
                          })}
                          anchor={`resume-${row.id}`}
                        />
                      ) : (
                        <ActButton
                          act={pauseAct}
                          input={{ agent_id: row.id }}
                          label={t('agents.tree.pause_agent', { name: row.name })}
                          size="small"
                          kind="ghost"
                          icon="pause"
                          anchor={`pause-${row.id}`}
                          elsewhere
                        />
                      )}
                    </Row>
                  </Stack>
                ),
              },
              ...(childBranches.length > 0 ? { children: childBranches } : {}),
            };
          };

          const roots =
            orchestrator !== undefined
              ? [toBranch(orchestrator, true)]
              : data.items.map((r) => toBranch(r, false));

          return (
            <Stack gap={12}>
              <AgentTree label={t('agents.tree.label')} branches={roots} />
              {supervisors.length === 0 ? (
                <Empty
                  action={
                    <Button
                      label={t('agents.tree.empty.action')}
                      href={go.to('Onboard1Register', {})}
                      anchor="register-product"
                    />
                  }
                >
                  {t('agents.tree.empty.body')}
                </Empty>
              ) : null}
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
