/**
 * `/sign-in/invitation`: what the link of an invitation opens. Whoever is not signed in does that first and comes back
 * here. Accepting is `member.invite_accept` under the person's own session, which no agent may call.
 */

import type { MainRole } from '@superseo/api-contract/manifest/access';
import { roleWord } from '@superseo/i18n';
import { Button, Card, Facts, Heading, Note, Row, Stack, Text, Waiting } from '@superseo/ui';
import { useEffect, useState } from 'react';
import { useOffline } from '../../data/use-act.ts';
import { useEngine } from '../../define/engine.ts';
import { screenHooks } from '../../define/hooks.ts';
import { useWords } from '../../define/use-words.ts';
import type { Invitation } from '../session.ts';
import { invitationAddress, useSession, useSignIn, useSignOut } from '../use-session.ts';
import { AttemptNote, useAttempt } from './attempt.tsx';
import { SignInForm } from './form.tsx';
import { Narrow } from './halves.tsx';
import { useTaken } from './taken.ts';
import { Worded } from './worded.tsx';

const { useParams } = screenHooks('SignInInvitation');

export const InvitationPage = () => (
  <Worded>
    <Page />
  </Worded>
);

function Page() {
  const { t } = useWords();
  const [params, setParams] = useParams();
  const token = useTaken(params.token, () => setParams({ token: null }));
  if (token !== null) return <Invited key={token} token={token} />;
  return (
    <Narrow>
      <Heading level={1}>{t('signIn.invitation.title_plain')}</Heading>
      <Note state="watch" title={t('signIn.invitation.none')} anchor="no-invitation" />
    </Narrow>
  );
}

function Invited({ token }: { token: string }) {
  const { t } = useWords();
  const { words } = useEngine();
  const { readInvitation } = useSignIn();
  const reading = useAttempt();
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const { run } = reading;
  useEffect(() => {
    void run(async () => {
      const answer = await readInvitation(token);
      if (answer.status === 'ok') setInvitation(answer.data);
      return answer;
    });
  }, [run, readInvitation, token]);

  return (
    <Narrow>
      <Heading level={1}>
        {invitation === null
          ? t('signIn.invitation.title_plain')
          : t('signIn.invitation.title', { organization: invitation.org_name })}
      </Heading>
      {invitation === null && reading.now.state === 'busy' ? <Waiting label={words('page.opening')} /> : null}
      <AttemptNote attempt={reading} anchor="invitation-refused" />
      {invitation === null ? null : <Opened invitation={invitation} token={token} />}
    </Narrow>
  );
}

/** Those that cannot be accepted any more. */
const over = {
  accepted: 'signIn.invitation.accepted',
  cancelled: 'signIn.invitation.cancelled',
  expired: 'signIn.invitation.expired',
} as const;
const isOver = (state: string): state is keyof typeof over => Object.hasOwn(over, state);

function Opened({ invitation, token }: { invitation: Invitation; token: string }) {
  const { t, format, locale } = useWords();
  const { org_name: organization, email, role, state, expires_at } = invitation;
  const session = useSession();
  const next = `${invitationAddress}?${new URLSearchParams({ token })}`;
  return (
    <>
      <Card anchor="invitation" label={t('signIn.invitation.title', { organization })}>
        <Stack>
          <Facts
            items={[
              {
                key: 'role',
                term: t('signIn.invitation.role'),
                value: roleWord(locale, role as MainRole),
              },
              { key: 'email', term: t('signIn.invitation.email'), value: email },
              { key: 'until', term: t('signIn.invitation.until'), value: format.dateTime(expires_at) },
            ]}
          />
          {isOver(state) ? (
            <Over state={state} />
          ) : session.state === 'signed_in' ? (
            <Accept organization={organization} name={session.person.person.name} token={token} back={next} />
          ) : (
            <Text>{t('signIn.invitation.sign_in')}</Text>
          )}
        </Stack>
      </Card>
      {isOver(state) || session.state === 'signed_in' ? null : (
        <SignInForm next={next} title={t('signIn.form.title')} text={t('signIn.form.text')} />
      )}
    </>
  );
}

function Over({ state }: { state: keyof typeof over }) {
  const { t } = useWords();
  const engine = useEngine();
  return (
    <Note
      state="watch"
      title={t(over[state])}
      anchor="invitation-over"
      actions={
        state === 'accepted' ? (
          <Button
            label={t('signIn.invitation.open')}
            size="small"
            anchor="open-app"
            onPress={() => engine.go(engine.app.home, { replace: true })}
          />
        ) : undefined
      }
    />
  );
}

interface AcceptProps {
  readonly organization: string;
  readonly name: string;
  readonly token: string;
  /** The address of this invitation, for whoever signs out to come back as somebody else. */
  readonly back: string;
}

function Accept({ organization, name, token, back }: AcceptProps) {
  const { t } = useWords();
  const engine = useEngine();
  const { acceptInvitation } = useSignIn();
  const signOut = useSignOut();
  const isOff = useOffline();
  const accepting = useAttempt();
  const leaving = useAttempt();

  async function leave() {
    const answer = await leaving.run(() => signOut());
    if (answer?.status === 'ok') engine.router.replace(back);
  }

  return (
    <Stack>
      <Text>{t('signIn.invitation.as', { name })}</Text>
      <Row wrap gap={8}>
        <Button
          label={t('signIn.invitation.accept', { organization })}
          kind="primary"
          size="large"
          anchor="accept"
          busy={accepting.now.state === 'busy'}
          disabled={isOff}
          reason={isOff ? engine.words('fault.offline') : undefined}
          onPress={() => void accepting.run(() => acceptInvitation(token))}
        />
        <Button
          label={t('signIn.invitation.other')}
          kind="ghost"
          size="large"
          anchor="sign-out"
          busy={leaving.now.state === 'busy'}
          onPress={() => void leave()}
        />
      </Row>
      <AttemptNote
        attempt={accepting}
        anchor="accept-refused"
        titles={{ role: t('signIn.invitation.not_yours') }}
      />
      <AttemptNote attempt={leaving} anchor="sign-out-refused" />
    </Stack>
  );
}
