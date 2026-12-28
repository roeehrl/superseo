/** Who a thread is started with, what agents asked, and what the Orchestrator is asked to decide. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { type Read, type ReadPages, useEveryPage, useWhyNot } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { usePreferences } from '@superseo/screens/session';
import { useProducts } from '@superseo/screens/shell';
import {
  AgentBadge,
  Card,
  Chip,
  Empty,
  Field,
  Link,
  List,
  ListRow,
  Note,
  ProductDot,
  productColor,
  Row,
  Select,
  Stack,
  Strong,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { type Subagent, subagents } from './chats.ts';

const { useReadPages, useAct, useForm, useGo } = screenHooks('Chats');

type Agents = Read<DataOf<'main', 'agent.list'>>;

/** The empty thread is opened, and the page goes to it. */
export function useOpen() {
  const go = useGo();
  return useAct('chat.thread_open', {
    refresh: ['chat.thread_list'],
    onDone: ({ thread_id }) => go('Chats', { thread: thread_id }),
  });
}

function OneSubagent({ open }: { open: ReturnType<typeof useOpen> }) {
  const { t } = useWords();
  const { words } = useEngine();
  const products = useProducts();
  const [type, setType] = useState<Subagent | null>(null);
  const [product, setProduct] = useState<string | null>(null);
  const items = products.state === 'ready' ? products.data.items : [];
  const isChosen = type !== null && product !== null;
  return (
    <Stack gap={12} pad={16} anchor="subagent">
      <Field label={t('chats.start.subagent')}>
        <Select
          anchor="subagent-type"
          closeLabel={words('answer.close')}
          empty={t('chats.start.choose')}
          value={type}
          onChange={setType}
          options={(Object.keys(subagents) as Subagent[]).map((key) => ({
            value: key,
            label: t(subagents[key]),
          }))}
        />
      </Field>
      <Field label={t('chats.start.product')}>
        <Select
          anchor="subagent-product"
          closeLabel={words('answer.close')}
          empty={t('chats.start.choose')}
          value={product}
          onChange={setProduct}
          options={items.map(({ id, name }) => ({ value: id, label: name }))}
        />
      </Field>
      <ActButton
        act={open}
        input={{
          ...(type === null ? {} : { agent_type: type }),
          ...(product === null ? {} : { product_id: product }),
        }}
        label={t('chats.start.with_subagent')}
        anchor="start-subagent"
        disabled={!isChosen}
        reason={isChosen ? undefined : t('chats.start.first')}
        elsewhere
      />
    </Stack>
  );
}

export function StartWith({ agents }: { agents: Agents }) {
  const { t } = useWords();
  const open = useOpen();
  const { mode } = usePreferences();
  const products = useProducts();
  const placeOf = (id: string | null) =>
    products.state === 'ready' ? products.data.items.find((one) => one.id === id)?.place : undefined;
  return (
    <Card title={t('chats.start.title')} body="flush" anchor="start">
      <Reading read={agents}>
        {({ items }) => (
          <List label={t('chats.start.title')}>
            {items.map(({ id, name, product, paused_by }) => {
              const place = placeOf(product?.id ?? null);
              return (
                <ListRow
                  key={id}
                  title={name}
                  anchor={`agent-${id}`}
                  lead={<AgentBadge name={name} size="small" beside />}
                  meta={
                    <Row gap={8}>
                      {place === undefined ? null : <ProductDot color={productColor(place)} />}
                      <Text size="small" tone="faint">
                        {product === null
                          ? t('chats.start.across')
                          : t('chats.start.of', { product: product.name })}
                      </Text>
                      {paused_by === null ? null : <Chip state="watch">{t('chats.start.paused')}</Chip>}
                    </Row>
                  }
                  trail={
                    <ActButton
                      act={open}
                      input={{ agent_id: id }}
                      label={t('chats.start.open')}
                      name={t('chats.start.open_with', { agent: name })}
                      size="small"
                      anchor={`start-${id}`}
                      elsewhere
                    />
                  }
                />
              );
            })}
          </List>
        )}
      </Reading>
      {mode === 'power' ? (
        <OneSubagent open={open} />
      ) : (
        <Stack pad={16}>
          <Text size="small" tone="dim">
            {t('chats.start.simple')}
          </Text>
        </Stack>
      )}
      <ActAnswer act={open} label={t('chats.new')} />
    </Card>
  );
}

type Tasks = DataOf<'main', 'task.list'>['items'];
/** How many answered ones stand under the open ones. The others are among the threads. */
const lastAnswered = 3;

/** The threads that an agent opened, and the tasks that wait for a person to unblock them. */
export function WhatTheyAsked({ asked }: { asked: ReadPages<DataOf<'main', 'chat.thread_list'>> }) {
  const { t, format } = useWords();
  const go = useGo();
  const tasks = useReadPages('task.list', { states: ['needs_person'], limit: 50 }, { events: ['task.*'] });
  // The list has no filter for the group, so the rows are looked for in all of it.
  useEveryPage(tasks);
  const waiting: Tasks = tasks.items.filter(({ group }) => group === 'unblock');
  return (
    <Card
      title={t('chats.asked.title')}
      body="flush"
      anchor="asked"
      footer={
        <Text size="small" tone="dim">
          {t('chats.asked.about')}
        </Text>
      }
    >
      <ListReading read={asked} empty={<Empty>{t('chats.asked.none')}</Empty>}>
        {(items) => (
          <List label={t('chats.asked.title')}>
            {[
              ...items.filter(({ answered_at }) => answered_at === null),
              ...items.filter(({ answered_at }) => answered_at !== null).slice(0, lastAnswered),
            ].map(({ id, title, agent, answered_at, created_at }) => (
              <ListRow
                key={id}
                top
                title={title}
                anchor={`asked-${id}`}
                lead={<AgentBadge name={agent.name} size="small" beside />}
                href={go.to('Chats', { thread: id })}
                meta={
                  <Text size="small" tone="faint">
                    {answered_at === null
                      ? t('chats.asked.at', { at: format.dateTime(created_at) })
                      : t('chats.asked.answered_at', { at: format.dateTime(answered_at) })}
                  </Text>
                }
                trail={
                  answered_at === null ? <Chip state="magenta">{t('chats.threads.asks')}</Chip> : undefined
                }
              />
            ))}
          </List>
        )}
      </ListReading>
      <ListReading read={tasks} empty={null}>
        {() =>
          waiting.length === 0 ? null : (
            <Stack gap={12} pad={16} anchor="asked-tasks" label={t('chats.asked.tasks')}>
              <Strong>{t('chats.asked.tasks')}</Strong>
              {waiting.map(({ id, title, reason, draft_id }) => (
                <Stack key={id} gap={0} anchor={`task-${id}`} label={title}>
                  <Text>{title}</Text>
                  <Text size="small" tone="dim">
                    {reason}
                  </Text>
                  {draft_id === null ? null : (
                    <Row>
                      <Link size="small" href={go.to('Draft', { draft: draft_id })}>
                        {t('chats.asked.draft')}
                      </Link>
                    </Row>
                  )}
                </Stack>
              ))}
            </Stack>
          )
        }
      </ListReading>
    </Card>
  );
}

/** What one product alone does not decide goes to the Orchestrator. Its open questions stand under the form. */
export function ForTheOrchestrator({ agents }: { agents: Agents }) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const products = useProducts();
  const whyNot = useWhyNot('agent.escalate');
  const [done, setDone] = useState<DataOf<'main', 'agent.escalate'> | null>(null);
  const items = products.state === 'ready' ? products.data.items : [];
  const form = useForm('agent.escalate', {
    initial: { product_id: '', question: '' },
    refresh: ['agent.list'],
    // The form is empty for the next question, which also takes its answer away. So the answer is kept here.
    onDone: (answer) => {
      setDone(answer);
      form.reset();
    },
  });
  const product = form.field('product_id');
  const question = form.field('question');
  const why =
    (product.value ?? '') === ''
      ? t('chats.escalate.choose')
      : (question.value ?? '').trim() === ''
        ? t('chats.escalate.empty')
        : undefined;
  const open = agents.state === 'ready' ? agents.data.items.flatMap(({ escalations }) => escalations) : [];
  const known = [...new Map(open.map((one) => [one.id, one])).values()];
  return (
    <Card title={t('chats.escalate.title')} anchor="escalate">
      <Stack gap={12}>
        <Text size="control" tone="dim">
          {t('chats.escalate.about')}
        </Text>
        {known.map(({ id, question: text, asked_by, created_at }) => (
          <Stack key={id} gap={0} anchor={`escalation-${id}`} label={text}>
            <Text>{text}</Text>
            <Text size="small" tone="faint">
              {t('chats.escalate.open', { at: format.dateTime(created_at), name: asked_by?.name ?? '' })}
            </Text>
          </Stack>
        ))}
        {whyNot !== null ? null : (
          <>
            <Field label={t('chats.escalate.product')} error={product.error}>
              <Select
                anchor="escalate-product"
                closeLabel={words('answer.close')}
                empty={t('chats.start.choose')}
                value={(product.value ?? '') === '' ? null : (product.value ?? null)}
                onChange={product.onChange}
                options={items.map(({ id, name }) => ({ value: id, label: name }))}
              />
            </Field>
            <Field label={t('chats.escalate.question')} error={question.error}>
              <Textarea
                anchor="escalate-question"
                rows={3}
                value={question.value ?? ''}
                onChange={question.onChange}
              />
            </Field>
          </>
        )}
        <ActButton
          form={form}
          label={t('chats.escalate.send')}
          anchor="escalate-send"
          disabled={why !== undefined}
          reason={why}
        />
        {done === null ? null : (
          <Note state="fair" told anchor="escalated">
            {[
              ...(done.joined ? [t('chats.escalate.joined')] : []),
              done.read_at === null
                ? t('chats.escalate.sent_paused')
                : t('chats.escalate.sent', { at: format.dateTime(done.read_at) }),
            ].join(' ')}
          </Note>
        )}
      </Stack>
    </Card>
  );
}
