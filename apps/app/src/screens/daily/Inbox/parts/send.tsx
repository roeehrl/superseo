/**
 * "Approve and send". The answer is asked for as any item is, and the person's own yes follows in one dialog, with
 * the text and the fingerprint that it holds for. Where a standing approval covers the answer, no yes is asked.
 * Chapter 18a section 8.6, chapter 20 section 6.
 */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { Button, Facts, Link, Modal, Note, Panel, Prose, Stack, Text } from '@superseo/ui';
import { useEffect } from 'react';
import { type FullThread, threadReads } from './inbox.ts';

const { useAct, useGo } = screenHooks('Inbox');

/** The two acts. They are held where the answer stays drawn, because the button goes once the thread is handled. */
export const useSending = () => ({
  send: useAct('thread.reply_send', { refresh: threadReads }),
  give: useAct('approval.give', { refresh: threadReads }),
});
type Sending = ReturnType<typeof useSending>;

/** What became of the answer, whatever is left of the buttons over it. */
export function Sent({ send, give }: Sending) {
  const { t, format } = useWords();
  if (give.now.state !== 'ok')
    return send.now.state === 'waits' ? null : <ActAnswer act={send} label={t('inbox.reply.send')} />;
  const { starts } = give.now.data;
  return (
    <Note state="fair" title={t('inbox.yes.given', { says: starts.says })} told anchor="given">
      {starts.leaves_at === null ? null : (
        <Text>{t('inbox.reply.leaves', { at: format.dateTime(starts.leaves_at) })}</Text>
      )}
    </Note>
  );
}

export function SendIt({
  thread,
  versionId,
  text,
  isReady,
  sending: { send, give },
}: {
  sending: Sending;
  thread: FullThread;
  versionId: string;
  text: string;
  isReady: boolean;
}) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const go = useGo();
  const waits = send.now.state === 'waits' ? send.now.approval : null;
  const id = waits?.id ?? null;
  const fingerprint = waits?.fingerprint ?? null;
  const { act } = give;
  // Without `confirm` the call only answers what a yes would do, which the dialog says beside the text.
  useEffect(() => {
    if (id !== null && fingerprint !== null) void act({ approval_id: id, fingerprint });
  }, [id, fingerprint, act]);
  const isAsked = waits !== null && give.now.state !== 'ok';
  useHold('dialog', isAsked);
  const close = () => {
    give.close();
    send.close();
  };
  const asks = give.now.state === 'asks' ? give.now.would : null;
  return (
    <Stack gap={8}>
      <ActButton
        act={send}
        input={{ thread_id: thread.id, draft_version_id: versionId }}
        label={t('inbox.reply.send')}
        kind="primary"
        icon="send"
        anchor="approve-and-send"
        disabled={!isReady}
        reason={isReady ? undefined : t('inbox.reply.not_ready')}
        elsewhere
      />
      <Modal
        open={isAsked}
        strict
        size="medium"
        title={t('inbox.yes.title')}
        lead={t('inbox.yes.lead')}
        closeLabel={words('answer.close')}
        onClose={close}
        anchor="give"
        footer={
          <>
            <Button label={t('inbox.yes.not_now')} anchor="give-not-now" onPress={close} />
            <Button
              label={t('inbox.reply.send')}
              kind="primary"
              icon="send"
              anchor="give-yes"
              disabled={asks === null}
              busy={give.isBusy}
              call={{
                operation: 'approval.give',
                input: { approval_id: id ?? '', fingerprint: fingerprint ?? '' },
              }}
              onPress={() => void give.confirm()}
            />
          </>
        }
      >
        <Stack gap={12}>
          <Facts
            termWidth={56}
            items={[
              {
                key: 'to',
                term: t('inbox.reply.to'),
                value: thread.person?.name ?? thread.lead.name,
              },
              { key: 'from', term: t('inbox.reply.from'), value: thread.mailbox.address },
            ]}
          />
          <Panel look="well">
            <Prose>{text}</Prose>
          </Panel>
          <Text face="mono" size="small" anchor="fingerprint">
            {t('inbox.yes.fingerprint', { print: fingerprint ?? '' })}
          </Text>
          {asks !== null ? (
            <Text>{asks.what}</Text>
          ) : give.isBusy || give.now.state === 'idle' ? (
            <Text tone="faint">{t('inbox.yes.reading')}</Text>
          ) : (
            <ActAnswer act={give} label={t('inbox.reply.send')} />
          )}
          {waits === null ? null : (
            <Text size="small" tone="dim">
              {t('inbox.yes.kept', { at: format.dateTime(waits.expires_at) })}
            </Text>
          )}
          {id === null ? null : (
            <Link href={go.to('ApprovalDetail', { approval: id })} size="small">
              {t('inbox.yes.open')}
            </Link>
          )}
        </Stack>
      </Modal>
    </Stack>
  );
}
