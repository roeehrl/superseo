/** The mailboxes with their last reading, and what stands still: a mailbox, or a standing approval that stopped itself. */
import { stateWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Chip, Empty, Link, Mono, Note, Row, Stack, Text } from '@superseo/ui';
import type { Standing } from './inbox.ts';

const { useGo } = screenHooks('Inbox');

type Mailbox = DataOf<'main', 'outreach.mailbox_list'>['items'][number];

const stops = {
  reconnect_needed: 'inbox.mailboxes.reconnect',
  paused_itself: 'inbox.mailboxes.paused_itself',
} as const;
const reasonOf = ({ state, platform_hold }: Mailbox) =>
  state === 'reconnect_needed' || state === 'paused_itself'
    ? stops[state]
    : platform_hold === null
      ? null
      : 'inbox.mailboxes.hold';

export function Mailboxes({ read }: { read: Read<DataOf<'main', 'outreach.mailbox_list'>> }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  return (
    <Reading read={read}>
      {({ items }) =>
        items.length === 0 ? (
          <Empty
            icon="mail"
            anchor="no-mailbox"
            action={<Button label={t('inbox.mailboxes.connect')} href={go.to('Connections')} />}
          >
            {t('inbox.mailboxes.none')}
          </Empty>
        ) : (
          <Stack gap={12}>
            <Row wrap gap={16} anchor="mailboxes" label={t('inbox.mailboxes.label')}>
              {items.map(({ id, address, state, last_synced_at }) => (
                <Row key={id} gap={8}>
                  <Link href={go.to('Mailboxes', { mailbox: id })} face="mono" size="small">
                    {address}
                  </Link>
                  <Mono size="small" tone="faint">
                    {last_synced_at === null
                      ? t('inbox.mailboxes.unread')
                      : t('inbox.mailboxes.read', { at: format.dateTime(last_synced_at) })}
                  </Mono>
                  <Chip state={state === 'sending' ? 'fair' : state === 'ramping' ? 'sea' : 'watch'}>
                    {stateWord(locale, 'mailboxes', state)}
                  </Chip>
                </Row>
              ))}
            </Row>
            {items.map((mailbox) => {
              const reason = reasonOf(mailbox);
              return reason === null ? null : (
                <Note
                  key={mailbox.id}
                  state="watch"
                  anchor={`mailbox-stopped-${mailbox.id}`}
                  title={t('inbox.mailboxes.waits', { address: mailbox.address })}
                  actions={
                    <Button
                      label={t('inbox.mailboxes.open')}
                      size="small"
                      href={go.to('Mailboxes', { mailbox: mailbox.id })}
                    />
                  }
                >
                  <Text>{mailbox.state_reason ?? t(reason)}</Text>
                </Note>
              );
            })}
          </Stack>
        )
      }
    </Reading>
  );
}

const trips = { mail_health: 'inbox.trip.mail_health', complaint: 'inbox.trip.complaint' } as const;

/** Chapter 28 section 2.4: the trips that a reply and a mailbox set off. */
export function Tripped({
  standings,
  anchor = 'tripped',
}: {
  standings: readonly Standing[];
  anchor?: string;
}) {
  const { t } = useWords();
  const go = useGo();
  return standings.map(({ id, state, paused, sentence }) => {
    const trip = paused?.trip;
    if (state !== 'paused' || (trip !== 'mail_health' && trip !== 'complaint')) return null;
    return (
      <Note key={id} state="watch" title={t(trips[trip])} anchor={`${anchor}-${id}`}>
        <Stack gap={4}>
          {paused?.says == null ? null : <Text>{paused.says}</Text>}
          <Link href={go.to('StandingApprovalDetail', { standing: id })}>{sentence}</Link>
        </Stack>
      </Note>
    );
  });
}
