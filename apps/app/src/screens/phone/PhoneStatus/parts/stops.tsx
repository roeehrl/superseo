/** What stopped, first and with the Stop chip, and then what failed today. Chapter 18b section 6.7. */
import type { standingTrips } from '@superseo/api-contract/manifest/machines/standing_approval';
import { screenHooks, useWords } from '@superseo/screens/define';
import { useLeftWords } from '@superseo/screens/records';
import { Card, Chip, Col, List, ListRow, Row, Text } from '@superseo/ui';
import type { StoppedStream, Why } from '../../PhoneToday/parts/stopped.ts';
import type { Agent, Standing, WaitingHandoff } from './status.ts';

const { useGo } = screenHooks('PhoneStatus');

/** Of all that stops a stream, what has stopped it already. */
const stopWords = {
  standing_approval_paused: 'phoneStatus.stops.standing_approval_paused',
  mailbox_paused: 'phoneStatus.stops.mailbox_paused',
  outbound_paused: 'phoneStatus.stops.outbound_paused',
  handoff_waits: 'phoneStatus.stops.handoff_waits',
  connection_lost: 'phoneStatus.stops.connection_lost',
  connection_paused: 'phoneStatus.stops.connection_paused',
  sign_in_lost: 'phoneStatus.stops.sign_in_lost',
  account_paused: 'phoneStatus.stops.account_paused',
} as const satisfies Record<Why, string>;

/** Words for every trip in `standingTrips` (chapter 21 section 8.1). */
const trips = {
  removed: 'phoneStatus.stops.trip.removed',
  account_warning: 'phoneStatus.stops.trip.account_warning',
  complaint: 'phoneStatus.stops.trip.complaint',
  mail_health: 'phoneStatus.stops.trip.mail_health',
  sent_back: 'phoneStatus.stops.trip.sent_back',
  fact_changed: 'phoneStatus.stops.trip.fact_changed',
  rule_changed: 'phoneStatus.stops.trip.rule_changed',
  budget: 'phoneStatus.stops.trip.budget',
} as const satisfies Record<(typeof standingTrips)[number]['key'], string>;

/** Routes stopped streams directly to their standing approval or approval request when known. */
function streamPage(go: ReturnType<typeof useGo>, move: StoppedStream['move']): string {
  const record = move?.record ?? null;
  if (record?.kind === 'standing_approval') return go.to('StandingApprovalDetail', { standing: record.id });
  if (record?.kind === 'approval') return go.to('PhoneApproval', { approval: record.id });
  return go.to('PhoneNotifications', {});
}

export function Stops({
  paused,
  handoffs,
  streams,
  failed,
}: {
  paused: readonly Standing[];
  handoffs: readonly WaitingHandoff[];
  streams: readonly StoppedStream[];
  failed: readonly Agent[];
}) {
  const { t, format } = useWords();
  const go = useGo();
  const leftWords = useLeftWords();
  const count = paused.length + handoffs.length + streams.length + failed.length;
  if (count === 0) return null;
  const isLast = (before: number, index: number) => before + index === count - 1;
  const stop = <Chip state="magenta">{t('phoneStatus.stops.stop')}</Chip>;
  return (
    <Card title={t('phoneStatus.stops.title')} level={2} body="flush" edge="magenta" anchor="stops">
      <List label={t('phoneStatus.stops.title')}>
        {paused.map(({ id, sentence, paused: pause, left_until: left, product, went_out }, index) => (
          <ListRow
            key={id}
            anchor={`paused-${id}`}
            title={sentence}
            href={go.to('StandingApprovalDetail', { standing: id })}
            last={isLast(0, index)}
            meta={
              <Row wrap gap={6} align="center">
                {stop}
                {product === null ? null : (
                  <Text size="tiny" tone="dim">
                    {product.name}
                  </Text>
                )}
                <Text size="tiny" tone="faint">
                  {t('phoneStatus.stops.left_under', { count: went_out.count })}
                </Text>
              </Row>
            }
          >
            <Col gap={2}>
              <Text size="small" tone="dim" lines={2}>
                {pause?.says ??
                  pause?.reason ??
                  (pause?.trip != null
                    ? t('phoneStatus.stops.trip', { trip: t(trips[pause.trip]) })
                    : t(pause?.by == null ? 'phoneStatus.stops.paused' : 'phoneStatus.stops.paused_by'))}
              </Text>
              {left === null ? null : (
                <Text size="tiny" tone="dim">
                  {leftWords({ by: left.by, until: left.until, is_on: true })}
                </Text>
              )}
            </Col>
          </ListRow>
        ))}
        {handoffs.map(({ id, title, handoff }, index) => (
          <ListRow
            key={id}
            anchor={`handoff-${id}`}
            title={title}
            href={go.to('PhoneHandoff', { session: handoff.session_id })}
            last={isLast(paused.length, index)}
            meta={
              <Row wrap gap={6} align="center">
                {stop}
                <Text size="tiny" tone="dim">
                  {t('phoneStatus.stops.lapses', { at: format.time(handoff.lapses_at) })}
                </Text>
              </Row>
            }
          >
            <Text size="small" tone="dim" lines={1}>
              {handoff.detail}
            </Text>
          </ListRow>
        ))}
        {streams.map(({ key, why, waits_for, move, stream }, index) => (
          <ListRow
            key={key}
            anchor={`stream-${stream.key}`}
            title={stream.name}
            href={streamPage(go, move)}
            last={isLast(paused.length + handoffs.length, index)}
            meta={
              <Row wrap gap={6} align="center">
                {stop}
                <Text size="tiny" tone="dim">
                  {t(stopWords[why])}
                  {waits_for === null ? '' : ` ${t('phoneStatus.stops.waits_for', { who: waits_for })}`}
                </Text>
              </Row>
            }
          />
        ))}
        {failed.map(({ id, last_run }, index) =>
          last_run === null || last_run.finished_at === null ? null : (
            <ListRow
              key={id}
              anchor={`failed-${id}`}
              title={last_run.what ?? t('phoneStatus.stops.failed_run', { agent: last_run.agent_name })}
              last={isLast(paused.length + handoffs.length + streams.length, index)}
              meta={
                <Row wrap gap={6} align="center">
                  <Chip state="foul">{t('phoneStatus.stops.failed')}</Chip>
                  <Text size="tiny" tone="dim">
                    {last_run.agent_name} ·{' '}
                    {t('phoneStatus.stops.failed_at', { at: format.time(last_run.finished_at) })}
                  </Text>
                </Row>
              }
            />
          ),
        )}
      </List>
    </Card>
  );
}
