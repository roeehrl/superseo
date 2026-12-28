/** Runs alone, standing counts, switches, and last stops cards for Control. Chapter 18b section 2.5. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { type DataOf, type InputOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { RunsAloneUntil } from '@superseo/screens/records';
import { Button, Card, Chip, Empty, List, ListRow, Note, Row, Stack, Text } from '@superseo/ui';
import {
  type OrgData,
  type ProductRow,
  type RunwayData,
  runStateWords,
  type StandingListData,
} from './shared.ts';

const { useAct, useGo } = screenHooks('Control');

type ReadLike<T> = Parameters<typeof Reading<T>>[0]['read'];
type ListReadLike<Data> = Parameters<typeof ListReading<Data>>[0]['read'];

export function RunsAloneCard({
  runwayRead,
  standings,
  standingCounts,
  outboundPaused,
}: {
  runwayRead: ReadLike<RunwayData>;
  standings: readonly StandingListData['items'][number][];
  standingCounts: StandingListData['counts'] | null;
  outboundPaused: boolean;
}) {
  const { t } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const now = clock.now().getTime();
  const threeDays = 3 * 24 * 60 * 60 * 1000;
  const endingSoonCount = standings.filter(
    (s) => s.state === 'active' && new Date(s.ends_at).getTime() - now <= threeDays,
  ).length;
  const activeCount = standingCounts?.active ?? 0;

  return (
    <Card level={2} title={t('control.runs_alone.title')} anchor="runs-alone">
      <Stack gap={16}>
        {outboundPaused ? (
          <Note state="magenta" title={t('control.runs_alone.outbound_paused')} />
        ) : (
          <Reading read={runwayRead}>
            {(data) => {
              const firstStopMs = data.first_stop_at ? new Date(data.first_stop_at).getTime() : null;
              const isUnderTwoDays = firstStopMs !== null && firstStopMs - now < 2 * 24 * 60 * 60 * 1000;
              return (
                <Stack gap={12}>
                  {isUnderTwoDays ? (
                    <Row>
                      <Chip state="magenta">{t('control.runs_alone.stop_soon')}</Chip>
                    </Row>
                  ) : null}
                  <RunsAloneUntil data={data} board />
                </Stack>
              );
            }}
          </Reading>
        )}

        <Stack gap={8}>
          <Row wrap gap={8}>
            <Text size="small" weight={600}>
              {t('control.standing.title')}
            </Text>
            <Button
              label={t('control.standing.open')}
              size="small"
              kind="ghost"
              href={go.to('StandingApprovals', {})}
              anchor="standing"
            />
          </Row>
          {activeCount === 0 ? (
            <Text size="small" tone="dim">
              {t('control.standing.none')}
            </Text>
          ) : null}
          {standingCounts === null ? null : (
            <Row wrap gap={8}>
              <Chip state="sea">{t('control.standing.active', { count: standingCounts.active })}</Chip>
              <Chip state={standingCounts.paused > 0 ? 'foul' : 'plain'}>
                {t('control.standing.paused', { count: standingCounts.paused })}
              </Chip>
              <Chip state="watch">{t('control.standing.proposed', { count: standingCounts.proposed })}</Chip>
              <Chip state={endingSoonCount > 0 ? 'magenta' : 'plain'}>
                {t('control.standing.ending_soon', { count: endingSoonCount })}
              </Chip>
            </Row>
          )}
        </Stack>
      </Stack>
    </Card>
  );
}

export function SwitchesCard({
  orgRead,
  products,
}: {
  orgRead: ReadLike<OrgData>;
  products: readonly ProductRow[];
}) {
  const { t, format } = useWords();
  const agentsPause = useAct('org.agents_pause', {
    refresh: ['org.get', 'agent.get', 'run.list', 'queue.runway_get', 'product.list'],
  });
  const agentsResume = useAct('org.agents_resume', {
    refresh: ['org.get', 'agent.get', 'run.list', 'queue.runway_get', 'product.list'],
  });
  const outboundPause = useAct('org.outbound_pause', {
    refresh: ['org.get', 'queue.runway_get', 'standing.list'],
  });
  const outboundResume = useAct('org.outbound_resume', {
    refresh: ['org.get', 'queue.runway_get', 'standing.list'],
  });
  const productPause = useAct('product.pause', {
    refresh: ['product.list', 'queue.runway_get', 'agent.get', 'run.list'],
  });
  const productResume = useAct('product.resume', {
    refresh: ['product.list', 'queue.runway_get', 'agent.get', 'run.list'],
  });

  const pausingId = (productPause.asked() as InputOf<'main', 'product.pause'> | null)?.product_id;
  const resumingId = (productResume.asked() as InputOf<'main', 'product.resume'> | null)?.product_id;
  const pausingProduct = products.find((p) => p.id === pausingId) ?? null;
  const resumingProduct = products.find((p) => p.id === resumingId) ?? null;

  return (
    <Card level={2} title={t('control.switches.title')} note={t('control.switches.sub')}>
      <Reading read={orgRead}>
        {(org) => (
          <Stack gap={12}>
            <List label={t('control.switches.title')}>
              <ListRow
                title={t('control.switches.agents')}
                anchor="switch-agents"
                meta={
                  org.pauses.agents.changed_at ? (
                    <Text size="small" tone="dim">
                      {org.pauses.agents.changed_by?.name
                        ? t('control.switches.changed_by_at', {
                            by: org.pauses.agents.changed_by.name,
                            at: format.dateTime(org.pauses.agents.changed_at),
                          })
                        : format.dateTime(org.pauses.agents.changed_at)}
                    </Text>
                  ) : null
                }
                trail={
                  <Row wrap gap={8}>
                    <Chip state={org.pauses.agents.is_on ? 'foul' : 'sea'}>
                      {t(org.pauses.agents.is_on ? 'control.switches.paused' : 'control.switches.on')}
                    </Chip>
                    {org.pauses.agents.is_on ? (
                      <ActButton
                        act={agentsResume}
                        input={{}}
                        label={t('control.switches.agents_resume')}
                        kind="danger"
                        size="small"
                        anchor="agents-resume"
                        elsewhere
                      />
                    ) : (
                      <ActButton
                        act={agentsPause}
                        input={{}}
                        label={t('control.switches.agents_pause')}
                        kind="danger"
                        size="small"
                        anchor="agents-pause"
                        elsewhere
                      />
                    )}
                  </Row>
                }
              />
              <ListRow
                title={t('control.switches.outbound')}
                anchor="switch-outbound"
                meta={
                  org.pauses.outbound.changed_at ? (
                    <Text size="small" tone="dim">
                      {org.pauses.outbound.changed_by?.name
                        ? t('control.switches.changed_by_at', {
                            by: org.pauses.outbound.changed_by.name,
                            at: format.dateTime(org.pauses.outbound.changed_at),
                          })
                        : format.dateTime(org.pauses.outbound.changed_at)}
                    </Text>
                  ) : null
                }
                trail={
                  <Row wrap gap={8}>
                    <Chip state={org.pauses.outbound.is_on ? 'foul' : 'sea'}>
                      {t(org.pauses.outbound.is_on ? 'control.switches.paused' : 'control.switches.on')}
                    </Chip>
                    {org.pauses.outbound.is_on ? (
                      <ActButton
                        act={outboundResume}
                        input={{}}
                        label={t('control.switches.outbound_resume')}
                        kind="danger"
                        size="small"
                        anchor="outbound-resume"
                        elsewhere
                      />
                    ) : (
                      <ActButton
                        act={outboundPause}
                        input={{}}
                        label={t('control.switches.outbound_pause')}
                        kind="danger"
                        size="small"
                        anchor="outbound-pause"
                        elsewhere
                      />
                    )}
                  </Row>
                }
              />
              {products.map((prod) => (
                <ListRow
                  key={prod.id}
                  title={prod.name}
                  anchor={`switch-${prod.key}`}
                  meta={
                    prod.paused && prod.paused_at ? (
                      <Text size="small" tone="dim">
                        {prod.paused_by
                          ? t('control.switches.changed_by_at', {
                              by: prod.paused_by,
                              at: format.dateTime(prod.paused_at),
                            })
                          : format.dateTime(prod.paused_at)}
                      </Text>
                    ) : null
                  }
                  trail={
                    <Row wrap gap={8}>
                      <Chip state={prod.paused ? 'foul' : 'sea'}>
                        {t(prod.paused ? 'control.switches.paused' : 'control.switches.on')}
                      </Chip>
                      {prod.paused ? (
                        <ActButton
                          act={productResume}
                          input={{ product_id: prod.id }}
                          label={t('control.switches.product_resume_label')}
                          name={t('control.switches.product_resume', { name: prod.name })}
                          kind="danger"
                          size="small"
                          anchor={`product-resume-${prod.key}`}
                          elsewhere
                        />
                      ) : (
                        <ActButton
                          act={productPause}
                          input={{ product_id: prod.id }}
                          label={t('control.switches.product_pause_label')}
                          name={t('control.switches.product_pause', { name: prod.name })}
                          kind="danger"
                          size="small"
                          anchor={`product-pause-${prod.key}`}
                          elsewhere
                        />
                      )}
                    </Row>
                  }
                />
              ))}
            </List>

            {org.platform_stops.map((stop) => (
              <Note
                key={`${stop.stops}-${stop.mailbox_id ?? 'all'}`}
                state="foul"
                title={`${t('control.switches.platform')}: ${stop.what}`}
              />
            ))}

            <ActAnswer
              act={agentsPause}
              label={t('control.switches.agents_pause')}
              done={
                agentsPause.now.state === 'ok'
                  ? t('control.switches.done_agents_paused', { count: agentsPause.now.data.runs_stopped })
                  : undefined
              }
            />
            <ActAnswer
              act={agentsResume}
              label={t('control.switches.agents_resume')}
              done={
                agentsResume.now.state === 'ok'
                  ? t('control.switches.done_agents_resumed', { count: agentsResume.now.data.runs_resumed })
                  : undefined
              }
            />
            <ActAnswer
              act={outboundPause}
              label={t('control.switches.outbound_pause')}
              done={t('control.switches.done_outbound_paused')}
            />
            <ActAnswer
              act={outboundResume}
              label={t('control.switches.outbound_resume')}
              done={t('control.switches.done_outbound_resumed')}
            />
            <ActAnswer
              act={productPause}
              label={
                pausingProduct
                  ? t('control.switches.product_pause', { name: pausingProduct.name })
                  : t('control.switches.product_pause_label')
              }
              done={t('control.switches.done_product_paused')}
            />
            <ActAnswer
              act={productResume}
              label={
                resumingProduct
                  ? t('control.switches.product_resume', { name: resumingProduct.name })
                  : t('control.switches.product_resume_label')
              }
              done={t('control.switches.done_product_resumed')}
            />
          </Stack>
        )}
      </Reading>
    </Card>
  );
}

export function LastStopsCard({ read }: { read: ListReadLike<DataOf<'main', 'run.list'>> }) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Card level={2} title={t('control.stops.title')}>
      <ListReading read={read} empty={<Empty>{t('control.stops.empty')}</Empty>}>
        {(runs) => (
          <List label={t('control.stops.title')}>
            {runs.map((r) => (
              <ListRow
                key={r.id}
                title={r.what ?? r.agent_name}
                href={go.to('RunDetail', { run: r.id })}
                meta={
                  <Text size="small" tone="dim">
                    {`${r.agent_name} · ${t(runStateWords[r.state])} · ${format.dateTime(r.created_at)}`}
                  </Text>
                }
              />
            ))}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
