/** All sequences table with filters, release tags, progress, totals, and draft delete act. */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { useStandingName } from '@superseo/screens/records';
import {
  Button,
  Chip,
  type Column,
  Empty,
  Link,
  Note,
  Progress,
  Row,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { leadKindWords, type Sequence, type StandingItem, sequenceStateTone } from './shared.ts';

const { useAct, useGo } = screenHooks('Sequences');

export function SequencesTable({
  list,
  standings,
  allLoaded,
  hasFilters,
  onClearFilters,
  onNew,
}: {
  list: ReadPages<DataOf<'main', 'outreach.sequence_list'>>;
  standings: readonly StandingItem[];
  allLoaded: boolean;
  hasFilters: boolean;
  onClearFilters: () => void;
  onNew: () => void;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const standingName = useStandingName();
  const remove = useAct('outreach.sequence_delete', {
    refresh: ['outreach.sequence_list', 'outreach.mailbox_list'],
  });

  const items = list.items;
  const standingById = new Map(standings.map((st) => [st.id, st]));
  const totalPeople = items.reduce((sum, s) => sum + s.people.all, 0);
  const totalSent = items.reduce((sum, s) => sum + s.messages.sent, 0);
  const totalReplied = items.reduce((sum, s) => sum + s.replied, 0);
  const totalBounced = items.reduce((sum, s) => sum + s.messages.bounced, 0);
  const totalUnsub = items.reduce((sum, s) => sum + s.unsubscribed, 0);

  const columns: readonly Column<Sequence>[] = [
    {
      key: 'sequence',
      head: t('sequences.table.col.sequence'),
      share: 2.4,
      text: (row) => row.name,
      cell: (row) => (
        <Stack gap={2}>
          <Link href={go.to('SequenceDetail', { sequence: row.id })}>
            <Text size="body" weight={600}>
              {row.name}
            </Text>
          </Link>
          <Text size="tiny" tone="faint">
            {[
              row.audience?.name ?? t(leadKindWords[row.lead_kind]),
              row.mailbox?.address ?? t('sequences.table.no_mailbox'),
            ].join(' · ')}
          </Text>
          {row.state !== 'draft' && row.release ? (
            <Row wrap gap={4}>
              {row.release.kind === 'standing' && row.release.standing_approval ? (
                <Link
                  href={go.to('StandingApprovalDetail', {
                    standing: row.release.standing_approval.id,
                  })}
                >
                  <Tag look="shallows">
                    {(() => {
                      const found = standingById.get(row.release.standing_approval.id);
                      const day = format.day(row.release.standing_approval.ends_at);
                      return found
                        ? t('sequences.table.release.standing_named', {
                            name: standingName(found),
                            day,
                          })
                        : t('sequences.table.release.standing', { day });
                    })()}
                  </Tag>
                </Link>
              ) : row.release.approved ? (
                <Tag>{t('sequences.table.release.once')}</Tag>
              ) : (
                <Tag look="land">{t('sequences.table.release.waiting')}</Tag>
              )}
            </Row>
          ) : null}
        </Stack>
      ),
    },
    {
      key: 'state',
      head: t('sequences.table.col.state'),
      share: 1.7,
      text: (row) => stateWord(locale, 'sequences', row.state),
      cell: (row) => {
        const planned = row.messages.sent + row.messages.planned;
        const share = planned > 0 ? row.messages.sent / planned : 0;
        return (
          <Stack gap={4}>
            <Row>
              <Chip state={sequenceStateTone[row.state]}>{stateWord(locale, 'sequences', row.state)}</Chip>
            </Row>
            {row.state === 'running' && planned > 0 ? (
              <Progress
                label={t('sequences.table.progress_label', { name: row.name })}
                share={share}
                value={t('sequences.table.release.progress', {
                  sent: format.number(row.messages.sent),
                  total: format.number(planned),
                })}
                state="fair"
              />
            ) : null}
            {row.state_reason ? (
              <Text size="tiny" tone="dim">
                {row.state_reason}
              </Text>
            ) : null}
          </Stack>
        );
      },
    },
    {
      key: 'people',
      head: t('sequences.table.col.people'),
      numeric: true,
      share: 0.7,
      cell: (row) => format.number(row.people.all),
    },
    {
      key: 'steps',
      head: t('sequences.table.col.steps'),
      numeric: true,
      share: 0.6,
      cell: (row) => format.number(row.steps),
    },
    {
      key: 'sent',
      head: t('sequences.table.col.sent'),
      numeric: true,
      share: 0.7,
      cell: (row) => (row.messages.sent > 0 ? format.number(row.messages.sent) : '—'),
    },
    {
      key: 'replied',
      head: t('sequences.table.col.replied'),
      numeric: true,
      share: 0.7,
      cell: (row) => (row.replied > 0 ? format.number(row.replied) : '—'),
    },
    {
      key: 'bounced',
      head: t('sequences.table.col.bounced'),
      numeric: true,
      share: 0.7,
      cell: (row) => (row.messages.bounced > 0 ? format.number(row.messages.bounced) : '—'),
    },
    {
      key: 'unsubscribed',
      head: t('sequences.table.col.unsubscribed'),
      numeric: true,
      share: 1.0,
      cell: (row) => (row.unsubscribed > 0 ? format.number(row.unsubscribed) : '—'),
    },
    {
      key: 'caps',
      head: t('sequences.table.col.caps'),
      share: 1.3,
      text: (row) => t('sequences.table.cap_day', { count: row.cap_per_day }),
      cell: (row) => (
        <Stack gap={2}>
          <Text size="small" weight={600}>
            {t('sequences.table.cap_day', { count: row.cap_per_day })}
          </Text>
          <Text size="tiny" tone="faint">
            {row.not_before && row.not_after
              ? t('sequences.table.dates', {
                  from: format.day(row.not_before),
                  to: format.day(row.not_after),
                })
              : row.not_before
                ? t('sequences.table.from', { day: format.day(row.not_before) })
                : row.not_after
                  ? t('sequences.table.until', { day: format.day(row.not_after) })
                  : t('sequences.table.no_dates')}
          </Text>
        </Stack>
      ),
    },
    {
      key: 'actions',
      head: t('sequences.table.col.actions'),
      quiet: true,
      share: 1.3,
      text: (row) =>
        row.state === 'waiting_for_approval'
          ? t('sequences.review')
          : row.state === 'paused_itself'
            ? t('sequences.look')
            : t('sequences.open'),
      cell: (row) => (
        <Row gap={4} wrap>
          {row.state === 'waiting_for_approval' && row.release ? (
            <Button
              label={t('sequences.review')}
              name={t('sequences.review_one', { name: row.name })}
              size="small"
              href={go.to('ApprovalDetail', { approval: row.release.approval_id })}
              anchor={`review-${row.id}`}
            />
          ) : row.state === 'paused_itself' ? (
            <Button
              label={t('sequences.look')}
              name={t('sequences.look_one', { name: row.name })}
              size="small"
              href={go.to('Mailboxes', row.mailbox ? { mailbox: row.mailbox.id } : {})}
              anchor={`look-${row.id}`}
            />
          ) : (
            <Button
              label={t('sequences.open')}
              name={t('sequences.open_one', { name: row.name })}
              size="small"
              href={go.to('SequenceDetail', { sequence: row.id })}
              anchor={`open-${row.id}`}
            />
          )}
          {row.state === 'draft' ? (
            <ActButton
              act={remove}
              input={{ sequence_id: row.id }}
              label={t('sequences.delete')}
              name={t('sequences.delete_one', { name: row.name })}
              size="small"
              kind="ghost"
              anchor={`delete-${row.id}`}
              elsewhere
            />
          ) : null}
        </Row>
      ),
    },
  ];

  const totals =
    allLoaded && items.length > 0
      ? {
          sequence: t('sequences.table.totals'),
          people: format.number(totalPeople),
          sent: format.number(totalSent),
          replied: format.number(totalReplied),
          bounced: format.number(totalBounced),
          unsubscribed: format.number(totalUnsub),
        }
      : undefined;

  return (
    <Stack gap={12}>
      <ActAnswer act={remove} label={t('sequences.delete')} />
      <ListReading
        read={list}
        empty={
          <Empty
            icon="send"
            action={
              hasFilters ? (
                <Button label={t('sequences.clear_filters')} onPress={onClearFilters} />
              ) : (
                <Button label={t('sequences.new_sequence')} kind="ink" onPress={onNew} />
              )
            }
          >
            {t(hasFilters ? 'sequences.table.empty_filtered' : 'sequences.table.empty')}
          </Empty>
        }
      >
        {(rows) => (
          <Stack gap={12}>
            <Table
              label={t('sequences.table.label')}
              columns={columns}
              rows={rows}
              keyOf={(row) => row.id}
              anchorOf={(row) => `sequence-${row.id}`}
              totals={totals}
              minWidth={1020}
            />
            {!allLoaded && items.length > 0 ? (
              <Text size="tiny" tone="faint">
                {t('sequences.table.totals_loading')}
              </Text>
            ) : null}
            <Note title={t('sequences.table.footer')} />
          </Stack>
        )}
      </ListReading>
    </Stack>
  );
}
