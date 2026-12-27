/** The selected agent panel: run, operations, safety, model routes, layers, notes and recent runs. Chapter 18b section 2.1. */
import {
  ActAnswer,
  ActButton,
  isHidden,
  LevelPlaceholder,
  ListReading,
  Reading,
} from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Empty,
  Facts,
  Link,
  List,
  ListRow,
  Progress,
  Row,
  Rule,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import {
  agentKindWords,
  agentStateWords,
  noteSourceWords,
  outsideTextWords,
  outwardReachWords,
  pauseScopeWords,
  privateDataWords,
  routeKindWords,
  runChipState,
  runStateWords,
  shortId,
} from './shared.ts';

const { useRead, useReadPages, useAct, useGo } = screenHooks('Agents');

export function AgentDetailPanel({ agentId }: { agentId: string | null }) {
  const { t, format } = useWords();
  const go = useGo();
  const [showAllOps, setShowAllOps] = useState(false);
  const [showAllRuns, setShowAllRuns] = useState(false);

  const detailRead = useRead('agent.get', agentId === null ? null : { agent_id: agentId }, {
    events: ['run.*', 'pause.*'],
  });
  const notesRead = useReadPages(
    'agent.note_list',
    agentId === null ? null : { agent_id: agentId, limit: 20 },
    { events: ['run.*', 'chat.*'], idOf: (row) => `${row.note_id}-${row.version}` },
  );

  const pauseAct = useAct('agent.pause', { refresh: ['agent.list', 'agent.get', 'run.list'] });
  const resumeAct = useAct('agent.resume', { refresh: ['agent.list', 'agent.get', 'run.list'] });
  const removeNoteAct = useAct('agent.note_remove', { refresh: ['agent.note_list'] });
  const chatAct = useAct('chat.thread_open', {
    onDone: (data) => {
      go.to('Chats', { thread: data.thread_id });
    },
  });

  if (agentId === null) {
    return (
      <Card level={2} title={t('agents.panel.title')} anchor="agent-panel">
        <Empty>{t('agents.panel.empty')}</Empty>
      </Card>
    );
  }

  return (
    <Card level={2} title={t('agents.panel.title')} anchor="agent-panel">
      <Reading read={detailRead}>
        {(agent) => {
          const live = agent.live;
          const activeRun = live?.runs[0] ?? agent.open_runs[0] ?? null;
          const isPaused = live?.paused_by !== null && live?.paused_by !== undefined;
          const isOwnPause = live?.pause !== null && live?.pause !== undefined;
          const noteActions = (
            <Stack gap={8}>
              <ActAnswer act={pauseAct} label={t('agents.panel.pause', { name: agent.name })} />
              <ActAnswer act={resumeAct} label={t('agents.panel.resume', { name: agent.name })} />
              <ActAnswer act={chatAct} label={t('agents.panel.chat', { name: agent.name })} />
              <ActAnswer
                act={removeNoteAct}
                label={t('agents.panel.notes.remove')}
                done={t('agents.panel.notes.removed')}
              />
            </Stack>
          );

          const openChatInput = {
            ...(agent.id === null ? {} : { agent_id: agent.id }),
            ...(agent.product === null ? {} : { product_id: agent.product.id }),
          };

          const hiddenForTask = (task: DataOf<'main', 'agent.get'>['model_tasks'][number]) =>
            isHidden(task.route) ? task.route : null;
          const hiddenForLayer = (layer: DataOf<'main', 'agent.get'>['instruction_layers'][number]) =>
            isHidden(layer.versions) ? layer.versions : null;

          return (
            <Stack gap={16}>
              <Stack gap={8}>
                <Row wrap gap={8}>
                  <Text weight={600} size="large">
                    {agent.name}
                  </Text>
                  {live !== null ? (
                    <Chip
                      state={
                        live.state === 'working'
                          ? 'sea'
                          : live.state === 'waiting'
                            ? 'magenta'
                            : live.state === 'paused'
                              ? 'foul'
                              : 'plain'
                      }
                    >
                      {t(agentStateWords[live.state])}
                    </Chip>
                  ) : null}
                </Row>
                <Text size="small" tone="faint">
                  {t(agentKindWords[agent.kind])}
                </Text>
                {agent.purpose !== null ? (
                  <Text size="small" tone="dim">
                    {agent.purpose}
                  </Text>
                ) : null}
              </Stack>

              <Facts
                items={[
                  ...(agent.product !== null
                    ? [{ key: 'product', term: t('agents.panel.product'), value: agent.product.name }]
                    : []),
                  {
                    key: 'doing',
                    term: t('agents.panel.doing'),
                    value: activeRun?.what ?? activeRun?.now?.name ?? t('agents.panel.idle'),
                  },
                  ...(activeRun !== null
                    ? [
                        {
                          key: 'run',
                          term: t('agents.panel.run'),
                          value: (
                            <Row wrap gap={8}>
                              <Link href={go.to('RunDetail', { run: activeRun.id })}>
                                {shortId(activeRun.id)}
                              </Link>
                              <Text size="small" face="mono" tone="faint">
                                {t('agents.panel.run_steps', {
                                  used: activeRun.steps_used,
                                  max: activeRun.max_steps,
                                })}
                              </Text>
                            </Row>
                          ),
                        },
                        {
                          key: 'cost',
                          term: t('agents.panel.cost'),
                          value: (
                            <Stack gap={4}>
                              <Text size="small" face="mono">
                                {t('agents.panel.cost_of', {
                                  spent: format.money(activeRun.cost_with_subagents_micros),
                                  budget: format.money(activeRun.budget_micros),
                                })}
                              </Text>
                              <Progress
                                label={t('agents.panel.cost')}
                                share={
                                  activeRun.budget_micros > 0
                                    ? activeRun.cost_with_subagents_micros / activeRun.budget_micros
                                    : 0
                                }
                                value={t('agents.panel.cost_of', {
                                  spent: format.money(activeRun.cost_with_subagents_micros),
                                  budget: format.money(activeRun.budget_micros),
                                })}
                                state={
                                  activeRun.cost_with_subagents_micros >= activeRun.budget_micros
                                    ? 'watch'
                                    : 'sea'
                                }
                              />
                            </Stack>
                          ),
                        },
                      ]
                    : []),
                ]}
              />

              <Row wrap gap={8}>
                {agent.id !== null ? (
                  isPaused && isOwnPause ? (
                    <ActButton
                      act={resumeAct}
                      input={{ agent_id: agent.id }}
                      label={t('agents.panel.resume', { name: agent.name })}
                      size="small"
                      icon="play"
                      anchor="panel-resume"
                      elsewhere
                    />
                  ) : isPaused && live?.paused_by !== null && live?.paused_by !== undefined ? (
                    <Button
                      size="small"
                      icon="play"
                      label={t('agents.panel.resume', { name: agent.name })}
                      disabled
                      reason={t('agents.pause.held_by_scope', {
                        scope: t(pauseScopeWords[live.paused_by]),
                      })}
                      anchor="panel-resume"
                    />
                  ) : (
                    <ActButton
                      act={pauseAct}
                      input={{ agent_id: agent.id }}
                      label={t('agents.panel.pause', { name: agent.name })}
                      size="small"
                      icon="pause"
                      anchor="panel-pause"
                      elsewhere
                    />
                  )
                ) : null}
                <ActButton
                  act={chatAct}
                  input={openChatInput}
                  label={t('agents.panel.chat', { name: agent.name })}
                  size="small"
                  icon="chat"
                  anchor="panel-chat"
                  elsewhere
                />
              </Row>

              {noteActions}

              <Rule />

              <Stack gap={8}>
                <Row wrap gap={8}>
                  <Text weight={600} size="small">
                    {t('agents.panel.operations')}
                  </Text>
                  <Tag>{t('agents.panel.operations.count', { count: agent.type.operations.length })}</Tag>
                </Row>
                {agent.type.operations.length === 0 ? (
                  <Text size="small" tone="faint">
                    {t('agents.panel.operations.empty')}
                  </Text>
                ) : (
                  <Stack gap={4}>
                    <Row wrap gap={4}>
                      {(showAllOps ? agent.type.operations : agent.type.operations.slice(0, 18)).map((op) => (
                        <Tag key={op.name}>{`${op.name} · ${op.effect}`}</Tag>
                      ))}
                    </Row>
                    {agent.type.operations.length > 18 ? (
                      <Button
                        size="small"
                        kind="ghost"
                        label={
                          showAllOps
                            ? t('agents.panel.operations.show_less')
                            : t('agents.panel.operations.more', { count: agent.type.operations.length - 18 })
                        }
                        onPress={() => setShowAllOps((prev) => !prev)}
                      />
                    ) : null}
                  </Stack>
                )}
              </Stack>

              <Stack gap={4}>
                <Text weight={600} size="small">
                  {t('agents.panel.safety')}
                </Text>
                <Text size="small" tone="dim">
                  {t('agents.panel.safety.outside', {
                    value: t(outsideTextWords[agent.type.safety.outside_text]),
                  })}
                </Text>
                <Text size="small" tone="dim">
                  {t('agents.panel.safety.private', {
                    value: t(privateDataWords[agent.type.safety.private_data]),
                  })}
                </Text>
                <Text size="small" tone="dim">
                  {t('agents.panel.safety.outward', {
                    value: t(outwardReachWords[agent.type.safety.outward_reach]),
                  })}
                </Text>
                <Text size="small" tone="faint">
                  {agent.type.safety.kept_to_two_by}
                </Text>
              </Stack>

              <Rule />

              <Stack gap={8}>
                <Text weight={600} size="small">
                  {t('agents.panel.routes')}
                </Text>
                {agent.model_tasks.length === 0 ? (
                  <Text size="small" tone="faint">
                    {t('agents.panel.routes.empty')}
                  </Text>
                ) : (
                  <List label={t('agents.panel.routes')}>
                    {agent.model_tasks.map((task) => {
                      const hiddenRoute = hiddenForTask(task);
                      return (
                        <ListRow
                          key={task.task}
                          title={task.task}
                          meta={
                            <Stack gap={4}>
                              <Text size="small" tone="dim">
                                {task.does}
                              </Text>
                              {task.answered_by.map((pair, idx) => (
                                <Text key={`${pair.provider}-${idx}`} size="small" face="mono" tone="faint">
                                  {t('agents.panel.routes.answered_by', {
                                    provider: pair.provider,
                                    tier: pair.tier ?? t('agents.panel.routes.tier_unknown'),
                                  })}
                                </Text>
                              ))}
                              {hiddenRoute !== null ? (
                                <LevelPlaceholder hidden={hiddenRoute} />
                              ) : task.route !== null && !isHidden(task.route) ? (
                                <Stack gap={4}>
                                  <Text size="small" tone="dim">
                                    {t('agents.panel.routes.kind', {
                                      kind:
                                        task.route.kind in routeKindWords
                                          ? t(routeKindWords[task.route.kind as keyof typeof routeKindWords])
                                          : task.route.kind,
                                      version: task.route.version,
                                    })}
                                  </Text>
                                  <Text size="small" tone="faint">
                                    {t('agents.panel.routes.candidates', {
                                      list: format.list(
                                        task.route.candidates.map((c) =>
                                          t('agents.panel.routes.answered_by', {
                                            provider: c.provider,
                                            tier: c.tier ?? t('agents.panel.routes.tier_unknown'),
                                          }),
                                        ),
                                      ),
                                    })}
                                  </Text>
                                  <Text size="small" tone="faint">
                                    {t('agents.panel.routes.rules', { count: task.route.rules.length })}
                                  </Text>
                                </Stack>
                              ) : null}
                            </Stack>
                          }
                          trail={
                            <Stack gap={4}>
                              <Text size="small" face="mono">
                                {format.money(task.cost_today_micros)}
                              </Text>
                              <Text size="small" tone="faint">
                                {t('agents.panel.routes.calls_today', { count: task.calls_today })}
                              </Text>
                            </Stack>
                          }
                        />
                      );
                    })}
                  </List>
                )}
              </Stack>

              <Rule />

              <Stack gap={8}>
                <Row wrap gap={8}>
                  <Text weight={600} size="small">
                    {t('agents.panel.layers')}
                  </Text>
                  <Link href={go.to('Instructions', { role: agent.agent_type })}>
                    {t('agents.panel.layers.open')}
                  </Link>
                </Row>
                <List label={t('agents.panel.layers')}>
                  {agent.instruction_layers.map((layer) => {
                    const hidden = hiddenForLayer(layer);
                    return (
                      <ListRow
                        key={layer.layer}
                        title={t('agents.panel.layers.item', {
                          number: layer.layer,
                          name: layer.name,
                        })}
                        meta={
                          hidden !== null ? (
                            <LevelPlaceholder hidden={hidden} />
                          ) : Array.isArray(layer.versions) && layer.versions.length > 0 ? (
                            <Row wrap gap={4}>
                              {layer.versions.map((ver) => (
                                <Tag key={ver.id}>
                                  {t('agents.panel.layers.version', { version: ver.version })}
                                </Tag>
                              ))}
                            </Row>
                          ) : (
                            <Text size="small" tone="faint">
                              {t('agents.panel.layers.empty')}
                            </Text>
                          )
                        }
                        trail={
                          layer.locked ? <Tag look="ink">{t('agents.panel.layers.locked')}</Tag> : undefined
                        }
                      />
                    );
                  })}
                </List>
              </Stack>

              <Rule />

              <Stack gap={8}>
                <Text weight={600} size="small">
                  {t('agents.panel.notes')}
                </Text>
                <ListReading
                  read={notesRead}
                  empty={
                    <Text size="small" tone="faint">
                      {t('agents.panel.notes.empty')}
                    </Text>
                  }
                >
                  {(notes) => (
                    <List label={t('agents.panel.notes')}>
                      {notes.map((note) => (
                        <ListRow
                          key={`${note.note_id}-${note.version}`}
                          title={note.body}
                          meta={
                            <Text size="small" tone="faint">
                              {t(noteSourceWords[note.source])}
                            </Text>
                          }
                          trail={
                            <ActButton
                              act={removeNoteAct}
                              input={{ note_id: note.note_id }}
                              label={t('agents.panel.notes.remove')}
                              size="small"
                              kind="ghost"
                              icon="trash"
                              anchor={`remove-note-${note.note_id}`}
                              elsewhere
                            />
                          }
                        />
                      ))}
                    </List>
                  )}
                </ListReading>
              </Stack>

              <Rule />

              <Stack gap={8}>
                <Row wrap gap={8}>
                  <Text weight={600} size="small">
                    {t('agents.panel.recent')}
                  </Text>
                  <Link href={go.to('Runs', { agent: agent.id ?? undefined })}>
                    {t('agents.panel.recent.all')}
                  </Link>
                </Row>
                {agent.recent_runs.length === 0 ? (
                  <Text size="small" tone="faint">
                    {t('agents.panel.recent.empty')}
                  </Text>
                ) : (
                  <Stack gap={4}>
                    <List label={t('agents.panel.recent')}>
                      {(showAllRuns ? agent.recent_runs : agent.recent_runs.slice(0, 6)).map((run) => (
                        <ListRow
                          key={run.id}
                          title={run.what ?? shortId(run.id)}
                          href={go.to('RunDetail', { run: run.id })}
                          meta={
                            <Row wrap gap={8}>
                              <Chip state={runChipState[run.state]}>{t(runStateWords[run.state])}</Chip>
                              <Text size="small" face="mono" tone="faint">
                                {shortId(run.id)}
                              </Text>
                            </Row>
                          }
                          trail={
                            <Text size="small" face="mono">
                              {format.money(run.cost_with_subagents_micros)}
                            </Text>
                          }
                        />
                      ))}
                    </List>
                    {agent.recent_runs.length > 6 ? (
                      <Button
                        size="small"
                        kind="ghost"
                        label={
                          showAllRuns
                            ? t('agents.panel.recent.show_less')
                            : t('agents.panel.recent.more', { count: agent.recent_runs.length - 6 })
                        }
                        onPress={() => setShowAllRuns((prev) => !prev)}
                      />
                    ) : null}
                  </Stack>
                )}
              </Stack>
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
