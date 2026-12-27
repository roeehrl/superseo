/** The agents that work now, and the next dated things. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import { AgentBadge, Card, Chip, Link, List, ListRow, Mono, Stack, Text, Timeline } from '@superseo/ui';
import { howOf, noonOf } from '../../Calendar/parts/days.ts';
import { type Calendar, type Runway, type Standing, separator } from './today.ts';

const { useRead, useGo } = screenHooks('Main');

type Agent = DataOf<'main', 'agent.list'>['items'][number];
const states = {
  working: 'main.agent.working',
  queued: 'main.agent.queued',
  waiting: 'main.agent.waiting',
  idle: 'main.agent.idle',
  paused: 'main.agent.paused',
} as const satisfies Record<Agent['state'], string>;
const colours = {
  working: 'sea',
  queued: 'plain',
  waiting: 'magenta',
  idle: 'plain',
  paused: 'watch',
} as const satisfies Record<Agent['state'], 'plain' | 'sea' | 'magenta' | 'watch'>;

export function AgentsAtWork({ product_id }: { product_id: string | undefined }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const read = useRead('agent.list', product_id === undefined ? {} : { product_id }, { events: ['run.*'] });
  const now = clock.now().getTime();
  return (
    <Card
      title={t('main.agent.title')}
      level={2}
      body="flush"
      anchor="agents-at-work"
      actions={
        <Link size="small" href={go.to('Agents', {})}>
          {t('main.agent.all')}
        </Link>
      }
    >
      <Reading read={read}>
        {({ items }) => (
          <Stack gap={0}>
            <List label={t('main.agent.title')}>
              {items.map((agent, index) => {
                const { id, name, state, runs, subagents, last_run, today } = agent;
                const work = [...runs, ...subagents].filter(({ started_at }) => started_at !== null);
                return (
                  <ListRow
                    key={id}
                    anchor={`agent-${id}`}
                    lead={<AgentBadge name={name} size="small" beside />}
                    title={name}
                    href={go.to('Agents', { agent: id })}
                    trail={<Chip state={colours[state]}>{t(states[state])}</Chip>}
                    last={index === items.length - 1}
                  >
                    <Stack gap={2}>
                      {work.map((run) => (
                        <Text key={run.id} size="small">
                          {t('main.agent.does', {
                            agent: run.agent_name,
                            what: run.now?.name ?? run.what ?? t('main.agent.no_words'),
                            time: format.duration(
                              now - new Date(run.started_at ?? run.created_at).getTime(),
                              'short',
                            ),
                          })}
                        </Text>
                      ))}
                      {work.length > 0 || last_run?.finished_at == null ? null : (
                        <Text size="small" tone="dim">
                          {t('main.agent.last', {
                            what: last_run.what ?? t('main.agent.no_words'),
                            at: format.dateTime(last_run.finished_at),
                          })}
                        </Text>
                      )}
                      <Mono size="tiny" tone="faint">
                        {today.budget_micros === null
                          ? t('main.agent.spent', { cost: format.money(today.cost_micros) })
                          : t('main.agent.spent_of', {
                              cost: format.money(today.cost_micros),
                              budget: format.money(today.budget_micros),
                            })}
                      </Mono>
                    </Stack>
                  </ListRow>
                );
              })}
            </List>
          </Stack>
        )}
      </Reading>
    </Card>
  );
}

const hows = {
  by_itself: 'main.week.by_itself',
  waits: 'main.week.waits',
  approved: 'main.week.approved',
  by_hand: 'main.week.by_hand',
  nothing: 'main.week.nothing',
  done: 'main.week.done',
  closed: 'main.week.closed',
  held: 'main.week.held',
  not_posted: 'main.week.not_posted',
} as const satisfies Record<ReturnType<typeof howOf>, string>;
const mostShown = 8;

/** The next dated things. What is held names its gate, and what goes by itself says so. */
export function ThisWeek({
  calendar,
  standing,
  runway,
  products,
}: {
  calendar: Read<Calendar>;
  standing: readonly Standing[];
  runway: Runway | null;
  products: readonly Product[];
}) {
  const { t, format } = useWords();
  const go = useGo();
  const nameOf = (id: string) => products.find((one) => one.id === id)?.name;
  return (
    <Card
      title={t('main.week.title')}
      level={2}
      anchor="this-week"
      actions={
        <Link size="small" href={go.to('Calendar', {})}>
          {t('main.week.calendar')}
        </Link>
      }
    >
      <Reading read={calendar}>
        {(data) => {
          const next = data.days
            .filter(({ date }) => date >= data.today)
            .flatMap((day) => [
              ...day.tasks
                .filter(({ state }) => state !== 'done' && state !== 'skipped' && state !== 'cancelled')
                .map((task) => ({
                  key: task.id,
                  when: [format.day(noonOf(day.date)), ...(task.due_time === null ? [] : [task.due_time])],
                  title: task.title,
                  detail: [
                    t(hows[howOf(task, day.date, { standing, runway, zone: data.time_zone })]),
                    nameOf(task.product_id),
                    task.held_reason ?? undefined,
                  ],
                })),
              ...day.readings.map((reading) => ({
                key: reading.id,
                when: [format.day(noonOf(day.date))],
                title: t('main.week.reading'),
                detail: [nameOf(reading.product_id)],
              })),
              ...day.dated_changes
                .filter(({ what }) => what !== null)
                .map((change) => ({
                  key: change.id,
                  when: [format.day(noonOf(day.date))],
                  title: change.what?.title ?? change.surface,
                  detail: [t('main.week.change')],
                })),
            ]);
          return next.length === 0 ? (
            <Text size="small" tone="dim">
              {t('main.week.empty')}
            </Text>
          ) : (
            <Stack gap={8}>
              <Timeline
                label={t('main.week.title')}
                items={next.slice(0, mostShown).map(({ key, when, title, detail }) => ({
                  key,
                  when: when.join(separator),
                  title,
                  detail: detail.filter((one) => one !== undefined).join(separator),
                }))}
              />
              {next.length <= mostShown ? null : (
                <Text size="small" tone="dim">
                  {t('main.week.part', { shown: format.number(mostShown), all: format.number(next.length) })}
                </Text>
              )}
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
