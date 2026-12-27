/** What was decided, by whom, and what came of it. What left under a standing approval has no person. */
import { stateWord } from '@superseo/i18n';
import { ActButton } from '@superseo/screens/answer';
import type { Act } from '@superseo/screens/data';
import { type InputOf, screenHooks, useWords } from '@superseo/screens/define';
import { WentOutByItself } from '@superseo/screens/records';
import { Chip, Link, List, ListRow, Mono, Stack, Text } from '@superseo/ui';
import type { Listed } from './request.ts';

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
            t(state === 'sent_back' ? 'approvals.decided.sent_back' : 'approvals.decided.approved', {
              name: who,
              at: format.dateTime(decided.at),
            }),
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
        {placement === null ? null : (
          <Mono size="tiny" tone="faint">
            {placement.url}
          </Mono>
        )}
        <Link size="small" href={go.to('ApprovalDetail', { approval: id })}>
          {t('approvals.open_request')}
        </Link>
      </Stack>
    </ListRow>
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
