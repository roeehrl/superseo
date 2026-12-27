/** Aside cards for Revision: Answer, Expected effect, Risk, Checks, and Thread. Chapter 18a §12.4, §14 row 39. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { ActorName, RecordLink } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Facts,
  Field,
  Icon,
  List,
  ListRow,
  Note,
  Row,
  Stack,
  Tag,
  Text,
  Textarea,
} from '@superseo/ui';

type RevisionFull = DataOf<'main', 'revision.get'>;

const { useRead, useAct, useForm, useGo } = screenHooks('Revision');

const stateWords = {
  proposed: 'revision.state.proposed',
  in_discussion: 'revision.state.in_discussion',
  accepted: 'revision.state.accepted',
  applied: 'revision.state.applied',
  rejected: 'revision.state.rejected',
  expired: 'revision.state.expired',
} as const;

const stateChip = {
  proposed: 'magenta',
  in_discussion: 'sea',
  accepted: 'fair',
  applied: 'fair',
  rejected: 'foul',
  expired: 'plain',
} as const;

const checkWords = {
  rulebook: 'revision.checks.check.rulebook',
  one_change: 'revision.checks.check.one_change',
  budget: 'revision.checks.check.budget',
  fact_sheet: 'revision.checks.check.fact_sheet',
} as const;

export function AnswerCard({
  revision,
  onDone,
}: {
  revision: RevisionFull;
  onDone: (message: string) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();

  const accept = useAct('revision.accept', {
    refresh: ['revision.get', 'insight.get'],
    onDone: () => onDone(t('revision.answer.accept_done')),
  });
  const discard = useAct('campaign.discard', {
    refresh: ['revision.get', 'insight.get'],
    onDone: () => onDone(t('revision.answer.discard_done')),
  });
  const discuss = useAct('revision.discuss', {
    refresh: ['revision.get', 'chat.thread_get'],
    onDone: (updated) => {
      onDone(t('revision.answer.discuss_done'));
      if (updated.thread_id !== null) go.to('Chats', { thread: updated.thread_id });
    },
  });
  const undo = useAct('decision.undo', {
    refresh: ['revision.get', 'insight.get'],
    onDone: () => onDone(t('revision.answer.undo_done')),
  });
  const rejectForm = useForm('revision.reject', {
    initial: { revision_id: revision.id, reason: '' },
    refresh: ['revision.get', 'insight.get'],
    onDone: () => onDone(t('revision.answer.reject_done')),
  });

  const reason = rejectForm.field('reason');
  const isOpen = revision.state === 'proposed' || revision.state === 'in_discussion';
  const isDefaulted =
    revision.defaulted_at !== null &&
    revision.undone === null &&
    (revision.state === 'accepted' || revision.state === 'applied');
  const autoAccepts =
    isOpen &&
    !revision.discards_campaign &&
    revision.default_action !== null &&
    revision.default_action !== 'wait' &&
    revision.answer_by !== null;

  return (
    <Card
      level={2}
      edge={isOpen ? 'magenta' : isDefaulted ? 'sea' : 'line'}
      title={t('revision.answer.title')}
      anchor="default"
      actions={<Chip state={stateChip[revision.state]}>{t(stateWords[revision.state])}</Chip>}
    >
      <Stack gap={12}>
        {revision.replaced_by_id !== null ? (
          <Note
            state="plain"
            title={t('revision.answer.replaced_by')}
            actions={
              <RecordLink kind="revisions" id={revision.replaced_by_id}>
                {t('revision.answer.open_replacement')}
              </RecordLink>
            }
          />
        ) : null}

        {revision.not_applied_reason !== null ? (
          <Note state="watch" title={t('revision.answer.not_applied')}>
            {revision.not_applied_reason}
          </Note>
        ) : null}

        {isDefaulted && revision.defaulted_at !== null ? (
          <Note
            state="sea"
            title={t('revision.sub_decided', { at: format.dateTime(revision.defaulted_at) })}
            actions={
              <ActButton
                act={undo}
                input={{ record_kind: 'revision', record_id: revision.id }}
                label={t('revision.answer.undo_label')}
                size="small"
                icon="history"
                anchor="undo"
                elsewhere
              />
            }
          />
        ) : null}

        {revision.undone !== null ? (
          <Note
            state="plain"
            title={t('revision.answer.undone_note', { at: format.dateTime(revision.undone.at) })}
          />
        ) : null}

        {revision.state === 'rejected' && revision.rejected_reason !== null ? (
          <Note state="foul" title={t('revision.answer.rejected_reason')}>
            {revision.rejected_reason}
          </Note>
        ) : null}

        {revision.applied_at !== null ? (
          <Text size="small" tone="dim">
            {t('revision.answer.applied_at', { at: format.dateTime(revision.applied_at) })}
          </Text>
        ) : null}

        {isOpen ? (
          <Stack gap={12}>
            {revision.discards_campaign ? (
              <ActButton
                act={discard}
                input={{ campaign_id: revision.campaign.id, revision_id: revision.id }}
                label={t('revision.answer.discard')}
                kind="danger"
                anchor="discard-campaign"
              />
            ) : (
              <ActButton
                act={accept}
                input={{ revision_id: revision.id }}
                label={t('revision.answer.accept')}
                kind="ink"
                icon="check"
                anchor="accept"
              />
            )}

            <Row wrap gap={8}>
              <ActButton
                act={discuss}
                input={{ revision_id: revision.id }}
                label={t('revision.answer.discuss')}
                icon="chat"
                anchor="discuss"
                elsewhere
              />
            </Row>
            <ActAnswer act={discuss} label={t('revision.answer.discuss')} />

            <ChangedNote
              changed={rejectForm.changed}
              labels={{ reason: t('revision.answer.reject_reason') }}
            />
            <Field label={t('revision.answer.reject_reason')} error={reason.error}>
              <Textarea
                value={reason.value ?? ''}
                onChange={reason.onChange}
                placeholder={t('revision.answer.reject_placeholder')}
                anchor="field-reject-reason"
              />
            </Field>
            <ActButton form={rejectForm} label={t('revision.answer.reject')} anchor="reject" />
          </Stack>
        ) : null}

        <ActAnswer act={undo} label={t('revision.answer.undo_label')} />

        <Facts
          items={[
            ...(isOpen
              ? [
                  {
                    key: 'if_nobody',
                    term: t('revision.answer.if_nobody'),
                    value:
                      autoAccepts && revision.answer_by !== null
                        ? t('revision.answer.if_nobody_auto', { at: format.dateTime(revision.answer_by) })
                        : t('revision.answer.if_nobody_wait'),
                  },
                ]
              : []),
            ...(revision.decided === null
              ? []
              : [
                  {
                    key: 'decided',
                    term: t('revision.answer.decided_by'),
                    value:
                      revision.decided.by === null ? (
                        <Text size="small">{format.dateTime(revision.decided.at)}</Text>
                      ) : (
                        <Row wrap gap={8}>
                          <ActorName actor={revision.decided.by} />
                          <Text size="small" tone="dim">
                            {format.dateTime(revision.decided.at)}
                          </Text>
                        </Row>
                      ),
                  },
                ]),
          ]}
        />
      </Stack>
    </Card>
  );
}

export function EffectAndRiskCards({ revision }: { revision: RevisionFull }) {
  const { t } = useWords();
  return (
    <>
      <Card
        level={2}
        title={t('revision.effect.title')}
        actions={<Tag>{t('revision.effect.tag')}</Tag>}
        anchor="effect"
      >
        <Text size="small" tone={revision.expected_effect === '' ? 'dim' : 'ink'}>
          {revision.expected_effect === '' ? t('revision.effect.empty') : revision.expected_effect}
        </Text>
      </Card>
      <Card level={2} title={t('revision.risk.title')} anchor="risk">
        <Text size="small" tone={revision.risk === '' ? 'dim' : 'ink'}>
          {revision.risk === '' ? t('revision.risk.empty') : revision.risk}
        </Text>
      </Card>
    </>
  );
}

export function ChecksCard({ checks }: { checks: RevisionFull['checks'] }) {
  const { t } = useWords();
  const passedCount = checks.filter((c) => c.passed).length;

  return (
    <Card
      level={2}
      title={t('revision.checks.title')}
      note={
        checks.length === 0
          ? undefined
          : t('revision.checks.passed_count', { passed: passedCount, total: checks.length })
      }
      anchor="checks"
    >
      {checks.length === 0 ? (
        <Text size="small" tone="dim">
          {t('revision.checks.empty')}
        </Text>
      ) : (
        <Stack gap={12}>
          {checks.map((check) => (
            <Stack key={check.check} gap={4}>
              <Row gap={8}>
                <Icon
                  name={check.passed ? 'check' : 'clock'}
                  size={14}
                  tone={check.passed ? 'fair' : 'watch'}
                />
                <Text size="small" weight={600}>
                  {t(checkWords[check.check])}
                </Text>
                <Chip state={check.passed ? 'fair' : 'watch'}>
                  {check.passed ? t('revision.checks.passed') : t('revision.checks.failed')}
                </Chip>
              </Row>
              {check.missing.map((item) => (
                <Row key={item.says} wrap gap={8}>
                  <Text size="small" tone="dim">
                    {item.says}
                  </Text>
                  {item.record === null ? null : (
                    <RecordLink kind={item.record.kind} id={item.record.id}>
                      {t('revision.checks.confirm_link')}
                    </RecordLink>
                  )}
                </Row>
              ))}
            </Stack>
          ))}
        </Stack>
      )}
    </Card>
  );
}

export function ThreadCard({ threadId }: { threadId: string | null }) {
  const { t, format } = useWords();
  const go = useGo();
  const thread = useRead('chat.thread_get', threadId === null ? null : { thread_id: threadId }, {
    events: ['chat.*'],
  });

  if (threadId === null) {
    return (
      <Card level={2} title={t('revision.thread.title')} anchor="thread">
        <Text size="small" tone="dim">
          {t('revision.thread.empty')}
        </Text>
      </Card>
    );
  }

  return (
    <Card
      level={2}
      title={t('revision.thread.title')}
      body="flush"
      anchor="thread"
      actions={
        <Button
          label={t('revision.thread.open')}
          size="small"
          kind="ghost"
          iconEnd="right"
          href={go.to('Chats', { thread: threadId })}
        />
      }
    >
      <Reading read={thread}>
        {(data) =>
          data.messages.length === 0 ? (
            <Text size="small" tone="dim">
              {t('revision.thread.empty')}
            </Text>
          ) : (
            <List label={t('revision.thread.title')}>
              {data.messages.slice(-5).map((msg) => (
                <ListRow
                  key={msg.id}
                  title={
                    msg.by?.name ??
                    t(
                      msg.author === 'agent'
                        ? 'revision.thread.author.agent'
                        : msg.author === 'system'
                          ? 'revision.thread.author.system'
                          : 'revision.thread.author.person',
                    )
                  }
                  meta={`${format.time(msg.created_at)} · ${msg.body}`}
                />
              ))}
            </List>
          )
        }
      </Reading>
    </Card>
  );
}
