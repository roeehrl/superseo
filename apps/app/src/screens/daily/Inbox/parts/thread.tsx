/** The open thread: who it is with, each message, what the reply was read as, and the answer. Chapter 18a section 8.6. */
import { replyKindWord, stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Outside, type OutsideText } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Link,
  Mono,
  Note,
  Prose,
  Row,
  Stack,
  Strong,
  Text,
  Way,
  type WayStep,
} from '@superseo/ui';
import { useState } from 'react';
import {
  details,
  type FullThread,
  isStoppedBy,
  isWarned,
  kindLooks,
  kinds,
  type Lead,
  type Message,
  noonOf,
  type Standing,
  type Thread,
  threadEvents,
  threadReads,
  wordsOf,
} from './inbox.ts';
import { Answer } from './reply.tsx';
import { Tripped } from './top.tsx';

const { useRead, useAct, useParams, useGo } = screenHooks('Inbox');

const stageOrder = [
  'found',
  'qualified',
  'in_sequence',
  'replied',
  'in_conversation',
  'won',
] as const satisfies Lead['stage'][];

/** The stages of chapter 21 section 10. `closed` is an end beside them, so it stands there only where it is reached. */
function Stages({ lead, proposed }: { lead: Lead; proposed: FullThread['proposed_stage'] }) {
  const { t, format, locale } = useWords();
  const isClosed = lead.stage === 'closed';
  const now = isClosed ? -1 : stageOrder.indexOf(lead.stage as (typeof stageOrder)[number]);
  const atOf = (stage: Lead['stage']) => lead.stages.findLast((one) => one.stage === stage)?.at;
  const steps: WayStep[] = stageOrder.map((stage, place) => {
    const at = atOf(stage);
    return {
      key: stage,
      label: stateWord(locale, 'leads', stage),
      state: place === now ? 'now' : place < now || (isClosed && at !== undefined) ? 'done' : 'ahead',
      ...(at === undefined ? {} : { note: format.day(at) }),
    };
  });
  if (isClosed)
    steps.push({
      key: 'closed',
      label: stateWord(locale, 'leads', 'closed'),
      state: 'failed',
      note: format.day(lead.stage_since),
    });
  return (
    <Stack gap={8}>
      <Way
        label={t('inbox.thread.stages')}
        steps={steps}
        words={{
          done: t('inbox.thread.stage_done'),
          now: t('inbox.thread.stage_now'),
          ahead: t('inbox.thread.stage_ahead'),
          failed: t('inbox.thread.stage_failed'),
        }}
      />
      {proposed === null || proposed === lead.stage ? null : (
        <Text size="small" tone="dim">
          {t('inbox.thread.proposed', { stage: stateWord(locale, 'leads', proposed) })}
        </Text>
      )}
    </Stack>
  );
}

/** A message of ours is folded: the person knows it. */
function OurMessage({ message }: { message: Message }) {
  const { t, format } = useWords();
  const [isShown, setShown] = useState(false);
  const { id, step, subject, text, happened_at, is_cut, is_gone } = message;
  return (
    <Stack gap={8} anchor={`message-${id}`} label={subject ?? t('inbox.thread.us')}>
      <Row wrap>
        <Strong>{step === null ? t('inbox.thread.us') : t('inbox.thread.you', { step })}</Strong>
        {subject === null ? null : <Text size="control">{subject}</Text>}
        <Mono size="small" tone="faint">
          {format.dateTime(happened_at)}
        </Mono>
        {text === null ? null : (
          <Button
            label={t(isShown ? 'inbox.thread.hide' : 'inbox.thread.show')}
            name={`${t(isShown ? 'inbox.thread.hide' : 'inbox.thread.show')}: ${format.dateTime(happened_at)}`}
            kind="ghost"
            size="small"
            anchor={`fold-${id}`}
            onPress={() => setShown(!isShown)}
          />
        )}
      </Row>
      {is_gone ? <Text tone="faint">{t('inbox.thread.gone')}</Text> : null}
      {isShown && text !== null ? (
        <>
          <Prose>{text}</Prose>
          {is_cut ? <Text size="small">{t('inbox.thread.cut')}</Text> : null}
        </>
      ) : null}
    </Stack>
  );
}

function TheirMessage({ message, text }: { message: Message; text: OutsideText | undefined }) {
  const { t, format } = useWords();
  return (
    <Stack gap={4} anchor={`message-${message.id}`} label={t('inbox.thread.from', { at: '' }).trim()}>
      <Text size="small" tone="faint">
        {t('inbox.thread.from', { at: format.dateTime(message.happened_at) })}
      </Text>
      {message.is_gone || text === undefined || text.text === '' ? (
        <Text tone="faint">{t('inbox.thread.gone')}</Text>
      ) : (
        <Outside text={text} />
      )}
      {message.is_cut ? <Text size="small">{t('inbox.thread.cut')}</Text> : null}
    </Stack>
  );
}

type Sorted = DataOf<'main', 'thread.kind_set'>;

/** What naming the kind did to the lead, its sequence and what sends. */
function WhatItDid({ data }: { data: Sorted }) {
  const { t, format, locale } = useWords();
  const { did, kind, changed } = data;
  const word = kind === null ? t('inbox.list.unsorted') : replyKindWord(locale, kind);
  const said = [
    ...(did.people_stopped === 0 ? [] : [t('inbox.kind.did_stopped', { count: did.people_stopped })]),
    ...(did.messages_cancelled === 0
      ? []
      : [t('inbox.kind.did_cancelled', { count: did.messages_cancelled })]),
    ...(did.held_until === null ? [] : [t('inbox.kind.did_held', { day: format.day(did.held_until) })]),
    ...(did.do_not_contact.length === 0
      ? []
      : [t('inbox.kind.did_suppressed', { count: did.do_not_contact.length })]),
    ...(did.sequence_paused ? [t('inbox.kind.did_sequence')] : []),
    ...(did.mailbox_paused ? [t('inbox.kind.did_mailbox')] : []),
    ...(did.standing_approvals_paused.length === 0
      ? []
      : [t('inbox.kind.did_standing', { count: did.standing_approvals_paused.length })]),
    t('inbox.kind.did_stage', { stage: stateWord(locale, 'leads', did.lead_stage) }),
  ];
  return (
    <Note
      state="fair"
      told
      anchor="kind-did"
      title={t(changed ? 'inbox.kind.changed' : 'inbox.kind.kept', { kind: word })}
    >
      <Text>{said.join(' ')}</Text>
    </Note>
  );
}

function TheKind({ thread, outside }: { thread: FullThread; outside: readonly OutsideText[] }) {
  const { t, format, locale } = useWords();
  const sort = useAct('thread.kind_set', { refresh: threadReads });
  const { reply, state } = thread;
  if (reply === null) return null;
  const { reply_kind: kind, reply_detail, confidence, sorted_by, sorted, named_colleague } = reply;
  const word = kind === null ? '' : replyKindWord(locale, kind);
  const said = wordsOf(outside, reply.message_id);
  const read =
    kind === null || sorted_by === null
      ? t('inbox.kind.none')
      : sorted_by === 'header_rule'
        ? t('inbox.kind.header_rule', { kind: word })
        : sorted_by === 'person'
          ? t('inbox.kind.person', { name: sorted?.by?.name ?? t('inbox.thread.us'), kind: word })
          : t('inbox.kind.model', { kind: word, share: format.percent(confidence ?? 0) });
  return (
    <Stack gap={12} anchor="kind" label={t('inbox.kind.title')}>
      <Row wrap>
        <Text>{read}</Text>
        {kind === null ? null : <Chip state={kindLooks[kind]}>{word}</Chip>}
      </Row>
      {reply_detail === null ? null : (
        <Text size="control" tone="dim">
          {t('inbox.kind.detail', { detail: t(details[reply_detail]) })}
        </Text>
      )}
      {reply.return_date === null ? null : (
        <Text size="control">{t('inbox.kind.returns', { day: format.day(noonOf(reply.return_date)) })}</Text>
      )}
      {reply.later_date === null ? null : (
        <Text size="control">{t('inbox.kind.later_on', { day: format.day(noonOf(reply.later_date)) })}</Text>
      )}
      {named_colleague === null || said === undefined ? null : (
        <Row wrap>
          <Text size="control">{t('inbox.kind.colleague')}</Text>
          <Outside text={{ ...said, text: named_colleague }} short />
        </Row>
      )}
      {isWarned(reply) ? (
        <Note state="foul" anchor="warned">
          {t('inbox.kind.warns')}
        </Note>
      ) : null}
      {state === 'closed' ? null : (
        <Stack gap={8}>
          <Text size="small" tone="faint">
            {t(kind === null ? 'inbox.kind.name_it' : 'inbox.kind.change')}
          </Text>
          <Row wrap gap={8}>
            {kinds
              .filter((one) => one !== kind)
              .map((one) => (
                <ActButton
                  key={one}
                  act={sort}
                  input={{ thread_id: thread.id, kind: one }}
                  label={replyKindWord(locale, one)}
                  size="small"
                  anchor={`kind-${one}`}
                  elsewhere
                />
              ))}
          </Row>
        </Stack>
      )}
      <ActAnswer act={sort} label={t('inbox.kind.change')} />
      {sort.now.state === 'ok' ? <WhatItDid data={sort.now.data} /> : null}
    </Stack>
  );
}

function OneThread({
  thread,
  outside,
  standings,
}: {
  thread: FullThread;
  outside: readonly OutsideText[];
  standings: readonly Standing[];
}) {
  const { t, locale } = useWords();
  const go = useGo();
  const lead = useRead('lead.get', { lead_id: thread.lead_id }, { events: ['lead.*', 'thread.*'] });
  const { person, reply, subject, mailbox, state } = thread;
  const kind = reply?.reply_kind ?? null;
  const name = person?.name ?? thread.lead.name;
  return (
    <Card
      title={name}
      level={2}
      note={person?.role ?? undefined}
      anchor="open-thread"
      label={name}
      actions={
        <Row wrap>
          <Chip state={kind === null ? 'plain' : kindLooks[kind]}>
            {kind === null ? t('inbox.list.unsorted') : replyKindWord(locale, kind)}
          </Chip>
          <Button
            label={t('inbox.thread.lead')}
            size="small"
            iconEnd="right"
            anchor="open-lead"
            href={go.to('LeadDetail', { lead: thread.lead_id })}
          />
        </Row>
      }
    >
      <Stack gap={16}>
        <Stack gap={4}>
          <Text>{thread.lead.name}</Text>
          {subject === null ? null : <Strong>{subject}</Strong>}
          <Row wrap>
            <Mono size="small" tone="faint">
              {mailbox.address}
            </Mono>
            <Text size="small" tone="faint">
              {stateWord(locale, 'mail_threads', state)}
            </Text>
          </Row>
        </Stack>
        <Reading read={lead}>
          {(data) => (
            <Stack gap={12}>
              {data.city === null && data.people_count === null ? null : (
                <Row wrap gap={8} anchor="lead-place">
                  {data.city === null ? null : data.city_source_url !== null &&
                    URL.canParse(data.city_source_url) ? (
                    <Link href={data.city_source_url} size="small">
                      {data.city}
                    </Link>
                  ) : (
                    <Text size="small" tone="dim">
                      {data.city}
                    </Text>
                  )}
                  {data.city !== null && data.people_count !== null ? (
                    <Text size="small" tone="dim">
                      {' · '}
                    </Text>
                  ) : null}
                  {data.people_count === null ? null : data.people_count_source_url !== null &&
                    URL.canParse(data.people_count_source_url) ? (
                    <Link href={data.people_count_source_url} size="small">
                      {t('inbox.thread.people', { count: data.people_count })}
                    </Link>
                  ) : (
                    <Text size="small" tone="dim">
                      {t('inbox.thread.people', { count: data.people_count })}
                    </Text>
                  )}
                </Row>
              )}
              {data.why === null ? null : (
                <Row wrap gap={8}>
                  <Text size="small" tone="dim">
                    {t('inbox.thread.why', { claim: data.why.claim })}
                  </Text>
                  {URL.canParse(data.why.source_url) ? (
                    <Link href={data.why.source_url} size="small">
                      {new URL(data.why.source_url).hostname}
                    </Link>
                  ) : data.why.source_url.trim() === '' ? null : (
                    <Text size="small" tone="dim">
                      {data.why.source_url}
                    </Text>
                  )}
                </Row>
              )}
              <Stages lead={data} proposed={thread.proposed_stage} />
            </Stack>
          )}
        </Reading>
        {thread.messages.map((message) =>
          message.direction === 'outbound' ? (
            <OurMessage key={message.id} message={message} />
          ) : (
            <TheirMessage key={message.id} message={message} text={wordsOf(outside, message.id)} />
          ),
        )}
        <TheKind thread={thread} outside={outside} />
        <Tripped standings={standings.filter((one) => isStoppedBy(one, thread))} anchor="stopped-here" />
        <Answer thread={thread} standings={standings.filter(({ kind: of }) => of === 'email_answer')} />
      </Stack>
    </Card>
  );
}

export function OpenThread({
  id,
  around,
  standings,
}: {
  id: string;
  /** The rows of the list, for the way to the one before and after. */
  around: readonly Thread[];
  standings: readonly Standing[];
}) {
  const { t } = useWords();
  const [params] = useParams();
  const go = useGo();
  const read: Read<FullThread> = useRead('thread.get', { thread_id: id }, { events: threadEvents });
  const at = around.findIndex((one) => one.id === id);
  const to = (place: number) => {
    const next = around[place];
    return next === undefined ? undefined : go.to('Inbox', { ...params, thread: next.id });
  };
  const [before, after] = at < 0 ? [undefined, undefined] : [to(at - 1), to(at + 1)];
  return (
    <Stack gap={12}>
      <Row wrap>
        {params.thread == null ? null : (
          <Button
            label={t('inbox.thread.back')}
            kind="ghost"
            size="small"
            anchor="back-to-list"
            href={go.to('Inbox', { ...params, thread: undefined })}
          />
        )}
        {at < 0 ? null : (
          <>
            <Button
              label={t('inbox.thread.newer')}
              size="small"
              anchor="thread-before"
              href={before}
              disabled={before === undefined}
            />
            <Button
              label={t('inbox.thread.older')}
              size="small"
              anchor="thread-after"
              href={after}
              disabled={after === undefined}
            />
            <Mono size="small" tone="faint">
              {t('inbox.thread.place', { at: at + 1, all: around.length })}
            </Mono>
          </>
        )}
      </Row>
      <Reading read={read}>
        {(thread) => (
          <OneThread key={thread.id} thread={thread} outside={read.outside} standings={standings} />
        )}
      </Reading>
    </Stack>
  );
}
