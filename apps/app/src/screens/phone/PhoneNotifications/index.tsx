/** The notices on a phone: `/notifications`. Chapter 18b section 6.8. */
import { type MessageKey, stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { type Notice, UrgencyMark, useLeftWords } from '@superseo/screens/records';
import { PhonePage } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Col,
  DateInput,
  Empty,
  Field,
  IconButton,
  List,
  ListRow,
  Row,
  Tag,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { View } from 'react-native';
import { PushHere } from './parts/push.tsx';

const { useAct, useGo, useParams, useRead, useReadPages } = screenHooks('PhoneNotifications');

/** What a person sets right on a computer: the phone has no setup (18b section 6.0). */
const onComputer: ReadonlySet<string> = new Set([
  'mailbox.paused_itself',
  'mailbox.access_lost',
  'connection.lost',
  'pause.started',
]);

const isOpenStop = ({ urgency, acted, closed }: Notice) =>
  urgency === 'stop' && acted === null && closed === null;

const dayMs = 86_400_000;
const longestSnoozeDays = 28;
const clockTimePattern = /\b\d{1,2}:\d{2}\b/;

const endedBy = {
  'approval.approved': 'state.approvals.approved',
  'approval.used': 'state.approvals.used',
  'approval.sent_back': 'state.approvals.sent_back',
  'approval.expired': 'state.approvals.expired',
  'approval.cancelled': 'state.approvals.cancelled',
  'approval.void': 'state.approvals.void',
  'standing.given': 'shell.bell.end.given',
  'standing.declined': 'state.standing_approvals.declined',
  'standing.ended': 'state.standing_approvals.ended',
  'standing.renewed': 'shell.bell.end.renewed',
  'standing.tightened': 'shell.bell.end.tightened',
  'standing.resumed': 'shell.bell.end.resumed',
  'standing.released': 'shell.bell.end.released',
  'decision.defaulted': 'shell.bell.end.defaulted',
  'mailbox.connected': 'state.mailboxes.connecting',
  'mailbox.checks_passed': 'state.mailboxes.ramping',
  'mailbox.check_failed': 'state.mailboxes.checks_failing',
  'mailbox.at_ceiling': 'state.mailboxes.sending',
  'mailbox.paused': 'state.mailboxes.paused',
  'mailbox.reconnected': 'shell.bell.end.reconnected',
  'mailbox.resumed': 'shell.bell.end.resumed',
  'mailbox.removed': 'state.mailboxes.removed',
  'connection.healthy': 'state.connections.healthy',
  'connection.degraded': 'shell.bell.end.reconnected',
  'connection.paused': 'state.connections.paused',
  'connection.abandoned': 'state.connections.removed',
  'connection.removed': 'state.connections.removed',
  'sequence.started': 'state.sequences.running',
  'sequence.resumed': 'shell.bell.end.resumed',
  'sequence.stopped': 'state.sequences.stopped',
  'sequence.finished': 'state.sequences.finished',
  'handoff.taken': 'state.handoffs.taken',
  'handoff.returned': 'state.handoffs.returned',
  'handoff.lapsed': 'state.handoffs.lapsed',
  'session.failed': 'state.handoffs.cancelled',
  'webhook.resumed': 'shell.bell.end.resumed',
  'pause.ended': 'shell.bell.end.resumed',
  'thread.answered': 'shell.bell.end.answered',
  'thread.answered_by_hand': 'shell.bell.end.answered',
  'thread.closed': 'state.mail_threads.closed',
  'campaign.confirmed': 'shell.bell.end.accepted',
  'campaign.discarded': 'state.campaigns.discarded',
  'plan_item.accepted': 'state.plan_items.accepted',
  'plan_item.disputed': 'state.plan_items.disputed',
  'plan_item.withdrawn': 'state.plan_items.withdrawn',
  'revision.accepted': 'state.revisions.accepted',
  'revision.rejected': 'state.revisions.rejected',
  'revision.expired': 'state.revisions.expired',
  'lesson.applied': 'state.org_lessons.applied',
  'lesson.review_done': 'state.org_lessons.applied',
  'lesson.rejected': 'state.org_lessons.rejected',
  'lesson.expired': 'state.org_lessons.expired',
  'task.done': 'state.tasks.done',
  'task.skipped': 'state.tasks.skipped',
  'task.not_posted': 'state.tasks.not_posted',
  'task.cancelled': 'state.tasks.cancelled',
} as const satisfies Record<string, MessageKey>;

const decided = {
  approval: 'approvals',
  standing_approval: 'standing_approvals',
  plan_item: 'plan_items',
  campaign: 'campaigns',
  revision: 'revisions',
  org_lesson: 'org_lessons',
} as const;

const wordOfEnd = (event: string | null) =>
  event !== null && Object.hasOwn(endedBy, event) ? endedBy[event as keyof typeof endedBy] : null;

const machineOf = (kind: string) =>
  Object.hasOwn(decided, kind) ? decided[kind as keyof typeof decided] : null;

function LeaveControl({ notice }: { notice: Notice }) {
  const { clock } = useEngine();
  const { t } = useWords();
  const act = useAct('notification.snooze', { refresh: ['notification.list'] });
  const [isAsking, setAsking] = useState(false);
  const [until, setUntil] = useState('');
  const { id, left, can_leave, why_not_leave } = notice;
  const isLeft = left?.is_on === true;
  if (!can_leave) {
    return why_not_leave === null ? null : (
      <Row>
        <Button
          label={t('shell.bell.leave_until')}
          size="small"
          kind="plain"
          icon="clock"
          iconEnd="right"
          disabled
          reason={why_not_leave.text}
        />
      </Row>
    );
  }
  const dayAhead = (days: number) =>
    new Date(clock.now().getTime() + days * dayMs).toISOString().slice(0, 10);
  const off = act.whyNot;
  const isDone = act.now.state === 'ok';
  if (isLeft) {
    return (
      <Col gap={4}>
        <Row>
          <Button
            label={t('shell.bell.leave_end')}
            size="small"
            kind="plain"
            busy={act.isBusy}
            disabled={off !== null}
            {...(off === null ? {} : { reason: off })}
            call={{ operation: 'notification.snooze', input: { notification_id: id, until: null } }}
            onPress={() => void act.act({ notification_id: id, until: null })}
          />
        </Row>
        <ActAnswer act={act} label={t('shell.bell.leave_end')} />
      </Col>
    );
  }
  const input = { notification_id: id, until };
  return (
    <Col gap={8}>
      {isAsking && !isDone ? (
        <Row align="end" wrap gap={8}>
          <View style={{ width: 170 }}>
            <Field label={t('shell.bell.leave_until')}>
              <DateInput
                value={until}
                onChange={setUntil}
                min={dayAhead(1)}
                max={dayAhead(longestSnoozeDays)}
              />
            </Field>
          </View>
          <Button
            label={t('shell.bell.leave')}
            size="small"
            kind="ink"
            busy={act.isBusy}
            disabled={until === '' || off !== null}
            {...(off === null ? {} : { reason: off })}
            call={{ operation: 'notification.snooze', input }}
            onPress={() => void act.act(input)}
          />
        </Row>
      ) : (
        <Row>
          <Button
            label={t('shell.bell.leave_until')}
            size="small"
            kind="plain"
            icon="clock"
            iconEnd="right"
            onPress={() => setAsking(true)}
          />
        </Row>
      )}
      <ActAnswer act={act} label={t('shell.bell.leave')} />
    </Col>
  );
}

function PhoneNoticeRow({
  notice,
  last = false,
  note,
}: {
  notice: Notice;
  last?: boolean;
  note?: string | undefined;
}) {
  const engine = useEngine();
  const { t, format, locale } = useWords();
  const leftWords = useLeftWords();
  const read = useAct('notification.read_mark', { refresh: ['notification.list'] });
  const { id, urgency, text, product, opens, left, acted, closed, ends_at, is_new, record } = notice;
  const isOpen = acted === null && closed === null;
  const isStop = isOpenStop(notice);
  const address = opens === null ? null : engine.inside(opens.path);
  const machine = machineOf(record.kind);
  const answer =
    acted === null || machine === null || record.state === null
      ? null
      : stateWord(locale, machine, record.state as never);
  const end = wordOfEnd(closed?.event ?? null);
  // Avoid displaying a second conflicting clock time when the subject already states a deadline time.
  const subjectHasTime = clockTimePattern.test(text.subject);
  const lines = [
    ...(isOpen && text.if_nobody_acts !== ''
      ? [t('shell.bell.if_nobody', { what: text.if_nobody_acts })]
      : []),
    ...(isOpen && ends_at !== null && !subjectHasTime
      ? [t('shell.bell.ends', { at: format.dateTime(ends_at) })]
      : []),
    ...(acted === null
      ? []
      : [
          t('shell.bell.acted', {
            who: acted.by?.name ?? t('records.somebody'),
            when: format.dateTime(acted.at),
          }),
          ...(answer === null ? [] : [t('shell.bell.now', { state: answer })]),
        ]),
    ...(closed === null
      ? []
      : [
          end === null
            ? t('shell.bell.closed', { when: format.dateTime(closed.at) })
            : t('shell.bell.closed_by', { what: t(end), when: format.dateTime(closed.at) }),
        ]),
    ...(left?.is_on === true ? [leftWords(left)] : []),
    ...(record.is_gone ? [t('shell.bell.gone')] : []),
    ...(note === undefined ? [] : [note]),
  ];
  return (
    <ListRow
      title={text.subject}
      anchor={`notification-${id}`}
      last={last}
      top
      selected={is_new}
      {...(address === null
        ? {}
        : {
            href: address,
            onPress: () => {
              if (is_new) void read.act({ notification_ids: [id] });
            },
          })}
      trail={
        isStop && address !== null ? (
          <Button
            label={text.action || t('phoneNotifications.open')}
            size="small"
            kind="plain"
            iconEnd="right"
            href={address}
            onPress={() => {
              if (is_new) void read.act({ notification_ids: [id] });
            }}
          />
        ) : undefined
      }
      meta={
        <Row wrap gap={8}>
          <UrgencyMark urgency={urgency} left={left} />
          {is_new ? <Tag>{t('shell.bell.new')}</Tag> : null}
          {product === null ? null : <Text size="small">{product.name}</Text>}
          <Text size="small" tone="faint">
            {format.dateTime(notice.at)}
          </Text>
        </Row>
      }
    >
      <Col gap={4}>
        <Text>{text.line}</Text>
        {lines.map((line) => (
          <Text key={line} size="small" tone="dim">
            {line}
          </Text>
        ))}
        {isOpen && urgency !== 'fyi' ? <LeaveControl notice={notice} /> : null}
        <ActAnswer act={read} label={t('shell.bell.mark_read')} />
      </Col>
    </ListRow>
  );
}

function Rows({ notices, label }: { notices: readonly Notice[]; label: string }) {
  const { t } = useWords();
  return (
    <List label={label}>
      {notices.map((notice, place) => (
        <PhoneNoticeRow
          key={notice.id}
          notice={notice}
          note={
            onComputer.has(notice.event) && isOpenStop(notice)
              ? t('phoneNotifications.on_computer')
              : undefined
          }
          last={place === notices.length - 1}
        />
      ))}
    </List>
  );
}

/** The one that a push was about. It stands before all others, also where it is on no page that was read. */
function Opened({ id }: { id: string }) {
  const { t } = useWords();
  const read = useRead('notification.list', { notification_id: id }, { events: ['notice.*'] });
  return (
    <Card title={t('phoneNotifications.one.title')} level={2} body="flush" anchor="opened">
      <Reading read={read}>
        {({ items }) =>
          items.length === 0 ? (
            <Empty icon="bell">{t('phoneNotifications.one.gone')}</Empty>
          ) : (
            <Rows notices={items} label={t('phoneNotifications.one.title')} />
          )
        }
      </Reading>
    </Card>
  );
}

function PhoneNotifications() {
  const { t } = useWords();
  const go = useGo();
  const [params] = useParams();
  const opened = params.notice ?? null;
  // What was done about its record changes a notice too, and that has the event of the notice.
  const list = useReadPages('notification.list', { limit: 50 }, { events: ['notice.*'] });
  const readAll = useAct('notification.read_mark', {
    refresh: ['notification.list'],
    // Reading is one of the few acts whose result shows before the server says so.
    shows: () => [
      {
        operation: 'notification.list',
        change: (data) => ({
          ...data,
          counts: { ...data.counts, new: 0 },
          items: data.items.map((one) => ({ ...one, is_new: false })),
        }),
      },
    ],
  });

  const counts = list.beside?.counts ?? null;
  const title =
    counts === null
      ? t('screen.PhoneNotifications')
      : counts.open.stop > 0
        ? t('phoneNotifications.title.stops', { count: counts.open.stop })
        : counts.open.needs_you > 0
          ? t('phoneNotifications.title.asks', { count: counts.open.needs_you })
          : t('phoneNotifications.title.quiet');
  const isAllRead = counts !== null && counts.new === 0;
  const said =
    counts === null || isAllRead
      ? t('phoneNotifications.new.none')
      : t('phoneNotifications.new', { count: counts.new });

  return (
    <PhonePage
      title={title}
      sub={counts === null ? undefined : said}
      trail={
        <IconButton
          icon="sliders"
          kind="plain"
          size="small"
          label={t('phoneNotifications.settings')}
          href={go.to('Notifications', {})}
          anchor="prefs-link"
        />
      }
    >
      {opened === null ? null : <Opened key={opened} id={opened} />}
      <ListReading
        read={list}
        empty={
          <Card>
            <Empty icon="bell">{t('phoneNotifications.none')}</Empty>
          </Card>
        }
      >
        {(all) => {
          const items = all.filter(({ id }) => id !== opened);
          const stops = items.filter(isOpenStop);
          const rest = items.filter((one) => !isOpenStop(one));
          return (
            <>
              {isAllRead ? null : (
                <Row wrap gap={8}>
                  <ActButton
                    act={readAll}
                    input={{ all: true }}
                    label={t('shell.bell.mark_all')}
                    icon="check"
                    size="small"
                    anchor="mark-all"
                    elsewhere
                  />
                </Row>
              )}
              <ActAnswer act={readAll} label={t('shell.bell.mark_all')} />
              {stops.length === 0 ? null : (
                <Card
                  title={t('phoneNotifications.stops')}
                  note={t('phoneNotifications.stops.about')}
                  level={2}
                  body="flush"
                  edge="magenta"
                  anchor="stops"
                >
                  <Rows notices={stops} label={t('phoneNotifications.stops')} />
                </Card>
              )}
              <Card
                title={t(stops.length === 0 ? 'phoneNotifications.rest.all' : 'phoneNotifications.rest')}
                level={2}
                body="flush"
                anchor="rest"
                footer={
                  <Col gap={4}>
                    <Text size="small" tone="dim">
                      {t('phoneNotifications.read_about')}
                    </Text>
                    <Text size="tiny" tone="faint">
                      {t('phoneNotifications.push.needs_you')}
                    </Text>
                  </Col>
                }
              >
                {rest.length === 0 ? (
                  <Empty icon="bell">{t('phoneNotifications.none.rest')}</Empty>
                ) : (
                  <Rows notices={rest} label={t('phoneNotifications.rest')} />
                )}
              </Card>
            </>
          );
        }}
      </ListReading>
      <PushHere />
    </PhonePage>
  );
}

export default defineScreen('PhoneNotifications', {
  Component: PhoneNotifications,
  title: (t) => t('screen.PhoneNotifications'),
});
