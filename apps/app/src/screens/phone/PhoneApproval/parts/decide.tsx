/**
 * The foot of the page, where a thumb is: the yes, the way back, the standing approval that is proposed for requests
 * like this one, and the way to the next request. The confirm step of the yes is the phone's own unlock.
 */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import type { DataOf } from '@superseo/screens/define';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { useLeftWords } from '@superseo/screens/records';
import { WalkEnd } from '@superseo/screens/walk';
import { Announce, Button, Col, Field, Modal, Note, Row, Stack, Text, Textarea } from '@superseo/ui';
import { type ReactNode, useState } from 'react';
import { type Request, refresh } from './request.ts';

const { useAct, useForm, useGo, useParams } = screenHooks('PhoneApproval');

const least = 3;
const starts = new Set(['outreach.sequence_start', 'store.experiment_start']);

/** The approver rule leaves this person out. */
const whyNotOf = ({ may_approve }: Request): string | undefined =>
  may_approve?.allowed === false ? (may_approve.why ?? undefined) : undefined;

function SendBack({
  request,
  onClose,
  onDone,
}: {
  request: Request;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const form = useForm('approval.send_back', {
    record: request.id,
    initial: { approval_id: request.id, note: '' },
    refresh: [...refresh],
    onDone,
  });
  const note = form.field('note');
  const isReady = (note.value ?? '').trim().length >= least;
  useHold('dialog', true);
  return (
    <Modal
      open
      size="small"
      title={t('phoneApproval.send_back.title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="send-back-dialog"
    >
      <Stack gap={12}>
        <Text weight={600}>{request.title}</Text>
        <Field
          label={t('phoneApproval.send_back.note')}
          hint={t('phoneApproval.send_back.about')}
          error={note.error}
        >
          <Textarea
            value={note.value ?? ''}
            onChange={note.onChange}
            rows={4}
            maxLength={1000}
            anchor="send-back-note"
          />
        </Field>
        <ActButton
          form={form}
          label={t('phoneApproval.send_back.act')}
          kind="ink"
          anchor="send-back"
          disabled={!isReady}
          reason={isReady ? undefined : t('phoneApproval.send_back.needs_note')}
        />
      </Stack>
    </Modal>
  );
}

/** What the yes started, in the words of the server. */
function Started({ starts: { says, leaves_at, paused } }: Pick<DataOf<'main', 'approval.give'>, 'starts'>) {
  const { t, format } = useWords();
  return (
    <Announce>
      <Note state="fair" icon="check" title={t('phoneApproval.approved')} anchor="approved">
        <Stack gap={4}>
          <Text size="small">{says}</Text>
          {leaves_at === null ? null : (
            <Text size="small">{t('phoneApproval.approved.leaves', { at: format.dateTime(leaves_at) })}</Text>
          )}
          {paused === null ? null : (
            <Text size="small" tone="watch">
              {paused}
            </Text>
          )}
        </Stack>
      </Note>
    </Announce>
  );
}

/** The yes takes the room that is left. Where both are off, each says why under the other. */
function Side({ isWide, children }: { isWide: boolean; children: readonly [ReactNode, ReactNode] }) {
  const [back, yes] = children;
  return isWide ? (
    <Stack gap={8}>{children}</Stack>
  ) : (
    <Row gap={8} align="start">
      {back}
      <Col grow>{yes}</Col>
    </Row>
  );
}

export function Foot({ request }: { request: Request }) {
  const { t } = useWords();
  const { platform } = useEngine();
  const go = useGo();
  const leftWords = useLeftWords();
  const [{ walk }] = useParams();
  const [isAsking, setAsking] = useState(false);
  const [isSentBack, setSentBack] = useState(false);
  const yes = useAct('approval.give', { refresh: [...refresh] });
  const whyNotSendBack = useWhyNot('approval.send_back');
  const { id, operation, payload_hash, state, proposed_standing: standing, left_until: left } = request;
  const label = t(starts.has(operation) ? 'phoneApproval.approve_start' : 'phoneApproval.approve');
  const isPending = state === 'pending';
  const whyNot = whyNotOf(request);
  const sendBackReason = whyNotSendBack ?? whyNot;
  return (
    <Stack gap={8}>
      {yes.now.state === 'ok' ? (
        <Started starts={yes.now.data.starts} />
      ) : (
        <ActAnswer act={yes} label={label} />
      )}
      {isSentBack ? (
        <Announce>
          <Note state="fair" icon="check" title={t('phoneApproval.send_back.done')} anchor="sent-back" />
        </Announce>
      ) : null}
      {isPending && left !== null ? (
        <Text size="small" tone="dim">
          {leftWords({ by: left.by, until: left.until, is_on: true })}
        </Text>
      ) : null}
      {isPending ? (
        <>
          <Side isWide={whyNot !== undefined || whyNotSendBack !== null || yes.whyNot !== null}>
            <Button
              label={t('phoneApproval.send_back')}
              anchor="open-send-back"
              disabled={sendBackReason !== undefined}
              reason={sendBackReason}
              onPress={() => setAsking(true)}
            />
            <ActButton
              act={yes}
              input={{ approval_id: id, fingerprint: payload_hash }}
              label={label}
              kind="primary"
              icon="lock"
              anchor="approve"
              reason={whyNot}
              elsewhere
              block
            />
          </Side>
          {standing === null ? null : (
            <Stack gap={2}>
              <Button
                label={t('phoneApproval.standing')}
                icon="compass"
                iconEnd="right"
                anchor="open-standing"
                href={go.to('StandingApprovalDetail', { standing: standing.id, approval: id })}
              />
              <Text size="tiny" tone="faint">
                {standing.sentence}
              </Text>
            </Stack>
          )}
          {platform.unlocker.needed ? (
            <Text size="tiny" tone="faint">
              {t('phoneApproval.unlock')}
            </Text>
          ) : null}
        </>
      ) : null}
      {isAsking && isPending ? (
        <SendBack
          request={request}
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            setSentBack(true);
          }}
        />
      ) : null}
      <WalkEnd walk={walk} id={id} />
    </Stack>
  );
}
