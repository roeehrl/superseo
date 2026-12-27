/** Reply to a lead on a phone: `/inbox/:thread`. Chapter 18b section 6.6. */
import { replyKindWord, stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Outside, type OutsideText } from '@superseo/screens/records';
import { PhonePage } from '@superseo/screens/shell';
import {
  Announce,
  Button,
  Card,
  Chip,
  IconButton,
  Link,
  Note,
  Prose,
  Row,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { AnswerCard } from './parts/answer.tsx';
import { MoreSheet } from './parts/more.tsx';
import {
  details,
  type FullThread,
  isWarned,
  kindLooks,
  kinds,
  type Message,
  replyEvents,
  replyReads,
  wordsOf,
} from './parts/reply.ts';
import { Foot, Sent, useSending } from './parts/send.tsx';

const { useRead, useAct, useParams, useGo } = screenHooks('PhoneReply');

function OurMessage({ message }: { message: Message }) {
  const { t, format } = useWords();
  const [open, setOpen] = useState(false);
  return (
    <Card level={2} body="tight" anchor={`message-${message.id}`}>
      <Row justify="spread" wrap gap={8}>
        <Text size="small" weight={600}>
          {message.step === null
            ? t('phoneReply.message.our', { at: format.dateTime(message.happened_at) })
            : t('phoneReply.message.our_step', {
                step: message.step,
                at: format.dateTime(message.happened_at),
              })}
        </Text>
        {message.text === null || message.is_gone ? null : (
          <Button
            label={t(open ? 'phoneReply.message.hide' : 'phoneReply.message.show')}
            kind="ghost"
            size="small"
            onPress={() => setOpen(!open)}
            anchor={`toggle-${message.id}`}
          />
        )}
      </Row>
      {message.is_gone ? (
        <Text size="small" tone="faint">
          {t('phoneReply.message.gone')}
        </Text>
      ) : open && message.text !== null ? (
        <Stack gap={4}>
          <Prose>{message.text}</Prose>
          {message.is_cut ? (
            <Text size="tiny" tone="faint">
              {t('phoneReply.message.cut')}
            </Text>
          ) : null}
        </Stack>
      ) : null}
    </Card>
  );
}

function TheirMessage({
  message,
  text,
  name,
}: {
  message: Message;
  text: OutsideText | undefined;
  name: string | null;
}) {
  const { t, format } = useWords();
  return (
    <Stack gap={4} anchor={`message-${message.id}`}>
      <Text size="tiny" tone="faint">
        {name === null
          ? t('phoneReply.message.their_unknown', { at: format.dateTime(message.happened_at) })
          : t('phoneReply.message.their', { name, at: format.dateTime(message.happened_at) })}
      </Text>
      {message.is_gone || text === undefined || text.text === '' ? (
        <Text size="small" tone="faint">
          {t('phoneReply.message.gone')}
        </Text>
      ) : (
        <Outside text={text} />
      )}
      {message.is_cut ? (
        <Text size="tiny" tone="faint">
          {t('phoneReply.message.cut')}
        </Text>
      ) : null}
    </Stack>
  );
}

function KindBar({ thread }: { thread: FullThread }) {
  const { t, format, locale } = useWords();
  const sort = useAct('thread.kind_set', { refresh: [...replyReads] });
  const reply = thread.reply;
  if (reply === null) return null;
  const kind = reply.reply_kind;
  const word = kind === null ? '' : replyKindWord(locale, kind);
  const explanation =
    kind === null || reply.sorted_by === null
      ? t('phoneReply.kind.none')
      : reply.sorted_by === 'header_rule'
        ? t('phoneReply.kind.header_rule', { kind: word })
        : reply.sorted_by === 'person'
          ? reply.sorted?.by?.name != null
            ? t('phoneReply.kind.person', { name: reply.sorted.by.name, kind: word })
            : t('phoneReply.kind.person_unknown', { kind: word })
          : reply.confidence !== null
            ? t('phoneReply.kind.model', { kind: word, share: format.percent(reply.confidence) })
            : t('phoneReply.kind.model_no_confidence', { kind: word });

  return (
    <Stack gap={8} anchor="kind-bar">
      <Row wrap gap={8} align="center">
        <Text size="small">{explanation}</Text>
        {kind === null ? null : <Chip state={kindLooks[kind]}>{word}</Chip>}
        {reply.reply_detail === null ? null : <Tag>{t(details[reply.reply_detail])}</Tag>}
      </Row>
      {isWarned(reply) ? (
        <Note state="foul" anchor="warned">
          {t('phoneReply.kind.warns')}
        </Note>
      ) : null}
      {thread.done.do_not_contact ? (
        <Note state="foul" anchor="do-not-contact">
          {t('phoneReply.kind.do_not_contact')}
        </Note>
      ) : null}
      {kind === null && thread.state !== 'closed' ? (
        <Stack gap={6}>
          <Row wrap gap={6}>
            {kinds.map((one) => (
              <ActButton
                key={one}
                act={sort}
                input={{ thread_id: thread.id, kind: one }}
                label={replyKindWord(locale, one)}
                size="small"
                elsewhere
                anchor={`pick-kind-${one}`}
              />
            ))}
          </Row>
          <ActAnswer act={sort} label={t('phoneReply.kind.change')} />
        </Stack>
      ) : null}
    </Stack>
  );
}

function PhoneReply() {
  const { t, locale } = useWords();
  const [params] = useParams();
  const go = useGo();
  const [isEditing, setEditing] = useState(false);
  const [isMoreOpen, setMoreOpen] = useState(false);
  const [told, setTold] = useState<string | null>(null);

  const threadRead = useRead('thread.get', { thread_id: params.thread }, { events: [...replyEvents] });
  const thread = threadRead.state === 'ready' ? threadRead.data : null;

  const leadRead = useRead('lead.get', thread === null ? null : { lead_id: thread.lead_id }, {
    events: ['lead.*'],
  });
  const lead = leadRead.state === 'ready' ? leadRead.data : null;

  const approvalId = thread?.answer?.request?.id ?? null;
  const approvalRead = useRead('approval.get', approvalId === null ? null : { approval_id: approvalId }, {
    events: ['approval.*'],
  });
  const approval = approvalRead.state === 'ready' ? approvalRead.data : null;
  const sending = useSending();

  const who = thread?.person?.name ?? thread?.lead.name ?? null;
  const title = who === null ? t('phoneReply.title.default') : t('phoneReply.title.person', { name: who });
  const stage = lead?.stage ?? thread?.lead.stage ?? null;
  const sub =
    thread === null || stage === null
      ? undefined
      : t('phoneReply.meta.lead', {
          name: thread.lead.name,
          stage: stateWord(locale, 'leads', stage),
        });

  return (
    <PhonePage
      title={title}
      sub={sub}
      trail={
        thread === null ? undefined : (
          <IconButton
            icon="more"
            kind="ghost"
            label={t('phoneReply.more')}
            onPress={() => setMoreOpen(true)}
            anchor="more-button"
          />
        )
      }
      foot={
        thread === null ? undefined : (
          <Foot
            thread={thread}
            approval={approval}
            approvalState={approvalRead.state}
            sending={sending}
            isEditing={isEditing}
            onEdit={() => {
              setTold(null);
              setEditing(true);
            }}
          />
        )
      }
    >
      <Sent give={sending.give} />
      <Announce>
        {told === null ? null : <Note state="fair" icon="check" title={told} anchor="told" />}
      </Announce>
      <Reading read={threadRead}>
        {(data) => (
          <Stack gap={12}>
            <Row justify="spread" wrap gap={8}>
              <Row gap={6} wrap>
                <Text size="small" tone="dim">
                  {t('phoneReply.stage.title')}
                </Text>
                <Tag>{stateWord(locale, 'leads', lead?.stage ?? data.lead.stage)}</Tag>
                {data.proposed_stage === null ||
                data.proposed_stage === (lead?.stage ?? data.lead.stage) ? null : (
                  <Text size="small" tone="faint">
                    {t('phoneReply.stage.proposed', {
                      stage: stateWord(locale, 'leads', data.proposed_stage),
                    })}
                  </Text>
                )}
              </Row>
              <Link size="small" href={go.to('LeadDetail', { lead: data.lead_id })} anchor="lead-link">
                {t('phoneReply.open_lead')}
              </Link>
            </Row>

            <KindBar thread={data} />

            {data.messages.length === 0 ? (
              <Text tone="faint">{t('phoneReply.message.none')}</Text>
            ) : (
              data.messages.map((message) =>
                message.direction === 'outbound' ? (
                  <OurMessage key={message.id} message={message} />
                ) : (
                  <TheirMessage
                    key={message.id}
                    message={message}
                    text={wordsOf(threadRead.outside, message.id)}
                    name={data.person?.name ?? null}
                  />
                ),
              )
            )}

            <AnswerCard
              thread={data}
              approval={approval}
              isEditing={isEditing}
              onStartEdit={() => {
                setTold(null);
                setEditing(true);
              }}
              onCloseEdit={() => setEditing(false)}
              onSaved={() => {
                setEditing(false);
                setTold(t('phoneReply.edit.saved'));
              }}
            />
          </Stack>
        )}
      </Reading>

      {isMoreOpen && thread !== null ? (
        <MoreSheet
          thread={thread}
          lead={lead}
          onClose={() => setMoreOpen(false)}
          onDone={(message) => {
            setMoreOpen(false);
            setTold(message);
          }}
        />
      ) : null}
    </PhonePage>
  );
}

export default defineScreen('PhoneReply', {
  Component: PhoneReply,
  title: (t) => t('screen.PhoneReply'),
});
