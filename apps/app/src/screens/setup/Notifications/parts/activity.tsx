/** Recent notices (with `?notice=` highlight & mark read), snooze, and delivery log. Chapter 18b section 3.6. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { useEveryPage, useReaches } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Card,
  Chip,
  DateInput,
  Field,
  Link,
  Note,
  Row,
  Select,
  Stack,
  Tag,
  Text,
  UrgencyChip,
  useAnchorRegistry,
} from '@superseo/ui';
import { useEffect, useRef, useState } from 'react';

const { useReadPages, useAct, useGo } = screenHooks('Notifications');

type Notice = DataOf<'main', 'notification.list'>['items'][number];
type Delivery = DataOf<'main', 'notification.delivery_list'>['items'][number];
type DeliveryState = Delivery['state'];
type DeliveryStateFilter = 'all' | 'sent_failed' | DeliveryState;

const urgencyWords = {
  stop: 'notifications.urgency.stop',
  needs_you: 'notifications.urgency.needs_you',
  fyi: 'notifications.urgency.fyi',
} as const satisfies Record<Notice['urgency'], string>;

const channelWords = {
  push: 'notifications.rules.channel.push',
  email: 'notifications.rules.channel.email',
  in_app: 'notifications.rules.channel.in_app',
  digest: 'notifications.rules.channel.digest',
} as const satisfies Record<Delivery['channel'], string>;

const deliveryStateWords = {
  sent: 'notifications.deliveries.state.sent',
  waiting: 'notifications.deliveries.state.waiting',
  dropped: 'notifications.deliveries.state.dropped',
  failed: 'notifications.deliveries.state.failed',
} as const satisfies Record<DeliveryState, string>;

const deliveryStepWords = {
  first: 'notifications.deliveries.step.first',
  nudge: 'notifications.deliveries.step.nudge',
  escalation: 'notifications.deliveries.step.escalation',
} as const satisfies Record<Delivery['step'], string>;

const statesForFilter = (filter: DeliveryStateFilter): DeliveryState[] => {
  if (filter === 'all') return ['sent', 'waiting', 'dropped', 'failed'];
  if (filter === 'sent_failed') return ['sent', 'failed'];
  return [filter];
};

const formatActed = (
  acted: NonNullable<Notice['acted']>,
  t: ReturnType<typeof useWords>['t'],
  format: ReturnType<typeof useWords>['format'],
): string =>
  acted.by === null
    ? t('notifications.notices.acted_no_by', { at: format.dateTime(acted.at) })
    : t('notifications.notices.acted', { who: acted.by.name, at: format.dateTime(acted.at) });

const formatLeft = (
  snoozed: NonNullable<Notice['left']>,
  t: ReturnType<typeof useWords>['t'],
  format: ReturnType<typeof useWords>['format'],
): string =>
  snoozed.by === null
    ? t('notifications.notices.left', { at: format.dateTime(snoozed.until) })
    : t('notifications.notices.left_by', { who: snoozed.by.name, at: format.dateTime(snoozed.until) });

export function RecentNoticesCard({ linkedNoticeId }: { linkedNoticeId: string | null }) {
  const { t, format } = useWords();
  const engine = useEngine();
  const go = useGo();
  const anchors = useAnchorRegistry();
  const list = useReadPages('notification.list', { limit: 15 }, { events: ['notice.*'] });
  const linked = useReadPages(
    'notification.list',
    linkedNoticeId === null ? null : { notification_id: linkedNoticeId, limit: 1 },
    { events: ['notice.*'] },
  );

  const readAct = useAct('notification.read_mark', {
    refresh: ['notification.list'],
    shows: (input) => [
      {
        operation: 'notification.list',
        change: (previous) => {
          const markedIds = new Set(input.notification_ids ?? []);
          return {
            ...previous,
            items: previous.items.map((item) =>
              input.all === true || markedIds.has(item.id) ? { ...item, is_new: false } : item,
            ),
          };
        },
      },
    ],
  });
  const snoozeAct = useAct('notification.snooze', {
    refresh: ['notification.list'],
  });
  const [snoozeDate, setSnoozeDate] = useState<Record<string, string>>({});

  // Mark linked email notice as opened once.
  const markedRef = useRef<string | null>(null);
  const linkedRow = linked.items[0];
  useEffect(() => {
    if (linkedNoticeId === null || linkedRow === undefined || !linkedRow.is_new) return;
    if (markedRef.current === linkedNoticeId) return;
    markedRef.current = linkedNoticeId;
    void readAct.act({ notification_ids: [linkedNoticeId] });
  }, [linkedNoticeId, linkedRow, readAct]);

  // Scroll linked email notice into view once rendered.
  const scrolledRef = useRef<string | null>(null);
  const linkedPresent =
    linkedNoticeId !== null &&
    (linkedRow !== undefined || list.items.some((item) => item.id === linkedNoticeId));
  useEffect(() => {
    if (linkedNoticeId === null || !linkedPresent) {
      if (linkedNoticeId === null) scrolledRef.current = null;
      return;
    }
    if (scrolledRef.current === linkedNoticeId) return;
    const targetId = `notice-${linkedNoticeId}`;
    const found = anchors?.byTestId(targetId);
    const element =
      typeof document !== 'undefined' ? document.querySelector(`[data-testid="${targetId}"]`) : null;
    if (found === undefined && element === null) return;
    scrolledRef.current = linkedNoticeId;
    if (element !== null && 'scrollIntoView' in element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'nearest' });
    }
    found?.focus();
  }, [linkedNoticeId, linkedPresent, anchors]);

  const renderNotice = (notice: Notice, isLinked: boolean) => {
    const isOpen = notice.acted === null && notice.closed === null;
    const chosenDate = snoozeDate[notice.id] ?? '';
    const openPath = notice.opens === null ? null : engine.inside(notice.opens.path);
    return (
      <Stack key={notice.id} gap={6} anchor={`notice-${notice.id}`}>
        <Row justify="spread" wrap gap={8}>
          <Row gap={8} wrap>
            <UrgencyChip urgency={notice.urgency}>{t(urgencyWords[notice.urgency])}</UrgencyChip>
            <Text size="small" weight={600}>
              {notice.text.subject}
            </Text>
            {notice.is_new ? <Tag>{t('notifications.notices.new')}</Tag> : null}
            {isLinked ? <Chip state="magenta">{t('notifications.notices.linked')}</Chip> : null}
          </Row>
          <Text size="tiny" face="mono" tone="faint">
            {format.dateTime(notice.at)}
          </Text>
        </Row>
        <Text size="small" tone="dim">
          {notice.text.line}
        </Text>
        {notice.acted !== null ? (
          <Text size="tiny" tone="dim">
            {formatActed(notice.acted, t, format)}
          </Text>
        ) : notice.closed !== null ? (
          <Text size="tiny" tone="faint">
            {t('notifications.notices.closed', { at: format.dateTime(notice.closed.at) })}
          </Text>
        ) : null}
        {notice.left?.is_on === true ? (
          <Text size="tiny" tone="dim">
            {formatLeft(notice.left, t, format)}
          </Text>
        ) : null}
        <Row wrap gap={8} align="end">
          {openPath === null ? null : <Link href={openPath}>{notice.text.action}</Link>}
          {notice.is_new ? (
            <ActButton
              act={readAct}
              input={{ notification_ids: [notice.id] }}
              label={t('notifications.notices.mark_read_one', { subject: notice.text.subject })}
              size="small"
              kind="ghost"
              anchor={`notice-read-${notice.id}`}
              elsewhere
            />
          ) : null}
          {isOpen && notice.urgency !== 'fyi' && notice.can_leave ? (
            notice.left?.is_on === true ? (
              <ActButton
                act={snoozeAct}
                input={{ notification_id: notice.id, until: null }}
                label={t('notifications.notices.leave_end')}
                size="small"
                kind="ghost"
                anchor={`notice-unsnooze-${notice.id}`}
                elsewhere
              />
            ) : (
              <Row wrap gap={6} align="end">
                <Field label={t('notifications.notices.leave_until')}>
                  <DateInput
                    value={chosenDate}
                    onChange={(next) => setSnoozeDate((previous) => ({ ...previous, [notice.id]: next }))}
                  />
                </Field>
                <ActButton
                  act={snoozeAct}
                  input={{ notification_id: notice.id, until: chosenDate }}
                  label={t('notifications.notices.leave')}
                  size="small"
                  anchor={`notice-snooze-${notice.id}`}
                  disabled={chosenDate === ''}
                  elsewhere
                />
              </Row>
            )
          ) : null}
        </Row>
      </Stack>
    );
  };

  return (
    <Card
      level={2}
      title={t('notifications.notices.title')}
      anchor="recent-notices-card"
      actions={
        <Row gap={8}>
          <ActButton
            act={readAct}
            input={{ all: true }}
            label={t('notifications.notices.mark_all')}
            size="small"
            kind="ghost"
            anchor="notices-mark-all"
            elsewhere
          />
          <Link href={go.to('PhoneNotifications')}>{t('notifications.notices.all')}</Link>
        </Row>
      }
    >
      <Stack gap={12}>
        <ActAnswer
          act={readAct}
          label={t('notifications.notices.mark_read')}
          done={t('notifications.notices.marked')}
        />
        <ActAnswer act={snoozeAct} label={t('notifications.notices.leave')} />

        {linkedNoticeId !== null && linked.state === 'ready' && linkedRow === undefined ? (
          <Note
            state="watch"
            title={t('notifications.notices.linked_missing')}
            anchor="linked-notice-missing"
          />
        ) : null}
        {linkedRow !== undefined && !list.items.some((item) => item.id === linkedRow.id)
          ? renderNotice(linkedRow, true)
          : null}

        <ListReading
          read={list}
          empty={
            <Text size="small" tone="dim">
              {t('notifications.notices.empty')}
            </Text>
          }
        >
          {(items) => (
            <Stack gap={12}>
              {items.map((notice) => renderNotice(notice, notice.id === linkedNoticeId))}
            </Stack>
          )}
        </ListReading>
      </Stack>
    </Card>
  );
}

export function DeliveriesCard() {
  const { t, format } = useWords();
  const isAdmin = useReaches('admin');
  const members = useReadPages('member.list', isAdmin ? { include_removed: false, limit: 100 } : null, {
    events: ['member.*'],
    idOf: (row) => row.membership_id,
  });
  useEveryPage(members);
  const [memberFilter, setMemberFilter] = useState<string>('');
  const [stateFilter, setStateFilter] = useState<DeliveryStateFilter>('all');
  const list = useReadPages(
    'notification.delivery_list',
    {
      limit: 20,
      states: statesForFilter(stateFilter),
      ...(isAdmin && memberFilter !== '' ? { membership_id: memberFilter } : {}),
    },
    { events: ['notice.*'] },
  );

  return (
    <Card level={2} title={t('notifications.deliveries.title')} anchor="deliveries-card">
      <Stack gap={12}>
        <Row wrap gap={12} align="end">
          <Field label={t('notifications.deliveries.state_filter')}>
            <Select<DeliveryStateFilter>
              label={t('notifications.deliveries.state_filter')}
              closeLabel={t('answer.close')}
              value={stateFilter}
              options={[
                { value: 'all', label: t('notifications.deliveries.state_filter.all') },
                { value: 'sent_failed', label: t('notifications.deliveries.state_filter.sent_failed') },
                { value: 'sent', label: t('notifications.deliveries.state.sent') },
                { value: 'waiting', label: t('notifications.deliveries.state.waiting') },
                { value: 'dropped', label: t('notifications.deliveries.state.dropped') },
                { value: 'failed', label: t('notifications.deliveries.state.failed') },
              ]}
              anchor="deliveries-state-filter"
              onChange={setStateFilter}
            />
          </Field>
          {isAdmin && members.items.length > 0 ? (
            <Field label={t('notifications.deliveries.member_filter')}>
              <Select
                label={t('notifications.deliveries.member_filter')}
                closeLabel={t('answer.close')}
                value={memberFilter}
                options={[
                  { value: '', label: t('notifications.deliveries.member_all') },
                  ...members.items.map((member) => ({ value: member.membership_id, label: member.name })),
                ]}
                anchor="deliveries-member-filter"
                onChange={setMemberFilter}
              />
            </Field>
          ) : null}
        </Row>

        <ListReading
          read={list}
          empty={
            <Text size="small" tone="dim">
              {t('notifications.deliveries.empty')}
            </Text>
          }
        >
          {(items) => (
            <Stack gap={8}>
              {items.map((delivery) => (
                <Stack key={delivery.id} gap={2} anchor={`delivery-${delivery.id}`}>
                  <Row justify="spread" wrap gap={8}>
                    <Row gap={6} wrap>
                      <UrgencyChip urgency={delivery.notice.urgency}>
                        {t(urgencyWords[delivery.notice.urgency])}
                      </UrgencyChip>
                      <Tag>{t(channelWords[delivery.channel])}</Tag>
                      <Tag>{t(deliveryStepWords[delivery.step])}</Tag>
                      <Chip
                        state={
                          delivery.state === 'failed' ? 'foul' : delivery.state === 'sent' ? 'fair' : 'watch'
                        }
                      >
                        {t(deliveryStateWords[delivery.state])}
                      </Chip>
                    </Row>
                    <Text size="tiny" face="mono" tone="faint">
                      {format.dateTime(delivery.sent_at ?? delivery.due_at)}
                    </Text>
                  </Row>
                  <Text size="small" weight={600}>
                    {delivery.notice.text.subject}
                  </Text>
                  <Text size="tiny" tone="dim">
                    {delivery.to.name}
                    {' · '}
                    {delivery.opened_at === null
                      ? t('notifications.deliveries.not_opened')
                      : t('notifications.deliveries.opened', {
                          at: format.dateTime(delivery.opened_at),
                        })}
                  </Text>
                  {delivery.notice.acted !== null ? (
                    <Text size="tiny" tone="dim">
                      {formatActed(delivery.notice.acted, t, format)}
                    </Text>
                  ) : null}
                  {delivery.notice.left?.is_on === true ? (
                    <Text size="tiny" tone="dim">
                      {formatLeft(delivery.notice.left, t, format)}
                    </Text>
                  ) : null}
                  {delivery.why_not === null ? null : (
                    <Text size="tiny" tone={delivery.state === 'failed' ? 'foul' : 'dim'}>
                      {t('notifications.deliveries.why_not', { reason: delivery.why_not })}
                    </Text>
                  )}
                </Stack>
              ))}
            </Stack>
          )}
        </ListReading>
      </Stack>
    </Card>
  );
}
