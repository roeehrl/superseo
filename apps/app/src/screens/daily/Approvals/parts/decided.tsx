/** What was decided, by whom, and what came of it. What left under a standing approval has no person. */
import { stateWord } from '@superseo/i18n';
import { ActButton } from '@superseo/screens/answer';
import type { Act } from '@superseo/screens/data';
import { type InputOf, screenHooks, useWords } from '@superseo/screens/define';
import { WentOutByItself } from '@superseo/screens/records';
import { Chip, Link, List, ListRow, Mono, Stack, Text } from '@superseo/ui';
import type { Listed, Summary } from './request.ts';

const { useGo } = screenHooks('Approvals');

const colour = {
  pending: 'magenta',
  approved: 'fair',
  used: 'fair',
  sent_back: 'watch',
  expired: 'plain',
  cancelled: 'plain',
  void: 'foul',
} as const satisfies Record<Listed['state'], 'plain' | 'fair' | 'watch' | 'foul' | 'magenta'>;

const separator = ' · ';
const channels = {
  app: 'approvals.channel.app',
  phone: 'approvals.channel.phone',
  approval_page: 'approvals.channel.page',
} as const satisfies Record<NonNullable<Listed['decided']>['channel'], string>;

/** What became of it, in the words of its state. */
function useBecame() {
  const { t, format } = useWords();
  return (request: Listed): readonly string[] => {
    const { state, decided, cancelled, expired_at, voided, refused, leaves_at, use_by, used_at } = request;
    const who = decided?.by?.name ?? t('approvals.somebody');
    return [
      ...(decided === null
        ? []
        : [
            [
              t(state === 'sent_back' ? 'approvals.decided.sent_back' : 'approvals.decided.approved', {
                name: who,
                at: format.dateTime(decided.at),
              }),
              t(channels[decided.channel]),
            ].join(separator),
          ]),
      ...(state !== 'approved' || leaves_at === null
        ? []
        : [t('approvals.decided.leaves', { at: format.dateTime(leaves_at) })]),
      ...(state !== 'approved' || use_by === null
        ? []
        : [t('approvals.decided.use_by', { at: format.dateTime(use_by) })]),
      ...(used_at === null ? [] : [t('approvals.decided.sent', { at: format.dateTime(used_at) })]),
      ...(cancelled === null
        ? []
        : [
            t('approvals.decided.cancelled', {
              at: format.dateTime(cancelled.at),
              reason: cancelled.reason,
            }),
          ]),
      ...(expired_at === null ? [] : [t('approvals.decided.expired', { at: format.dateTime(expired_at) })]),
      ...(voided === null ? [] : [t('approvals.decided.void', { at: format.dateTime(voided.at) })]),
      ...(refused === null
        ? []
        : [
            refused.reason === null
              ? t('approvals.decided.refused', { at: format.dateTime(refused.at) })
              : t('approvals.decided.refused_why', {
                  at: format.dateTime(refused.at),
                  reason: refused.reason,
                }),
          ]),
    ];
  };
}

/** Whether it was seen where it was posted, or was taken down there. */
function useSeen() {
  const { t, format } = useWords();
  return ({ seen_live_at, removed }: NonNullable<Listed['placement']>): string => {
    if (removed !== null)
      return removed.reason === null
        ? t('approvals.placed.removed', { at: format.dateTime(removed.at) })
        : t('approvals.placed.removed_why', { at: format.dateTime(removed.at), reason: removed.reason });
    return seen_live_at === null
      ? t('approvals.placed.not_seen')
      : t('approvals.placed.seen', { at: format.dateTime(seen_live_at) });
  };
}

export function DecidedRow({
  request,
  stop,
  last,
}: {
  request: Listed;
  stop: Act<unknown, InputOf<'main', 'approval.cancel'>>;
  last: boolean;
}) {
  const { t, locale } = useWords();
  const go = useGo();
  const becameOf = useBecame();
  const seenOf = useSeen();
  const { id, title, state, kind, standing_approval: standing, second_reader: reader, placement } = request;
  const isByItself = kind === 'standing' && standing !== null;
  const note = state === 'sent_back' ? request.decision_note : null;
  return (
    <ListRow
      anchor={`approval-${id}`}
      title={title}
      last={last}
      trail={
        <Stack gap={8}>
          <Chip state={colour[state]}>{stateWord(locale, 'approvals', state)}</Chip>
          {state === 'approved' ? (
            <ActButton
              act={stop}
              input={{ approval_id: id }}
              label={t('approvals.stop')}
              name={t('approvals.stop_one', { title })}
              size="small"
              icon="stop"
              anchor={`stop-${id}`}
              elsewhere
            />
          ) : null}
        </Stack>
      }
    >
      <Stack gap={4}>
        {isByItself ? <WentOutByItself standing={{ id: standing.id, name: standing.sentence }} /> : null}
        {becameOf(request).map((line) => (
          <Text key={line} size="small" tone="dim">
            {line}
          </Text>
        ))}
        {isByItself && reader !== null && reader.said !== 'not_run' ? (
          <Text size="small" tone="dim">
            {reader.reason === null
              ? t(reader.said === 'agreed' ? 'approvals.reader.agreed' : 'approvals.reader.disagreed')
              : t('approvals.reader.said', { reason: reader.reason })}
          </Text>
        ) : null}
        {note === null ? null : <Text size="small">{note}</Text>}
        <Mono size="tiny" tone="faint">
          {t('approvals.decided.fingerprint', { fingerprint: request.fingerprint })}
        </Mono>
        {placement === null ? null : (
          <>
            <Text size="small" tone={placement.removed === null ? 'dim' : 'watch'}>
              {seenOf(placement)}
            </Text>
            <Mono size="tiny" tone="faint">
              {placement.url}
            </Mono>
          </>
        )}
        <Link size="small" href={go.to('ApprovalDetail', { approval: id })}>
          {t('approvals.open_request')}
        </Link>
      </Stack>
    </ListRow>
  );
}

/** The 28 days in figures: how much was asked, where it was decided, how fast, and what needed nobody. */
export function DecidedFigures({ summary }: { summary: Summary }) {
  const { t, format } = useWords();
  const { asked, decided_by_channel: by, expired, minutes_to_decide: minutes, left_under_standing } = summary;
  const figures = [
    t('approvals.last.asked', { count: asked }),
    ...(by.app === 0 ? [] : [t('approvals.last.by_app', { count: by.app })]),
    ...(by.phone === 0 ? [] : [t('approvals.last.by_phone', { count: by.phone })]),
    ...(by.approval_page === 0 ? [] : [t('approvals.last.by_page', { count: by.approval_page })]),
    ...(expired === 0 ? [] : [t('approvals.last.expired', { count: expired })]),
  ];
  return (
    <Stack gap={4} pad={16} anchor="decided-figures">
      <Text size="small">{figures.join(separator)}</Text>
      {minutes === null ? null : (
        <Text size="small">
          {t('approvals.last.median', { time: format.duration(minutes * 60_000, 'short') })}
        </Text>
      )}
      <Text size="small" tone="dim">
        {t('approvals.last.standing', { count: left_under_standing })}
      </Text>
    </Stack>
  );
}

export function DecidedList({
  requests,
  label,
  stop,
}: {
  requests: readonly Listed[];
  label: string;
  stop: Act<unknown, InputOf<'main', 'approval.cancel'>>;
}) {
  return (
    <List label={label}>
      {requests.map((request, index) => (
        <DecidedRow key={request.id} request={request} stop={stop} last={index === requests.length - 1} />
      ))}
    </List>
  );
}
