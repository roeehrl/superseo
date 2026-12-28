/** Aside cards on Sequences: mailbox health, reply breakdown, guardrail note. */
import { stateWord } from '@superseo/i18n';
import { FaultNote, ListReading, NotRefreshed, RefusalNote } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Empty,
  Grow,
  HBar,
  Note,
  Progress,
  Row,
  Stack,
  Tag,
  Text,
  Waiting,
} from '@superseo/ui';
import { mailboxStateTone } from './shared.ts';

const { useGo } = screenHooks('Sequences');

export function SequencesAside({
  mailboxes,
  threads,
}: {
  mailboxes: ReadPages<DataOf<'main', 'outreach.mailbox_list'>>;
  threads: ReadPages<DataOf<'main', 'thread.list'>>;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();

  const counts = threads.beside?.counts ?? null;
  const maxReply =
    counts === null
      ? 1
      : Math.max(
          1,
          counts.by_kind.interested,
          counts.by_kind.not_now,
          counts.by_kind.unsubscribe,
          counts.by_kind.out_of_office,
        );
  const totalReplies =
    counts === null
      ? 0
      : counts.by_kind.interested +
        counts.by_kind.not_now +
        counts.by_kind.unsubscribe +
        counts.by_kind.out_of_office;

  return (
    <Stack gap={16}>
      <Card
        title={t('sequences.mailbox.title')}
        actions={
          <Button
            label={t('sequences.mailbox.open')}
            size="small"
            kind="ghost"
            href={go.to('Mailboxes', {})}
          />
        }
        footer={
          <Text size="tiny" tone="faint">
            {t('sequences.mailbox.paused_note')}
          </Text>
        }
      >
        <ListReading read={mailboxes} empty={<Empty icon="mail">{t('sequences.mailbox.empty')}</Empty>}>
          {(items) => (
            <Stack gap={16}>
              {items.map((box) => {
                const isPaused = box.state === 'paused' || box.state === 'paused_itself';
                const capShare = box.cap.today > 0 ? box.today.sent / box.cap.today : 0;
                const spfFail = box.failing_checks.includes('spf');
                const dkimFail = box.failing_checks.includes('dkim');
                const dmarcFail = box.failing_checks.includes('dmarc');
                return (
                  <Card key={box.id} ground="chart" label={box.address} anchor={`mailbox-${box.id}`}>
                    <Stack gap={8}>
                      <Row wrap gap={8}>
                        <Text size="small" face="mono" weight={600}>
                          {box.address}
                        </Text>
                        <Grow />
                        <Chip state={mailboxStateTone[box.state]}>
                          {stateWord(locale, 'mailboxes', box.state)}
                        </Chip>
                      </Row>
                      <Row wrap gap={8}>
                        <Text size="tiny" tone="dim">
                          {t('sequences.mailbox.today')}
                        </Text>
                        <Grow />
                        <Text size="tiny" face="mono">
                          {isPaused
                            ? t('sequences.mailbox.today_paused')
                            : t('sequences.mailbox.today_value', {
                                sent: format.number(box.today.sent),
                                planned: format.number(box.today.planned),
                                cap: format.number(box.cap.today),
                              })}
                        </Text>
                      </Row>
                      {isPaused ? null : (
                        <Progress
                          label={box.address}
                          share={capShare}
                          value={`${format.number(box.today.sent)} / ${format.number(box.cap.today)}`}
                        />
                      )}
                      <Row wrap gap={8}>
                        <Text size="tiny" tone="dim">
                          {t('sequences.mailbox.bounces')}
                        </Text>
                        <Grow />
                        <Text size="tiny" face="mono">
                          {box.last_28_days.hard_bounce_percent === null
                            ? t('sequences.mailbox.bounces_value', {
                                bounces: format.number(box.last_28_days.hard_bounces),
                                sent: format.number(box.last_28_days.sent),
                              })
                            : t('sequences.mailbox.bounces_rate', {
                                bounces: format.number(box.last_28_days.hard_bounces),
                                sent: format.number(box.last_28_days.sent),
                                rate: format.percent(box.last_28_days.hard_bounce_percent / 100),
                              })}
                        </Text>
                      </Row>
                      <Progress
                        label={t('sequences.mailbox.bounces_limit_label')}
                        share={Math.min(1, (box.last_28_days.hard_bounce_percent ?? 0) / 2)}
                        state={
                          (box.last_28_days.hard_bounce_percent ?? 0) >= 2
                            ? 'foul'
                            : (box.last_28_days.hard_bounce_percent ?? 0) >= 1
                              ? 'watch'
                              : 'fair'
                        }
                        value={
                          box.last_28_days.hard_bounce_percent === null
                            ? `${format.number(box.last_28_days.hard_bounces)} / 2`
                            : `${format.percent(box.last_28_days.hard_bounce_percent / 100)} / 2%`
                        }
                      />
                      <Row wrap gap={8}>
                        <Text size="tiny" tone="dim">
                          {t('sequences.mailbox.complaints')}
                        </Text>
                        <Grow />
                        <Text size="tiny" face="mono">
                          {format.number(box.last_28_days.complaints)}
                        </Text>
                      </Row>
                      <Progress
                        label={t('sequences.mailbox.complaints_limit_label')}
                        share={Math.min(1, box.last_28_days.complaints / 2)}
                        state={
                          box.last_28_days.complaints >= 2
                            ? 'foul'
                            : box.last_28_days.complaints === 1
                              ? 'watch'
                              : 'fair'
                        }
                        value={`${format.number(box.last_28_days.complaints)} / 2`}
                      />
                      <Row wrap gap={6}>
                        <Tag look={spfFail ? 'ink' : 'plain'}>{t('sequences.mailbox.spf')}</Tag>
                        <Tag look={dkimFail ? 'ink' : 'plain'}>{t('sequences.mailbox.dkim')}</Tag>
                        <Tag look={dmarcFail ? 'ink' : 'plain'}>{t('sequences.mailbox.dmarc')}</Tag>
                        <Grow />
                        <Text size="tiny" tone="faint">
                          {box.checked_at
                            ? t('sequences.mailbox.checked', { at: format.dateTime(box.checked_at) })
                            : t('sequences.mailbox.not_checked')}
                        </Text>
                      </Row>
                    </Stack>
                  </Card>
                );
              })}
            </Stack>
          )}
        </ListReading>
      </Card>

      <Card
        title={t('sequences.replies.title')}
        note={counts === null ? undefined : t('sequences.replies.note', { count: totalReplies })}
        actions={
          <Button label={t('sequences.replies.inbox')} size="small" kind="ghost" href={go.to('Inbox', {})} />
        }
        footer={
          counts === null ? undefined : (
            <Text size="tiny" tone="faint">
              {t('sequences.replies.footer', { bounces: format.number(counts.by_kind.bounce) })}
            </Text>
          )
        }
      >
        {threads.state === 'loading' ? (
          <Waiting label={t('sequences.replies.title')} />
        ) : threads.state === 'refused' && threads.refusal !== null ? (
          <RefusalNote refusal={threads.refusal} />
        ) : threads.state === 'failed' && threads.fault !== null ? (
          <FaultNote fault={threads.fault} onRetry={threads.retry} />
        ) : counts === null || totalReplies === 0 ? (
          <Empty icon="mail">{t('sequences.replies.empty')}</Empty>
        ) : (
          <Stack gap={8}>
            <NotRefreshed read={threads} />
            <Stack gap={4}>
              <HBar
                label={t('sequences.replies.interested')}
                share={counts.by_kind.interested / maxReply}
                value={format.number(counts.by_kind.interested)}
                state="fair"
              />
              <HBar
                label={t('sequences.replies.not_now')}
                share={counts.by_kind.not_now / maxReply}
                value={format.number(counts.by_kind.not_now)}
              />
              <HBar
                label={t('sequences.replies.unsubscribe')}
                share={counts.by_kind.unsubscribe / maxReply}
                value={format.number(counts.by_kind.unsubscribe)}
                state="watch"
              />
              <HBar
                label={t('sequences.replies.out_of_office')}
                share={counts.by_kind.out_of_office / maxReply}
                value={format.number(counts.by_kind.out_of_office)}
              />
              {counts.not_sorted > 0 ? (
                <Text size="tiny" tone="faint">
                  {`${t('sequences.replies.unsorted')}: ${format.number(counts.not_sorted)}`}
                </Text>
              ) : null}
            </Stack>
          </Stack>
        )}
      </Card>

      <Note title={t('sequences.guardrail.title')} state="plain">
        <Text size="small">{t('sequences.guardrail.body')}</Text>
      </Note>
    </Stack>
  );
}
