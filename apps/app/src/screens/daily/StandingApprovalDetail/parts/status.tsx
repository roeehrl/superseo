/** What stops it now, how it ended, and what a person has to know before they read on. */
import { standingKindWord } from '@superseo/i18n';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Button, Facts, Link, Note, Stack, Text } from '@superseo/ui';
import { LeaveUntil, type LeaveWords } from '../../StandingApprovals/parts/leave.tsx';
import { type Detail, refresh } from './detail.ts';

const { useAct, useGo } = screenHooks('StandingApprovalDetail');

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

function useLeaveWords(detail: Detail): LeaveWords {
  const { t, locale } = useWords();
  const title = standingKindWord(locale, detail.kind);
  return {
    open: t('standingApprovalDetail.leave.open'),
    open_of: t('standingApprovalDetail.leave.open_of', { title }),
    end: t('standingApprovalDetail.leave.end'),
    end_of: t('standingApprovalDetail.leave.end_of', { title }),
    day: t('standingApprovalDetail.leave.day'),
    about: t('standingApprovalDetail.leave.about'),
    needs_day: t('standingApprovalDetail.leave.needs_day'),
    send: t('standingApprovalDetail.leave.do'),
    done: (day) => t('standingApprovalDetail.leave.done', { day }),
    ended: t('standingApprovalDetail.leave.ended'),
    hint: t('standingApprovalDetail.stop.leave_hint'),
  };
}

function Paused({
  detail,
  paused,
  snooze,
}: {
  detail: Detail;
  paused: NonNullable<Detail['paused']>;
  snooze: ReturnType<typeof useAct<'notification.snooze'>>;
}) {
  const { t, format, locale } = useWords();
  const cause = useCause(detail);
  const leaveWords = useLeaveWords(detail);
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
        <LeaveUntil
          id={detail.id}
          notice={detail.notice}
          leftUntil={detail.left_until}
          title={standingKindWord(locale, detail.kind)}
          snooze={snooze}
          words={leaveWords}
        />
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

function RunsAloneEffect({ runsAlone }: { runsAlone: NonNullable<Detail['runs_alone']> }) {
  const { t, format } = useWords();
  const describe = (side: NonNullable<Detail['runs_alone']>['if_given']) => {
    const first = side.stopped
      ? t('standingApprovalDetail.runs_alone.stopped')
      : side.until === null
        ? t('standingApprovalDetail.runs_alone.no_end')
        : format.day(side.until);
    if (side.product_until === null || side.product_until === side.until) return first;
    return `${first} · ${t('standingApprovalDetail.runs_alone.product', { day: format.day(side.product_until) })}`;
  };
  const givenText = describe(runsAlone.if_given);
  const declinedText = describe(runsAlone.if_declined);
  const isSame = givenText === declinedText;
  return (
    <Note title={t('standingApprovalDetail.runs_alone.title')} anchor="runs-alone">
      <Facts
        items={[
          {
            key: 'given',
            term: t('standingApprovalDetail.runs_alone.if_given'),
            value: isSame
              ? t('standingApprovalDetail.runs_alone.same_given', { date: givenText })
              : givenText,
          },
          {
            key: 'declined',
            term: t('standingApprovalDetail.runs_alone.if_declined'),
            value: isSame
              ? t('standingApprovalDetail.runs_alone.same_declined', { date: declinedText })
              : declinedText,
          },
        ]}
      />
    </Note>
  );
}

export function Status({ detail }: { detail: Detail }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const snooze = useAct('notification.snooze', { refresh });
  const leaveWords = useLeaveWords(detail);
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
        <Paused detail={detail} paused={detail.paused} snooze={snooze} />
      )}
      {detail.ends_soon ? (
        <Note
          state="magenta"
          title={t('standingApprovalDetail.soon.title', { day: format.day(detail.ends_at) })}
          anchor="ends-soon"
        >
          <Stack gap={4}>
            <Text>{t('standingApprovalDetail.soon.about')}</Text>
            <LeaveUntil
              id={detail.id}
              notice={detail.notice}
              leftUntil={detail.left_until}
              title={standingKindWord(locale, detail.kind)}
              snooze={snooze}
              words={leaveWords}
            />
          </Stack>
        </Note>
      ) : null}
      {detail.runs_alone === null ? null : <RunsAloneEffect runsAlone={detail.runs_alone} />}
      <Over detail={detail} />
    </>
  );
}
