/**
 * `/sign-in/link`: what the link of an email opens. It needs a press, because a mail program opens links by itself
 * (chapter 24 section 4). The token leaves the address at once, and is in the memory of this page alone.
 */
import { Button, Card, Heading, Note, Row, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { useOffline } from '../../data/use-act.ts';
import { useEngine } from '../../define/engine.ts';
import { screenHooks } from '../../define/hooks.ts';
import { useWords } from '../../define/use-words.ts';
import { useSignIn } from '../use-session.ts';
import { AttemptNote, useAttempt } from './attempt.tsx';
import { SignInForm } from './form.tsx';
import { Narrow } from './narrow.tsx';
import { useTaken } from './taken.ts';
import { Worded } from './worded.tsx';

const { useParams } = screenHooks('SignInLink');

export const LinkPage = () => (
  <Worded>
    <Page />
  </Worded>
);

function Page() {
  const { t } = useWords();
  const { words } = useEngine();
  const signIn = useSignIn();
  const isOff = useOffline();
  const [params, setParams] = useParams();
  const token = useTaken(params.token, () => setParams({ token: null }));
  const attempt = useAttempt();
  const [isDead, setDead] = useState(false);
  const { next } = params;

  async function finish(value: string) {
    const answer = await attempt.run(() => signIn.finishLink(value, next));
    // Too many tries say nothing about the link itself.
    if (answer?.status === 'refused' && answer.refusal.reason !== 'limit') setDead(true);
  }

  return (
    <Narrow>
      <Heading level={1}>{t(token === null ? 'signIn.link.none_title' : 'signIn.link.title')}</Heading>
      {token === null ? (
        <Note state="watch" title={t('signIn.link.none')} anchor="no-link" />
      ) : (
        <Card label={t('signIn.link.title')} anchor="link">
          <Stack>
            <Text>{t('signIn.link.text')}</Text>
            {isDead ? null : (
              <Row>
                <Button
                  label={t('signIn.link.go')}
                  kind="primary"
                  size="large"
                  anchor="finish"
                  busy={attempt.now.state === 'busy'}
                  disabled={isOff}
                  reason={isOff ? words('fault.offline') : undefined}
                  onPress={() => void finish(token)}
                />
              </Row>
            )}
            <AttemptNote attempt={attempt} anchor="link-refused" />
          </Stack>
        </Card>
      )}
      {token === null || isDead ? (
        <SignInForm next={next} title={t('signIn.link.new')} text={t('signIn.form.text')} />
      ) : null}
    </Narrow>
  );
}
