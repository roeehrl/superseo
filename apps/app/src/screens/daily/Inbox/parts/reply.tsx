/** The drafted answer: its text, its checks, whether it leaves by itself, and the acts on it. Chapter 18a section 8.6. */
import { checkWord } from '@superseo/i18n';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Chip,
  Facts,
  Field,
  Link,
  Note,
  Prose,
  Row,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { countWords, covers, type FullThread, isWarned, type Standing, threadReads } from './inbox.ts';
import { SendIt, Sent, useSending } from './send.tsx';

const { useRead, useAct, useForm, useGo } = screenHooks('Inbox');

type Draft = DataOf<'main', 'draft.get'>;

/** Whether the answer leaves by itself, and under which standing approval, or why it does not. */
function ByItself({ thread, standings }: { thread: FullThread; standings: readonly Standing[] }) {
  const { t, format } = useWords();
  const go = useGo();
  const { reply, answer } = thread;
  const request = answer?.request ?? null;
  const link = (standing: Standing) => (
    <Link href={go.to('StandingApprovalDetail', { standing: standing.id })} size="small">
      {standing.sentence}
    </Link>
  );
  const under = standings.find(({ id }) => id === request?.standing_approval_id);
  if (request !== null && request.leaves_at !== null && under !== undefined)
    return (
      <Stack gap={0} anchor="by-itself">
        <Text size="small" weight={600}>
          {t('inbox.alone_ask.leaves', { at: format.dateTime(request.leaves_at) })}
        </Text>
        {link(under)}
      </Stack>
    );
  const covering = isWarned(reply) ? [] : standings.filter((one) => covers(one, thread));
  const active = covering.find(({ state }) => state === 'active');
  const found = active ?? covering.find(({ state }) => state === 'paused');
  if (found !== undefined)
    return (
      <Stack gap={0} anchor="by-itself">
        <Text size="small" weight={600}>
          {t(active === undefined ? 'inbox.alone_ask.paused' : 'inbox.alone_ask.covered')}
        </Text>
        {link(found)}
      </Stack>
    );
  // A question that the fact sheet answers is the one answer to an interested reply that may be covered.
  const isInterest = reply?.reply_kind === 'interested' && reply.reply_detail !== 'asks_question';
  return (
    <Text size="small" tone="dim" anchor="by-itself">
      {t(
        isWarned(reply)
          ? 'inbox.alone_ask.warned'
          : isInterest
            ? 'inbox.alone_ask.interested'
            : 'inbox.alone_ask.none',
      )}
    </Text>
  );
}

function Editor({
  thread,
  draft,
  onSaved,
  onClose,
}: {
  thread: FullThread;
  draft: Draft | null;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { t } = useWords();
  const body = thread.answer_text ?? '';
  const form = useForm('thread.reply_draft', {
    initial: { thread_id: thread.id, body },
    source: { body },
    sourceBy: draft?.author?.name,
    refresh: threadReads,
    onDone: onSaved,
  });
  const field = form.field('body');
  const text = field.value ?? '';
  const why =
    text.trim() === '' ? t('inbox.reply.empty') : form.isDirty ? undefined : t('inbox.reply.unchanged');
  return (
    <Stack gap={12}>
      <ChangedNote changed={form.changed} labels={{ body: t('inbox.reply.body') }} />
      <Field
        label={t('inbox.reply.body')}
        hint={t('inbox.reply.body_hint', { words: countWords(text) })}
        error={field.error}
      >
        <Textarea value={text} onChange={field.onChange} rows={10} anchor="reply-text" />
      </Field>
      <Row wrap align="start">
        <ActButton
          form={form}
          label={t('inbox.reply.save')}
          kind="ink"
          anchor="save-reply"
          disabled={why !== undefined}
          reason={why}
        />
        <Button
          label={t('inbox.reply.cancel')}
          kind="ghost"
          anchor="cancel-reply"
          onPress={() => {
            form.reset();
            onClose();
          }}
        />
      </Row>
    </Stack>
  );
}

/** What the checks said of it, what it rests on, and what it goes without. */
function Rests({ thread, draft }: { thread: FullThread; draft: Draft }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const cost = thread.answer?.cost_micros ?? null;
  const version = draft.versions.find(({ id }) => id === thread.answer?.version_id);
  if (version === undefined) return null;
  const stopped = version.checks.flatMap((check) =>
    check.problems.filter(({ accepted }) => accepted === null).map((problem) => ({ check, problem })),
  );
  return (
    <Stack gap={4}>
      {stopped.map(({ check, problem }) => (
        <Text key={`${check.key}-${problem.id}`} size="small" tone="foul">
          {t('inbox.reply.stopped', {
            number: check.number,
            check: checkWord(locale, check.key),
            reason: problem.reason,
          })}
        </Text>
      ))}
      {version.facts_used.length === 0 ? null : (
        <Text size="small" tone="dim">
          {t('inbox.reply.facts', { count: version.facts_used.length })}
        </Text>
      )}
      {version.claims_left_out.map(({ claim }) => (
        <Text key={claim} size="small">
          {t('inbox.reply.left_out', { claim })}
        </Text>
      ))}
      {cost === null ? null : (
        <Text size="small" tone="dim">
          {t('inbox.reply.cost', { cost: format.money(cost) })}
        </Text>
      )}
      {version.run_id === null ? null : (
        <Row>
          <Link href={go.to('RunDetail', { run: version.run_id })} size="small">
            {t('inbox.reply.work')}
          </Link>
        </Row>
      )}
    </Stack>
  );
}

export function Answer({ thread, standings }: { thread: FullThread; standings: readonly Standing[] }) {
  const { t, format } = useWords();
  const { answer, state, answer_text, reply, person } = thread;
  const [isOpen, setOpen] = useState(false);
  const whyNot = useWhyNot('thread.reply_draft');
  const draft = useRead('draft.get', answer === null ? null : { draft_id: answer.draft_id }, {
    events: ['draft.*', 'approval.*'],
  });
  const sending = useSending();
  const write = useAct('thread.reply_draft', { refresh: threadReads });
  // The lead said no: the kind is named, and then the thread is closed, which closes the lead too.
  const close = useAct('thread.close', { refresh: threadReads });
  const decline = useAct('thread.kind_set', {
    refresh: threadReads,
    onDone: (_, input) => void close.act({ thread_id: input.thread_id }),
  });
  const isDue = state === 'needs_answer' || state === 'answer_waiting';
  const isWriting = answer?.state === 'drafting' && answer_text === null;
  const isSent = answer?.state === 'sent';
  const canSend = answer !== null && answer.check_state === 'passed' && answer.version_id !== null;
  const why =
    state === 'needs_reading'
      ? t('inbox.reply.no_reading')
      : isWriting
        ? t('inbox.reply.writing')
        : answer !== null
          ? null
          : t(isDue ? 'inbox.reply.none' : 'inbox.reply.not_due');
  return (
    <Card
      title={t('inbox.reply.title')}
      anchor="reply"
      edge={isDue ? 'magenta' : 'line'}
      note={
        answer?.version == null || answer.written_at === null
          ? undefined
          : t('inbox.reply.version', { version: answer.version, at: format.dateTime(answer.written_at) })
      }
      actions={
        answer === null || answer.check_state === null || answer.check_state === 'not_run' ? null : (
          <Chip
            state={
              answer.check_state === 'passed' ? 'fair' : answer.check_state === 'flagged' ? 'foul' : 'sea'
            }
          >
            {answer.check_state === 'checking'
              ? t('inbox.reply.checking')
              : t('inbox.reply.checks', answer.checks)}
          </Chip>
        )
      }
      footer={
        <Stack gap={12} grow>
          {answer !== null && answer_text !== null && isDue ? (
            <ByItself thread={thread} standings={standings} />
          ) : null}
          {isOpen || !isDue ? null : (
            <Row wrap align="start">
              {answer === null || answer.version_id === null ? null : (
                <SendIt
                  thread={thread}
                  versionId={answer.version_id}
                  text={answer_text ?? ''}
                  isReady={canSend}
                  sending={sending}
                />
              )}
              <Button
                label={t(answer_text === null ? 'inbox.reply.write' : 'inbox.reply.edit')}
                icon="edit"
                anchor="edit-reply"
                disabled={whyNot !== null}
                reason={whyNot ?? undefined}
                onPress={() => setOpen(true)}
              />
              <ActButton
                act={write}
                input={{ thread_id: thread.id }}
                label={t(answer === null ? 'inbox.reply.ask' : 'inbox.reply.again')}
                kind="ghost"
                anchor="ask-reply"
                disabled={isWriting}
                elsewhere
              />
              {reply === null ? null : (
                <ActButton
                  act={decline}
                  input={{ thread_id: thread.id, kind: 'not_now', detail: 'declines' }}
                  label={t('inbox.reply.decline')}
                  kind="ghost"
                  anchor="not-interested"
                  elsewhere
                />
              )}
            </Row>
          )}
          {state === 'needs_reading' || (state === 'handled' && reply !== null) ? (
            <Row>
              <ActButton
                act={close}
                input={{ thread_id: thread.id }}
                label={t('inbox.reply.close')}
                kind="ghost"
                size="small"
                anchor="close-thread"
                elsewhere
              />
            </Row>
          ) : null}
          <Sent {...sending} />
          <ActAnswer
            act={write}
            label={t('inbox.reply.ask')}
            done={t(
              write.now.state === 'ok' && write.now.data.run === null
                ? 'inbox.reply.saved'
                : 'inbox.reply.asked',
            )}
          />
          <ActAnswer act={decline} label={t('inbox.reply.decline')} />
          <ActAnswer act={close} label={t('inbox.reply.close')} done={t('inbox.reply.declined')} />
        </Stack>
      }
    >
      {isSent ? <Note state="fair" title={t('inbox.reply.sent')} /> : null}
      {why === null ? null : <Text>{why}</Text>}
      {isOpen && isDue ? (
        <Editor
          key={answer?.version_id ?? 'new'}
          thread={thread}
          draft={draft.state === 'ready' ? draft.data : null}
          onSaved={() => setOpen(false)}
          onClose={() => setOpen(false)}
        />
      ) : answer_text === null ? null : (
        <Stack gap={12}>
          <Facts
            termWidth={56}
            items={[
              { key: 'to', term: t('inbox.reply.to'), value: person?.name ?? thread.lead.name },
              {
                key: 'from',
                term: t('inbox.reply.from'),
                value: t('inbox.reply.from_inside', { address: thread.mailbox.address }),
              },
            ]}
          />
          <Prose anchor="answer-text">{answer_text}</Prose>
          {answer === null ? null : (
            <Reading read={draft}>{(data) => <Rests thread={thread} draft={data} />}</Reading>
          )}
        </Stack>
      )}
    </Card>
  );
}
