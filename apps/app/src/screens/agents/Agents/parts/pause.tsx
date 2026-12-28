/** Pause controls card for the organization and each agent. Chapter 18b section 2.1. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, List, ListRow, Note, Stack, Text } from '@superseo/ui';
import { pauseScopeWords } from './shared.ts';

const { useAct, useGo } = screenHooks('Agents');

export function PauseCard({
  orgRead,
  agentsRead,
}: {
  orgRead: Read<DataOf<'main', 'org.get'>>;
  agentsRead: Read<DataOf<'main', 'agent.list'>>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const pauseAll = useAct('org.agents_pause', {
    refresh: ['org.get', 'agent.list', 'agent.get', 'run.list'],
  });
  const resumeAll = useAct('org.agents_resume', {
    refresh: ['org.get', 'agent.list', 'agent.get', 'run.list'],
  });
  const pauseOne = useAct('agent.pause', { refresh: ['agent.list', 'agent.get', 'run.list'] });
  const resumeOne = useAct('agent.resume', { refresh: ['agent.list', 'agent.get', 'run.list'] });

  const orgPaused = orgRead.state === 'ready' ? orgRead.data.pauses.agents.is_on : false;

  return (
    <Card
      level={2}
      title={t('agents.pause.title')}
      body="flush"
      anchor="pause"
      actions={
        <Chip state={orgPaused ? 'foul' : 'fair'}>
          {orgPaused ? t('agents.pause.state.paused') : t('agents.pause.state.all_running')}
        </Chip>
      }
      footer={t('agents.pause.footer')}
    >
      <Reading read={orgRead}>
        {(org) => (
          <Stack gap={8}>
            <ActAnswer act={pauseAll} label={t('agents.action.pause_all')} />
            <ActAnswer act={resumeAll} label={t('agents.action.resume_all')} />
            <ActAnswer act={pauseOne} label={t('agents.pause.title')} />
            <ActAnswer act={resumeOne} label={t('agents.pause.title')} />
            {org.platform_stops.map((stop, idx) => (
              <Note key={`${stop.stops}-${idx}`} state="foul" title={t('agents.banner.platform_stop')}>
                <Text size="small">{t('agents.banner.platform_stop.detail', { what: stop.what })}</Text>
                {stop.since !== null ? (
                  <Text size="small" tone="faint">
                    {t('agents.banner.platform_stop.since', { at: format.dateTime(stop.since) })}
                  </Text>
                ) : null}
              </Note>
            ))}
            <List label={t('agents.pause.title')}>
              <ListRow
                title={t('agents.pause.org.label')}
                meta={
                  <Text size="small" tone="dim">
                    {t('agents.pause.org.desc')}
                  </Text>
                }
                trail={
                  org.pauses.agents.is_on ? (
                    <ActButton
                      act={resumeAll}
                      input={{}}
                      label={t('agents.action.resume_all')}
                      size="small"
                      anchor="pause-card-resume-all"
                      elsewhere
                    />
                  ) : (
                    <ActButton
                      act={pauseAll}
                      input={{}}
                      label={t('agents.action.pause_all')}
                      size="small"
                      kind="danger"
                      anchor="pause-card-pause-all"
                      elsewhere
                    />
                  )
                }
              />
              {agentsRead.state === 'ready'
                ? agentsRead.data.items.map((agent) => {
                    const isOwnPaused = agent.pause !== null;
                    const scopeLabel =
                      agent.paused_by !== null ? t(pauseScopeWords[agent.paused_by]) : undefined;
                    return (
                      <ListRow
                        key={agent.id}
                        title={agent.name}
                        meta={
                          scopeLabel !== undefined ? (
                            <Text size="small" tone="dim">
                              {t('agents.tree.paused_by', { scope: scopeLabel })}
                            </Text>
                          ) : undefined
                        }
                        trail={
                          isOwnPaused ? (
                            <ActButton
                              act={resumeOne}
                              input={{ agent_id: agent.id }}
                              label={t('agents.tree.resume_agent', { name: agent.name })}
                              size="small"
                              kind="ghost"
                              anchor={`pause-list-resume-${agent.id}`}
                              elsewhere
                            />
                          ) : agent.paused_by !== null && scopeLabel !== undefined ? (
                            <Button
                              size="small"
                              kind="ghost"
                              label={t('agents.tree.resume_agent', { name: agent.name })}
                              disabled
                              reason={t('agents.pause.held_by_scope', { scope: scopeLabel })}
                              anchor={`pause-list-resume-${agent.id}`}
                            />
                          ) : (
                            <ActButton
                              act={pauseOne}
                              input={{ agent_id: agent.id }}
                              label={t('agents.tree.pause_agent', { name: agent.name })}
                              size="small"
                              kind="ghost"
                              anchor={`pause-list-pause-${agent.id}`}
                              elsewhere
                            />
                          )
                        }
                      />
                    );
                  })
                : null}
              <ListRow
                title={t('agents.pause.outbound.label')}
                meta={
                  <Text size="small" tone="dim">
                    {t('agents.pause.outbound.desc')}
                  </Text>
                }
                trail={
                  <Button
                    size="small"
                    label={t('agents.pause.outbound.action')}
                    href={go.to('Control', {})}
                    anchor="pause-outbound-control"
                  />
                }
              />
            </List>
          </Stack>
        )}
      </Reading>
    </Card>
  );
}
