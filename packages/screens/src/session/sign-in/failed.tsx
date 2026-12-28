/** Why a sign-in failed, as the API sent the browser back, or as Google answered a phone. */
import { Note, Stack, Text } from '@superseo/ui';
import { useEngine } from '../../define/engine.ts';
import { useWords } from '../../define/use-words.ts';
import { Outside } from '../../records/outside.tsx';
import { useTimeUntil } from './until.ts';

export interface Failure {
  readonly error: string;
  /** Google's own key, such as `access_denied`. An address can be written by anyone, so it is text from outside. */
  readonly detail: string | null;
  readonly retry_at: string | null;
}

/** The refusals of `services/api/src/auth/sessions.ts`. */
const refusals = {
  account_disabled: { title: 'signIn.failed.disabled', about: 'signIn.failed.disabled_about' },
  not_staff: { title: 'signIn.failed.not_staff', about: 'signIn.failed.not_staff_about' },
  google_email_unproven: { title: 'signIn.failed.unproven', about: 'signIn.failed.unproven_about' },
  google_account_changed: { title: 'signIn.failed.changed', about: 'signIn.failed.changed_about' },
} as const;
const isRefusal = (error: string): error is keyof typeof refusals => Object.hasOwn(refusals, error);

const isMoment = (text: string | null): text is string =>
  text !== null && !Number.isNaN(new Date(text).getTime());

export function FailedNote({ failure }: { failure: Failure }) {
  const { t } = useWords();
  const { error, detail, retry_at } = failure;
  if (error === 'google_refused') return <GoogleRefused reason={detail} />;
  if (error === 'too_many_tries') return <TooManyTries until={isMoment(retry_at) ? retry_at : null} />;
  const { title, about } = isRefusal(error)
    ? refusals[error]
    : ({ title: 'signIn.failed.other', about: 'signIn.failed.other_about' } as const);
  return (
    <Note state="foul" title={t(title)} told anchor="sign-in-failed">
      {t(about)}
    </Note>
  );
}

function GoogleRefused({ reason }: { reason: string | null }) {
  const { t } = useWords();
  const { clock } = useEngine();
  const isSilent = reason === null || reason === '' || reason === 'no_answer';
  return (
    <Note state="foul" title={t('signIn.failed.google')} told anchor="sign-in-failed">
      {isSilent ? (
        t('signIn.failed.google_silent')
      ) : reason === 'access_denied' ? (
        t('signIn.failed.google_closed')
      ) : (
        <Stack gap={4}>
          <Text>{t('signIn.failed.google_other')}</Text>
          <Outside
            short
            text={{
              from: 'Google',
              source: 'accounts.google.com',
              read_at: clock.now().toISOString(),
              text: reason,
            }}
          />
        </Stack>
      )}
    </Note>
  );
}

function TooManyTries({ until }: { until: string | null }) {
  const { t, format } = useWords();
  const left = useTimeUntil(until);
  return (
    <Note state="watch" title={t('signIn.failed.tries')} told anchor="sign-in-failed">
      {until !== null && left > 0
        ? t('signIn.failed.tries_until', {
            // In whole minutes, and the last one is not "0 minutes".
            length: format.duration(Math.ceil(left / 60_000) * 60_000),
            time: format.time(until),
          })
        : t('signIn.failed.tries_over')}
    </Note>
  );
}
