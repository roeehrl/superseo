/** The live view card and the one-time code field (cleared immediately, never stored). Chapter 18b section 6.3, 18b section 8 row 34. */
import { screenHooks, useWords } from '@superseo/screens/define';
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
  Link,
  Mono,
  Note,
  Placeholder,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { useEffect, useState } from 'react';
import { Image } from 'react-native';
import { type Handoff, isRunnerOffline, type Session } from './handoff.ts';

const { useGo } = screenHooks('PhoneHandoff');

function hostOf(origin: string | null): string | null {
  if (origin === null) return null;
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

export function LiveView({ session, handoff }: { session: Session; handoff: Handoff | null }) {
  const { t } = useWords();
  const go = useGo();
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
          <Image
            source={{ uri: `data:${liveView.frame.content_type};base64,${liveView.frame.base64}` }}
            accessibilityLabel={host ?? t('phoneHandoff.live.title')}
            resizeMode="contain"
            style={{ width: '100%', height: 220 }}
            testID="live-frame"
          />
        ) : (
          <Placeholder height={120} anchor="live-frame">
            {t(runnerOffline ? 'phoneHandoff.live.runner_off' : 'phoneHandoff.live.unavailable')}
          </Placeholder>
        )}
        <Row justify="end">
          <Link size="small" href={go.to('BrowserSession', { session: session.id })} anchor="open-full-live">
            {t('phoneHandoff.live.open_full')}
          </Link>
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
