/** `/sign-in`: chapter 18a section 7.1. The host sends who is signed in on to `next` before this page is drawn. */
import { Button, Card, Note, Row, Stack, Text, useTheme } from '@superseo/ui';
import { useEffect } from 'react';
import { FaultNote } from '../../answer/refusal.tsx';
import { useEngine } from '../../define/engine.ts';
import type { ParamsOf } from '../../define/types.ts';
import { useWords } from '../../define/use-words.ts';
import { invitationAddress, useSession, useSignOut } from '../use-session.ts';
import { About, Title, WhatHolds } from './about.tsx';
import { AttemptNote, useAttempt } from './attempt.tsx';
import { CodingAgent, SignInForm } from './form.tsx';
import { Halves, Narrow } from './halves.tsx';
import { Worded } from './worded.tsx';

type Params = ParamsOf<'SignIn'>;

export const SignInPage = ({ params }: { readonly params: Params }) => (
  <Worded>
    <Page params={params} />
  </Worded>
);

function Page({ params }: { params: Params }) {
  // Under two halves' room, what a person came for is on the first screen.
  if (useTheme().width !== 'wide')
    return (
      <Narrow>
        <Title />
        <Enter params={params} />
        <CodingAgent />
        <About />
        <WhatHolds />
      </Narrow>
    );
  return (
    <Halves
      about={
        <>
          <About withTitle />
          <WhatHolds />
        </>
      }
    >
      <Enter params={params} />
      <CodingAgent />
    </Halves>
  );
}

function Enter({ params }: { params: Params }) {
  const engine = useEngine();
  const session = useSession();
  const { t } = useWords();
  const { next, error, detail, retry_at } = params;
  const person = session.state === 'signed_in' ? session.person : null;
  // A person of the main app who belongs to no organization. The admin app has none.
  const isStranger = person !== null && engine.app.server === 'main' && person.org_id === null;

  // They signed in on the way to their invitation.
  const inside = next === null ? null : engine.inside(next);
  const isInvited = isStranger && inside?.startsWith(invitationAddress) === true;
  useEffect(() => {
    if (isInvited && inside !== null) engine.router.replace(inside);
  }, [engine, isInvited, inside]);

  if (isStranger) return <Stranger name={person.person.name} />;
  return (
    <Stack>
      {session.state === 'signed_out' && session.why !== null ? (
        <Note state="watch" title={session.why} anchor="session-over" />
      ) : null}
      {session.state === 'unreachable' ? (
        <FaultNote fault={session.fault} onRetry={() => void engine.session.start()} />
      ) : null}
      <SignInForm
        next={next}
        title={t(person === null ? 'signIn.form.title' : 'signIn.form.fresh_title')}
        text={
          person === null ? t('signIn.form.text') : t('signIn.form.fresh_text', { name: person.person.name })
        }
        failure={error === null ? null : { error, detail, retry_at }}
      />
    </Stack>
  );
}

function Stranger({ name }: { name: string }) {
  const { t } = useWords();
  const signOut = useSignOut();
  const leaving = useAttempt();
  return (
    <Card title={t('signIn.stranger.title')} level={2} anchor="no-organization">
      <Stack>
        <Text>{t('signIn.stranger.text', { name })}</Text>
        <Row>
          <Button
            label={t('signIn.stranger.out')}
            anchor="sign-out"
            busy={leaving.now.state === 'busy'}
            onPress={() => void leaving.run(() => signOut())}
          />
        </Row>
        <AttemptNote attempt={leaving} anchor="sign-out-refused" />
      </Stack>
    </Card>
  );
}
