/** Live view frame card (never exposed to agent anchors), plus read/act/handoff controls. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { Button, Card, Col, Empty, Field, Input, Modal, Note, Row, Select, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { Image } from 'react-native';
import { isLiveState, reasonOptions, reasonWords, type SessionFull, sessionRefresh } from './shared.ts';

const { useRead, useAct, useForm } = screenHooks('BrowserSession');

function HandBackModal({
  handoffId,
  asksWhetherSent,
  onClose,
}: {
  handoffId: string;
  asksWhetherSent: boolean;
  onClose: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  useHold('dialog', true);
  const [wasSent, setWasSent] = useState<'yes' | 'no'>('yes');
  const [url, setUrl] = useState('');
  const act = useAct('browser.handoff_return', {
    refresh: sessionRefresh,
    onDone: onClose,
  });
  return (
    <Modal
      open
      strict
      title={t('browserSession.was_sent_title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="hand-back-modal"
    >
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t('browserSession.was_sent_detail')}
        </Text>
        <Row wrap gap={8}>
          <Button
            label={t('browserSession.was_sent_yes')}
            size="small"
            kind={wasSent === 'yes' ? 'ink' : 'plain'}
            anchor="was-sent-yes"
            onPress={() => setWasSent('yes')}
          />
          <Button
            label={t('browserSession.was_sent_no')}
            size="small"
            kind={wasSent === 'no' ? 'ink' : 'plain'}
            anchor="was-sent-no"
            onPress={() => setWasSent('no')}
          />
        </Row>
        {wasSent === 'yes' ? (
          <Field label={t('browserSession.was_sent_url')} hint={t('browserSession.was_sent_url_hint')}>
            <Input value={url} onChange={setUrl} type="url" mono anchor="was-sent-url" />
          </Field>
        ) : null}
        <ActButton
          act={act}
          input={{
            handoff_id: handoffId,
            ...(asksWhetherSent ? { was_sent: wasSent === 'yes' } : {}),
            ...(wasSent === 'yes' && url.trim() !== '' ? { url: url.trim() } : {}),
          }}
          label={t('browserSession.was_sent_confirm')}
          done={t('browserSession.handed_back')}
          kind="primary"
          anchor="was-sent-submit"
        />
      </Col>
    </Modal>
  );
}

function AssignModal({ handoffId, onClose }: { handoffId: string; onClose: () => void }) {
  const { t } = useWords();
  const { words } = useEngine();
  useHold('dialog', true);
  const form = useForm('browser.handoff_assign', {
    initial: { handoff_id: handoffId, membership_id: '' },
    refresh: sessionRefresh,
    onDone: onClose,
  });
  const member = form.field('membership_id');
  return (
    <Modal
      open
      strict
      title={t('browserSession.assign_title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="assign-handoff-modal"
    >
      <Col gap={12}>
        <Field label={t('browserSession.assign_member')} error={member.error}>
          <Input value={member.value ?? ''} onChange={member.onChange} mono anchor="assign-member-id" />
        </Field>
        <ActButton
          form={form}
          label={t('browserSession.assign_submit')}
          done={t('browserSession.assign_done')}
          kind="primary"
          anchor="assign-submit"
          disabled={(member.value ?? '').trim() === ''}
        />
      </Col>
    </Modal>
  );
}

function OpenHandoffModal({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const { t } = useWords();
  const { words } = useEngine();
  useHold('dialog', true);
  const form = useForm('browser.handoff_open', {
    initial: { session_id: sessionId, reason: 'sign_in' as const, detail: '' },
    refresh: sessionRefresh,
    onDone: onClose,
  });
  const reason = form.field('reason');
  const detail = form.field('detail');
  return (
    <Modal
      open
      strict
      title={t('browserSession.open_handoff')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="open-handoff-modal"
    >
      <Col gap={12}>
        <Field label={t('browserSession.open_handoff_reason')} error={reason.error}>
          <Select
            options={reasonOptions.map((value) => ({ value, label: t(reasonWords[value]) }))}
            value={reason.value ?? 'sign_in'}
            onChange={reason.onChange}
            closeLabel={words('answer.close')}
            anchor="open-handoff-reason"
          />
        </Field>
        <Field label={t('browserSession.open_handoff_detail')} error={detail.error}>
          <Input value={detail.value ?? ''} onChange={detail.onChange} anchor="open-handoff-detail" />
        </Field>
        <ActButton
          form={form}
          label={t('browserSession.open_handoff_submit')}
          done={t('browserSession.open_handoff_done')}
          kind="primary"
          anchor="open-handoff-submit"
        />
      </Col>
    </Modal>
  );
}

export function LiveViewCard({ session }: { session: SessionFull }) {
  const { t, format } = useWords();
  const live = isLiveState(session.state);
  const frameRead = useRead(
    'browser.frame_get',
    live && session.state !== 'queued' ? { session_id: session.id } : null,
    { events: ['session.*', 'handoff.*', 'browser.code_entered'] },
  );
  const take = useAct('browser.handoff_take', { refresh: sessionRefresh });
  const returnAct = useAct('browser.handoff_return', { refresh: sessionRefresh });
  const [showHandBack, setShowHandBack] = useState(false);
  const [showAssign, setShowAssign] = useState(false);
  const [showOpenHandoff, setShowOpenHandoff] = useState(false);

  const handoff = session.handoff;
  const isOpenHandoff = session.state === 'handoff' && handoff !== null && handoff.state === 'open';
  const isTaken = session.state === 'handoff' && handoff !== null && handoff.state === 'taken';
  const asksWhetherSent = session.asks_whether_sent === true;

  // Hold agents back while the person holds the keyboard (18b section 3.3).
  useHold('session', isTaken);

  return (
    <Card
      title={t('browserSession.live.title')}
      note={t('browserSession.live.about')}
      level={2}
      actions={
        live && session.state !== 'queued' ? (
          <Row wrap gap={8}>
            <Button
              label={t('browserSession.refresh_frame')}
              size="small"
              icon="refresh"
              anchor="refresh-frame"
              onPress={() => frameRead.retry()}
            />
            {isOpenHandoff && handoff !== null ? (
              <ActButton
                act={take}
                input={{ handoff_id: handoff.id }}
                label={t('browserSession.take_over')}
                done={t('browserSession.taken')}
                kind="primary"
                size="small"
                elsewhere
                anchor="take-over"
              />
            ) : null}
            {isTaken && handoff !== null ? (
              asksWhetherSent ? (
                <Button
                  label={t('browserSession.hand_back')}
                  size="small"
                  kind="primary"
                  anchor="hand-back"
                  onPress={() => setShowHandBack(true)}
                />
              ) : (
                <ActButton
                  act={returnAct}
                  input={{ handoff_id: handoff.id }}
                  label={t('browserSession.hand_back')}
                  done={t('browserSession.handed_back')}
                  kind="primary"
                  size="small"
                  elsewhere
                  anchor="hand-back"
                />
              )
            ) : null}
          </Row>
        ) : undefined
      }
    >
      <Stack gap={12}>
        <ActAnswer act={take} label={t('browserSession.take_over')} done={t('browserSession.taken')} />
        <ActAnswer
          act={returnAct}
          label={t('browserSession.hand_back')}
          done={t('browserSession.handed_back')}
        />
        {!live ? (
          <Empty icon="eye">{t('browserSession.live.finished')}</Empty>
        ) : session.runner?.offline_since != null && session.place === 'runner' ? (
          <Note state="watch" title={t('browserSession.live.runner_off')} />
        ) : session.waits_for === 'switch' ? (
          <Note state="foul" title={t('browserSession.live.platform_stopped')} />
        ) : (
          <Reading read={frameRead}>
            {(frame) => (
              <Col gap={8}>
                <Image
                  source={{ uri: `data:${frame.content_type};base64,${frame.base64}` }}
                  accessibilityLabel={t('browserSession.live.frame_alt', { url: frame.url })}
                  resizeMode="contain"
                  style={{ width: '100%', height: 360 }}
                />
                <Text size="tiny" tone="faint">
                  {t('browserSession.live.frame_meta', {
                    url: frame.url,
                    at: format.time(frame.at),
                    width: format.number(frame.width),
                    height: format.number(frame.height),
                  })}
                </Text>
              </Col>
            )}
          </Reading>
        )}
        <Text size="tiny" tone="faint">
          {t('browserSession.live.interactive_note')}
        </Text>
        <Row wrap gap={8}>
          {handoff !== null && (handoff.state === 'open' || handoff.state === 'taken') ? (
            <Button
              label={t('browserSession.assign_title')}
              size="small"
              anchor="assign-handoff"
              onPress={() => setShowAssign(true)}
            />
          ) : null}
          {session.state === 'running' || session.state === 'starting' ? (
            <Button
              label={t('browserSession.open_handoff')}
              size="small"
              kind="ghost"
              anchor="open-handoff"
              onPress={() => setShowOpenHandoff(true)}
            />
          ) : null}
        </Row>
      </Stack>
      {showHandBack && handoff !== null ? (
        <HandBackModal
          handoffId={handoff.id}
          asksWhetherSent={asksWhetherSent}
          onClose={() => setShowHandBack(false)}
        />
      ) : null}
      {showAssign && handoff !== null ? (
        <AssignModal handoffId={handoff.id} onClose={() => setShowAssign(false)} />
      ) : null}
      {showOpenHandoff ? (
        <OpenHandoffModal sessionId={session.id} onClose={() => setShowOpenHandoff(false)} />
      ) : null}
    </Card>
  );
}

export function SessionControlsCard({ session }: { session: SessionFull }) {
  const { t } = useWords();
  const [readUrl, setReadUrl] = useState('');
  const [actAddress, setActAddress] = useState(
    session.allow_list[0] ? `https://${session.allow_list[0]}` : '',
  );
  const [fieldName, setFieldName] = useState('');
  const [fieldValue, setFieldValue] = useState('');
  const [control, setControl] = useState('');
  const [note, setNote] = useState('');

  const readAct = useAct('browser.read', { refresh: sessionRefresh });
  const doAct = useAct('browser.act', { refresh: sessionRefresh });

  if (!isLiveState(session.state) || session.state === 'queued') return null;
  const readDone = readAct.now.state === 'ok' ? readAct.now.data : null;
  const actDone = doAct.now.state === 'ok' ? doAct.now.data : null;

  return (
    <Card title={t('browserSession.controls.title')} level={2}>
      <Stack gap={16}>
        <Col gap={8}>
          <Text weight={600}>{t('browserSession.controls.read_title')}</Text>
          <Field label={t('browserSession.controls.read_url')}>
            <Input value={readUrl} onChange={setReadUrl} type="url" mono anchor="read-url" />
          </Field>
          <ActButton
            act={readAct}
            input={{
              session_id: session.id,
              ...(readUrl.trim() === '' ? {} : { url: readUrl.trim() }),
            }}
            label={t('browserSession.controls.read_submit')}
            done={
              readDone === null
                ? undefined
                : t('browserSession.controls.read_done', {
                    step: readDone.step,
                    count: readDone.element_count,
                  })
            }
            size="small"
            anchor="read-submit"
          />
          {readDone?.is_cut ? (
            <Text size="tiny" tone="watch">
              {t('browserSession.controls.read_cut')}
            </Text>
          ) : null}
        </Col>
        <Col gap={8}>
          <Text weight={600}>{t('browserSession.controls.act_title')}</Text>
          <Field label={t('browserSession.controls.act_address')}>
            <Input value={actAddress} onChange={setActAddress} type="url" mono anchor="act-address" />
          </Field>
          <Field label={t('browserSession.controls.act_field_name')}>
            <Input value={fieldName} onChange={setFieldName} anchor="act-field-name" />
          </Field>
          <Field label={t('browserSession.controls.act_field_value')}>
            <Input value={fieldValue} onChange={setFieldValue} anchor="act-field-value" />
          </Field>
          <Field
            label={t('browserSession.controls.act_control')}
            hint={t('browserSession.controls.act_control_hint')}
          >
            <Input value={control} onChange={setControl} anchor="act-control" />
          </Field>
          <Field label={t('browserSession.controls.act_note')}>
            <Input value={note} onChange={setNote} anchor="act-note" />
          </Field>
          <ActButton
            act={doAct}
            input={{
              session_id: session.id,
              address: actAddress.trim(),
              fields: fieldName.trim() === '' ? [] : [{ name: fieldName.trim(), value: fieldValue }],
              control: control.trim() === '' ? null : control.trim(),
              ...(note.trim() === '' ? {} : { note: note.trim() }),
            }}
            label={t('browserSession.controls.act_submit')}
            done={
              actDone === null ? undefined : t('browserSession.controls.act_done', { state: actDone.state })
            }
            kind="danger"
            size="small"
            anchor="act-submit"
            disabled={actAddress.trim() === ''}
          />
        </Col>
      </Stack>
    </Card>
  );
}
