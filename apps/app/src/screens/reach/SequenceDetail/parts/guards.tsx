/** Guards and results cards for SequenceDetail. */
import { FaultNote, NotRefreshed, RefusalNote } from '@superseo/screens/answer';
import type { OutsideTexts, Read, ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import { Button, Card, Chip, Empty, HBar, Note, Progress, Row, Stack, Text, Waiting } from '@superseo/ui';
import {
  checkStateWords,
  outcomeWords,
  type SequenceDetailData,
  type SequencePreviewData,
  type SequenceStandingData,
} from './shared.ts';

const { useGo } = screenHooks('SequenceDetail');

export function GuardsCard({
  sequence,
  preview,
  standingRead,
}: {
  sequence: SequenceDetailData;
  preview: SequencePreviewData | null;
  standingRead: Read<SequenceStandingData>;
}) {
  const { t, format } = useWords();
  const isStanding = sequence.release?.kind === 'standing';
  const standing = standingRead.state === 'ready' ? standingRead.data : null;
  const mailboxCap = preview?.plan.mailbox_cap ?? null;
  const bouncePct =
    sequence.messages.sent > 0 ? (sequence.messages.bounced / sequence.messages.sent) * 100 : 0;

  return (
    <Card title={t('sequenceDetail.guards.title')} note={t('sequenceDetail.guards.note')} anchor="guards">
      <Stack gap={12}>
        <Stack gap={4}>
          <Row wrap gap={8}>
            <Text size="small" weight={600}>
              {t('sequenceDetail.guards.pacing')}
            </Text>
            <Text size="small" face="mono" tone="dim">
              {t('sequenceDetail.guards.pacing_value', {
                cap: format.number(sequence.cap_per_day),
              })}
            </Text>
          </Row>
          {mailboxCap !== null && mailboxCap > 0 ? (
            <Progress
              label={t('sequenceDetail.guards.pacing_cap_label')}
              share={Math.min(1, sequence.cap_per_day / mailboxCap)}
              state={sequence.cap_per_day > mailboxCap ? 'foul' : 'fair'}
              value={`${format.number(sequence.cap_per_day)} / ${format.number(mailboxCap)}`}
            />
          ) : null}
        </Stack>
        <Stack gap={4}>
          <Row wrap gap={8}>
            <Text size="small" weight={600}>
              {t('sequenceDetail.guards.bounces')}
            </Text>
            <Text size="small" face="mono" tone="dim">
              {t('sequenceDetail.guards.bounces_value', {
                bounced: format.number(sequence.messages.bounced),
                sent: format.number(sequence.messages.sent),
              })}
            </Text>
          </Row>
          <Progress
            label={t('sequenceDetail.guards.bounces_limit_label')}
            share={Math.min(1, bouncePct / 2)}
            state={bouncePct >= 2 ? 'foul' : bouncePct >= 1 ? 'watch' : 'fair'}
            value={`${format.number(sequence.messages.bounced)} / ${format.number(sequence.messages.sent)}`}
          />
          <Text size="tiny" tone="faint">
            {t('sequenceDetail.guards.bounces_rule')}
          </Text>
        </Stack>
        <Stack gap={4}>
          <Row wrap gap={8}>
            <Text size="small" weight={600}>
              {t('sequenceDetail.guards.complaints')}
            </Text>
            <Text size="small" face="mono" tone="dim">
              {format.number(sequence.results.complaints)}
            </Text>
          </Row>
          <Progress
            label={t('sequenceDetail.guards.complaints_limit_label')}
            share={Math.min(1, sequence.results.complaints / 2)}
            state={
              sequence.results.complaints >= 2 ? 'foul' : sequence.results.complaints === 1 ? 'watch' : 'fair'
            }
            value={`${format.number(sequence.results.complaints)} / 2`}
          />
          <Text size="tiny" tone="faint">
            {t('sequenceDetail.guards.complaints_rule')}
          </Text>
        </Stack>
        <Stack gap={2}>
          <Text size="small" weight={600}>
            {t('sequenceDetail.guards.dnc')}
          </Text>
          <Text size="tiny" tone="faint">
            {t('sequenceDetail.guards.dnc_rule')}
          </Text>
        </Stack>
        <Stack gap={2}>
          <Text size="small" weight={600}>
            {t('sequenceDetail.guards.hash')}
          </Text>
          <Text size="tiny" tone="faint">
            {t('sequenceDetail.guards.hash_rule')}
          </Text>
        </Stack>
        {isStanding ? (
          <Note title={t('sequenceDetail.guards.standing_title')} state="sea">
            <Stack gap={4}>
              <Text size="small">{t('sequenceDetail.guards.second_reader')}</Text>
              {standingRead.state === 'refused' && standingRead.refusal !== null ? (
                <RefusalNote refusal={standingRead.refusal} />
              ) : standingRead.state === 'failed' && standingRead.fault !== null ? (
                <FaultNote fault={standingRead.fault} onRetry={standingRead.retry} />
              ) : (
                <Text size="tiny" tone="dim">
                  {standing
                    ? standing.trips.map((tr) => tr.what).join(' · ')
                    : `${t('sequenceDetail.guards.trips')}: ${t('sequenceDetail.guards.trips_value')}`}
                </Text>
              )}
            </Stack>
          </Note>
        ) : null}
        {preview?.lines_check ? (
          <Row wrap gap={8}>
            <Text size="small" weight={600}>
              {t('sequenceDetail.guards.lines_check')}
            </Text>
            <Chip
              state={
                preview.lines_check.state === 'fail'
                  ? 'foul'
                  : preview.lines_check.state === 'warn'
                    ? 'watch'
                    : preview.lines_check.state === 'not_run'
                      ? 'plain'
                      : 'fair'
              }
            >
              {t(checkStateWords[preview.lines_check.state])}
            </Chip>
          </Row>
        ) : null}
      </Stack>
    </Card>
  );
}

export function ResultsCard({
  sequence,
  threadsRead,
  outside,
}: {
  sequence: SequenceDetailData;
  threadsRead: ReadPages<DataOf<'main', 'thread.list'>>;
  outside: OutsideTexts;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const { replies, replies_not_sorted, outcomes } = sequence.results;
  const threads = threadsRead.items;

  const totalReplies = replies.interested + replies.not_now + replies.out_of_office + replies.unsubscribe;
  const maxReply = Math.max(
    1,
    replies.interested,
    replies.not_now,
    replies.out_of_office,
    replies.unsubscribe,
  );

  const quotedThreads = threads
    .filter((th) => th.reply !== null)
    .flatMap((th) => {
      const source = `mail ${th.reply?.message_id ?? ''}`;
      const text = outside.find((entry) => entry.source === source);
      return text === undefined ? [] : [{ thread: th, text }];
    })
    .slice(0, 2);

  return (
    <Card
      title={t('sequenceDetail.results.title')}
      note={t('sequenceDetail.results.note', { count: totalReplies })}
      actions={
        <Button label={t('sequenceDetail.open_inbox')} size="small" kind="ghost" href={go.to('Inbox', {})} />
      }
      footer={
        <Text size="tiny" tone="faint">
          {t('sequenceDetail.results.footer')}
        </Text>
      }
    >
      <Stack gap={12}>
        {totalReplies === 0 ? (
          <Empty icon="mail">{t('sequenceDetail.results.empty')}</Empty>
        ) : (
          <Stack gap={4}>
            <HBar
              label={t('sequenceDetail.results.interested')}
              share={replies.interested / maxReply}
              value={format.number(replies.interested)}
              state="fair"
            />
            <HBar
              label={t('sequenceDetail.results.not_now')}
              share={replies.not_now / maxReply}
              value={format.number(replies.not_now)}
            />
            <HBar
              label={t('sequenceDetail.results.out_of_office')}
              share={replies.out_of_office / maxReply}
              value={format.number(replies.out_of_office)}
            />
            <HBar
              label={t('sequenceDetail.results.unsubscribe')}
              share={replies.unsubscribe / maxReply}
              value={format.number(replies.unsubscribe)}
              state="watch"
            />
          </Stack>
        )}
        {replies_not_sorted > 0 ? (
          <Text size="tiny" tone="dim">
            {t('sequenceDetail.results.unsorted', { count: replies_not_sorted })}
          </Text>
        ) : null}
        {threadsRead.state === 'loading' ? (
          <Waiting label={t('sequenceDetail.results.title')} />
        ) : threadsRead.state === 'refused' && threadsRead.refusal !== null ? (
          <RefusalNote refusal={threadsRead.refusal} />
        ) : threadsRead.state === 'failed' && threadsRead.fault !== null ? (
          <FaultNote fault={threadsRead.fault} onRetry={threadsRead.retry} />
        ) : (
          <NotRefreshed read={threadsRead} />
        )}
        {quotedThreads.map(({ thread, text }) => (
          <Outside key={thread.id} text={text} anchor={`reply-${thread.id}`} />
        ))}
        {outcomes.length > 0 ? (
          <Stack gap={6}>
            <Text size="tiny" weight={600} tone="faint">
              {t('sequenceDetail.results.outcomes')}
            </Text>
            <Row wrap gap={6}>
              {outcomes.map((o) => (
                <Chip key={o.type} state="fair">
                  {t('sequenceDetail.results.outcome_chip', {
                    label: t(outcomeWords[o.type]),
                    count: o.count,
                    day: format.day(o.last_on),
                  })}
                </Chip>
              ))}
            </Row>
          </Stack>
        ) : null}
      </Stack>
    </Card>
  );
}
