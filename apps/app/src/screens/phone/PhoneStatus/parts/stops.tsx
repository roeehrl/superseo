/** What stopped, first and with the Stop chip, and then what failed today. Chapter 18b section 6.7. */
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

/** What the server says of a trip that has no sentence of its own. */
const plain = (trip: string) => trip.replaceAll('_', ' ');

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
              <Row wrap gap={8}>
                {stop}
                {product === null ? null : <Text size="small">{product.name}</Text>}
              </Row>
            }
          >
            <Col gap={2}>
              <Text size="small">
                {pause?.says ??
                  pause?.reason ??
                  (pause?.trip != null
                    ? t('phoneStatus.stops.trip', { trip: plain(pause.trip) })
                    : t(pause?.by == null ? 'phoneStatus.stops.paused' : 'phoneStatus.stops.paused_by'))}
              </Text>
              <Text size="small" tone="dim">
                {t('phoneStatus.stops.left_under', { count: went_out.count })}
              </Text>
              {left === null ? null : (
                <Text size="small" tone="dim">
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
            meta={<Row>{stop}</Row>}
          >
            <Col gap={2}>
              <Text size="small">{handoff.detail}</Text>
              <Text size="small" tone="dim">
                {t('phoneStatus.stops.lapses', { at: format.time(handoff.lapses_at) })}
              </Text>
            </Col>
          </ListRow>
        ))}
        {streams.map(({ key, why, waits_for, stream }, index) => (
          <ListRow
            key={key}
            anchor={`stream-${stream.key}`}
            title={stream.name}
            href={go.to('PhoneNotifications', {})}
            last={isLast(paused.length + handoffs.length, index)}
            meta={<Row>{stop}</Row>}
          >
            <Col gap={2}>
              <Text size="small">{t(stopWords[why])}</Text>
              {waits_for === null ? null : (
                <Text size="small" tone="dim">
                  {t('phoneStatus.stops.waits_for', { who: waits_for })}
                </Text>
              )}
            </Col>
          </ListRow>
        ))}
        {failed.map(({ id, last_run }, index) =>
          last_run === null || last_run.finished_at === null ? null : (
            <ListRow
              key={id}
              anchor={`failed-${id}`}
              title={last_run.what ?? t('phoneStatus.stops.failed_run', { agent: last_run.agent_name })}
              last={isLast(paused.length + handoffs.length + streams.length, index)}
              meta={
                <Row wrap gap={8}>
                  <Chip state="foul">{t('phoneStatus.stops.failed')}</Chip>
                  <Text size="small" tone="dim">
                    {last_run.agent_name}
                  </Text>
                </Row>
              }
            >
              <Text size="small" tone="dim">
                {t('phoneStatus.stops.failed_at', { at: format.time(last_run.finished_at) })}
              </Text>
            </ListRow>
          ),
        )}
      </List>
    </Card>
  );
}
