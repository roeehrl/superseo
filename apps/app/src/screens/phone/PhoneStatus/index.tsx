/** Status on a phone: `/agents` at the narrow width. Chapter 18b section 6.7. */
import { ListReading, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { PhonePage } from '@superseo/screens/shell';
import { Card, Chip, Link, Note, ProductDot, productColor, Row, Stack, Text, useTheme } from '@superseo/ui';
import { View } from 'react-native';
import { AloneLine, hasNoEnd, isSoon } from '../PhoneToday/parts/horizon.tsx';
import { stoppedStreams } from '../PhoneToday/parts/stopped.ts';
import { asRead } from '../PhoneToday/parts/today.ts';
import { Agents } from './parts/agents.tsx';
import { Spent, Yours } from './parts/figures.tsx';
import { Pause } from './parts/pause.tsx';
import { failedOf, handoffsOf, titlesOf } from './parts/status.ts';
import { Stops } from './parts/stops.tsx';
import { WentOut } from './parts/went.tsx';

const { useRead, useReadPages, useGo } = screenHooks('PhoneStatus');

const noTitles: ReadonlyMap<string, string> = new Map();

function PhoneStatus() {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const { colors } = useTheme();
  const go = useGo();
  const agents = useRead('agent.list', {}, { events: ['run.*', 'pause.*', 'handoff.*'] });
  const runway = useRead(
    'queue.runway_get',
    {},
    {
      events: ['runway.low', 'standing.*', 'approval.*', 'pause.*', 'connection.*', 'mailbox.*', 'handoff.*'],
    },
  );
  const standing = useReadPages(
    'standing.list',
    { states: ['active', 'paused', 'proposed'], limit: 200 },
    { events: ['standing.*'] },
  );
  useEveryPage(standing);
  const standingRead = asRead(standing);
  const queue = useRead(
    'queue.get',
    {},
    { events: ['task.*', 'approval.*', 'handoff.*', 'draft.*', 'product.*'] },
  );
  const budget = useRead('budget.get', {}, { events: ['budget.*', 'run.*'] });
  const org = useRead('org.get', {}, { events: ['org.*', 'pause.*'] });

  const items = agents.state === 'ready' ? agents.data.items : [];
  const working = items.filter(({ state }) => state === 'working').length;
  const held = items.reduce((sum, { waits_for_person }) => sum + waits_for_person.length, 0);
  const failed = agents.state === 'ready' ? failedOf(agents.data) : [];
  const handoffs = queue.state === 'ready' ? handoffsOf(queue.data) : [];
  const titles = queue.state === 'ready' ? titlesOf(queue.data) : noTitles;
  const paused = standing.state === 'ready' ? standing.items.filter(({ state }) => state === 'paused') : [];
  const streams =
    runway.state === 'ready'
      ? stoppedStreams(runway.data, {
          said: new Set(paused.map(({ id }) => id)),
          without: handoffs.length > 0 ? ['handoff_waits'] : [],
        })
      : [];
  const stopped = paused.length + handoffs.length + streams.length;
  const isKnown = [agents, queue, standing, runway].every(({ state }) => state === 'ready');
  const sub = [
    ...(held === 0 ? [] : [t('phoneStatus.sub.held', { count: held })]),
    ...(stopped === 0 ? [] : [t('phoneStatus.sub.stopped', { count: stopped })]),
    ...(failed.length === 0 ? [] : [t('phoneStatus.sub.failed', { count: failed.length })]),
    // It is said only once all that could have stopped was read.
    ...(isKnown && stopped === 0 && failed.length === 0 ? [t('phoneStatus.sub.quiet')] : []),
  ].join(' ');
  // Prefer `org.get` so the pause switch is accurate even when the organization has no agents yet.
  const isPaused =
    org.state === 'ready'
      ? org.data.pauses.agents.is_on
      : items.length === 0
        ? null
        : items.some(({ paused_by }) => paused_by === 'organization');

  return (
    <PhonePage
      title={
        agents.state !== 'ready'
          ? t('screen.PhoneStatus')
          : working === 0
            ? t('phoneStatus.title.none')
            : t('phoneStatus.title', { count: working })
      }
      sub={sub === '' ? undefined : sub}
      foot={<Pause read={isPaused} />}
    >
      <Stops paused={paused} handoffs={handoffs} streams={streams} failed={failed} />
      <Reading read={runway}>
        {(data) => {
          const { first_stop: stop, runs_alone_until: until } = data;
          if (until === null)
            return (
              <Note
                title={t(hasNoEnd(data) ? 'phoneStatus.alone.no_end' : 'phoneStatus.alone.nothing')}
                anchor="runs-alone"
              />
            );
          const endMs = new Date(until).getTime();
          const nowMs = clock.now().getTime();
          const spanMs = Math.max(1, endMs - nowMs);
          return (
            <Card label={t('phoneStatus.alone.title')} anchor="alone">
              <Stack gap={8}>
                <AloneLine runway={data} title={t('phoneStatus.alone.title')}>
                  {stop === null ? null : (
                    <Row wrap gap={8}>
                      <Text size="small">{stop.name}</Text>
                      {isSoon(data, clock.now()) ? (
                        <Chip state="magenta">{t('phoneStatus.stops.stop')}</Chip>
                      ) : null}
                    </Row>
                  )}
                </AloneLine>
                {data.products.length > 0 ? (
                  <Stack gap={4}>
                    {data.products.map((prod, index) => {
                      const prodUntil = prod.runs_alone_until ?? prod.first_stop_at;
                      const prodMs =
                        prodUntil === null ? 0 : Math.max(0, new Date(prodUntil).getTime() - nowMs);
                      const pct =
                        prodUntil === null
                          ? 0
                          : Math.min(100, Math.max(8, Math.round((prodMs / spanMs) * 100)));
                      const prodNear =
                        prod.first_stop_at !== null &&
                        isSoon({ ...data, first_stop_at: prod.first_stop_at }, clock.now());
                      return (
                        <Row key={prod.product_id} gap={8} align="center">
                          <View style={{ width: 92, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <ProductDot color={productColor(index)} />
                            <Text size="tiny" lines={1}>
                              {prod.name}
                            </Text>
                          </View>
                          <View
                            style={{
                              flex: 1,
                              minWidth: 0,
                              height: 6,
                              backgroundColor: colors.line,
                              borderRadius: 3,
                              overflow: 'hidden',
                            }}
                          >
                            <View
                              style={{
                                height: 6,
                                width: `${pct}%`,
                                borderRadius: 3,
                                backgroundColor: prodNear ? colors.magenta : colors.sea,
                              }}
                            />
                          </View>
                          <Text size="tiny" tone={prodNear ? 'magenta' : 'faint'}>
                            {prodUntil === null ? '—' : format.day(prodUntil)}
                          </Text>
                        </Row>
                      );
                    })}
                  </Stack>
                ) : null}
              </Stack>
            </Card>
          );
        }}
      </Reading>
      <Reading read={standingRead}>
        {({ counts: { active, paused: held_back, proposed } }) => (
          <Card label={t('phoneStatus.alone.standing')} body="tight" anchor="standing">
            <Link href={go.to('StandingApprovals', {})} anchor="open-standing">
              {t('phoneStatus.alone.standing')}
            </Link>
            <Text size="small">
              {t('phoneStatus.alone.counts', {
                active: format.number(active),
                paused: format.number(held_back),
                proposed: format.number(proposed),
              })}
            </Text>
          </Card>
        )}
      </Reading>
      {standing.state === 'ready' && standing.moreFault !== null ? (
        <ListReading read={standing} loading={null} empty={null}>
          {() => null}
        </ListReading>
      ) : null}
      <Reading read={agents}>{(data) => <Agents data={data} handoffs={handoffs} titles={titles} />}</Reading>
      <Reading read={budget}>{(data) => <Spent data={data} />}</Reading>
      <Reading read={queue}>{(data) => <Yours data={data} />}</Reading>
      <WentOut />
    </PhonePage>
  );
}

export default defineScreen('PhoneStatus', {
  Component: PhoneStatus,
  title: (t) => t('screen.PhoneStatus'),
});
