/** The two ways to sign in, and the link that was sent. */
import {
  Button,
  Card,
  Chip,
  Col,
  Eyebrow,
  Field,
  Grow,
  Icon,
  Input,
  Note,
  Row,
  Rule,
  Stack,
  Text,
  useAnchorRegistry,
} from '@superseo/ui';
import { useState } from 'react';
import { useOffline } from '../../data/use-act.ts';
import { useEngine } from '../../define/engine.ts';
import { useWords } from '../../define/use-words.ts';
import type { SentLink } from '../session.ts';
import { useSignIn } from '../use-session.ts';
import { AttemptNote, useAttempt } from './attempt.tsx';
import { FailedNote, type Failure } from './failed.tsx';
import { useTimeUntil } from './until.ts';

const emailAnchor = 'sign-in-email';
const looksLikeAnAddress = (text: string) => /^\S+@\S+\.\S+$/.test(text);

export interface SignInFormProps {
  /** Where the sign-in leads. */
  readonly next: string | null;
  readonly title: string;
  readonly text: string;
  /** Why the last one failed, by the address. What happens on this page takes its place. */
  readonly failure?: Failure | null | undefined;
}

export function SignInForm({ next, title, text, failure = null }: SignInFormProps) {
  const { t } = useWords();
  const { words, app } = useEngine();
  const signIn = useSignIn();
  const anchors = useAnchorRegistry();
  const isOff = useOffline();
  const google = useAttempt();
  const link = useAttempt();
  const [email, setEmail] = useState('');
  const [isWrong, setWrong] = useState(false);
  const [sent, setSent] = useState<SentLink | null>(null);
  const [failed, setFailed] = useState(failure);
  const off = { disabled: isOff, reason: isOff ? words('fault.offline') : undefined };
  const isPhone = signIn.kind === 'phone';

  async function withGoogle() {
    setFailed(null);
    link.clear();
    await google.run(async () => {
      const back = await signIn.google(next);
      if (back === null || !('error' in back)) return back;
      setFailed({ error: back.error, detail: back.detail, retry_at: back.retryAt });
      return null;
    });
  }

  async function send(to: string) {
    const address = to.trim();
    const isWhole = looksLikeAnAddress(address);
    setWrong(!isWhole);
    if (!isWhole) return;
    setFailed(null);
    google.clear();
    const answer = await link.run(() => signIn.sendLink(address, next));
    if (answer?.status === 'ok') setSent(answer.data);
  }

  return (
    <Stack>
      {failed === null ? null : <FailedNote failure={failed} />}
      <Card
        title={title}
        level={2}
        footer={
          <Row wrap gap={8} grow>
            <Text size="small">
              {t(app.server === 'admin' ? 'signIn.form.no_account_admin' : 'signIn.form.no_account')}
            </Text>
            {app.server === 'admin' ? null : (
              <>
                <Grow />
                <Text size="small" tone="faint">
                  {t('signIn.form.no_account_help')}
                </Text>
              </>
            )}
          </Row>
        }
      >
        <Stack>
          <Text tone="dim">{text}</Text>
          <Col gap={6}>
            <Button
              label={t('signIn.form.google')}
              kind="primary"
              size="large"
              icon="user"
              block
              anchor="sign-in-google"
              busy={google.now.state === 'busy'}
              onPress={() => void withGoogle()}
              {...off}
            />
            <Text size="tiny" tone="faint" align="center">
              {t('signIn.form.google_about')}
            </Text>
          </Col>
          <AttemptNote attempt={google} anchor="google-refused" />
          <Row gap={12}>
            <Line />
            <Eyebrow>{t('signIn.form.or')}</Eyebrow>
            <Line />
          </Row>
          <Field
            label={t('signIn.form.email')}
            error={isWrong ? t('signIn.form.email_wrong') : undefined}
            disabled={isOff}
          >
            <Input
              value={email}
              type="email"
              autoComplete="email"
              maxLength={254}
              anchor={emailAnchor}
              onChange={(typed) => {
                setEmail(typed);
                setWrong(false);
              }}
              onSubmit={() => void send(email)}
            />
          </Field>
          <Col gap={6}>
            <Button
              label={t('signIn.form.link')}
              size="large"
              icon="mail"
              block
              anchor="sign-in-link"
              busy={link.now.state === 'busy'}
              onPress={() => void send(email)}
              {...off}
            />
            <Text size="tiny" tone="faint" align="center">
              {t(isPhone ? 'signIn.form.link_about_phone' : 'signIn.form.link_about')}
            </Text>
          </Col>
          <AttemptNote attempt={link} anchor="link-refused" />
        </Stack>
      </Card>
      {sent === null ? null : (
        <Sent
          link={sent}
          isPhone={isPhone}
          isBusy={link.now.state === 'busy'}
          isOff={isOff}
          onAgain={() => void send(sent.email)}
          onOther={() => {
            setSent(null);
            setEmail('');
            link.clear();
            anchors?.byTestId(emailAnchor)?.focus();
          }}
        />
      )}
    </Stack>
  );
}

const Line = () => (
  <Col grow>
    <Rule />
  </Col>
);

interface SentProps {
  readonly link: SentLink;
  readonly isPhone: boolean;
  readonly isBusy: boolean;
  readonly isOff: boolean;
  readonly onAgain: () => void;
  readonly onOther: () => void;
}

function Sent({ link, isPhone, isBusy, isOff, onAgain, onOther }: SentProps) {
  const { t, format } = useWords();
  const wait = Math.ceil(useTimeUntil(link.send_again_at) / 1000);
  const isOver = useTimeUntil(link.expires_at) === 0;
  const { email } = link;
  return (
    <Card ground="chart" anchor="link-sent" label={t('signIn.sent.title')}>
      <Row align="start" gap={12}>
        <Icon name="mail" size={20} tone="fair" />
        <Col grow gap={6}>
          <Row wrap gap={8} justify="spread">
            <Text weight={600}>{t('signIn.sent.title')}</Text>
            <Chip state={isOver ? 'watch' : 'fair'}>
              {t('signIn.sent.at', { time: format.time(link.sent_at) })}
            </Chip>
          </Row>
          <Text size="small" tone="dim">
            {isOver
              ? t('signIn.sent.over', { email })
              : t(isPhone ? 'signIn.sent.text_phone' : 'signIn.sent.text', { email })}
          </Text>
          {isOver ? null : (
            <Text size="small" tone="faint">
              {t('signIn.sent.until', { time: format.time(link.expires_at) })}
            </Text>
          )}
          <Row wrap gap={8}>
            <Button
              label={
                wait === 0
                  ? t('signIn.sent.again')
                  : t('signIn.sent.again_in', {
                      minutes: format.number(Math.floor(wait / 60)),
                      seconds: format.number(wait % 60, { minimumIntegerDigits: 2 }),
                    })
              }
              size="small"
              anchor="send-again"
              disabled={wait > 0 || isOff}
              busy={isBusy}
              onPress={onAgain}
            />
            <Button
              label={t('signIn.sent.other')}
              size="small"
              kind="ghost"
              anchor="other-email"
              onPress={onOther}
            />
          </Row>
        </Col>
      </Row>
    </Card>
  );
}

export function CodingAgent() {
  const { t } = useWords();
  return (
    <Note state="sea" icon="bot" title={t('signIn.agent.title')} anchor="coding-agent">
      {t('signIn.agent.text')}
    </Note>
  );
}
