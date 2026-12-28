/** The live view card and the one-time code field (cleared immediately, never stored). Chapter 18b section 6.3, 18b section 8 row 34. */
import { useWords } from '@superseo/screens/define';
import { useBrowserLive } from '@superseo/screens/live';
import {
  Announce,
  Button,
  Card,
  Chip,
  Col,
  Field,
  Icon,
  Input,
  Mono,
  Note,
  Placeholder,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { useEffect, useState } from 'react';
import { Image, View, type ViewProps } from 'react-native';
import { type Handoff, isRunnerOffline, type Session } from './handoff.ts';

function hostOf(origin: string | null): string | null {
  if (origin === null) return null;
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

function touchPointOf(
  event: {
    clientX?: number;
    clientY?: number;
    nativeEvent?: { locationX?: number; locationY?: number };
    currentTarget?: { getBoundingClientRect?: () => DOMRect };
  },
  frameWidth: number,
  frameHeight: number,
): { x: number; y: number } {
  const rect = event.currentTarget?.getBoundingClientRect?.();
  if (rect !== undefined && rect.width > 0 && rect.height > 0 && event.clientX !== undefined) {
    return {
      x: Math.max(
        0,
        Math.min(frameWidth, Math.round(((event.clientX - rect.left) / rect.width) * frameWidth)),
      ),
      y: Math.max(
        0,
        Math.min(frameHeight, Math.round((((event.clientY ?? 0) - rect.top) / rect.height) * frameHeight)),
      ),
    };
  }
  return {
    x: Math.max(0, Math.min(frameWidth, Math.round(event.nativeEvent?.locationX ?? 0))),
    y: Math.max(0, Math.min(frameHeight, Math.round(event.nativeEvent?.locationY ?? 0))),
  };
}

export function LiveView({ session, handoff }: { session: Session; handoff: Handoff | null }) {
  const { t } = useWords();
  // Kept only in transient component memory until submit, then immediately wiped. Never stored, logged, or cached.
  const [code, setCode] = useState('');
  const [sentNotice, setSentNotice] = useState<string | null>(null);
  const isTaken = handoff?.state === 'taken';
  const runnerOffline = isRunnerOffline(session);
  const host = hostOf(handoff?.origin ?? null);
  const liveView = useBrowserLive(session.id, {
    enabled: !runnerOffline && (session.state === 'running' || session.state === 'handoff'),
    mode: 'watch',
  });
  const isCodeReason =
    handoff?.reason === 'sms_code' ||
    handoff?.reason === 'code_without_source' ||
    handoff?.reason === 'code_refused';

  // Ensure any typed code is wiped immediately if hand-off ends, runner goes offline, or component unmounts.
  useEffect(() => {
    if (!isTaken || runnerOffline) setCode('');
    return () => setCode('');
  }, [isTaken, runnerOffline]);

  const submitCode = () => {
    const value = code.trim();
    if (value === '') return;
    // Clear immediately so the value never lingers in memory or on screen.
    setCode('');
    const sent = liveView.mayType && liveView.sendInput([{ kind: 'text', text: value }]);
    setSentNotice(t(sent ? 'phoneHandoff.live.code_sent' : 'phoneHandoff.live.code_not_connected'));
  };

  return (
    <Stack gap={12}>
      <Card
        title={t('phoneHandoff.live.title')}
        level={2}
        anchor="live-view"
        actions={
          <Row gap={8}>
            <Chip state="foul">{t('phoneHandoff.live.badge')}</Chip>
            {host === null ? null : (
              <Row gap={4}>
                <Icon name="lock" size={12} tone="faint" />
                <Mono size="tiny">{host}</Mono>
              </Row>
            )}
          </Row>
        }
        footer={
          <Row justify="spread" wrap gap={8}>
            <Row gap={6}>
              <Chip state={isTaken ? 'magenta' : 'sea'}>
                {t(
                  isTaken
                    ? 'phoneHandoff.live.person_holds'
                    : handoff?.state === 'open'
                      ? 'phoneHandoff.live.waiting'
                      : 'phoneHandoff.live.operator_holds',
                )}
              </Chip>
              {isTaken ? (
                <Text size="small" tone="faint">
                  {t('phoneHandoff.live.operator_locked')}
                </Text>
              ) : null}
            </Row>
            {host === null ? null : (
              <Row gap={4}>
                <Icon name="check" size={12} tone="fair" />
                <Text size="small" tone="fair">
                  {t('phoneHandoff.live.origin_checked')}
                </Text>
              </Row>
            )}
          </Row>
        }
      >
        {!runnerOffline && liveView.frame !== null ? (
          <View
            {...((isTaken && liveView.mayType
              ? {
                  tabIndex: 0,
                  role: 'application',
                  onPointerMove: (event: {
                    clientX: number;
                    clientY: number;
                    currentTarget: { getBoundingClientRect?: () => DOMRect };
                  }) => {
                    const frame = liveView.frame;
                    if (frame === null) return;
                    const { x, y } = touchPointOf(event, frame.width, frame.height);
                    liveView.sendInput([{ kind: 'move', x, y }]);
                  },
                  onPointerDown: (event: {
                    button?: number;
                    clientX: number;
                    clientY: number;
                    currentTarget: { focus?: () => void; getBoundingClientRect?: () => DOMRect };
                  }) => {
                    event.currentTarget.focus?.();
                    const frame = liveView.frame;
                    if (frame === null) return;
                    const { x, y } = touchPointOf(event, frame.width, frame.height);
                    liveView.sendInput([
                      {
                        kind: 'button',
                        is_down: true,
                        button: event.button === 1 ? 'middle' : event.button === 2 ? 'right' : 'left',
                        x,
                        y,
                      },
                    ]);
                  },
                  onPointerUp: (event: {
                    button?: number;
                    clientX: number;
                    clientY: number;
                    currentTarget: { getBoundingClientRect?: () => DOMRect };
                  }) => {
                    const frame = liveView.frame;
                    if (frame === null) return;
                    const { x, y } = touchPointOf(event, frame.width, frame.height);
                    liveView.sendInput([
                      {
                        kind: 'button',
                        is_down: false,
                        button: event.button === 1 ? 'middle' : event.button === 2 ? 'right' : 'left',
                        x,
                        y,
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
                    const frame = liveView.frame;
                    if (frame === null) return;
                    const { x, y } = touchPointOf(event, frame.width, frame.height);
                    liveView.sendInput([
                      { kind: 'wheel', x, y, dx: Math.round(event.deltaX), dy: Math.round(event.deltaY) },
                    ]);
                  },
                  onKeyDown: (event: { key: string; preventDefault?: () => void }) => {
                    event.preventDefault?.();
                    liveView.sendInput([{ kind: 'key', is_down: true, key: event.key }]);
                  },
                  onKeyUp: (event: { key: string; preventDefault?: () => void }) => {
                    event.preventDefault?.();
                    liveView.sendInput([{ kind: 'key', is_down: false, key: event.key }]);
                  },
                }
              : {}) as unknown as ViewProps)}
          >
            <Image
              source={{ uri: `data:${liveView.frame.content_type};base64,${liveView.frame.base64}` }}
              accessibilityLabel={host ?? t('phoneHandoff.live.title')}
              resizeMode="contain"
              style={{ width: '100%', height: 220 }}
              testID="live-frame"
            />
          </View>
        ) : liveView.blankWhy === 'person_types' ? (
          <Note state="magenta" title={t('phoneHandoff.live.blank_person_types')} anchor="live-frame" />
        ) : liveView.blankWhy === 'away' ? (
          <Note state="watch" title={t('phoneHandoff.live.blank_away')} anchor="live-frame" />
        ) : liveView.blankWhy === 'secret' ? (
          <Note state="watch" title={t('phoneHandoff.live.blank_secret')} anchor="live-frame" />
        ) : (
          <Placeholder height={120} anchor="live-frame">
            {t(runnerOffline ? 'phoneHandoff.live.runner_off' : 'phoneHandoff.live.unavailable')}
          </Placeholder>
        )}
        <Row justify="end">
          <Text size="tiny" tone="faint" anchor="desktop-live-hint">
            {t(
              isTaken && liveView.mayType
                ? 'phoneHandoff.live.interactive_hint'
                : 'phoneHandoff.live.desktop_hint',
            )}
          </Text>
        </Row>
      </Card>

      {isTaken && !runnerOffline ? (
        <Card level={2} anchor="code-card" label={t('phoneHandoff.live.code_label')}>
          <Stack gap={8}>
            <Field label={t('phoneHandoff.live.code_label')} hint={t('phoneHandoff.live.code_hint')}>
              <Row gap={8}>
                <Col grow>
                  <Input
                    value={code}
                    onChange={(next) => {
                      setSentNotice(null);
                      setCode(next);
                    }}
                    type="code"
                    secret
                    mono
                    autoComplete="one-time-code"
                    placeholder={t('phoneHandoff.live.code_placeholder')}
                    onSubmit={submitCode}
                    anchor="code-input"
                  />
                </Col>
                <Button
                  label={t('phoneHandoff.live.code_send')}
                  kind="primary"
                  disabled={code.trim() === ''}
                  onPress={submitCode}
                  anchor="code-send"
                />
              </Row>
            </Field>
            <Announce>
              {sentNotice === null ? null : (
                <Note state="plain" anchor="code-cleared">
                  {sentNotice}
                </Note>
              )}
            </Announce>
          </Stack>
        </Card>
      ) : null}

      {isCodeReason ? (
        <Note state="sea" icon="info" title={t('phoneHandoff.live.note.title')} anchor="code-note">
          {t('phoneHandoff.live.note.body')}
        </Note>
      ) : null}
    </Stack>
  );
}
