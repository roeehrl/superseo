/** The first part of Today: what has stopped, how long the rest runs alone, and what moves the first stop. */
import { ListReading } from '@superseo/screens/answer';
import type { Read, ReadPages } from '@superseo/screens/data';
import type { DataOf } from '@superseo/screens/define';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { UrgencyMark, useLeftWords } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Card,
  Chip,
  Col,
  Link,
  List,
  ListRow,
  Note,
  ProductDot,
  productColor,
  Row,
  Text,
} from '@superseo/ui';
import { AloneLine, hasNoEnd, isSoon } from './horizon.tsx';
import { LeaveUntil } from './leave.tsx';
import { stoppedStreams, type Why } from './stopped.ts';
import { type Notice, productOf, type Runway, type Standings, useMovePage } from './today.ts';

const { useGo } = screenHooks('PhoneToday');

export type StopNotices = DataOf<'main', 'notification.list'>;

const whys = {
  standing_approval_ends: 'phoneToday.why.standing_approval_ends',
  approvals_run_out: 'phoneToday.why.approvals_run_out',
  budget_runs_out: 'phoneToday.why.budget_runs_out',
  sign_in_lapses: 'phoneToday.why.sign_in_lapses',
  decision_waits: 'phoneToday.why.decision_waits',
} as const satisfies Record<NonNullable<Runway['first_stop']>['why'], string>;

/** Of all that stops a stream, what has stopped it already. */
const stopWords = {
  standing_approval_paused: 'phoneToday.stopped.standing_approval_paused',
  mailbox_paused: 'phoneToday.stopped.mailbox_paused',
  outbound_paused: 'phoneToday.stopped.outbound_paused',
  handoff_waits: 'phoneToday.stopped.handoff_waits',
  connection_lost: 'phoneToday.stopped.connection_lost',
  connection_paused: 'phoneToday.stopped.connection_paused',
  sign_in_lost: 'phoneToday.stopped.sign_in_lost',
  account_paused: 'phoneToday.stopped.account_paused',
} as const satisfies Record<Why, string>;

/** Where a notice of a stop leads: to the thing itself, or for what is repaired on a computer to the notice. */
function useStopPage() {
  const go = useGo();
  const { inside } = useEngine();
  return ({ id, record, opens }: Notice): string | null => {
    if (record.kind === 'standing_approval') return go.to('StandingApprovalDetail', { standing: record.id });
    if (opens?.screen === 'BrowserSession' || opens?.screen === 'PhoneHandoff') return inside(opens.path);
    return go.to('PhoneNotifications', { notice: id });
  };
}

function StopRow({ notice, last }: { notice: Notice; last: boolean }) {
  const { t } = useWords();
  const pageOf = useStopPage();
  const { id, text, urgency, left, product } = notice;
  const page = pageOf(notice);
  return (
    <ListRow
      anchor={`stop-${id}`}
      title={text.subject}
      last={last}
      {...(page === null ? {} : { href: page })}
      meta={
        <Row wrap gap={6} align="center">
          <UrgencyMark urgency={urgency} left={left} />
          {product === null ? null : (
            <Text size="tiny" tone="dim">
              {product.name}
            </Text>
          )}
        </Row>
      }
      trail={<LeaveUntil notice={notice} title={text.subject || t('phoneToday.stopped.stop')} />}
    >
      <Text size="small" tone="dim" lines={2}>
        {text.line}
      </Text>
    </ListRow>
  );
}

/** What stopped already. A thing whose notice stands here is not said twice. */
export function Stopped({
  notices,
  standing,
  runway,
}: {
  notices: ReadPages<StopNotices>;
  standing: Read<Standings>;
  runway: Read<Runway>;
}) {
  const { t } = useWords();
  const go = useGo();
  const movePage = useMovePage();
  const leftWords = useLeftWords();
  // The first stop that comes near is a notice too, and it is the mark on the line under this.
  const told = notices.state === 'ready' ? notices.items.filter(({ event }) => event !== 'runway.low') : [];
  const said = new Set(told.map(({ record }) => record.id));
  const paused =
    standing.state === 'ready'
      ? standing.data.items.filter(({ id, state }) => state === 'paused' && !said.has(id))
      : [];
  for (const { id } of paused) said.add(id);
  const streams =
    runway.state === 'ready'
      ? stoppedStreams(runway.data, {
          said,
          without: told.some(({ event }) => event === 'pause.started') ? ['outbound_paused'] : [],
        })
      : [];
  const count = told.length + paused.length + streams.length;
  // While nothing is known to have stopped, nothing says that something has.
  if (count === 0)
    return (
      <ListReading read={notices} empty={null}>
        {() => null}
      </ListReading>
    );
  return (
    <Card title={t('phoneToday.stopped.title')} level={2} body="flush" edge="magenta" anchor="stopped">
      <ListReading read={notices} empty={null}>
        {() => null}
      </ListReading>
      <List label={t('phoneToday.stopped.title')}>
        {told.map((notice, index) => (
          <StopRow key={notice.id} notice={notice} last={index === count - 1} />
        ))}
        {paused.map(({ id, sentence, paused: pause, left_until: left, product }, index) => (
          <ListRow
            key={id}
            anchor={`paused-${id}`}
            title={sentence}
            href={go.to('StandingApprovalDetail', { standing: id })}
            last={told.length + index === count - 1}
            meta={
              <Row wrap gap={8}>
                <Chip state="magenta">{t('phoneToday.stopped.stop')}</Chip>
                {product === null ? null : <Text size="small">{product.name}</Text>}
              </Row>
            }
          >
            <Col gap={2}>
              <Text size="small">
                {pause?.says ??
                  pause?.reason ??
                  t(pause?.by == null ? 'phoneToday.stopped.paused' : 'phoneToday.stopped.paused_by')}
              </Text>
              {left === null ? null : (
                <Text size="small" tone="dim">
                  {leftWords({ by: left.by, until: left.until, is_on: true })}
                </Text>
              )}
            </Col>
          </ListRow>
        ))}
        {streams.map(({ key, why, waits_for, move, stream: { key: stream_key, name } }, index) => {
          const page = move === null ? null : movePage(move, told);
          return (
            <ListRow
              key={key}
              anchor={`stream-${stream_key}`}
              title={name}
              last={told.length + paused.length + index === count - 1}
              {...(page === null ? {} : { href: page })}
              meta={
                <Row>
                  <Chip state="magenta">{t('phoneToday.stopped.stop')}</Chip>
                </Row>
              }
            >
              <Col gap={2}>
                <Text size="small">{t(stopWords[why])}</Text>
                {waits_for === null ? null : (
                  <Text size="small" tone="dim">
                    {t('phoneToday.stopped.waits_for', { who: waits_for })}
                  </Text>
                )}
              </Col>
            </ListRow>
          );
        })}
      </List>
    </Card>
  );
}

/** The horizon, and under it the one thing that a person can do now to move the first stop. */
export function RunsAlone({
  runway,
  notices,
  products,
}: {
  runway: Runway;
  notices: readonly Notice[];
  products: readonly Product[];
}) {
  const { t } = useWords();
  const { clock } = useEngine();
  const movePage = useMovePage();
  const { first_stop: stop, runs_alone_until: until } = runway;
  if (until === null)
    return (
      <Note
        title={t(hasNoEnd(runway) ? 'phoneToday.alone.none' : 'phoneToday.alone.nothing')}
        anchor="runs-alone"
      />
    );
  const page = stop === null ? null : movePage(stop.move, notices);
  const place = stop === null ? undefined : productOf(products, stop.product_id)?.place;
  const near = isSoon(runway, clock.now());
  return (
    <Card label={t('phoneToday.alone.title')} anchor="alone">
      <AloneLine runway={runway} title={t('phoneToday.alone.title')}>
        {stop === null ? (
          <Text size="small" tone="dim">
            {t('phoneToday.alone.no_stop')}
          </Text>
        ) : (
          <Col gap={4} anchor="first-stop" label={t('phoneToday.alone.stop')}>
            <Row wrap gap={8}>
              {place === undefined ? null : <ProductDot color={productColor(place)} />}
              {page === null ? (
                <Text weight={600}>{t('phoneToday.alone.stops', { what: stop.name })}</Text>
              ) : (
                <Link weight={600} href={page}>
                  {t('phoneToday.alone.stops', { what: stop.name })}
                </Link>
              )}
              {near ? <Chip state="magenta">{t('phoneToday.alone.near')}</Chip> : null}
            </Row>
            <Text size="small">{t(whys[stop.why])}</Text>
            <Text size="small" tone="dim">
              {stop.move.words}
            </Text>
          </Col>
        )}
      </AloneLine>
    </Card>
  );
}

/** Before the first one is given nothing goes out alone. */
export function Proposed({ standing }: { standing: Standings }) {
  const { t } = useWords();
  const go = useGo();
  const { active, paused } = standing.counts;
  if (active + paused > 0) return null;
  return (
    <Card title={t('phoneToday.proposed.title')} level={2} edge="sea" anchor="proposed">
      <Text size="small">{t('phoneToday.proposed.about')}</Text>
      <Link href={go.to('StandingApprovals', { state: 'proposed' })}>{t('phoneToday.proposed.open')}</Link>
    </Card>
  );
}
