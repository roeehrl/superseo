/** Guards and results cards for SequenceDetail. */

import type { OutsideTexts } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import { Button, Card, Chip, Empty, HBar, Note, Row, Stack, Text } from '@superseo/ui';
import {
  outcomeWords,
  type SequenceDetailData,
  type SequencePreviewData,
  type SequenceStandingData,
  type SequenceThread,
} from './shared.ts';

const { useGo } = screenHooks('SequenceDetail');

export function GuardsCard({
  sequence,
  preview,
  standing,
}: {
  sequence: SequenceDetailData;
  preview: SequencePreviewData | null;
  standing: SequenceStandingData | null;
}) {
  const { t, format } = useWords();
  const isStanding = sequence.release?.kind === 'standing';

  return (
    <Card title={t('sequenceDetail.guards.title')} note={t('sequenceDetail.guards.note')} anchor="guards">
      <Stack gap={12}>
        <Stack gap={2}>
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
        </Stack>
        <Stack gap={2}>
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
          <Text size="tiny" tone="faint">
            {t('sequenceDetail.guards.bounces_rule')}
          </Text>
        </Stack>
        <Stack gap={2}>
          <Row wrap gap={8}>
            <Text size="small" weight={600}>
              {t('sequenceDetail.guards.complaints')}
            </Text>
            <Text size="small" face="mono" tone="dim">
              {format.number(sequence.results.complaints)}
            </Text>
          </Row>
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
              <Text size="tiny" tone="dim">
                {standing
                  ? standing.trips.map((tr) => tr.what).join(' · ')
                  : `${t('sequenceDetail.guards.trips')}: ${t('sequenceDetail.guards.trips_value')}`}
              </Text>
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
                    : 'fair'
              }
            >
              {preview.lines_check.state}
            </Chip>
          </Row>
        ) : null}
      </Stack>
    </Card>
  );
}

export function ResultsCard({
  sequence,
  threads,
  outside,
}: {
  sequence: SequenceDetailData;
  threads: readonly SequenceThread[];
  outside: OutsideTexts;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const { replies, replies_not_sorted, outcomes } = sequence.results;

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
                  {`${t(outcomeWords[o.type])} · ${format.number(o.count)}`}
                </Chip>
              ))}
            </Row>
          </Stack>
        ) : null}
      </Stack>
    </Card>
  );
}
