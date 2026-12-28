/** How the platform reached people in the last 24 hours, and the stops that reached nobody. Never a notice's text. */
import { urgencyWord } from '@superseo/i18n';
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Col,
  Kpis,
  Link,
  List,
  ListRow,
  Note,
  Stack,
  Table,
  Text,
  UrgencyChip,
} from '@superseo/ui';
import { useState } from 'react';
import { channelWords, dot, isBlank, type Notifier, type Unreached } from './operations.ts';
import { ReasonField } from './reason.tsx';

const { useForm, useGo } = screenHooks('AdminOperations');

function LookedAt({ notice, onDone }: { notice: Unreached; onDone: () => void }) {
  const { t } = useWords();
  const form = useForm('job.ack', {
    initial: { org_id: notice.org_id, notification_id: notice.notification_id },
    refresh: ['job.list'],
    onDone,
  });
  const note = form.field('note');
  const isEmpty = isBlank(note.value);
  return (
    <Col gap={12}>
      <ReasonField
        label={t('adminOperations.ack.note')}
        hint={t('adminOperations.unreached.hint')}
        field={note}
        anchor="notice-note"
      />
      <ActButton
        form={form}
        label={t('adminOperations.ack.act')}
        anchor="notice-act"
        disabled={isEmpty}
        reason={isEmpty ? t('adminOperations.ack.first') : undefined}
      />
    </Col>
  );
}

function OneNotice({ notice, last }: { notice: Unreached; last: boolean }) {
  const { t, format } = useWords();
  const go = useGo();
  const [isOpen, setOpen] = useState(false);
  const { looked_at, channels_failed } = notice;
  return (
    <ListRow
      title={notice.event}
      last={last}
      anchor={`notice-${notice.notification_id}`}
      meta={
        <Text size="small" tone="dim">
          {[
            format.dateTime(notice.at),
            channels_failed.length === 0
              ? t('adminOperations.unreached.no_channel')
              : t('adminOperations.unreached.failed', {
                  channels: format.list(channels_failed.map((channel) => t(channelWords[channel]))),
                }),
          ].join(dot)}
        </Text>
      }
      trail={
        looked_at === null && !isOpen ? (
          <Button
            label={t('adminOperations.ack.act')}
            name={t('adminOperations.unreached.act_one', { event: notice.event, name: notice.org_name })}
            size="small"
            anchor={`look-${notice.notification_id}`}
            onPress={() => setOpen(true)}
          />
        ) : undefined
      }
    >
      <Stack gap={8}>
        <Link href={go.to('AdminCustomers', { org: notice.org_id })} size="control">
          {notice.org_name}
        </Link>
        {looked_at === null ? null : (
          <Text size="small" tone="dim">
            {[
              looked_at.by === null
                ? t('adminOperations.ack.at', { at: format.dateTime(looked_at.at) })
                : t('adminOperations.ack.by', { at: format.dateTime(looked_at.at), name: looked_at.by }),
              looked_at.note,
            ].join(dot)}
          </Text>
        )}
        {looked_at === null && isOpen ? <LookedAt notice={notice} onDone={() => setOpen(false)} /> : null}
      </Stack>
    </ListRow>
  );
}

/** Pinned over the failed jobs until somebody marks each as looked at. */
export function ReachedNobody({ notices }: { notices: readonly Unreached[] }) {
  const { t } = useWords();
  const isPinned = notices.some(({ looked_at }) => looked_at === null);
  if (notices.length === 0) return null;
  return (
    <Card
      title={t('adminOperations.unreached.title')}
      level={2}
      edge={isPinned ? 'foul' : 'line'}
      body="flush"
      note={t('adminOperations.unreached.about')}
      anchor="reached-nobody"
      footer={
        <Text size="small" tone="dim">
          {t('adminOperations.unreached.foot')}
        </Text>
      }
    >
      <List label={t('adminOperations.unreached.title')}>
        {notices.map((notice, place) => (
          <OneNotice key={notice.notification_id} notice={notice} last={place === notices.length - 1} />
        ))}
      </List>
    </Card>
  );
}

export function Notices({ notifier }: { notifier: Notifier }) {
  const { t, format, locale } = useWords();
  const { notices, sends, oldest_unsent_since } = notifier;
  const { sent, not_acted } = notices;
  const open = not_acted.reduce((sum, one) => sum + one.open, 0);
  return (
    <Card
      title={t('adminOperations.notices.title')}
      level={2}
      note={t('adminOperations.notices.about')}
      anchor="notices"
      footer={
        <Text size="small" tone="dim">
          {t('adminOperations.notices.foot')}
        </Text>
      }
    >
      <Stack>
        {oldest_unsent_since === null ? null : (
          <Note
            state="watch"
            title={t('adminOperations.notices.unsent', { at: format.dateTime(oldest_unsent_since) })}
            anchor="unsent"
          />
        )}
        <Kpis
          items={[
            {
              key: 'sent',
              label: t('adminOperations.notices.sent'),
              value: format.number(sent.stop + sent.needs_you + sent.fyi),
              source: (['stop', 'needs_you', 'fyi'] as const)
                .map((urgency) =>
                  t('adminOperations.notices.count_of', {
                    label: urgencyWord(locale, urgency),
                    n: format.number(sent[urgency]),
                  }),
                )
                .join(dot),
            },
            {
              key: 'nudged',
              label: t('adminOperations.notices.nudged'),
              value: format.number(notices.nudged),
              source: t('adminOperations.notices.nudged_about'),
            },
            {
              key: 'backup',
              label: t('adminOperations.notices.backup'),
              value: format.number(notices.to_backup),
              source: t('adminOperations.notices.owners', { count: notices.to_owners }),
            },
            {
              key: 'not_acted',
              label: t('adminOperations.notices.not_acted'),
              value: format.number(open),
              source: t('adminOperations.notices.snoozed', { count: notices.snoozed }),
            },
          ]}
        />
        <List label={t('adminOperations.notices.not_acted')}>
          {not_acted.map(({ urgency, open: count, oldest_at }) => (
            <ListRow
              key={urgency}
              title={t('adminOperations.notices.open', { count })}
              lead={<UrgencyChip urgency={urgency}>{urgencyWord(locale, urgency)}</UrgencyChip>}
              meta={
                oldest_at === null ? undefined : (
                  <Text size="small" tone="dim">
                    {t('adminOperations.notices.oldest', { at: format.dateTime(oldest_at) })}
                  </Text>
                )
              }
            />
          ))}
        </List>
        <Table
          label={t('adminOperations.notices.sends')}
          rows={sends}
          keyOf={({ channel }) => channel}
          anchorOf={({ channel }) => `channel-${channel}`}
          empty={<Text tone="dim">{t('adminOperations.notices.no_sends')}</Text>}
          columns={[
            {
              key: 'channel',
              head: t('adminOperations.notices.channel'),
              share: 2,
              cell: ({ channel }) => t(channelWords[channel]),
            },
            {
              key: 'sent',
              head: t('adminOperations.notices.sent'),
              numeric: true,
              cell: ({ sent: count }) => format.number(count),
            },
            {
              key: 'failed',
              head: t('adminOperations.queues.failed'),
              numeric: true,
              cell: ({ failed }) => format.number(failed),
            },
          ]}
        />
      </Stack>
    </Card>
  );
}
