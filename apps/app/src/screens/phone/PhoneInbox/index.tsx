/** Inbox on a phone: `/inbox`. Chapter 18b section 6.5. */
import { replyKindWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import { PhonePage } from '@superseo/screens/shell';
import {
  Announce,
  Avatar,
  Button,
  Card,
  Chip,
  Empty,
  IconButton,
  List,
  ListGroup,
  ListRow,
  Mono,
  Note,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { CommunityReplies } from './parts/community.tsx';
import {
  beginning,
  groupNotes,
  isWaiting,
  type Kind,
  kindLooks,
  kinds,
  type Mailbox,
  type Thread,
  threadEvents,
  wordsOf,
} from './parts/inbox.ts';
import { ReplySheet } from './parts/sheet.tsx';

const { useReadPages, useParams, useGo } = screenHooks('PhoneInbox');

function chipOf(thread: Thread, t: ReturnType<typeof useWords>['t']) {
  if (thread.done.answered_under !== null) {
    return <Chip state="sea">{t('phoneInbox.chip.by_itself')}</Chip>;
  }
  if (thread.state === 'needs_reading') {
    return <Chip state="magenta">{t('phoneInbox.chip.needs_reading')}</Chip>;
  }
  if (thread.state === 'answer_waiting') {
    return <Chip state="magenta">{t('phoneInbox.chip.answer_waiting')}</Chip>;
  }
  if (thread.state === 'needs_answer') {
    return (
      <Chip state="magenta">
        {t(
          thread.answer !== null && thread.answer.check_state === 'passed'
            ? 'phoneInbox.chip.answer_ready'
            : 'phoneInbox.chip.needs_answer',
        )}
      </Chip>
    );
  }
  if (thread.state === 'handled') {
    return <Chip state="fair">{t('phoneInbox.chip.handled')}</Chip>;
  }
  if (thread.state === 'closed') {
    return <Chip state="plain">{t('phoneInbox.chip.closed')}</Chip>;
  }
  return <Chip state="plain">{t('phoneInbox.chip.awaiting_reply')}</Chip>;
}

function mailboxStopKey(mailbox: Mailbox) {
  if (mailbox.state === 'paused_itself') return 'phoneInbox.mailbox.stopped.paused_itself';
  if (mailbox.state === 'reconnect_needed') return 'phoneInbox.mailbox.stopped.reconnect';
  if (mailbox.platform_hold !== null) return 'phoneInbox.mailbox.stopped.hold';
  return null;
}

function PhoneInbox() {
  const { t, format, locale } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [told, setTold] = useState<string | null>(null);
  const selectedKind = params.kind ?? 'all';
  const mailboxes = useReadPages('outreach.mailbox_list', { limit: 50 }, { events: ['mailbox.*'] });
  useEveryPage(mailboxes);
  const list = useReadPages('thread.list', params.kind == null ? {} : { kinds: [params.kind] }, {
    events: [...threadEvents],
  });
  const noMailbox = mailboxes.state === 'ready' && mailboxes.items.length === 0;
  const stoppedMailboxes =
    mailboxes.state === 'ready' ? mailboxes.items.filter((mailbox) => mailboxStopKey(mailbox) !== null) : [];
  const counts = list.beside?.counts ?? null;
  const waiting =
    counts === null
      ? null
      : counts.by_state.needs_reading + counts.by_state.needs_answer + counts.by_state.answer_waiting;
  const handled = counts === null ? null : counts.by_state.handled;
  const noAnswer = counts === null ? null : counts.by_state.closed;

  const title =
    waiting === null
      ? t('screen.PhoneInbox')
      : waiting === 0
        ? t('phoneInbox.title.none')
        : t('phoneInbox.title.waiting', { count: waiting });
  const sub =
    counts === null
      ? undefined
      : [
          handled === null || handled === 0
            ? t('phoneInbox.sub.none_handled')
            : t('phoneInbox.sub.handled', { count: handled }),
          noAnswer !== null && noAnswer > 0 ? t('phoneInbox.sub.no_answer', { count: noAnswer }) : null,
        ]
          .filter((part): part is string => part !== null)
          .join(' ');

  const filterOptions = [
    { value: 'all', label: t('phoneInbox.filter.all'), anchor: 'filter-all' },
    ...kinds.map((kind) => ({
      value: kind,
      label: replyKindWord(locale, kind),
      count: counts === null ? undefined : format.number(counts.by_kind[kind]),
      anchor: `filter-${kind}`,
    })),
  ] as const;

  const grouped = (items: readonly Thread[]) => {
    const groups: { key: string; label: string; note: string; items: Thread[] }[] = [];
    const unsorted = items.filter((one) => one.reply?.reply_kind == null && isWaiting(one.state));
    if (unsorted.length > 0) {
      groups.push({
        key: 'unsorted',
        label: t('phoneInbox.group.unsorted'),
        note: t('phoneInbox.group.unsorted_note'),
        items: unsorted,
      });
    }
    for (const kind of kinds) {
      const matching = items.filter((one) => one.reply?.reply_kind === kind);
      if (matching.length > 0) {
        groups.push({
          key: kind,
          label: replyKindWord(locale, kind),
          note: t(groupNotes[kind]),
          items: matching,
        });
      }
    }
    const other = items.filter((one) => one.reply?.reply_kind == null && !isWaiting(one.state));
    if (other.length > 0) {
      groups.push({
        key: 'other',
        label: t('phoneInbox.group.other'),
        note: t('phoneInbox.group.other_note'),
        items: other,
      });
    }
    return groups;
  };

  return (
    <PhonePage
      title={title}
      sub={sub}
      trail={
        <IconButton
          icon="bell"
          kind="ghost"
          label={t('phoneInbox.bell')}
          href={go.to('PhoneNotifications')}
          anchor="bell"
        />
      }
    >
      <Announce>
        {told === null ? null : <Note state="fair" icon="check" title={told} anchor="told" />}
      </Announce>

      {noMailbox ? (
        <Note state="plain" title={t('phoneInbox.mailbox.none.title')} anchor="no-mailbox">
          {t('phoneInbox.mailbox.none.about')}
        </Note>
      ) : null}

      {stoppedMailboxes.map((mailbox) => {
        const stopKey = mailboxStopKey(mailbox);
        if (stopKey === null) return null;
        return (
          <Note
            key={mailbox.id}
            state="watch"
            title={t('phoneInbox.mailbox.stopped.title', { address: mailbox.address })}
            anchor={`mailbox-stopped-${mailbox.id}`}
          >
            {mailbox.state_reason ?? t(stopKey)}
          </Note>
        );
      })}

      <View testID="kind-filter" role="group" aria-label={t('phoneInbox.filter.label')}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, paddingVertical: 2 }}
        >
          {filterOptions.map((option) => {
            const on = option.value === selectedKind;
            const label =
              'count' in option && option.count !== undefined
                ? `${option.label} ${option.count}`
                : option.label;
            return (
              <Button
                key={option.value}
                label={label}
                size="small"
                kind={on ? 'ink' : 'plain'}
                pressed={on}
                anchor={option.anchor}
                onPress={() => {
                  setTold(null);
                  setParams({ kind: option.value === 'all' ? undefined : (option.value as Kind) });
                }}
              />
            );
          })}
        </ScrollView>
      </View>

      <ListReading
        read={list}
        empty={
          <Card anchor="inbox-empty">
            <Empty
              icon="mail"
              action={
                params.kind == null ? undefined : (
                  <Button
                    label={t('phoneInbox.filter.clear')}
                    size="small"
                    onPress={() => setParams({ kind: undefined })}
                    anchor="clear-filter"
                  />
                )
              }
            >
              {params.kind == null
                ? noMailbox
                  ? `${t('phoneInbox.mailbox.none.title')} ${t('phoneInbox.mailbox.none.about')}`
                  : `${t('phoneInbox.empty.title')} ${t('phoneInbox.empty.about')}`
                : t('phoneInbox.empty.filtered')}
            </Empty>
          </Card>
        }
      >
        {(items) => (
          <Card level={2} body="flush" anchor="threads" label={t('screen.PhoneInbox')}>
            <List label={t('screen.PhoneInbox')}>
              {grouped(items).map((group) => (
                <Stack key={group.key} gap={0}>
                  <ListGroup
                    label={group.label}
                    count={format.number(group.items.length)}
                    note={group.note}
                  />
                  {group.items.map((thread, index) => {
                    const who = thread.person?.name ?? thread.lead.name;
                    const outside =
                      thread.reply === null ? undefined : wordsOf(list.outside, thread.reply.message_id);
                    const checks = thread.answer?.checks ?? null;
                    return (
                      <ListRow
                        key={thread.id}
                        top
                        last={index === group.items.length - 1}
                        anchor={`thread-${thread.id}`}
                        lead={<Avatar name={who} size="small" />}
                        title={who}
                        href={go.to('PhoneReply', { thread: thread.id })}
                        meta={
                          <Row wrap gap={6}>
                            <Text size="small" tone="dim">
                              {thread.lead.name}
                            </Text>
                            <Mono size="tiny" tone="faint">
                              {format.dateTime(thread.reply?.at ?? thread.state_since)}
                            </Mono>
                            {thread.reply?.reply_kind == null ? null : (
                              <Chip state={kindLooks[thread.reply.reply_kind]}>
                                {replyKindWord(locale, thread.reply.reply_kind)}
                              </Chip>
                            )}
                          </Row>
                        }
                        trail={
                          <IconButton
                            icon="right"
                            kind="ghost"
                            size="small"
                            label={`${t('phoneInbox.row.preview')}: ${who}`}
                            onPress={() => {
                              setTold(null);
                              setPreviewId(thread.id);
                            }}
                            anchor={`preview-${thread.id}`}
                          />
                        }
                      >
                        <Stack gap={4}>
                          {outside === undefined ? null : <Outside text={beginning(outside)} short />}
                          <Row wrap gap={6}>
                            {chipOf(thread, t)}
                            {checks === null ? null : (
                              <Text size="tiny" tone="faint">
                                {t('phoneInbox.row.checks', checks)}
                              </Text>
                            )}
                            {thread.done.do_not_contact ? (
                              <Text size="tiny" tone="foul">
                                {t('phoneInbox.row.suppressed')}
                              </Text>
                            ) : null}
                            {thread.done.answered_under !== null ? (
                              <Text size="tiny" tone="dim">
                                {t('phoneInbox.row.answered_under')}
                              </Text>
                            ) : null}
                            {thread.done.held_until !== null ? (
                              <Text size="tiny" tone="dim">
                                {t('phoneInbox.row.held_until', {
                                  day: format.day(thread.done.held_until),
                                })}
                              </Text>
                            ) : null}
                          </Row>
                        </Stack>
                      </ListRow>
                    );
                  })}
                </Stack>
              ))}
            </List>
          </Card>
        )}
      </ListReading>

      <CommunityReplies />

      {previewId === null ? null : (
        <ReplySheet
          threadId={previewId}
          onClose={() => setPreviewId(null)}
          onDone={(message) => {
            setPreviewId(null);
            setTold(message);
          }}
        />
      )}
    </PhonePage>
  );
}

export default defineScreen('PhoneInbox', {
  Component: PhoneInbox,
  title: (t) => t('screen.PhoneInbox'),
});
