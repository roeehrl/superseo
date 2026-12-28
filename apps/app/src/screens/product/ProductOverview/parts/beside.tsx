/** Beside the numbers: the plan, the supervisor, and the pause of the product. */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { SourceMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  AgentTree,
  Button,
  Card,
  Col,
  Display,
  Dot,
  Empty,
  Facts,
  Row,
  Rule,
  Stack,
  Text,
} from '@superseo/ui';
import { Split } from '@superseo/ui/charts';
import { type Overview, useSurfaceName } from './overview.ts';
import { Bar, separator } from './shared.tsx';

const { useRead, useAct, useGo } = screenHooks('ProductOverview');

type Plan = DataOf<'main', 'plan.get'>;
type Item = Plan['items'][number];
type Agent = DataOf<'main', 'agent.get'>;
type Live = NonNullable<Agent['live']>;

const planStates = ['done', 'running', 'accepted', 'proposed', 'disputed'] as const;
const planLooks = {
  done: 'fair',
  running: 'sea',
  accepted: 'plain',
  proposed: 'magenta',
  disputed: 'watch',
} as const satisfies Record<(typeof planStates)[number], string>;

const noPlanWords = {
  planning: 'productOverview.plan.planning',
  not_learned: 'productOverview.plan.not_learned',
  profile_waits: 'productOverview.plan.profile_waits',
  not_started: 'productOverview.plan.not_started',
  archived: 'productOverview.plan.archived',
} as const satisfies Record<NonNullable<Plan['no_plan']>, string>;

/** The gate that opens first: the next day that is known, or else the first that waits for something. */
function nextGate(items: readonly Item[]): Item | undefined {
  const open = items.filter(
    ({ state }) => state === 'proposed' || state === 'accepted' || state === 'running',
  );
  return (
    open
      .filter(({ gate_state, blocked_until }) => gate_state === 'blocked_until' && blocked_until !== null)
      .toSorted((one, other) => (one.blocked_until ?? '').localeCompare(other.blocked_until ?? ''))[0] ??
    open.find(({ gate_state }) => gate_state === 'blocked_on')
  );
}

export function PlanCard({ product }: { product: Product }) {
  const { t, format, locale } = useWords();
  const nameOf = useSurfaceName();
  const go = useGo();
  const read = useRead(
    'plan.get',
    { product_id: product.id },
    { events: ['plan_item.*', 'decision.*', 'product.*'] },
  );
  const address = go.to('ProductPlan', { product: product.key });
  return (
    <Card
      title={t('productOverview.plan.title')}
      level={2}
      anchor="plan"
      actions={
        <Button
          label={t('productOverview.plan.open')}
          kind="ghost"
          size="small"
          iconEnd="right"
          href={address}
          anchor="open-plan"
        />
      }
    >
      <Reading read={read}>
        {({ counts, items, no_plan }) => {
          const { by_state, by_surface } = counts;
          const all = planStates.reduce((sum, state) => sum + by_state[state], 0);
          const gate = nextGate(items);
          const waiting = items.filter(
            ({ state, default_action }) => state === 'proposed' && default_action === 'accept',
          );
          const first = waiting.flatMap(({ answer_by }) => answer_by ?? []).toSorted()[0];
          if (all === 0)
            return (
              <Empty icon="map">
                {t(no_plan === null ? 'productOverview.plan.no_items' : noPlanWords[no_plan])}
              </Empty>
            );
          return (
            <Stack gap={12}>
              <Row gap={8} align="baseline" wrap>
                <Display>{format.number(by_state.done)}</Display>
                <Text tone="dim">
                  {t('productOverview.plan.of', { count: all, running: format.number(by_state.running) })}
                </Text>
              </Row>
              <Row wrap gap={12}>
                {planStates.map((state) =>
                  by_state[state] === 0 ? null : (
                    <Row key={state} gap={6}>
                      <Dot state={planLooks[state]} />
                      <Text size="small" tone="dim">
                        {t('productOverview.plan.by_state', {
                          n: format.number(by_state[state]),
                          state: stateWord(locale, 'plan_items', state),
                        })}
                      </Text>
                    </Row>
                  ),
                )}
              </Row>
              <Rule />
              <Split
                label={t('productOverview.plan.by_surface')}
                most={1}
                nameWidth={120}
                parts={by_surface.map(({ surface, total, done }) => ({
                  id: surface,
                  label: nameOf(surface),
                  value: total === 0 ? 0 : done / total,
                  says: t('productOverview.number.of', {
                    part: format.number(done),
                    base: format.number(total),
                  }),
                }))}
              />
              {gate === undefined ? null : (
                <Text size="small" tone="dim" anchor="next-gate">
                  {gate.blocked_until === null
                    ? t('productOverview.plan.gate_on', { title: gate.title, needs: gate.blocked_on ?? '' })
                    : t('productOverview.plan.gate_until', {
                        title: gate.title,
                        day: format.day(gate.blocked_until),
                      })}
                </Text>
              )}
              {first === undefined ? null : (
                <Text size="small" tone="dim" anchor="plan-waits">
                  {t('productOverview.plan.waits', { count: waiting.length, at: format.dateTime(first) })}
                </Text>
              )}
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}

const stateWords = {
  working: 'productOverview.agent.working',
  queued: 'productOverview.agent.queued',
  waiting: 'productOverview.agent.waiting',
  idle: 'productOverview.agent.idle',
  paused: 'productOverview.agent.paused',
} as const satisfies Record<Live['state'], string>;

const cardStates = {
  working: 'live',
  queued: 'idle',
  waiting: 'needs',
  idle: 'idle',
  paused: 'stopped',
} as const satisfies Record<Live['state'], string>;

/** The supervisor and those it started today, with what each does or did last. */
function Work({ agent, live }: { agent: Agent; live: Live }) {
  const { t, format } = useWords();
  const now = live.runs.find(({ state }) => state === 'running') ?? live.runs[0];
  const line =
    now?.what ?? (live.last_run?.what == null ? t('productOverview.agent.nothing') : live.last_run.what);
  const cost = (micros: number) => (
    <Text size="tiny" face="mono" tone="faint">
      {format.money(micros)}
    </Text>
  );
  return (
    <AgentTree
      label={t('productOverview.agent.title')}
      branches={[
        {
          key: 'supervisor',
          card: {
            name: agent.name,
            line,
            state: cardStates[live.state],
            stateLabel: t(stateWords[live.state]),
          },
          children: live.today.subagents.map((one) => {
            const at = live.subagents.find(
              ({ agent_type, state }) => agent_type === one.agent_type && state === 'running',
            );
            return {
              key: `${one.agent_type} ${one.agent_id ?? ''}`,
              card: {
                name: one.agent_name,
                line: at?.what ?? t('productOverview.agent.runs_today', { count: one.runs }),
                state: at === undefined ? ('idle' as const) : ('live' as const),
                stateLabel: t(
                  at === undefined ? 'productOverview.agent.idle' : 'productOverview.agent.working',
                ),
                children: cost(one.cost_micros),
              },
            };
          }),
        },
      ]}
    />
  );
}

export function Supervisor({ product }: { product: Product }) {
  const { t, format } = useWords();
  const go = useGo();
  const agent = useRead(
    'agent.get',
    { agent_type: 'supervisor', product_id: product.id },
    { events: ['run.*', 'pause.*'] },
  );
  const budget = useRead(
    'budget.get',
    { product_id: product.id },
    { events: ['budget.*', 'run.done', 'run.failed', 'run.stopped'] },
  );
  return (
    <Card
      title={t('productOverview.agent.title')}
      level={2}
      anchor="supervisor"
      actions={
        <Button
          label={t('productOverview.show_work')}
          name={t('productOverview.agent.show_work')}
          kind="ghost"
          size="small"
          iconEnd="right"
          href={go.to('Runs', {
            product: product.key,
            ...(agent.state === 'ready' && agent.data.id !== null ? { agent: agent.data.id } : {}),
          })}
        />
      }
    >
      <Stack gap={16}>
        <Reading read={agent}>
          {(data) =>
            data.live === null ? (
              <Text tone="dim">{t('productOverview.agent.nothing')}</Text>
            ) : (
              <Work agent={data} live={data.live} />
            )
          }
        </Reading>
        <Reading read={budget}>
          {({ budgets, spent, read_at }) => {
            const own = budgets.find(({ subject, period }) => subject === 'product' && period === 'day');
            return (
              <Stack gap={8}>
                {own === undefined ? null : (
                  <Bar
                    label={t('productOverview.agent.today')}
                    share={Math.min(1, own.percent / 100)}
                    value={t('productOverview.agent.of_budget', {
                      spent: format.money(own.spent_micros),
                      budget: format.money(own.amount_micros),
                    })}
                    state={own.state === 'open' ? 'sea' : 'watch'}
                  />
                )}
                <Facts
                  items={[
                    ...(own === undefined
                      ? [
                          {
                            key: 'day',
                            term: t('productOverview.agent.today'),
                            value: format.money(spent.day_micros),
                          },
                        ]
                      : []),
                    {
                      key: 'month',
                      term: t('productOverview.agent.month'),
                      value: format.money(spent.month_micros),
                    },
                  ]}
                />
                <SourceMark
                  from={[{ source: t('productOverview.agent.ledger'), through: null }]}
                  note={format.dateTime(read_at)}
                />
              </Stack>
            );
          }}
        </Reading>
      </Stack>
    </Card>
  );
}

/** Pause and Resume. What the pause held is said after it, and stays when the button is the other one. */
export function PauseCard({ product, read }: { product: Product; read: Read<Overview> }) {
  const { t, format } = useWords();
  const refresh = ['product.get', 'product.list', 'queue.runway_get', 'task.list', 'agent.get'] as const;
  const pause = useAct('product.pause', { refresh });
  const resume = useAct('product.resume', { refresh });
  const input = { product_id: product.id };
  const data = read.state === 'ready' ? read.data : null;
  const held = pause.now.state === 'ok' ? pause.now.data : null;
  const back = resume.now.state === 'ok' ? resume.now.data : null;
  const by = data?.pause ?? null;
  // An archived product is paused too, and only its restoring ends that.
  if (product.state === 'archived') return null;
  return (
    <Card label={t('productOverview.pause.title')} anchor="pause-product">
      <Stack gap={12}>
        <Row gap={12} align="start">
          <Dot state={product.paused ? 'watch' : 'fair'} />
          <Col gap={2} grow>
            <Text size="small" weight={600}>
              {product.paused
                ? by === null
                  ? t('productOverview.pause.is_paused')
                  : t('productOverview.pause.by', {
                      name: by.by?.name ?? t('productOverview.pause.somebody'),
                      at: format.dateTime(by.at),
                    })
                : t('productOverview.pause.since', { day: format.date(product.created_at) })}
            </Text>
            <Text size="small" tone="dim">
              {t(product.paused ? 'productOverview.pause.paused_about' : 'productOverview.pause.about')}
            </Text>
          </Col>
        </Row>
        <Row>
          {product.paused ? (
            <ActButton
              act={resume}
              input={input}
              label={t('productOverview.pause.resume')}
              icon="play"
              size="small"
              anchor="resume"
              elsewhere
            />
          ) : (
            <ActButton
              act={pause}
              input={input}
              label={t('productOverview.pause.pause')}
              icon="pause"
              size="small"
              anchor="pause"
              elsewhere
            />
          )}
        </Row>
        {product.paused || pause.now.state !== 'ok' ? (
          <ActAnswer
            act={pause}
            label={t('productOverview.pause.pause')}
            done={
              held === null
                ? undefined
                : t('productOverview.pause.held', {
                    runs: format.number(held.runs_held),
                    tasks: format.number(held.tasks_held),
                    items: format.number(held.items_waiting),
                  })
            }
          />
        ) : null}
        {!product.paused || resume.now.state !== 'ok' ? (
          <ActAnswer
            act={resume}
            label={t('productOverview.pause.resume')}
            done={
              back === null
                ? undefined
                : [
                    t('productOverview.pause.resumed', {
                      runs: format.number(back.runs_resumed),
                      tasks: format.number(back.tasks_released),
                    }),
                    ...(back.still_stopped === null ? [] : [back.still_stopped]),
                  ].join(separator)
            }
          />
        ) : null}
      </Stack>
    </Card>
  );
}
