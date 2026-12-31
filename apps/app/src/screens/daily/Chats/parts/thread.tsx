/** The open thread: its messages, the work under each answer, and the composer. Chapter 18a section 8.8. */
import { refusalWord } from '@superseo/i18n';
import { ActAnswer, ActButton, isHidden, LevelPlaceholder, ListReading } from '@superseo/screens/answer';
import { MarkdownProse } from '@superseo/screens/companion';
import { type Read, useEveryPage } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { useChatAnswer } from '@superseo/screens/live';
import {
  AgentBadge,
  Announce,
  Avatar,
  Button,
  Card,
  Chip,
  Field,
  Hidden,
  Link,
  Mono,
  Note,
  Panel,
  Prose,
  Row,
  Stack,
  Strong,
  Tag,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { type Agent, isWriting, type Message, type Run, type Thread, type Turn, turnsOf } from './chats.ts';

const { useReadPages, useAct, useGo } = screenHooks('Chats');

const threadReads = ['chat.thread_get', 'chat.thread_list'] as const;
type Send = ReturnType<typeof useSend>;
type Stop = ReturnType<typeof useStop>;
const useSend = (onSent: () => void) => useAct('chat.send', { refresh: threadReads, onDone: onSent });
const useStop = () => useAct('run.stop', { refresh: threadReads });

type Changed = Run['changed'][number];
const isProposed = ({ operation }: Changed) => operation === 'fact.propose';

/** The one record that a person has to confirm, or to read, before it holds. The others are only linked. */
function ChangedRecord({ change, thread }: { change: Changed; thread: Thread }) {
  const { t } = useWords();
  const go = useGo();
  const confirm = useAct('fact.confirm', { refresh: ['chat.thread_get'] });
  const { operation, record } = change;
  const { kind, id } = record;
  const name = record.name ?? '';
  const product = thread.product?.key;
  const profile =
    product === undefined ? null : (
      <Link size="small" href={go.to('ProductProfile', { product })}>
        {t('chats.changed.on_profile')}
      </Link>
    );
  if (kind === 'fact' && isProposed(change))
    return (
      <Panel anchor={`changed-${id}`} label={t('chats.changed.fact')}>
        <Stack gap={8}>
          <Strong>{t('chats.changed.fact')}</Strong>
          {name === '' ? null : <Text>{name}</Text>}
          <Text size="small" tone="dim">
            {t('chats.changed.fact_about')}
          </Text>
          <Row wrap align="start">
            <ActButton
              act={confirm}
              input={{ fact_id: id }}
              label={t('chats.changed.confirm')}
              name={t('chats.changed.confirm_name', { name })}
              icon="check"
              size="small"
              anchor={`confirm-${id}`}
              done={
                confirm.now.state === 'ok'
                  ? t('chats.changed.confirmed', { count: confirm.now.data.drafts_checked_again })
                  : undefined
              }
            />
            {profile}
          </Row>
        </Stack>
      </Panel>
    );
  if (kind === 'standing_approval') return <ProposedStanding id={id} name={name} />;
  const link =
    kind === 'draft' ? (
      <Link size="small" href={go.to('Draft', { draft: id })}>
        {t('chats.changed.open')}
      </Link>
    ) : kind === 'plan_item' && product !== undefined ? (
      <Link size="small" href={go.to('ProductPlan', { product, item: id })}>
        {t('chats.changed.open')}
      </Link>
    ) : kind === 'fact' || kind === 'never_say' || kind === 'product' ? (
      profile
    ) : null;
  return (
    <Row wrap gap={8} anchor={`changed-${id}`} label={name === '' ? operation : name}>
      {kind === 'never_say' ? <Strong>{t('chats.changed.never_say')}</Strong> : null}
      {name === '' ? null : <Text>{name}</Text>}
      <Mono size="small" tone="faint">
        {operation}
      </Mono>
      {link}
    </Row>
  );
}

const standingStateCopy = {
  proposed: 'chats.changed.standing_about',
  active: 'chats.changed.standing_given',
  paused: 'chats.changed.standing_paused',
  ended: 'chats.changed.standing_ended',
  declined: 'chats.changed.standing_declined',
} as const;

/** No chat gives a standing approval: the card says its scope, and the screen of the approval gives it. */
function ProposedStanding({ id, name }: { id: string; name: string }) {
  const { t } = useWords();
  const go = useGo();
  // Omit product_id and states so org-wide and non-active (declined/paused/ended) rows are all returned.
  const read = useReadPages('standing.list', { limit: 50 }, { events: ['standing.*'] });
  const allRead = useEveryPage(read);
  const found = read.items.find((one) => one.id === id);
  const isProposed = found?.state === 'proposed';
  const noteKey =
    found !== undefined ? standingStateCopy[found.state] : allRead ? 'chats.changed.standing_unknown' : null;
  return (
    <Panel anchor={`changed-${id}`} label={t('chats.changed.standing')}>
      <Stack gap={8}>
        <Strong>{t('chats.changed.standing')}</Strong>
        <Text>{found?.sentence ?? name}</Text>
        <ListReading
          read={read}
          empty={
            <Text size="small" tone="dim">
              {t('chats.changed.standing_unknown')}
            </Text>
          }
        >
          {() =>
            noteKey === null ? null : (
              <Text size="small" tone="dim">
                {t(noteKey)}
              </Text>
            )
          }
        </ListReading>
        <Row>
          <Button
            label={t(isProposed ? 'chats.changed.read_and_give' : 'chats.changed.read')}
            size="small"
            anchor={`read-${id}`}
            href={go.to('StandingApprovalDetail', { standing: id })}
          />
        </Row>
      </Stack>
    </Panel>
  );
}

const looks = { READ: 'plain', WRITE: 'shallows', DANGER: 'ink' } as const;

const states = {
  queued: 'chats.run.queued',
  running: 'chats.run.running',
  waiting: 'chats.run.waiting',
  failed: 'chats.run.failed',
  stopped: 'chats.run.stopped',
  stopped_budget: 'chats.run.stopped_budget',
} as const satisfies Record<Exclude<Run['state'], 'done'>, string>;

function LiveChatAnswer({ runId }: { runId: string }) {
  const { t, locale } = useWords();
  const { words } = useEngine();
  const answer = useChatAnswer(runId);
  const refusalText =
    answer.refusal === null
      ? null
      : (answer.refusal.next?.text ?? refusalWord(locale, answer.refusal.reason));
  const statusText =
    refusalText !== null
      ? refusalText
      : answer.state === 'streaming'
        ? t('chats.run.running')
        : answer.state === 'done'
          ? words('answer.done')
          : null;
  return (
    <>
      <Announce>{statusText === null ? null : <Hidden>{statusText}</Hidden>}</Announce>
      {answer.text === '' && refusalText === null ? null : (
        <Stack gap={8} anchor={`chat-stream-${runId}`}>
          {answer.text === '' ? null : <MarkdownProse>{answer.text}</MarkdownProse>}
          {refusalText === null ? null : (
            <Text size="small" tone="dim">
              {refusalText}
            </Text>
          )}
        </Stack>
      )}
    </>
  );
}

function Work({
  run,
  message,
  thread,
  send,
  isLast,
}: {
  run: Run;
  message: Message;
  thread: Thread;
  send: Send;
  isLast: boolean;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const { state, did, changed, now } = run;
  const isEnded = !isWriting(run) && state !== 'waiting';
  const sentence =
    state === 'done'
      ? null
      : state === 'running' && now !== null
        ? t('chats.run.now', { step: now.name })
        : t(states[state]);
  const figures = [
    ...(isHidden(did) ? [] : [t('chats.run.operations', { count: did.length })]),
    ...(isEnded ? [format.duration(run.active_ms)] : []),
    format.money(run.cost_with_subagents_micros),
  ];
  return (
    <Stack gap={12} anchor={`run-${run.id}`} label={t('chats.run.title')}>
      {sentence === null ? null : (
        <Note
          state={state === 'failed' ? 'foul' : isWriting(run) || state === 'waiting' ? 'sea' : 'watch'}
          title={sentence}
          told
        >
          {run.state_reason === null && run.wait === null ? null : (
            <Text>{run.state_reason ?? run.wait?.ends}</Text>
          )}
        </Note>
      )}
      {isWriting(run) ? <LiveChatAnswer runId={run.id} /> : null}
      {state === 'failed' && isLast && thread.may_write ? (
        <Row>
          <ActButton
            act={send}
            input={{ thread_id: thread.id, body: message.body }}
            label={t('chats.run.again')}
            size="small"
            anchor="try-again"
            elsewhere
          />
        </Row>
      ) : null}
      <Panel look="well">
        <Stack gap={8}>
          <Row wrap>
            <Strong>{t('chats.run.title')}</Strong>
            <Mono size="small" tone="faint">
              {figures.join(' · ')}
            </Mono>
            <Link size="small" href={go.to('RunDetail', { run: run.id })}>
              {t('chats.run.work')}
            </Link>
          </Row>
          {isHidden(did) ? (
            <LevelPlaceholder hidden={did} />
          ) : did.length === 0 ? (
            isEnded ? (
              <Text size="small" tone="dim">
                {t('chats.run.nothing')}
              </Text>
            ) : null
          ) : (
            did.map(({ seq, operation, effect, line, child_run_id }) => (
              <Stack key={seq} gap={0}>
                <Row wrap gap={8}>
                  <Mono size="small">{operation}</Mono>
                  {effect === null ? null : <Tag look={looks[effect]}>{effect}</Tag>}
                  {child_run_id === null ? null : (
                    <Link size="small" href={go.to('RunDetail', { run: child_run_id })}>
                      {t('chats.run.work')}
                    </Link>
                  )}
                </Row>
                {line === null ? null : (
                  <Text size="small" tone="dim">
                    {line}
                  </Text>
                )}
              </Stack>
            ))
          )}
        </Stack>
      </Panel>
      {changed.length === 0 ? null : (
        <Stack gap={8}>
          <Text size="small" tone="faint">
            {t('chats.run.changed')}
          </Text>
          {changed.map((change) => (
            <ChangedRecord key={`${change.operation}-${change.record.id}`} change={change} thread={thread} />
          ))}
        </Stack>
      )}
    </Stack>
  );
}

function Said({
  turn: { message, run },
  thread,
  send,
  isFirst,
  isLast,
}: {
  turn: Turn;
  thread: Thread;
  send: Send;
  isFirst: boolean;
  isLast: boolean;
}) {
  const { t, format } = useWords();
  const { author, by, body, created_at, id } = message;
  const name =
    author === 'agent'
      ? thread.agent.name
      : author === 'system'
        ? t('chats.thread.system')
        : (by?.name ?? t('chats.thread.you'));
  return (
    <Stack gap={8} anchor={`message-${id}`} label={name}>
      <Row wrap gap={8}>
        {author === 'agent' ? (
          <AgentBadge name={name} size="small" beside live={run !== null && isWriting(run)} />
        ) : author === 'person' ? (
          <Avatar name={name} size="small" beside />
        ) : null}
        <Strong>{name}</Strong>
        <Mono size="small" tone="faint">
          {format.dateTime(created_at)}
        </Mono>
        {isFirst && author === 'agent' && thread.opened_by_agent ? (
          <Chip state="magenta">{t('chats.thread.asked_you')}</Chip>
        ) : null}
      </Row>
      {author === 'system' ? (
        <Text tone="dim">{body}</Text>
      ) : author === 'person' ? (
        <Panel>
          <Prose>{body}</Prose>
        </Panel>
      ) : (
        <MarkdownProse>{body}</MarkdownProse>
      )}
      {run === null ? null : <Work run={run} message={message} thread={thread} send={send} isLast={isLast} />}
    </Stack>
  );
}

const pausedBy = {
  platform: 'chats.composer.paused.platform',
  organization: 'chats.composer.paused.organization',
  product: 'chats.composer.paused.product',
  agent: 'chats.composer.paused.agent',
} as const;

function useWhyClosed(thread: Thread, agent: Agent | undefined): string | null {
  const { t } = useWords();
  if (thread.archived_at !== null) return t('chats.composer.archived');
  if (!thread.may_write) return t(thread.is_mine ? 'chats.composer.no_product' : 'chats.composer.read_only');
  if (thread.paused_by !== null) return t(pausedBy[thread.paused_by]);
  const today = agent?.today;
  if (today != null && today.budget_micros !== null && today.cost_micros >= today.budget_micros)
    return t('chats.composer.budget');
  return null;
}

function Composer({
  thread,
  agent,
  send,
  stop,
  text,
  setText,
}: {
  thread: Thread;
  agent: Agent | undefined;
  send: Send;
  stop: Stop;
  text: string;
  setText: (text: string) => void;
}) {
  const { t } = useWords();
  const closed = useWhyClosed(thread, agent);
  const running = thread.runs.findLast(isWriting);
  const { name } = thread.agent;
  useHold('typing', text.trim() !== '');
  const why =
    closed ??
    (running !== undefined
      ? t('chats.composer.running')
      : text.trim() === ''
        ? t('chats.composer.empty')
        : null);
  return (
    <Stack gap={12} grow anchor="composer" label={t('chats.composer.label', { agent: name })}>
      {closed !== null ? (
        <Note state="watch" anchor="composer-closed">
          {closed}
        </Note>
      ) : (
        <Field label={t('chats.composer.label', { agent: name })} hint={t('chats.composer.about')}>
          <Textarea
            value={text}
            onChange={setText}
            rows={3}
            placeholder={t('chats.composer.placeholder', { agent: name })}
            anchor="composer-text"
          />
        </Field>
      )}
      <Row wrap align="start">
        <ActButton
          act={send}
          input={{ thread_id: thread.id, body: text.trim() }}
          label={t('chats.composer.send')}
          kind="ink"
          icon="send"
          anchor="send"
          disabled={why !== null}
          reason={closed === null ? (why ?? undefined) : undefined}
          elsewhere
        />
        {running === undefined || !thread.is_mine ? null : (
          <ActButton
            act={stop}
            input={{ run_id: running.id }}
            label={t('chats.run.stop')}
            icon="stop"
            anchor="stop"
            elsewhere
          />
        )}
      </Row>
      <ActAnswer act={send} label={t('chats.composer.send')} />
      <ActAnswer act={stop} label={t('chats.run.stop')} done={t('chats.run.stopped_now')} />
    </Stack>
  );
}

/** Sharing, and putting the thread away. A thread that goes away takes the page back to the list. */
function Keep({ thread }: { thread: Thread }) {
  const { t } = useWords();
  const go = useGo();
  const leave = { refresh: ['chat.thread_list'] as const, onDone: () => go('Chats') };
  const share = useAct('chat.thread_share', { refresh: threadReads });
  const unshare = useAct('chat.thread_unshare', { refresh: threadReads });
  const archive = useAct('chat.thread_archive', leave);
  const remove = useAct('chat.thread_delete', leave);
  const input = { thread_id: thread.id };
  return (
    <Stack
      gap={8}
      anchor="sharing"
      label={t(thread.is_shared ? 'chats.thread.shared' : 'chats.thread.private')}
    >
      <Text size="small" tone="dim">
        {t(thread.is_shared ? 'chats.thread.shared' : 'chats.thread.private')}
      </Text>
      {!thread.is_mine ? null : (
        <Row wrap gap={8} align="start">
          {thread.is_shared ? (
            <ActButton
              act={unshare}
              input={input}
              label={t('chats.thread.unshare')}
              size="small"
              icon="lock"
              anchor="unshare"
              elsewhere
            />
          ) : (
            <ActButton
              act={share}
              input={input}
              label={t('chats.thread.share')}
              size="small"
              icon="people"
              anchor="share"
              elsewhere
            />
          )}
          {thread.archived_at !== null ? null : (
            <ActButton
              act={archive}
              input={input}
              label={t('chats.thread.archive')}
              size="small"
              kind="ghost"
              anchor="archive"
              elsewhere
            />
          )}
          <ActButton
            act={remove}
            input={input}
            label={t('chats.thread.delete')}
            size="small"
            kind="ghost"
            anchor="delete"
            elsewhere
          />
        </Row>
      )}
      <ActAnswer act={share} label={t('chats.thread.share')} done={t('chats.thread.is_shared')} />
      <ActAnswer act={unshare} label={t('chats.thread.unshare')} done={t('chats.thread.is_private')} />
      <ActAnswer act={archive} label={t('chats.thread.archive')} />
      <ActAnswer act={remove} label={t('chats.thread.delete')} />
    </Stack>
  );
}

function Anchored({ thread: { anchor, product } }: { thread: Thread }) {
  const { t } = useWords();
  const go = useGo();
  if (anchor === null) return null;
  const { kind, id } = anchor;
  const href =
    kind === 'draft'
      ? go.to('Draft', { draft: id })
      : kind === 'run'
        ? go.to('RunDetail', { run: id })
        : kind === 'standing_approval'
          ? go.to('StandingApprovalDetail', { standing: id })
          : product === null
            ? null
            : kind === 'product' || kind === 'fact'
              ? go.to('ProductProfile', { product: product.key })
              : kind === 'plan_item'
                ? go.to('ProductPlan', { product: product.key, item: id })
                : null;
  const words =
    anchor.name === null
      ? t('chats.threads.about_kind', { kind: kind.replaceAll('_', ' ') })
      : t('chats.threads.about', { record: anchor.name });
  return href === null ? (
    <Text size="small" tone="dim">
      {words}
    </Text>
  ) : (
    <Link size="small" href={href} anchor="anchored">
      {words}
    </Link>
  );
}

export function OpenThread({
  thread,
  agents,
}: {
  thread: Thread;
  agents: Read<DataOf<'main', 'agent.list'>>;
}) {
  const { t } = useWords();
  const go = useGo();
  const [text, setText] = useState('');
  const send = useSend(() => setText(''));
  const stop = useStop();
  const turns = turnsOf(thread);
  const agent =
    agents.state === 'ready' ? agents.data.items.find(({ id }) => id === thread.agent.id) : undefined;
  const title = thread.title === '' ? t('chats.threads.untitled') : thread.title;
  return (
    <Stack gap={12}>
      <Row>
        <Button
          label={t('chats.thread.back')}
          kind="ghost"
          size="small"
          anchor="back-to-list"
          href={go.to('Chats')}
        />
      </Row>
      <Card
        title={title}
        level={2}
        note={thread.agent.name}
        anchor="open-thread"
        label={title}
        footer={
          <Composer thread={thread} agent={agent} send={send} stop={stop} text={text} setText={setText} />
        }
      >
        <Stack gap={24}>
          <Stack gap={8}>
            <Anchored thread={thread} />
            <Keep thread={thread} />
          </Stack>
          {thread.is_summarized ? (
            <Note state="plain" anchor="summarized">
              {t('chats.thread.summarized')}
            </Note>
          ) : null}
          {turns.length === 0 ? <Text tone="dim">{t('chats.thread.empty')}</Text> : null}
          {turns.map((turn, place) => (
            <Said
              key={turn.message.id}
              turn={turn}
              thread={thread}
              send={send}
              isFirst={place === 0}
              isLast={place === turns.length - 1}
            />
          ))}
        </Stack>
      </Card>
    </Stack>
  );
}
