/** Suggested answer card with checks, standing approval state, and edit/write form. Chapter 18b section 6.6. */
import { checkWord, stateWord } from '@superseo/i18n';
import { ActButton } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Button, Card, Chip, Field, Link, Mono, Note, Prose, Row, Stack, Text, Textarea } from '@superseo/ui';
import { type Approval, countWords, type FullThread, replyReads } from './reply.ts';

const { useForm, useGo } = screenHooks('PhoneReply');

function Editor({
  thread,
  onSaved,
  onClose,
}: {
  thread: FullThread;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { t } = useWords();
  const body = thread.answer_text ?? '';
  const form = useForm('thread.reply_draft', {
    record: thread.id,
    initial: { thread_id: thread.id, body },
    source: { body },
    refresh: [...replyReads],
    onDone: onSaved,
  });
  const field = form.field('body');
  const text = field.value ?? '';
  const why =
    text.trim() === ''
      ? t('phoneReply.edit.empty')
      : form.isDirty
        ? undefined
        : t('phoneReply.edit.unchanged');

  return (
    <Stack gap={12} anchor="edit-answer">
      <ChangedNote changed={form.changed} labels={{ body: t('phoneReply.edit.label') }} />
      {thread.answer?.request?.state === 'pending' ? (
        <Note state="watch" anchor="withdraw-warning">
          {t('phoneReply.edit.withdrawn')}
        </Note>
      ) : null}
      <Field
        label={t('phoneReply.edit.label')}
        hint={t('phoneReply.edit.hint', { count: countWords(text) })}
        error={field.error}
      >
        <Textarea value={text} onChange={field.onChange} rows={8} anchor="reply-body" />
      </Field>
      <Row wrap gap={8}>
        <ActButton
          form={form}
          label={t('phoneReply.edit.save')}
          kind="ink"
          disabled={why !== undefined}
          reason={why}
          anchor="save-reply"
        />
        <Button
          label={t('phoneReply.edit.cancel')}
          kind="ghost"
          onPress={() => {
            form.reset();
            onClose();
          }}
          anchor="cancel-edit"
        />
      </Row>
    </Stack>
  );
}

export function AnswerCard({
  thread,
  approval,
  isEditing,
  onStartEdit,
  onCloseEdit,
  onSaved,
}: {
  thread: FullThread;
  approval: Approval | null;
  isEditing: boolean;
  onStartEdit: () => void;
  onCloseEdit: () => void;
  onSaved: () => void;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const whyNotDraft = useWhyNot('thread.reply_draft');
  const { answer, answer_text, state, done } = thread;
  const isDue = state === 'needs_answer' || state === 'answer_waiting';
  const isWriting = answer?.state === 'drafting' && answer_text === null;
  const isSent = answer?.state === 'sent';
  const standingId = answer?.request?.standing_approval_id ?? done.answered_under;
  const failedChecks = (approval?.check_results ?? []).filter(
    (check) => check.state === 'fail' || check.problems.some((p) => p.accepted === null),
  );
  const pausedText = approval?.after_yes?.paused ?? null;

  return (
    <Card
      title={t('phoneReply.answer.title')}
      level={2}
      anchor="answer-card"
      edge={isDue ? 'magenta' : 'line'}
      note={
        answer?.version == null || answer.written_at === null
          ? undefined
          : t('phoneReply.answer.version', {
              version: answer.version,
              at: format.dateTime(answer.written_at),
            })
      }
      actions={
        answer?.check_state == null || answer.check_state === 'not_run' ? undefined : (
          <Chip
            state={
              answer.check_state === 'passed' ? 'fair' : answer.check_state === 'flagged' ? 'foul' : 'sea'
            }
          >
            {answer.check_state === 'checking'
              ? t('phoneReply.answer.checking')
              : t('phoneReply.answer.checks', answer.checks)}
          </Chip>
        )
      }
      footer={
        !isEditing && isDue ? (
          <Stack gap={6}>
            <Row wrap justify="spread" gap={8} align="center">
              <Button
                label={t(answer_text === null ? 'phoneReply.answer.write_myself' : 'phoneReply.answer.edit')}
                icon="edit"
                size="small"
                disabled={whyNotDraft !== null}
                reason={whyNotDraft ?? undefined}
                onPress={onStartEdit}
                anchor="edit-reply"
              />
              {thread.proposed_stage === null || thread.proposed_stage === thread.lead.stage ? null : (
                <Text size="tiny" tone="dim">
                  {t('phoneReply.stage.proposed', {
                    stage: stateWord(locale, 'leads', thread.proposed_stage),
                  })}
                </Text>
              )}
            </Row>
            {approval === null ? null : (
              <Row wrap justify="spread" gap={8}>
                <Mono size="tiny" tone="faint" anchor="answer-fingerprint">
                  {`${t('phoneReply.answer.approval_fingerprint')} ${approval.fingerprint}`}
                </Mono>
                {approval.state === 'pending' && approval.expires_at !== null ? (
                  <Text size="tiny" tone="faint" anchor="answer-expires">
                    {t('phoneReply.answer.approval_expires', { at: format.dateTime(approval.expires_at) })}
                  </Text>
                ) : null}
              </Row>
            )}
          </Stack>
        ) : undefined
      }
    >
      {isSent ? (
        <Note state="fair" icon="check" title={t('phoneReply.answer.sent')} anchor="answer-sent">
          {done.answered_under === null ? null : (
            <Stack gap={4}>
              <Text size="small">{t('phoneReply.answer.sent_under')}</Text>
              <Link size="small" href={go.to('StandingApprovalDetail', { standing: done.answered_under })}>
                {t('phoneReply.answer.open_standing')}
              </Link>
            </Stack>
          )}
        </Note>
      ) : null}

      {!isSent && standingId !== null && answer?.request?.leaves_at != null ? (
        <Note state="sea" anchor="standing-leaves">
          <Stack gap={4}>
            <Text size="small">
              {t('phoneReply.answer.leaves_under', { at: format.dateTime(answer.request.leaves_at) })}
            </Text>
            <Link size="small" href={go.to('StandingApprovalDetail', { standing: standingId })}>
              {t('phoneReply.answer.open_standing')}
            </Link>
          </Stack>
        </Note>
      ) : null}

      {pausedText === null ? null : (
        <Note state="watch" anchor="outbound-paused">
          {t('phoneReply.answer.paused')}
        </Note>
      )}

      {answer?.check_state === 'flagged' ? (
        <Note state="foul" title={t('phoneReply.answer.failed_check')} anchor="check-flagged">
          <Stack gap={4}>
            {failedChecks.map((check) => {
              const reason =
                check.problems.find((one) => one.accepted === null)?.reason ?? check.why ?? check.name;
              return (
                <Text key={check.key} size="small">
                  {t('phoneReply.answer.check_line', {
                    number: check.number,
                    check: checkWord(locale, check.key),
                    reason,
                  })}
                </Text>
              );
            })}
          </Stack>
        </Note>
      ) : null}

      {state === 'needs_reading' ? (
        <Text tone="dim" anchor="needs-reading-note">
          {t('phoneReply.answer.no_reading')}
        </Text>
      ) : isWriting && !isEditing ? (
        <Stack gap={8}>
          <Text tone="dim" anchor="drafting-note">
            {t('phoneReply.answer.drafting')}
          </Text>
          <Row>
            <Button
              label={t('phoneReply.answer.write_myself')}
              size="small"
              icon="edit"
              disabled={whyNotDraft !== null}
              reason={whyNotDraft ?? undefined}
              onPress={onStartEdit}
              anchor="write-myself"
            />
          </Row>
        </Stack>
      ) : isEditing ? (
        <Editor thread={thread} onSaved={onSaved} onClose={onCloseEdit} />
      ) : answer_text === null ? (
        <Text tone="dim" anchor="no-answer-note">
          {t('phoneReply.answer.none')}
        </Text>
      ) : (
        <Prose anchor="answer-text">{answer_text}</Prose>
      )}
    </Card>
  );
}
