/**
 * Foot send flow for PhoneReply: `thread.reply_send` then `approval.give` (with fingerprint and phone unlock).
 * Chapter 18b section 6.6.
 */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { type Read, useWhyNot } from '@superseo/screens/data';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import {
  Announce,
  Button,
  Col,
  Facts,
  Link,
  Modal,
  Note,
  Panel,
  Prose,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { useEffect } from 'react';
import { type Approval, type FullThread, replyReads } from './reply.ts';

const { useAct, useGo } = screenHooks('PhoneReply');

/** Hoisted above conditional Foot so confirmation stays mounted after thread.get refreshes. */
export const useSending = () => ({
  send: useAct('thread.reply_send', { refresh: [...replyReads] }),
  give: useAct('approval.give', { refresh: [...replyReads] }),
});
export type Sending = ReturnType<typeof useSending>;

export function Sent({ give }: Pick<Sending, 'give'>) {
  const { t, format } = useWords();
  if (give.now.state !== 'ok') return null;
  return (
    <Announce>
      <Note
        state="fair"
        icon="check"
        title={t('phoneReply.send.given', { says: give.now.data.starts.says })}
        anchor="sent-ok"
      >
        {give.now.data.starts.leaves_at === null ? null : (
          <Text size="small">
            {t('phoneReply.send.leaves_at', { at: format.dateTime(give.now.data.starts.leaves_at) })}
          </Text>
        )}
      </Note>
    </Announce>
  );
}

export function Foot({
  thread,
  approval,
  approvalState,
  sending: { send, give },
  onEdit,
  isEditing,
}: {
  thread: FullThread;
  approval: Approval | null;
  approvalState: Read<Approval>['state'];
  sending: Sending;
  onEdit: () => void;
  isEditing: boolean;
}) {
  const { t, format } = useWords();
  const { words, platform } = useEngine();
  const go = useGo();
  const whyNotDraft = useWhyNot('thread.reply_draft');

  const waits = send.now.state === 'waits' ? send.now.approval : null;
  const pendingId = waits?.id ?? null;
  const pendingPrint = waits?.fingerprint ?? null;
  const { act: callGive } = give;
  const needsUnlock = platform.unlocker.needed;

  // Only preview `would` automatically where the lock is NOT the confirm step (desktop).
  // On a phone, `approval.give` must wait until the person presses the confirm button in the sheet.
  useEffect(() => {
    if (!needsUnlock && pendingId !== null && pendingPrint !== null) {
      void callGive({ approval_id: pendingId, fingerprint: pendingPrint });
    }
  }, [needsUnlock, pendingId, pendingPrint, callGive]);

  const isAsked = waits !== null && give.now.state !== 'ok';
  useHold('dialog', isAsked);

  const closeModal = () => {
    give.close();
    send.close();
  };

  const { answer, answer_text, state, done } = thread;
  const isDue = state === 'needs_answer' || state === 'answer_waiting';
  const hasPendingRequest = answer?.request?.state === 'pending';
  const hasPendingApproval = approval !== null && approval.state === 'pending';
  const waitingForApproval = hasPendingRequest && approval === null;
  const isReady =
    answer !== null &&
    answer.version_id !== null &&
    answer.check_state === 'passed' &&
    answer_text !== null &&
    !done.do_not_contact;
  const whyDisabled = done.do_not_contact
    ? t('phoneReply.send.dnc')
    : !isReady
      ? t('phoneReply.send.not_ready')
      : waitingForApproval
        ? t(
            approvalState === 'failed' || approvalState === 'refused'
              ? 'phoneReply.send.approval_unavailable'
              : 'phoneReply.send.loading_approval',
          )
        : approval?.may_approve?.allowed === false
          ? (approval.may_approve.why ?? undefined)
          : undefined;
  const asks = give.now.state === 'asks' ? give.now.would : null;
  const recipientName = thread.person?.name ?? thread.lead.name;
  const recipientEmail =
    approval !== null && typeof approval.payload.to === 'string' && approval.payload.to.trim() !== ''
      ? approval.payload.to.trim()
      : null;
  const recipientValue = recipientEmail === null ? recipientName : `${recipientName} <${recipientEmail}>`;

  if (!isDue || isEditing) return null;

  return (
    <Stack gap={8}>
      {send.now.state === 'waits' ? null : <ActAnswer act={send} label={t('phoneReply.send.label')} />}
      {isAsked ? null : <ActAnswer act={give} label={t('phoneReply.send.label')} />}

      <Row gap={8}>
        <Button
          label={t('phoneReply.answer.edit')}
          icon="edit"
          disabled={whyNotDraft !== null}
          reason={whyNotDraft ?? undefined}
          onPress={onEdit}
          anchor="foot-edit"
        />
        <Col grow>
          {hasPendingApproval ? (
            <ActButton
              act={give}
              input={{ approval_id: approval.id, fingerprint: approval.payload_hash }}
              label={t('phoneReply.send.label')}
              kind="primary"
              icon="lock"
              block
              disabled={whyDisabled !== undefined}
              reason={whyDisabled}
              elsewhere
              anchor="approve-and-send"
            />
          ) : waitingForApproval ? (
            <Button
              label={t('phoneReply.send.label')}
              kind="primary"
              icon="lock"
              block
              disabled
              reason={whyDisabled ?? t('phoneReply.send.loading_approval')}
              anchor="approve-and-send"
            />
          ) : answer !== null && answer.version_id !== null ? (
            <ActButton
              act={send}
              input={{ thread_id: thread.id, draft_version_id: answer.version_id }}
              label={t('phoneReply.send.label')}
              kind="primary"
              icon="lock"
              block
              disabled={whyDisabled !== undefined}
              reason={whyDisabled}
              elsewhere
              anchor="approve-and-send"
            />
          ) : (
            <Button
              label={t('phoneReply.send.label')}
              kind="primary"
              icon="lock"
              block
              disabled
              reason={whyDisabled ?? t('phoneReply.send.not_ready')}
              anchor="approve-and-send"
            />
          )}
        </Col>
      </Row>

      <Text size="tiny" tone="faint" align="center">
        {t('phoneReply.send.leaves_from', { address: thread.mailbox.address })}
      </Text>

      <Modal
        open={isAsked}
        strict
        size="small"
        title={t('phoneReply.send.sheet_title')}
        lead={t('phoneReply.send.sheet_lead')}
        closeLabel={words('answer.close')}
        onClose={closeModal}
        anchor="send-sheet"
        footer={
          <>
            <Button label={t('phoneReply.send.not_now')} onPress={closeModal} anchor="send-cancel" />
            <Button
              label={t('phoneReply.send.label')}
              kind="primary"
              icon="lock"
              disabled={answer_text === null || (!needsUnlock && asks === null) || give.whyNot !== null}
              reason={give.whyNot ?? undefined}
              busy={give.isBusy}
              call={{
                operation: 'approval.give',
                input: { approval_id: pendingId ?? '', fingerprint: pendingPrint ?? '' },
              }}
              onPress={() => {
                if (needsUnlock && pendingId !== null && pendingPrint !== null) {
                  void give.act({ approval_id: pendingId, fingerprint: pendingPrint });
                } else {
                  void give.confirm();
                }
              }}
              anchor="send-confirm"
            />
          </>
        }
      >
        <Stack gap={12}>
          <Facts
            termWidth={56}
            items={[
              { key: 'to', term: t('phoneReply.send.to'), value: recipientValue },
              { key: 'from', term: t('phoneReply.send.from'), value: thread.mailbox.address },
            ]}
          />
          <Panel look="well">
            {answer_text === null ? (
              <Text tone="dim">{t('phoneReply.answer.none')}</Text>
            ) : (
              <Prose>{answer_text}</Prose>
            )}
          </Panel>
          <Text face="mono" size="small" anchor="sheet-fingerprint">
            {t('phoneReply.send.fingerprint', { print: pendingPrint ?? '' })}
          </Text>
          {asks !== null ? (
            <Text>{asks.what}</Text>
          ) : needsUnlock ? (
            <Text tone="dim">{t('phoneReply.send.leaves_from', { address: thread.mailbox.address })}</Text>
          ) : give.isBusy || give.now.state === 'idle' ? (
            <Text tone="faint">{t('phoneReply.send.reading')}</Text>
          ) : (
            <ActAnswer act={give} label={t('phoneReply.send.label')} />
          )}
          {waits === null ? null : (
            <Text size="small" tone="dim">
              {t('phoneReply.send.kept', { at: format.dateTime(waits.expires_at) })}
            </Text>
          )}
          {pendingId === null ? null : (
            <Link size="small" href={go.to('PhoneApproval', { approval: pendingId })}>
              {t('phoneReply.send.open_approval')}
            </Link>
          )}
        </Stack>
      </Modal>
    </Stack>
  );
}
