/** The live view card and the one-time code field (cleared immediately, never stored). Chapter 18b section 6.3, 18b section 8 row 34. */
import { screenHooks, useWords } from '@superseo/screens/define';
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
import { useState } from 'react';
import type { Handoff, Session } from './handoff.ts';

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
  const isTaken = handoff?.state === 'taken' || session.hands === 'person';
  const runnerOffline = session.runner !== null && session.runner.offline_since !== null;
  const host = hostOf(handoff?.origin ?? null);
  const isCodeReason =
    handoff?.reason === 'sms_code' ||
    handoff?.reason === 'code_without_source' ||
    handoff?.reason === 'code_refused';

  const submitCode = () => {
    if (code.trim() === '') return;
    // Clear immediately so the value never lingers in memory or on screen.
    setCode('');
    setSentNotice(t('phoneHandoff.live.code_not_connected'));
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
        <Placeholder height={120} anchor="live-frame">
          {t(runnerOffline ? 'phoneHandoff.live.runner_off' : 'phoneHandoff.live.unavailable')}
        </Placeholder>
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
