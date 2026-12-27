/** The threads of the person and the shared ones, with the search and the agent they are narrowed by. */
import { ListReading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  AgentBadge,
  Button,
  Card,
  Chip,
  Empty,
  Field,
  Input,
  List,
  ListGroup,
  ListRow,
  Row,
  Select,
  Stack,
  Text,
} from '@superseo/ui';
import { useEffect, useRef, useState } from 'react';
import { type Agent, runEvents, type Row as ThreadRow } from './chats.ts';

const { useReadPages, useParams, useGo } = screenHooks('Chats');

const rest = 300;

/** What is typed goes into the address once the person rests, and not at each letter. */
function Search() {
  const { t } = useWords();
  const { clock } = useEngine();
  const [{ q }, setParams] = useParams();
  const [text, setText] = useState(q ?? '');
  const set = useRef(setParams);
  set.current = setParams;
  const held = useRef(q ?? null);
  // The address changed by something else, such as "Show every thread" or the way back.
  useEffect(() => {
    if ((q ?? null) === held.current) return;
    held.current = q ?? null;
    setText(q ?? '');
  }, [q]);
  useEffect(() => {
    const wanted = text.trim() === '' ? null : text.trim();
    if (wanted === (held.current ?? null)) return;
    const typing = new AbortController();
    clock.wait(rest, typing.signal).then(
      () => {
        held.current = wanted;
        set.current({ q: wanted });
      },
      () => {},
    );
    return () => typing.abort();
  }, [text, clock]);
  return (
    <Input
      label={t('chats.threads.search')}
      placeholder={t('chats.threads.search')}
      type="search"
      icon="search"
      value={text}
      maxLength={200}
      onChange={setText}
      anchor="search"
    />
  );
}

function OneThread({ thread }: { thread: ThreadRow }) {
  const { t, format } = useWords();
  const [params] = useParams();
  const go = useGo();
  const { id, title, agent, anchor, last_message, is_mine, is_shared, owner } = thread;
  return (
    <ListRow
      top
      anchor={`thread-${id}`}
      title={title === '' ? t('chats.threads.untitled') : title}
      lead={<AgentBadge name={agent.name} size="small" beside />}
      href={go.to('Chats', { ...params, thread: id })}
      selected={params.thread === id}
      trail={
        <Text size="small" tone="faint">
          {format.dateTime(thread.last_at)}
        </Text>
      }
      meta={
        <Stack gap={4}>
          <Text size="small" tone="faint">
            {agent.name}
          </Text>
          {last_message === null ? null : (
            <Text size="small" tone="dim">
              {last_message.line}
            </Text>
          )}
          {anchor?.name == null ? null : (
            <Text size="small" tone="faint">
              {t('chats.threads.about', { record: anchor.name })}
            </Text>
          )}
          {thread.is_summarized ? (
            <Text size="small" tone="faint">
              {t('chats.threads.summarized')}
            </Text>
          ) : null}
          <Row wrap gap={8}>
            {is_shared ? <Chip state="sea">{t('chats.threads.shared')}</Chip> : null}
            {is_mine || owner === null ? null : (
              <Text size="small" tone="faint">
                {t('chats.threads.of', { name: owner.name })}
              </Text>
            )}
            {!thread.opened_by_agent ? null : thread.answered_at === null ? (
              <Chip state="magenta">{t('chats.threads.asks')}</Chip>
            ) : (
              <Chip state="fair">{t('chats.threads.answered')}</Chip>
            )}
          </Row>
        </Stack>
      }
    />
  );
}

export function Threads({ agents }: { agents: readonly Agent[] }) {
  const { t, format } = useWords();
  const { clock, words } = useEngine();
  const [params, setParams] = useParams();
  const threads = useReadPages(
    'chat.thread_list',
    {
      ...(params.agent == null ? {} : { agent_id: params.agent }),
      ...(params.q == null || params.q === '' ? {} : { search: params.q }),
    },
    { events: runEvents },
  );
  const today = format.day(clock.now());
  const groups = (items: readonly ThreadRow[]) =>
    [
      {
        key: 'today',
        label: t('chats.threads.today'),
        of: items.filter((one) => format.day(one.last_at) === today),
      },
      {
        key: 'earlier',
        label: t('chats.threads.earlier'),
        of: items.filter((one) => format.day(one.last_at) !== today),
      },
    ].filter(({ of }) => of.length > 0);
  const isFiltered = params.agent != null || (params.q ?? '') !== '';
  return (
    <Card
      title={t('chats.threads.title')}
      level={2}
      body="flush"
      anchor="threads"
      footer={
        threads.hasMore ? (
          <Button
            label={t('chats.threads.more')}
            size="small"
            anchor="more-threads"
            busy={threads.isReadingMore}
            onPress={threads.more}
          />
        ) : undefined
      }
    >
      <Stack gap={12} pad={16}>
        <Search />
        <Field label={t('chats.threads.agent')}>
          <Select
            anchor="filter-agent"
            closeLabel={words('answer.close')}
            value={params.agent ?? ''}
            onChange={(agent) => setParams({ agent: agent === '' ? undefined : agent })}
            options={[
              { value: '', label: t('chats.threads.every_agent') },
              ...agents.map(({ id, name }) => ({ value: id, label: name })),
            ]}
          />
        </Field>
      </Stack>
      <ListReading
        read={threads}
        empty={
          isFiltered ? (
            <Empty
              anchor="none-here"
              action={
                <Button
                  label={t('chats.threads.clear')}
                  onPress={() => setParams({ agent: undefined, q: undefined })}
                />
              }
            >
              {t('chats.threads.none_here')}
            </Empty>
          ) : (
            <Empty icon="chat">{t('chats.threads.none')}</Empty>
          )
        }
      >
        {(items) => (
          <List label={t('chats.threads.title')}>
            {groups(items).flatMap(({ key, label, of }) => [
              <ListGroup key={key} label={label} />,
              ...of.map((thread) => <OneThread key={thread.id} thread={thread} />),
            ])}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
