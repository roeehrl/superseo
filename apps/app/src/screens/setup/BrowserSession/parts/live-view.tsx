/** Live view frame card (never exposed to agent anchors), plus read/act/handoff controls. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { useBrowserLive } from '@superseo/screens/live';
import { usePerson } from '@superseo/screens/session';
import {
  Button,
  Card,
  Col,
  Empty,
  Field,
  Icon,
  Input,
  Modal,
  Mono,
  Note,
  Row,
  Select,
  Stack,
  Text,
  useTheme,
} from '@superseo/ui';
import { useState } from 'react';
import { Image, View, type ViewProps } from 'react-native';
import { isLiveState, reasonOptions, reasonWords, type SessionFull, sessionRefresh } from './shared.ts';

const { useRead, useReadPages, useAct, useForm } = screenHooks('BrowserSession');

function isHttpUrl(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === '' || !URL.canParse(trimmed)) return false;
  const { protocol } = new URL(trimmed);
  return protocol === 'https:' || protocol === 'http:';
}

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
  const members = useReadPages(
    'member.list',
    { include_removed: false, limit: 100 },
    { events: [], idOf: (row) => row.membership_id },
  );
  useEveryPage(members);
  const form = useForm('browser.handoff_assign', {
    initial: { handoff_id: handoffId, membership_id: '' },
    refresh: sessionRefresh,
    onDone: onClose,
  });
  const member = form.field('membership_id');
  const options = members.items.map((one) => ({ value: one.membership_id, label: one.name }));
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
          <Select
            options={options}
            value={(member.value ?? '') === '' ? null : (member.value ?? null)}
            onChange={member.onChange}
            closeLabel={words('answer.close')}
            anchor="assign-member-id"
          />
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

const heldKeys = (event: {
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
}): readonly ('alt' | 'control' | 'meta' | 'shift')[] => [
  ...(event.altKey ? (['alt'] as const) : []),
  ...(event.ctrlKey ? (['control'] as const) : []),
  ...(event.metaKey ? (['meta'] as const) : []),
  ...(event.shiftKey ? (['shift'] as const) : []),
];

const pointerButton = (button: number): 'left' | 'middle' | 'right' =>
  button === 1 ? 'middle' : button === 2 ? 'right' : 'left';

function framePointOf(
  event: {
    clientX?: number;
    clientY?: number;
    currentTarget?: { getBoundingClientRect?: () => DOMRect };
  },
  frameWidth: number,
  frameHeight: number,
): { x: number; y: number } {
  const rect = event.currentTarget?.getBoundingClientRect?.();
  if (rect === undefined || rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  const x = Math.max(
    0,
    Math.min(frameWidth, Math.round((((event.clientX ?? 0) - rect.left) / rect.width) * frameWidth)),
  );
  const y = Math.max(
    0,
    Math.min(frameHeight, Math.round((((event.clientY ?? 0) - rect.top) / rect.height) * frameHeight)),
  );
  return { x, y };
}

function InteractiveFrame({
  frame,
  alt,
  interactive,
  sendInput,
}: {
  frame: {
    readonly content_type: string;
    readonly base64: string;
    readonly url: string;
    readonly width: number;
    readonly height: number;
  };
  alt: string;
  interactive: boolean;
  sendInput: (events: Parameters<ReturnType<typeof useBrowserLive>['sendInput']>[0]) => boolean;
}) {
  const handlers: Record<string, unknown> = interactive
    ? {
        tabIndex: 0,
        role: 'application',
        onPointerMove: (event: {
          clientX: number;
          clientY: number;
          currentTarget: { getBoundingClientRect?: () => DOMRect };
        }) => {
          const { x, y } = framePointOf(event, frame.width, frame.height);
          sendInput([{ kind: 'move', x, y }]);
        },
        onPointerDown: (event: {
          button: number;
          detail?: number;
          altKey?: boolean;
          ctrlKey?: boolean;
          metaKey?: boolean;
          shiftKey?: boolean;
          clientX: number;
          clientY: number;
          currentTarget: { focus?: () => void; getBoundingClientRect?: () => DOMRect };
        }) => {
          event.currentTarget.focus?.();
          const { x, y } = framePointOf(event, frame.width, frame.height);
          sendInput([
            {
              kind: 'button',
              is_down: true,
              button: pointerButton(event.button),
              ...(event.detail !== undefined ? { clicks: event.detail } : {}),
              x,
              y,
              held: heldKeys(event),
            },
          ]);
        },
        onPointerUp: (event: {
          button: number;
          altKey?: boolean;
          ctrlKey?: boolean;
          metaKey?: boolean;
          shiftKey?: boolean;
          clientX: number;
          clientY: number;
          currentTarget: { getBoundingClientRect?: () => DOMRect };
        }) => {
          const { x, y } = framePointOf(event, frame.width, frame.height);
          sendInput([
            {
              kind: 'button',
              is_down: false,
              button: pointerButton(event.button),
              x,
              y,
              held: heldKeys(event),
            },
          ]);
        },
        onWheel: (event: {
          deltaX: number;
          deltaY: number;
          clientX: number;
          clientY: number;
          currentTarget: { getBoundingClientRect?: () => DOMRect };
          preventDefault?: () => void;
        }) => {
          event.preventDefault?.();
          const { x, y } = framePointOf(event, frame.width, frame.height);
          sendInput([{ kind: 'wheel', x, y, dx: Math.round(event.deltaX), dy: Math.round(event.deltaY) }]);
        },
        onKeyDown: (event: {
          key: string;
          altKey?: boolean;
          ctrlKey?: boolean;
          metaKey?: boolean;
          shiftKey?: boolean;
          preventDefault?: () => void;
        }) => {
          event.preventDefault?.();
          sendInput([{ kind: 'key', is_down: true, key: event.key, held: heldKeys(event) }]);
        },
        onKeyUp: (event: {
          key: string;
          altKey?: boolean;
          ctrlKey?: boolean;
          metaKey?: boolean;
          shiftKey?: boolean;
          preventDefault?: () => void;
        }) => {
          event.preventDefault?.();
          sendInput([{ kind: 'key', is_down: false, key: event.key, held: heldKeys(event) }]);
        },
      }
    : {};
  return (
    <View testID="live-frame-surface" {...(handlers as unknown as ViewProps)}>
      <Image
        source={{ uri: `data:${frame.content_type};base64,${frame.base64}` }}
        accessibilityLabel={alt}
        resizeMode="contain"
        style={{ width: '100%', height: 360 }}
      />
    </View>
  );
}

export function LiveViewCard({ session }: { session: SessionFull }) {
  const { t, format } = useWords();
  const { colors, radius } = useTheme();
  const person = usePerson();
  const live = isLiveState(session.state);
  const handoff = session.handoff;
  const isOpenHandoff = session.state === 'handoff' && handoff !== null && handoff.state === 'open';
  const isTaken = session.state === 'handoff' && handoff !== null && handoff.state === 'taken';
  const myMembershipId = person.organizations.find((o) => o.org_id === person.org_id)?.membership_id ?? null;
  const takenByMe = isTaken && myMembershipId !== null && handoff.taken_by?.id === myMembershipId;
  const takenByOther = isTaken && !takenByMe;
  const runnerOffline = session.place === 'runner' && session.runner?.offline_since != null;
  const platformStopped = session.waits_for === 'switch';
  const asksWhetherSent = session.asks_whether_sent === true;

  // Match server refusal guards in recordings.ts: frame_get only succeeds for running or untaken hand-off with an online runner.
  const canReadFrame =
    !runnerOffline &&
    !platformStopped &&
    (session.state === 'running' || (session.state === 'handoff' && !isTaken));

  const liveView = useBrowserLive(session.id, {
    enabled: live && !runnerOffline && !platformStopped && !takenByOther && session.state !== 'queued',
    mode: 'watch',
  });
  const frameRead = useRead(
    'browser.frame_get',
    canReadFrame && liveView.frame === null ? { session_id: session.id } : null,
    {
      events: ['session.*', 'handoff.*', 'browser.code_entered'],
    },
  );
  const take = useAct('browser.handoff_take', { refresh: sessionRefresh });
  const returnAct = useAct('browser.handoff_return', { refresh: sessionRefresh });
  const [showHandBack, setShowHandBack] = useState(false);
  const [showAssign, setShowAssign] = useState(false);
  const [showOpenHandoff, setShowOpenHandoff] = useState(false);

  // Hold agents back while the current person holds the keyboard (18b section 3.3).
  useHold('session', takenByMe);

  const frameRefused =
    frameRead.state === 'refused' &&
    (frameRead.refusal.reason === 'state' || frameRead.refusal.reason === 'not_found');

  return (
    <Card
      title={t('browserSession.live.title')}
      note={t('browserSession.live.about')}
      level={2}
      actions={
        live && session.state !== 'queued' ? (
          <Row wrap gap={8}>
            {canReadFrame ? (
              <Button
                label={t('browserSession.refresh_frame')}
                size="small"
                icon="refresh"
                anchor="refresh-frame"
                onPress={() => frameRead.retry()}
              />
            ) : null}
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
            {takenByMe && handoff !== null ? (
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
        <View
          style={{
            borderWidth: 1,
            borderColor: colors.line2,
            borderRadius: radius.control,
            backgroundColor: colors.chart,
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderBottomWidth: 1,
              borderColor: colors.line,
              backgroundColor: colors.card,
            }}
          >
            <Icon name="lock" size={12} tone="faint" />
            <Mono size="tiny" tone="dim">
              {session.handoff?.origin ?? session.allow_list[0] ?? session.goal}
            </Mono>
          </View>
          <View style={{ minHeight: 160, justifyContent: 'center', padding: 12 }}>
            {!live ? (
              <Empty icon="eye">{t('browserSession.live.finished')}</Empty>
            ) : runnerOffline ? (
              <Note state="watch" title={t('browserSession.live.runner_off')} />
            ) : platformStopped ? (
              <Note state="foul" title={t('browserSession.live.platform_stopped')} />
            ) : takenByOther ? (
              <Note state="magenta" title={t('browserSession.live.other_person')} />
            ) : liveView.frame !== null ? (
              <Col gap={8}>
                <InteractiveFrame
                  frame={liveView.frame}
                  alt={t('browserSession.live.frame_alt', { url: liveView.frame.url })}
                  interactive={takenByMe && liveView.mayType}
                  sendInput={liveView.sendInput}
                />
                <Text size="tiny" tone="faint">
                  {t('browserSession.live.frame_meta', {
                    url: liveView.frame.url,
                    at: format.time(liveView.frame.at),
                    width: format.number(liveView.frame.width),
                    height: format.number(liveView.frame.height),
                  })}
                </Text>
              </Col>
            ) : liveView.blankWhy === 'person_types' ? (
              <Note state="magenta" title={t('browserSession.live.other_person')} />
            ) : liveView.blankWhy === 'away' ? (
              <Note state="watch" title={t('browserSession.live.runner_off')} />
            ) : liveView.blankWhy === 'secret' ? (
              <Note state="watch" title={t('browserSession.live.secret_hidden')} />
            ) : !canReadFrame ? (
              <Text size="small" tone="dim">
                {t(
                  session.state === 'starting' || session.state === 'queued' || session.state === 'closing'
                    ? 'browserSession.live.loading'
                    : 'browserSession.live.unavailable',
                )}
              </Text>
            ) : frameRefused ? (
              <Note state="watch" title={t('browserSession.live.unavailable')} />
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
          </View>
        </View>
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
  const initialAddress = session.allow_list[0] ? `https://${session.allow_list[0]}` : '';
  const [readUrl, setReadUrl] = useState('');
  const [actAddress, setActAddress] = useState(initialAddress);
  const [fieldName, setFieldName] = useState('');
  const [fieldValue, setFieldValue] = useState('');
  const [control, setControl] = useState('');
  const [note, setNote] = useState('');

  const isDirty =
    readUrl !== '' ||
    actAddress !== initialAddress ||
    fieldName !== '' ||
    fieldValue !== '' ||
    control !== '' ||
    note !== '';
  useHold('dirty', isDirty);

  const readUrlInvalid = readUrl.trim() !== '' && !isHttpUrl(readUrl);
  const actAddressInvalid = actAddress.trim() !== '' && !isHttpUrl(actAddress);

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
          <Field
            label={t('browserSession.controls.read_url')}
            error={readUrlInvalid ? t('browserSession.controls.url_invalid') : undefined}
          >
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
            disabled={readUrlInvalid}
          />
          {readDone?.is_cut ? (
            <Text size="tiny" tone="watch">
              {t('browserSession.controls.read_cut')}
            </Text>
          ) : null}
        </Col>
        <Col gap={8}>
          <Text weight={600}>{t('browserSession.controls.act_title')}</Text>
          <Field
            label={t('browserSession.controls.act_address')}
            error={actAddressInvalid ? t('browserSession.controls.url_invalid') : undefined}
          >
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
            disabled={actAddress.trim() === '' || actAddressInvalid}
          />
        </Col>
      </Stack>
    </Card>
  );
}
