/** What stops it now, how it ended, and what a person has to know before they read on. */
import { screenHooks, useWords } from '@superseo/screens/define';
import { useLeftWords } from '@superseo/screens/records';
import { Button, Link, Note, Stack, Text } from '@superseo/ui';
import type { Detail } from './detail.ts';

const { useGo } = screenHooks('StandingApprovalDetail');

/** The record that caused a trip, where this page may open it. */
function useCause(detail: Detail): { readonly label: string; readonly href: string } | null {
  const { t } = useWords();
  const go = useGo();
  const record = detail.paused?.record ?? null;
  if (record === null) {
    const place = detail.paused?.trip === 'rule_changed' ? detail.venue_id : null;
    return place === null
      ? null
      : { label: t('standingApprovalDetail.record.venue'), href: go.to('VenueDetail', { venue: place }) };
  }
  const { kind, id } = record;
  switch (kind) {
    case 'placement':
      return {
        label: t('standingApprovalDetail.record.placement'),
        href: go.to('Placements', { placement: id }),
      };
    case 'venue':
      return { label: t('standingApprovalDetail.record.venue'), href: go.to('VenueDetail', { venue: id }) };
    case 'mailbox':
      return { label: t('standingApprovalDetail.record.mailbox'), href: go.to('Mailboxes', { mailbox: id }) };
    case 'account':
      return { label: t('standingApprovalDetail.record.account'), href: go.to('Accounts', { account: id }) };
    case 'draft':
      return { label: t('standingApprovalDetail.record.draft'), href: go.to('Draft', { draft: id }) };
    default:
      return null;
  }
}

function Paused({ detail, paused }: { detail: Detail; paused: NonNullable<Detail['paused']> }) {
  const { t, format } = useWords();
  const said = useLeftWords();
  const cause = useCause(detail);
  const at = format.dateTime(paused.at);
  const isTrip = paused.trip !== null;
  const waitsForReading = paused.trip === 'rule_changed' && paused.rule_read_at === null;
  return (
    <Note
      state={isTrip ? 'foul' : 'watch'}
      icon="pause"
      title={
        isTrip
          ? t('standingApprovalDetail.stop.trip', { at })
          : paused.by === null
            ? t('standingApprovalDetail.stop.unknown', { at })
            : t('standingApprovalDetail.stop.person', { at, name: paused.by.name })
      }
      anchor="paused"
      actions={cause === null ? null : <Button label={cause.label} size="small" href={cause.href} />}
    >
      <Stack gap={4}>
        {paused.says === null ? null : <Text>{`${paused.says}.`}</Text>}
        {paused.reason === null ? null : <Text>{paused.reason}</Text>}
        {waitsForReading ? (
          <Text>{t('standingApprovalDetail.stop.rule_unread')}</Text>
        ) : paused.resume_refused_while === null || paused.rule_read_at !== null ? null : (
          <Text>{t('standingApprovalDetail.stop.cannot_while', { what: paused.resume_refused_while })}</Text>
        )}
        {paused.rule_read_at === null ? null : (
          <Text>
            {t('standingApprovalDetail.stop.rule_read', { at: format.dateTime(paused.rule_read_at) })}
          </Text>
        )}
        <Text>{t('standingApprovalDetail.stop.only_person')}</Text>
        {detail.left_until === null ? (
          <Text>{t('standingApprovalDetail.stop.leave_hint')}</Text>
        ) : (
          <Text weight={600} anchor="left-until">
            {said({ ...detail.left_until, is_on: true })}
          </Text>
        )}
      </Stack>
    </Note>
  );
}

function Over({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const go = useGo();
  const { ended, declined_at, declined_by } = detail;
  if (detail.state === 'declined' && declined_at !== null) {
    const at = format.dateTime(declined_at);
    return (
      <Note
        title={
          declined_by === null
            ? t('standingApprovalDetail.over.declined', { at })
            : t('standingApprovalDetail.over.declined_by', { at, name: declined_by.name })
        }
        anchor="over"
      >
        {detail.decline_reason}
      </Note>
    );
  }
  if (ended === null) return null;
  const at = format.dateTime(ended.at);
  return (
    <Note
      title={
        ended.by === null
          ? t('standingApprovalDetail.over.ended', { at })
          : t('standingApprovalDetail.over.ended_by', { at, name: ended.by.name })
      }
      anchor="over"
    >
      <Stack gap={4}>
        {ended.reason === null ? null : <Text>{ended.reason}</Text>}
        {ended.replaced_by_id === null ? null : (
          <Link href={go.to('StandingApprovalDetail', { standing: ended.replaced_by_id })}>
            {t('standingApprovalDetail.over.replaced')}
          </Link>
        )}
      </Stack>
    </Note>
  );
}

export function Status({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const go = useGo();
  const said = useLeftWords();
  return (
    <>
      {detail.stopped_by === null ? null : (
        <Note
          state="foul"
          icon="pause"
          title={t('standingApprovalDetail.outbound.title', { what: detail.stopped_by })}
          anchor="stopped-by"
          actions={<Button label={t('standingApprovalDetail.control')} size="small" {...go.way('Control')} />}
        >
          {t('standingApprovalDetail.outbound.about')}
        </Note>
      )}
      {detail.no_longer_possible === null ? null : (
        <Note state="foul" title={t('standingApprovalDetail.possible.title')} anchor="no-longer-possible">
          <Stack gap={4}>
            <Text>{detail.no_longer_possible}</Text>
            <Text>{t('standingApprovalDetail.possible.about')}</Text>
          </Stack>
        </Note>
      )}
      {detail.paused === null || detail.state !== 'paused' ? null : (
        <Paused detail={detail} paused={detail.paused} />
      )}
      {detail.ends_soon ? (
        <Note
          state="magenta"
          title={t('standingApprovalDetail.soon.title', { day: format.day(detail.ends_at) })}
          anchor="ends-soon"
        >
          <Stack gap={4}>
            <Text>{t('standingApprovalDetail.soon.about')}</Text>
            {detail.left_until === null ? null : (
              <Text weight={600} anchor="left-until">
                {said({ ...detail.left_until, is_on: true })}
              </Text>
            )}
          </Stack>
        </Note>
      ) : null}
      <Over detail={detail} />
    </>
  );
}
