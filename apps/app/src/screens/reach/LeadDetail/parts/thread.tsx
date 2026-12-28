/** Suggested next step and mail thread cards on LeadDetail. Chapter 18a section 11.4. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Field,
  Input,
  List,
  ListRow,
  Note,
  Row,
  Select,
  Stack,
  Tag,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { type LeadFull, type MailThreadFull, replyWords } from './shared.ts';

const { useAct, useGo } = screenHooks('LeadDetail');

export function NextStepAndThread({
  lead,
  threadId,
  threadRead,
  onSelectThread,
}: {
  lead: LeadFull;
  threadId: string | null;
  threadRead: Read<MailThreadFull>;
  onSelectThread?: (id: string) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const [editing, setEditing] = useState(false);
  const [draftBody, setDraftBody] = useState('');
  const [draftNote, setDraftNote] = useState('');

  useHold('dirty', editing && (draftBody.trim() !== '' || draftNote.trim() !== ''));

  const draftAct = useAct('thread.reply_draft', {
    refresh: ['thread.get', 'lead.get'],
    onDone: () => {
      setEditing(false);
      setDraftNote('');
    },
  });

  const draftData = draftAct.now.state === 'ok' ? draftAct.now.data : null;
  const activeThread = threadRead.state === 'ready' ? threadRead.data : null;
  const standingApprovalId = activeThread?.answer?.request?.standing_approval_id ?? null;
  const waitsForPerson = lead.waits !== null || activeThread?.answer?.request?.state === 'pending';

  const headerChip = lead.do_not_contact ? (
    <Chip state="foul">{t('leadDetail.next.dnc')}</Chip>
  ) : standingApprovalId !== null ? (
    <Button
      label={t('leadDetail.next.standing')}
      size="small"
      kind="ghost"
      href={go.to('StandingApprovalDetail', { standing: standingApprovalId })}
    />
  ) : waitsForPerson ? (
    <Chip state="magenta">{t('leadDetail.next.waits')}</Chip>
  ) : activeThread?.answer != null ? (
    <Chip state="plain">{t('leadDetail.next.draft_ready')}</Chip>
  ) : (
    <Chip state="plain">{t('leadDetail.next.idle')}</Chip>
  );

  return (
    <Stack gap={16}>
      <Card
        level={2}
        title={t('leadDetail.next.title')}
        anchor="next-step"
        actions={headerChip}
        footer={t('leadDetail.next.footer')}
      >
        <Stack gap={12}>
          {lead.threads.length > 1 && threadId !== null && onSelectThread !== undefined ? (
            <Field label={t('leadDetail.next.thread_picker')}>
              <Select
                value={threadId}
                onChange={onSelectThread}
                options={lead.threads.map((th) => ({
                  value: th.id,
                  label: th.subject ?? t('leadDetail.next.thread_untitled', { count: th.messages }),
                }))}
                closeLabel={t('leadDetail.cancel')}
              />
            </Field>
          ) : null}
          {lead.next_step === null ? null : (
            <Row wrap gap={8}>
              <Text weight={600}>{t('leadDetail.next.planned', { text: lead.next_step.text })}</Text>
              {lead.next_step.due === null ? null : (
                <Text size="small" tone="faint">
                  {t('leadDetail.next.due', { day: format.day(lead.next_step.due) })}
                </Text>
              )}
            </Row>
          )}
          {threadId === null ? (
            <Text size="small" tone="dim">
              {t('leadDetail.next.none_body')}
            </Text>
          ) : (
            <Reading read={threadRead}>
              {(thread) => (
                <Stack gap={12}>
                  {thread.answer !== null ? (
                    <Stack gap={8}>
                      <Row wrap gap={8}>
                        {thread.answer.request?.standing_approval_id != null ? (
                          <Button
                            label={t('leadDetail.next.standing')}
                            size="small"
                            kind="ghost"
                            href={go.to('StandingApprovalDetail', {
                              standing: thread.answer.request.standing_approval_id,
                            })}
                          />
                        ) : (
                          <Chip state="magenta">{t('leadDetail.next.waits')}</Chip>
                        )}
                        <Text size="small" tone="dim">
                          {t('leadDetail.next.words', { count: thread.answer.words })}
                        </Text>
                        <Tag>
                          {t('leadDetail.next.checks', {
                            passed: format.number(thread.answer.checks.passed),
                            of: format.number(thread.answer.checks.of),
                          })}
                        </Tag>
                      </Row>
                      {thread.answer_text === null ? null : <Text>{thread.answer_text}</Text>}
                    </Stack>
                  ) : (
                    <Text size="small" tone="dim">
                      {t('leadDetail.next.none_title')}
                    </Text>
                  )}

                  <Row wrap gap={8}>
                    <Button
                      label={t('leadDetail.next.open_inbox')}
                      kind="primary"
                      size="small"
                      href={go.to('Inbox', { thread: thread.id })}
                    />
                    <Button
                      label={t('leadDetail.next.edit_reply')}
                      size="small"
                      anchor="open-reply-draft"
                      onPress={() => {
                        setDraftBody(thread.answer_text ?? '');
                        setEditing((open) => !open);
                      }}
                    />
                  </Row>

                  {editing ? (
                    <Stack gap={8}>
                      <Field label={t('leadDetail.next.reply_body')}>
                        <Textarea
                          value={draftBody}
                          onChange={setDraftBody}
                          rows={4}
                          anchor="reply-draft-body"
                        />
                      </Field>
                      <Field label={t('leadDetail.next.reply_note')}>
                        <Input value={draftNote} onChange={setDraftNote} anchor="reply-draft-note" />
                      </Field>
                      <Row gap={8}>
                        <ActButton
                          act={draftAct}
                          input={{
                            thread_id: thread.id,
                            ...(draftBody.trim() === '' ? {} : { body: draftBody.trim() }),
                            ...(draftNote.trim() === '' ? {} : { note: draftNote.trim() }),
                          }}
                          label={t('leadDetail.next.reply_submit')}
                          kind="ink"
                          size="small"
                          anchor="reply-draft-submit"
                        />
                        <Button
                          label={t('leadDetail.cancel')}
                          size="small"
                          kind="ghost"
                          onPress={() => setEditing(false)}
                        />
                      </Row>
                    </Stack>
                  ) : null}

                  <ActAnswer
                    act={draftAct}
                    label={t('leadDetail.next.reply_submit')}
                    done={
                      draftData?.draft_id === null
                        ? t('leadDetail.next.reply_run')
                        : t('leadDetail.next.reply_done')
                    }
                  />
                </Stack>
              )}
            </Reading>
          )}
        </Stack>
      </Card>

      <Card
        level={2}
        title={t('leadDetail.thread.title')}
        body="flush"
        actions={
          threadId === null ? undefined : (
            <Button
              label={t('leadDetail.thread.open_inbox')}
              size="small"
              kind="ghost"
              href={go.to('Inbox', { thread: threadId })}
            />
          )
        }
        footer={t('leadDetail.thread.footer')}
      >
        {threadId === null ? (
          <Empty icon="inbox">{t('leadDetail.thread.empty')}</Empty>
        ) : (
          <Reading read={threadRead}>
            {(thread) =>
              thread.messages.length === 0 ? (
                <Empty icon="inbox">{t('leadDetail.thread.empty')}</Empty>
              ) : (
                <List label={t('leadDetail.thread.title')}>
                  {thread.messages.map((msg, idx) => {
                    const outside = threadRead.outside.find((entry) => entry.source === `mail ${msg.id}`);
                    return (
                      <ListRow
                        key={msg.id}
                        anchor={`message-${msg.id}`}
                        title={
                          msg.from_address ??
                          (msg.direction === 'outbound'
                            ? t('leadDetail.thread.outbound')
                            : t('leadDetail.thread.inbound'))
                        }
                        top
                        last={idx === thread.messages.length - 1}
                        meta={
                          <Row wrap gap={8}>
                            <Tag>
                              {msg.direction === 'outbound'
                                ? msg.step !== null
                                  ? t('leadDetail.thread.step', { step: format.number(msg.step) })
                                  : t('leadDetail.thread.outbound')
                                : t('leadDetail.thread.inbound')}
                            </Tag>
                            {msg.reply_kind === null ? null : (
                              <Chip state={msg.reply_kind === 'interested' ? 'fair' : 'watch'}>
                                {t('leadDetail.thread.sorted', { kind: t(replyWords[msg.reply_kind]) })}
                              </Chip>
                            )}
                            {msg.confidence === null ? null : (
                              <Text size="tiny" tone="faint">
                                {t('leadDetail.thread.confidence', {
                                  value: format.number(msg.confidence, { maximumFractionDigits: 2 }),
                                })}
                              </Text>
                            )}
                            <Text size="tiny" face="mono" tone="faint">
                              {format.dateTime(msg.happened_at)}
                            </Text>
                          </Row>
                        }
                      >
                        <Col gap={6}>
                          {msg.is_gone ? (
                            <Text size="small" tone="faint">
                              {t('leadDetail.thread.gone')}
                            </Text>
                          ) : msg.direction === 'inbound' ? (
                            outside !== undefined ? (
                              <Outside text={outside} />
                            ) : (
                              <Text size="small" tone="faint">
                                {t('leadDetail.thread.no_outside')}
                              </Text>
                            )
                          ) : (
                            <Text size="small">{msg.text ?? ''}</Text>
                          )}
                          {msg.is_cut ? <Note state="plain">{t('leadDetail.thread.cut')}</Note> : null}
                        </Col>
                      </ListRow>
                    );
                  })}
                </List>
              )
            }
          </Reading>
        )}
      </Card>
    </Stack>
  );
}
