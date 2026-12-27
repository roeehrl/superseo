/** Foot controls for PhoneHandoff: take over, hand back, ask another member, stop session. Chapter 18b section 6.3. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { useEveryPage, useWhyNot } from '@superseo/screens/data';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import {
  Announce,
  Button,
  Col,
  Field,
  Input,
  Modal,
  Note,
  Row,
  Segments,
  Select,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { type Handoff, handoffRefresh, isSessionOver, type Session } from './handoff.ts';

const { useReadPages, useAct, useForm } = screenHooks('PhoneHandoff');

function ReturnModal({
  handoff,
  onClose,
  onDone,
}: {
  handoff: Handoff;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const [sentChoice, setSentChoice] = useState<'yes' | 'no'>('no');
  const [url, setUrl] = useState('');
  const ret = useAct('browser.handoff_return', {
    refresh: [...handoffRefresh],
    onDone,
  });
  useHold('dialog', true);
  return (
    <Modal
      open
      size="small"
      title={t('phoneHandoff.act.return.ask_title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="return-dialog"
    >
      <Stack gap={12}>
        <Text>{t('phoneHandoff.act.return.ask_about')}</Text>
        <Segments
          value={sentChoice}
          onChange={setSentChoice}
          label={t('phoneHandoff.act.return.ask_title')}
          options={[
            { value: 'no', label: t('phoneHandoff.act.return.not_sent'), anchor: 'return-not-sent' },
            { value: 'yes', label: t('phoneHandoff.act.return.was_sent'), anchor: 'return-was-sent' },
          ]}
        />
        {sentChoice === 'yes' ? (
          <Field label={t('phoneHandoff.act.return.url')} hint={t('phoneHandoff.act.return.url_hint')}>
            <Input value={url} onChange={setUrl} type="url" mono anchor="return-url" />
          </Field>
        ) : null}
        <ActAnswer act={ret} label={t('phoneHandoff.act.return.confirm')} />
        <Row gap={8}>
          <Button
            label={t('phoneHandoff.act.cancel')}
            kind="ghost"
            onPress={onClose}
            anchor="return-cancel"
          />
          <ActButton
            act={ret}
            input={{
              handoff_id: handoff.id,
              was_sent: sentChoice === 'yes',
              ...(sentChoice === 'yes' && url.trim() !== '' ? { url: url.trim() } : {}),
            }}
            label={t('phoneHandoff.act.return.confirm')}
            kind="primary"
            anchor="return-confirm"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

function AssignModal({
  handoff,
  onClose,
  onDone,
}: {
  handoff: Handoff;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const members = useReadPages(
    'member.list',
    { include_removed: false, limit: 100 },
    { events: ['member.*'], idOf: ({ membership_id }) => membership_id },
  );
  useEveryPage(members);
  const form = useForm('browser.handoff_assign', {
    record: handoff.id,
    initial: { handoff_id: handoff.id, membership_id: '' },
    refresh: [...handoffRefresh],
    onDone,
  });
  const member = form.field('membership_id');
  const ready = (member.value ?? '').trim() !== '' && members.state === 'ready';
  useHold('dialog', true);
  return (
    <Modal
      open
      size="small"
      title={t('phoneHandoff.act.assign.title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="assign-dialog"
    >
      <Stack gap={12}>
        <Text>{t('phoneHandoff.act.assign.about')}</Text>
        <ListReading
          read={members}
          empty={
            <Text size="small" tone="faint" anchor="assign-empty">
              {t('phoneHandoff.act.assign.empty')}
            </Text>
          }
        >
          {(items) => {
            const active = items.filter((one) => one.state === 'active');
            if (active.length === 0) {
              return (
                <Text size="small" tone="faint" anchor="assign-empty">
                  {t('phoneHandoff.act.assign.empty')}
                </Text>
              );
            }
            return (
              <Field
                label={t('phoneHandoff.act.assign.member')}
                hint={t('phoneHandoff.act.assign.member_hint')}
                error={member.error}
              >
                <Select
                  options={active.map((one) => ({ value: one.membership_id, label: one.name }))}
                  value={(member.value ?? '') === '' ? null : (member.value ?? null)}
                  onChange={member.onChange}
                  empty={t('phoneHandoff.act.assign.placeholder')}
                  closeLabel={words('answer.close')}
                  anchor="assign-member-id"
                />
              </Field>
            );
          }}
        </ListReading>
        <Row gap={8}>
          <Button
            label={t('phoneHandoff.act.cancel')}
            kind="ghost"
            onPress={onClose}
            anchor="assign-cancel"
          />
          <ActButton
            form={form}
            label={t('phoneHandoff.act.assign.send')}
            kind="primary"
            disabled={!ready}
            anchor="assign-send"
          />
        </Row>
      </Stack>
    </Modal>
  );
}

function StopModal({
  session,
  onClose,
  onDone,
}: {
  session: Session;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const [note, setNote] = useState('');
  const stop = useAct('browser.session_close', {
    refresh: [...handoffRefresh],
    onDone,
  });
  useHold('dialog', true);
  return (
    <Modal
      open
      size="small"
      title={t('phoneHandoff.act.stop.title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="stop-dialog"
    >
      <Stack gap={12}>
        <Text>{t('phoneHandoff.act.stop.about')}</Text>
        <Field label={t('phoneHandoff.act.stop.note')} hint={t('phoneHandoff.act.stop.note_hint')}>
          <Textarea value={note} onChange={setNote} rows={3} maxLength={1000} anchor="stop-note" />
        </Field>
        <ActAnswer act={stop} label={t('phoneHandoff.act.stop.confirm')} />
        <Row gap={8}>
          <Button label={t('phoneHandoff.act.cancel')} kind="ghost" onPress={onClose} anchor="stop-cancel" />
          <ActButton
            act={stop}
            input={{
              session_id: session.id,
              ...(note.trim() === '' ? {} : { note: note.trim() }),
            }}
            label={t('phoneHandoff.act.stop.confirm')}
            kind="danger"
            anchor="stop-confirm"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

export function Foot({ session, handoff }: { session: Session; handoff: Handoff | null }) {
  const { t } = useWords();
  const [modal, setModal] = useState<'return' | 'assign' | 'stop' | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const take = useAct('browser.handoff_take', {
    refresh: [...handoffRefresh],
    onDone: () => setDoneMsg(t('phoneHandoff.act.take.done')),
  });
  const ret = useAct('browser.handoff_return', {
    refresh: [...handoffRefresh],
    onDone: () => setDoneMsg(t('phoneHandoff.act.return.done')),
  });
  const whyNotReturn = useWhyNot('browser.handoff_return');
  const whyNotAssign = useWhyNot('browser.handoff_assign');
  const whyNotStop = useWhyNot('browser.session_close');

  if (isSessionOver(session)) return null;
  const isOpen = handoff?.state === 'open';
  const isTaken = handoff?.state === 'taken';
  const asksSent = session.asks_whether_sent === true;

  return (
    <Stack gap={8}>
      <Announce>
        {doneMsg === null ? null : <Note state="fair" icon="check" title={doneMsg} anchor="action-done" />}
      </Announce>
      <ActAnswer act={take} label={t('phoneHandoff.act.take')} />
      <ActAnswer act={ret} label={t('phoneHandoff.act.return')} />

      {isOpen && handoff !== null ? (
        <ActButton
          act={take}
          input={{ handoff_id: handoff.id }}
          label={t('phoneHandoff.act.take')}
          kind="primary"
          icon="cursor"
          block
          elsewhere
          anchor="take-over"
        />
      ) : null}

      {isTaken && handoff !== null ? (
        asksSent ? (
          <Button
            label={t('phoneHandoff.act.return')}
            kind="primary"
            icon="cursor"
            block
            disabled={whyNotReturn !== null}
            reason={whyNotReturn ?? undefined}
            onPress={() => {
              setDoneMsg(null);
              setModal('return');
            }}
            anchor="hand-back"
          />
        ) : (
          <ActButton
            act={ret}
            input={{ handoff_id: handoff.id }}
            label={t('phoneHandoff.act.return')}
            kind="primary"
            icon="cursor"
            block
            elsewhere
            anchor="hand-back"
          />
        )
      ) : null}

      <Row gap={8}>
        {handoff !== null && (isOpen || isTaken) ? (
          <Col grow>
            <Button
              label={t('phoneHandoff.act.assign')}
              kind="ghost"
              icon="user"
              disabled={whyNotAssign !== null}
              reason={whyNotAssign ?? undefined}
              onPress={() => {
                setDoneMsg(null);
                setModal('assign');
              }}
              anchor="ask-member"
            />
          </Col>
        ) : null}
        <Col grow>
          <Button
            label={t('phoneHandoff.act.stop')}
            kind="ghost"
            icon="stop"
            disabled={whyNotStop !== null}
            reason={whyNotStop ?? undefined}
            onPress={() => {
              setDoneMsg(null);
              setModal('stop');
            }}
            anchor="stop-session"
          />
        </Col>
      </Row>

      {modal === 'return' && handoff !== null ? (
        <ReturnModal
          handoff={handoff}
          onClose={() => setModal(null)}
          onDone={() => {
            setModal(null);
            setDoneMsg(t('phoneHandoff.act.return.done'));
          }}
        />
      ) : null}
      {modal === 'assign' && handoff !== null ? (
        <AssignModal
          handoff={handoff}
          onClose={() => setModal(null)}
          onDone={() => {
            setModal(null);
            setDoneMsg(t('phoneHandoff.act.assign.done'));
          }}
        />
      ) : null}
      {modal === 'stop' ? (
        <StopModal
          session={session}
          onClose={() => setModal(null)}
          onDone={() => {
            setModal(null);
            setDoneMsg(t('phoneHandoff.act.stop.done'));
          }}
        />
      ) : null}
    </Stack>
  );
}
