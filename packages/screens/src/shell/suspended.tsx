/**
 * An organization that the platform suspended: "its sign-in shows a notice and all its work stops" (chapter 18b
 * section 5.3). The API refuses every call there with the reason `switch`. A person's own settings are a plain read
 * that no other switch stops, so their refusal says it, and no text has to be compared.
 */
import type { Refusal } from '@superseo/api-contract/primitives';
import { Button, Heading, Note, Row, Stack } from '@superseo/ui';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { NotNow } from '../data/cache.ts';
import { useReadOperation } from '../data/read.ts';
import { useEngine } from '../define/engine.ts';
import { useSession } from '../session/use-session.ts';
import { OrganizationSwitch } from './organization.tsx';
import { StillIn, useLeaving } from './sign-out.tsx';
import { useFrameWords } from './words.ts';

export interface Suspension {
  readonly refusal: Refusal;
  /** False where it began while the page was open: what is on it stays, with what the person typed. */
  readonly isWhole: boolean;
  readonly retry: () => void;
}

export function useSuspension(): Suspension | null {
  const { app, cache } = useEngine();
  const session = useSession();
  const isAsked = app.server === 'main' && session.state === 'signed_in';
  // The suspension is a pause of the platform, and both its beginning and its end are events.
  const read = useReadOperation('gui.prefs_get', isAsked ? {} : null, { events: ['pause.*'] });
  const refusal =
    read.state === 'refused'
      ? read.refusal
      : read.notRefreshed instanceof NotNow
        ? read.notRefreshed.refusal
        : null;
  const isOn = isAsked && refusal?.reason === 'switch';

  // Each part of a page was refused by itself, and is read again once it is over.
  const isOver = read.state === 'ready' && read.notRefreshed === null;
  const wasOn = useRef(false);
  useEffect(() => {
    if (isOn) wasOn.current = true;
    else if (isOver && wasOn.current) {
      wasOn.current = false;
      cache.refresh();
    }
  }, [cache, isOn, isOver]);

  if (!isOn || refusal === null) return null;
  return { refusal, isWhole: read.state === 'refused', retry: read.retry };
}

/** In the place of every page. The person may go to another organization of theirs, or leave. */
export function Suspended({ suspension: { refusal, retry } }: { suspension: Suspension }) {
  const { title: pageTitle, platform } = useEngine();
  const session = useSession();
  const { t } = useFrameWords();
  const leaving = useLeaving();
  const person = session.state === 'signed_in' ? session.person : null;
  const organizations = person?.organizations ?? [];
  const now = organizations.find(({ org_id }) => org_id === person?.org_id);
  const title = t('shell.suspended.title', { organization: now?.org_name ?? t('shell.suspended.yours') });
  useEffect(() => {
    pageTitle.set(title);
    platform.outside.setTitle(title);
  }, [pageTitle, platform, title]);
  return (
    <View style={{ maxWidth: 640 }}>
      <Stack>
        <Heading level={1} anchor="suspended">
          {title}
        </Heading>
        <Note state="foul" title={refusal.next?.text ?? title} told>
          {t('shell.suspended.about')}
        </Note>
        {organizations.length > 1 ? (
          <Row>
            <OrganizationSwitch narrow={false} />
          </Row>
        ) : null}
        <Row wrap gap={8}>
          <Button label={t('shell.suspended.again')} anchor="look-again" onPress={retry} />
          <Button
            label={t('shell.person.sign_out')}
            kind="ghost"
            anchor="sign-out"
            onPress={() => void leaving.leave()}
          />
        </Row>
        <StillIn leaving={leaving} />
      </Stack>
    </View>
  );
}

/** Over a page that was open when it began. */
export function SuspendedNote({ suspension: { refusal, retry } }: { suspension: Suspension }) {
  const { t } = useFrameWords();
  return (
    <Note
      state="foul"
      title={refusal.next?.text ?? t('shell.suspended.title', { organization: t('shell.suspended.yours') })}
      told
      anchor="suspended"
      actions={<Button label={t('shell.suspended.again')} size="small" anchor="look-again" onPress={retry} />}
    >
      {t('shell.suspended.about')}
    </Note>
  );
}
