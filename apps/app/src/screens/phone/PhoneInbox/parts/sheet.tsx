/** Quick-view sheet for one reply using `thread.get`, `thread.kind_set`, and `thread.close`. Chapter 18b section 6.5. */
import { replyKindWord } from '@superseo/i18n';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import { Button, Chip, Modal, Row, Stack, Text } from '@superseo/ui';
import { kindLooks, kinds, threadEvents, threadReads, wordsOf } from './inbox.ts';

const { useRead, useAct, useGo } = screenHooks('PhoneInbox');

export function ReplySheet({
  threadId,
  onClose,
  onDone,
}: {
  threadId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const read = useRead('thread.get', { thread_id: threadId }, { events: [...threadEvents] });
  const sort = useAct('thread.kind_set', {
    refresh: [...threadReads],
    onDone: ({ kind }) =>
      onDone(
        t('phoneInbox.sheet.kind_done', {
          kind: kind === null ? t('phoneInbox.row.unsorted') : replyKindWord(locale, kind),
        }),
      ),
  });
  const close = useAct('thread.close', {
    refresh: [...threadReads],
    onDone: () => onDone(t('phoneInbox.sheet.close_done')),
  });
  useHold('dialog', true);

  return (
    <Modal
      open
      size="small"
      title={t('phoneInbox.sheet.title')}
      closeLabel={t('phoneInbox.sheet.close')}
      onClose={onClose}
      anchor="reply-sheet"
    >
      <Reading read={read}>
        {(thread) => {
          const latest = thread.messages.findLast((one) => one.direction === 'inbound') ?? null;
          const said = latest === null ? undefined : wordsOf(read.outside, latest.id);
          const currentKind = thread.reply?.reply_kind ?? null;
          return (
            <Stack gap={12}>
              <Row justify="spread" wrap gap={8}>
                <Stack gap={0}>
                  <Text weight={600}>{thread.person?.name ?? thread.lead.name}</Text>
                  <Text size="small" tone="dim">
                    {thread.lead.name}
                  </Text>
                </Stack>
                {currentKind === null ? (
                  <Chip state="watch">{t('phoneInbox.row.unsorted')}</Chip>
                ) : (
                  <Chip state={kindLooks[currentKind]}>{replyKindWord(locale, currentKind)}</Chip>
                )}
              </Row>

              {latest === null ? (
                <Text tone="faint">{t('phoneInbox.sheet.no_messages')}</Text>
              ) : latest.is_gone ? (
                <Text tone="faint">{t('phoneInbox.sheet.gone')}</Text>
              ) : said === undefined ? (
                <Text tone="faint">{t('phoneInbox.sheet.unavailable')}</Text>
              ) : (
                <Stack gap={4}>
                  <Text size="tiny" tone="faint">
                    {`${t('phoneInbox.sheet.from', {
                      name: thread.person?.name ?? thread.lead.name,
                    })} · ${format.dateTime(latest.happened_at)}`}
                  </Text>
                  <Outside text={said} anchor="sheet-message" />
                </Stack>
              )}

              {thread.state === 'closed' ? null : (
                <Stack gap={8}>
                  <Text size="small" tone="faint">
                    {t('phoneInbox.sheet.kind_title')}
                  </Text>
                  <Row wrap gap={6}>
                    {kinds
                      .filter((one) => one !== currentKind)
                      .map((one) => (
                        <ActButton
                          key={one}
                          act={sort}
                          input={{ thread_id: thread.id, kind: one }}
                          label={replyKindWord(locale, one)}
                          size="small"
                          elsewhere
                          anchor={`sheet-kind-${one}`}
                        />
                      ))}
                  </Row>
                </Stack>
              )}

              <ActAnswer act={sort} label={t('phoneInbox.sheet.kind_title')} />
              <ActAnswer act={close} label={t('phoneInbox.sheet.close_thread')} />

              <Row wrap justify="spread" gap={8}>
                {thread.state === 'closed' ? null : (
                  <ActButton
                    act={close}
                    input={{ thread_id: thread.id }}
                    label={t('phoneInbox.sheet.close_thread')}
                    kind="ghost"
                    size="small"
                    elsewhere
                    anchor="sheet-close-thread"
                  />
                )}
                <Button
                  label={t('phoneInbox.sheet.open_full')}
                  kind="primary"
                  size="small"
                  href={go.to('PhoneReply', { thread: thread.id })}
                  anchor="sheet-open-full"
                />
              </Row>
            </Stack>
          );
        }}
      </Reading>
    </Modal>
  );
}
