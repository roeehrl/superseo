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
import { Narrow } from './halves.tsx';
import { useTaken } from './taken.ts';
import { Worded } from './worded.tsx';

const { useParams } = screenHooks('SignInLink');

export const LinkPage = () => (
  <Worded>
    <Page />
  </Worded>
);

/** A link that is dead promises nothing any more. */
const titles = {
  fresh: 'signIn.link.title',
  elsewhere: 'signIn.link.elsewhere_title',
  over: 'signIn.link.over_title',
} as const;

function Page() {
  const { t } = useWords();
  const { words } = useEngine();
  const signIn = useSignIn();
  const isOff = useOffline();
  const [params, setParams] = useParams();
  const token = useTaken(params.token, () => setParams({ token: null }));
  const attempt = useAttempt();
  const [dead, setDead] = useState<'elsewhere' | 'over' | null>(null);
  const isDead = dead !== null;
  const { next } = params;

  async function finish(value: string) {
    const answer = await attempt.run(() => signIn.finishLink(value, next));
    // Too many tries say nothing about the link itself.
    if (answer?.status === 'refused' && answer.refusal.reason !== 'limit')
      setDead(answer.refusal.reason === 'state' ? 'elsewhere' : 'over');
  }

  return (
    <Narrow>
      <Heading level={1}>{t(token === null ? 'signIn.link.none_title' : titles[dead ?? 'fresh'])}</Heading>
      {token === null ? (
        <Note state="watch" title={t('signIn.link.none')} anchor="no-link" />
      ) : (
        <Card label={t(titles[dead ?? 'fresh'])} anchor="link">
          <Stack>
            {isDead ? null : <Text>{t('signIn.link.text')}</Text>}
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
