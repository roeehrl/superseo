/** Proposed revisions for a campaign, including `rests_on` evidence, accept/reject, and discard path. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { DecidedWithoutYou, DecisionWaits } from '@superseo/screens/records';
import { Button, Card, Chip, Empty, List, ListRow, Note, Row, Stack, Tag, Text } from '@superseo/ui';
import { useState } from 'react';
import { Asking, separator, WordsInput } from '../../ProductOverview/parts/shared.tsx';
import { type CampaignFull, type DecisionItem, type RevisionItem, refresh } from './campaign.ts';

const { useReadPages, useAct, useForm, useGo } = screenHooks('Campaign');

const rungWords = {
  fact: 'campaign.rev.rung.fact',
  measured: 'campaign.rev.rung.holds',
  likely: 'campaign.rev.rung.direction',
  possible: 'campaign.rev.rung.counted',
  too_few_to_tell: 'campaign.rev.rung.counted',
} as const satisfies Record<RevisionItem['rests_on'][number]['confidence'], string>;

const rungNotes = {
  possible: 'campaign.rev.rung_note.possible',
  too_few_to_tell: 'campaign.rev.rung_note.too_few_to_tell',
} as const satisfies Partial<Record<RevisionItem['rests_on'][number]['confidence'], string>>;

function RejectModal({
  revision,
  onClose,
  onDone,
}: {
  revision: RevisionItem;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('revision.reject', {
    initial: { revision_id: revision.id, reason: '' },
    refresh,
    onDone: () => onDone(t('campaign.rev.rejected')),
  });
  const reason = form.field('reason');
  const isReady = (reason.value ?? '').trim() !== '';
  return (
    <Asking
      title={t('campaign.rev.reject_title')}
      about={revision.subject}
      onClose={onClose}
      anchor="reject-revision"
      footer={
        <ActButton
          form={form}
          label={t('campaign.rev.reject')}
          kind="ink"
          anchor="reject-revision-act"
          disabled={!isReady}
          reason={isReady ? undefined : t('campaign.rev.needs_reason')}
        />
      }
    >
      <Text size="small" tone="dim">
        {t('campaign.rev.reject_about')}
      </Text>
      <WordsInput
        field={reason}
        label={t('campaign.rev.reason')}
        rows={3}
        maxLength={4000}
        anchor="field-revision-reason"
      />
    </Asking>
  );
}

export function RevisionsCard({
  campaign,
  decisions,
  isArchived = false,
  onDone,
}: {
  campaign: CampaignFull;
  decisions: readonly DecisionItem[];
  isArchived?: boolean;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const [rejecting, setRejecting] = useState<RevisionItem | null>(null);

  const list = useReadPages(
    'revision.list',
    { campaign_id: campaign.id, states: ['proposed'], limit: 20 },
    { events: ['revision.*', 'decision.*'] },
  );
  const accept = useAct('revision.accept', {
    refresh,
    onDone: () => onDone(t('campaign.rev.accepted')),
  });
  const discard = useAct('campaign.discard', {
    refresh,
    onDone: () => onDone(t('campaign.act.discarded')),
  });
  const { whyNot: rejectWhyNot } = useAct('revision.reject');

  const nonProposed = Math.max(0, campaign.revisions.filter(({ state }) => state !== 'proposed').length);

  return (
    <Card
      title={t('campaign.rev.title')}
      level={2}
      body="flush"
      anchor="revisions"
      footer={
        <Stack gap={6}>
          <Text size="small" tone="dim">
            {t('campaign.rev.footer')}
          </Text>
          {nonProposed === 0 ? null : (
            <Text size="tiny" tone="faint">
              {t('campaign.rev.other_states', { count: nonProposed })}
            </Text>
          )}
        </Stack>
      }
    >
      <Stack gap={0}>
        <ActAnswer act={accept} label={t('campaign.rev.accept')} />
        <ActAnswer act={discard} label={t('campaign.act.discard_revision')} />
        <ListReading read={list} empty={<Empty icon="bulb">{t('campaign.rev.none')}</Empty>}>
          {(items) => (
            <List label={t('campaign.rev.title')}>
              {items.map((rev, at) => {
                const decision = decisions.find(
                  ({ record_kind, record_id }) => record_kind === 'revision' && record_id === rev.id,
                );
                return (
                  <ListRow
                    key={rev.id}
                    title={rev.subject}
                    anchor={`revision-${rev.id}`}
                    top
                    last={at === items.length - 1}
                    meta={
                      <Text size="tiny" tone="faint">
                        {t('campaign.rev.changes_count', {
                          added: format.number(rev.changes.added),
                          changed: format.number(rev.changes.changed),
                          removed: format.number(rev.changes.removed),
                        })}
                      </Text>
                    }
                  >
                    <Stack gap={8}>
                      {rev.discards_campaign ? (
                        <Note state="watch" title={t('campaign.rev.discards')} />
                      ) : null}
                      {rev.defaulted_at !== null ? (
                        <DecidedWithoutYou
                          decision={{
                            id: decision?.id ?? `revision:${rev.id}`,
                            at: rev.defaulted_at,
                            can_undo: decision?.can_undo ?? false,
                          }}
                          name={rev.subject}
                          refresh={[...refresh]}
                        />
                      ) : (
                        <DecisionWaits
                          would={
                            rev.discards_campaign || rev.default_action !== 'accept'
                              ? null
                              : t('campaign.rev.would_accept')
                          }
                          answer_by={rev.discards_campaign ? null : rev.answer_by}
                        />
                      )}
                      <Text size="small">{t('campaign.rev.effect', { effect: rev.expected_effect })}</Text>
                      {rev.risk === '' ? null : (
                        <Text size="small" tone="dim">
                          {t('campaign.rev.risk', { risk: rev.risk })}
                        </Text>
                      )}
                      {rev.rests_on.length === 0 ? null : (
                        <Stack gap={6}>
                          {rev.rests_on.map((evidence) => (
                            <Stack key={evidence.insight_id} gap={2} anchor={`rests-${evidence.insight_id}`}>
                              <Text size="small" tone="dim">
                                {evidence.sentence}
                              </Text>
                              <Row wrap gap={6}>
                                <Tag look="shallows">{t(rungWords[evidence.confidence])}</Tag>
                                {evidence.confidence === 'possible' ? (
                                  <Text size="tiny" tone="dim">
                                    {t(rungNotes.possible)}
                                  </Text>
                                ) : evidence.confidence === 'too_few_to_tell' ? (
                                  <Text size="tiny" tone="dim">
                                    {t(rungNotes.too_few_to_tell)}
                                  </Text>
                                ) : null}
                                <Text size="tiny" tone="faint">
                                  {[
                                    ...(evidence.sources.length === 0
                                      ? []
                                      : [
                                          t('campaign.rev.sources', {
                                            sources: format.list(evidence.sources),
                                          }),
                                        ]),
                                    ...(evidence.window === null
                                      ? []
                                      : [
                                          t('campaign.rev.window', {
                                            from: format.day(evidence.window.from),
                                            to: format.day(evidence.window.to),
                                          }),
                                        ]),
                                  ].join(separator)}
                                </Text>
                              </Row>
                            </Stack>
                          ))}
                        </Stack>
                      )}
                      <Row wrap gap={6}>
                        {rev.discards_campaign ? (
                          <ActButton
                            act={discard}
                            input={{ campaign_id: campaign.id, revision_id: rev.id }}
                            label={t('campaign.act.discard_revision')}
                            kind="danger"
                            size="small"
                            disabled={isArchived}
                            reason={isArchived ? t('campaign.archived.about') : undefined}
                            anchor={`accept-revision-${rev.id}`}
                            elsewhere
                          />
                        ) : (
                          <ActButton
                            act={accept}
                            input={{ revision_id: rev.id }}
                            label={t('campaign.rev.accept')}
                            name={t('campaign.rev.accept_name', { subject: rev.subject })}
                            kind="ink"
                            size="small"
                            icon="check"
                            disabled={isArchived}
                            reason={isArchived ? t('campaign.archived.about') : undefined}
                            anchor={`accept-revision-${rev.id}`}
                            elsewhere
                          />
                        )}
                        <Button
                          label={t('campaign.rev.reject')}
                          name={t('campaign.rev.reject_name', { subject: rev.subject })}
                          size="small"
                          anchor={`reject-revision-${rev.id}`}
                          disabled={isArchived || rejectWhyNot !== null}
                          reason={
                            (isArchived ? t('campaign.archived.about') : undefined) ??
                            rejectWhyNot ??
                            undefined
                          }
                          call={{ operation: 'revision.reject', input: { revision_id: rev.id } }}
                          onPress={() => setRejecting(rev)}
                        />
                        <Button
                          label={t('campaign.rev.evidence')}
                          name={t('campaign.rev.evidence_name', { subject: rev.subject })}
                          size="small"
                          kind="ghost"
                          iconEnd="right"
                          href={go.to('Revision', { revision: rev.id })}
                        />
                        {rev.discards_campaign ? (
                          <Chip state="watch">{t('campaign.rev.discards')}</Chip>
                        ) : null}
                      </Row>
                    </Stack>
                  </ListRow>
                );
              })}
            </List>
          )}
        </ListReading>
        {list.hasMore ? (
          <Row wrap gap={12} pad={12} align="center">
            <Text size="small" tone="dim">
              {t('campaign.rev.showing', { count: list.items.length })}
            </Text>
            <Button
              label={t('campaign.rev.show_more')}
              size="small"
              busy={list.isReadingMore}
              onPress={list.more}
              anchor="revisions-show-more"
            />
          </Row>
        ) : null}
      </Stack>
      {rejecting === null ? null : (
        <RejectModal
          revision={rejecting}
          onClose={() => setRejecting(null)}
          onDone={(says) => {
            setRejecting(null);
            onDone(says);
          }}
        />
      )}
    </Card>
  );
}
