/** Each agent that works or waits: what it does, its state and for how long. Chapter 18b section 6.7. */
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { AgentBadge, Card, Chip, Col, Empty, List, ListRow, Mono, Text } from '@superseo/ui';
import type { Agent, Agents as Data, WaitingHandoff } from './status.ts';

const { useGo } = screenHooks('PhoneStatus');

const states = {
  working: 'phoneStatus.agent.working',
  queued: 'phoneStatus.agent.queued',
  waiting: 'phoneStatus.agent.waiting',
  idle: 'phoneStatus.agent.idle',
  paused: 'phoneStatus.agent.paused',
} as const satisfies Record<Agent['state'], string>;
const colours = {
  working: 'sea',
  queued: 'plain',
  waiting: 'magenta',
  idle: 'plain',
  paused: 'watch',
} as const satisfies Record<Agent['state'], 'plain' | 'sea' | 'magenta' | 'watch'>;

type Wait = Agent['waits_for_person'][number];
const waits = {
  approval: 'phoneStatus.waits.approval',
  handoff: 'phoneStatus.waits.handoff',
  question: 'phoneStatus.waits.question',
  post_by_hand: 'phoneStatus.waits.post_by_hand',
  subagent: 'phoneStatus.waits.other',
  no_model: 'phoneStatus.waits.other',
  event: 'phoneStatus.waits.other',
} as const satisfies Record<Wait['for'], string>;

function AtWork({ agent, last }: { agent: Agent; last: boolean }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const { id, name, state, since, runs, subagents } = agent;
  const work = [
    ...runs.map((run) => ({ ...run, isOwn: true })),
    ...subagents.map((run) => ({ ...run, isOwn: false })),
  ].filter(({ started_at }) => started_at !== null);
  return (
    <ListRow
      anchor={`agent-${id}`}
      title={name}
      last={last}
      lead={<AgentBadge name={name} size="small" live={state === 'working'} beside />}
      trail={
        since === null ? undefined : (
          <Mono size="tiny" tone="faint">
            {format.duration(clock.now().getTime() - new Date(since).getTime(), 'short')}
          </Mono>
        )
      }
      meta={state === 'working' ? undefined : <Chip state={colours[state]}>{t(states[state])}</Chip>}
    >
      {work.length === 0 ? (
        state === 'working' ? (
          <Text size="small" tone="dim">
            {t('phoneStatus.agents.busy')}
          </Text>
        ) : null
      ) : (
        <Col gap={2}>
          {work.map(({ id: run, agent_name, what, now, isOwn }) => {
            const does = now?.name ?? what ?? t('phoneStatus.agents.busy');
            return (
              <Text key={run} size="small" tone="dim">
                {isOwn ? does : t('phoneStatus.agents.does', { agent: agent_name, what: does })}
              </Text>
            );
          })}
        </Col>
      )}
    </ListRow>
  );
}

/** A run that waits for a person holds one item. Its agent goes on with the others. */
function Held({
  agent,
  wait,
  handoffs,
  titles,
  last,
}: {
  agent: Agent;
  wait: Wait;
  handoffs: readonly WaitingHandoff[];
  titles: ReadonlyMap<string, string>;
  last: boolean;
}) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const { record, since } = wait;
  const handoff = handoffs.find(
    ({ handoff: one }) => record !== null && (one.id === record.id || one.session_id === record.id),
  );
  const title = handoff?.title ?? (record === null ? undefined : titles.get(record.id));
  const page =
    handoff !== undefined
      ? go.to('PhoneHandoff', { session: handoff.handoff.session_id })
      : wait.for === 'approval' && record !== null
        ? go.to('PhoneApproval', { approval: record.id })
        : go.to('PhoneToday', {});
  return (
    <ListRow
      anchor={`waits-${wait.run_id}`}
      title={title ?? t(waits[wait.for])}
      last={last}
      href={page}
      lead={<AgentBadge name={agent.name} size="small" beside />}
      trail={handoff === undefined ? undefined : <Chip state="magenta">{t('phoneStatus.waits.chip')}</Chip>}
    >
      {title === undefined ? null : <Text size="small">{t(waits[wait.for])}</Text>}
      <Text size="small" tone="dim">
        {t('phoneStatus.waits.since', {
          agent: agent.name,
          time: format.duration(clock.now().getTime() - new Date(since).getTime(), 'short'),
        })}
      </Text>
    </ListRow>
  );
}

export function Agents({
  data,
  handoffs,
  titles,
}: {
  data: Data;
  handoffs: readonly WaitingHandoff[];
  /** What each request that waits is about. */
  titles: ReadonlyMap<string, string>;
}) {
  const { t, format } = useWords();
  const { items } = data;
  const atWork = items.filter(({ state }) => state !== 'idle');
  const held = items.flatMap((agent) => agent.waits_for_person.map((wait) => ({ agent, wait })));
  const count = atWork.length + held.length;
  const [next] = items
    .flatMap(({ next_turn_at: at }) => (at === null ? [] : [at]))
    .toSorted((one, other) => new Date(one).getTime() - new Date(other).getTime());
  const isNobodyAtWork = items.every(({ state }) => state !== 'working');
  const due =
    items.length === 0
      ? t('phoneStatus.agents.no_agent')
      : next === undefined
        ? t('phoneStatus.agents.no_next')
        : t('phoneStatus.agents.next', { at: format.dateTime(next) });
  return (
    <Card title={t('phoneStatus.agents.title')} level={2} body="flush" anchor="agents">
      {count === 0 ? (
        <Empty icon="bot" anchor="nothing-runs">
          {items.length === 0 ? due : `${t('phoneStatus.agents.none')} ${due}`}
        </Empty>
      ) : (
        <>
          <List label={t('phoneStatus.agents.title')}>
            {atWork.map((agent, index) => (
              <AtWork key={agent.id} agent={agent} last={index === count - 1} />
            ))}
            {held.map(({ agent, wait }, index) => (
              <Held
                key={wait.run_id}
                agent={agent}
                wait={wait}
                handoffs={handoffs}
                titles={titles}
                last={atWork.length + index === count - 1}
              />
            ))}
          </List>
          {isNobodyAtWork ? (
            <Empty icon="clock" anchor="nothing-runs">
              {due}
            </Empty>
          ) : null}
        </>
      )}
    </Card>
  );
}
