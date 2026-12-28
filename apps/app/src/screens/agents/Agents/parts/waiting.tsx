/** Runs that wait for a person, with how each wait ends. Chapter 18b section 2.1. */
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, Card, Empty, List, ListRow, ProductDot, productColor, Stack, Tag, Text } from '@superseo/ui';
import { type RunRow, shortId, waitKindWords } from './shared.ts';

const { useGo } = screenHooks('Agents');

export function WaitingRunsCard({
  waitingRead,
  decisionsRead,
}: {
  waitingRead: ReadPages<DataOf<'main', 'run.list'>>;
  decisionsRead: ReadPages<DataOf<'main', 'decision.list'>>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];
  const decisions = decisionsRead.state === 'ready' ? decisionsRead.items : [];

  const title =
    waitingRead.state === 'ready' && waitingRead.items.length > 0
      ? t('agents.waiting.title.count', { count: waitingRead.items.length })
      : t('agents.waiting.title');

  const actionFor = (run: RunRow): { label: string; href: string; kind?: 'primary' | 'plain' } => {
    const wait = run.wait;
    if (wait?.for === 'approval' && wait.record !== null) {
      return {
        label: t('agents.waiting.action.review'),
        href: go.to('ApprovalDetail', { approval: wait.record.id }),
      };
    }
    if (wait?.for === 'handoff' && wait.record !== null) {
      return {
        label: t('agents.waiting.action.take_over'),
        href: go.to('BrowserSession', { session: wait.record.id }),
        kind: 'primary',
      };
    }
    if (wait?.for === 'post_by_hand' && wait.record !== null) {
      return {
        label: t('agents.waiting.action.brief'),
        href: go.to('Brief', { draft: wait.record.id }),
      };
    }
    if (wait?.for === 'question') {
      const chatParams =
        wait.record?.kind === 'chat_thread'
          ? { thread: wait.record.id }
          : run.agent_id !== null
            ? { agent: run.agent_id }
            : {};
      return {
        label: t('agents.waiting.action.answer'),
        href: go.to('Chats', chatParams),
      };
    }
    return {
      label: t('agents.waiting.action.trace'),
      href: go.to('RunDetail', { run: run.id }),
    };
  };

  return (
    <Card
      level={2}
      title={title}
      body="flush"
      actions={
        <Button
          size="small"
          kind="ghost"
          label={t('agents.waiting.all_runs')}
          href={go.to('Runs', { state: 'waiting' })}
        />
      }
      footer={t('agents.waiting.footer')}
      anchor="waiting-runs"
    >
      <ListReading read={waitingRead} empty={<Empty>{t('agents.waiting.empty')}</Empty>}>
        {(items) => (
          <List label={t('agents.waiting.title')}>
            {items.map((run) => {
              const product =
                run.product === null ? undefined : products.find((p) => p.id === run.product?.id);
              const wait = run.wait;
              const matchDecision =
                wait?.record === null || wait === null
                  ? undefined
                  : decisions.find(
                      (d) => d.record_id === wait.record?.id && d.state === 'waiting' && d.answer_by !== null,
                    );
              const act = actionFor(run);
              const detailParts: string[] = [];
              if (wait !== null) {
                detailParts.push(t(waitKindWords[wait.for]));
                detailParts.push(t('agents.waiting.since', { at: format.dateTime(wait.since) }));
                if (wait.for === 'question') {
                  detailParts.push(t('agents.waiting.open_question'));
                } else if (matchDecision?.answer_by) {
                  detailParts.push(
                    t('agents.waiting.decided_default', { at: format.dateTime(matchDecision.answer_by) }),
                  );
                } else if (wait.ends) {
                  detailParts.push(wait.ends);
                }
              }

              return (
                <ListRow
                  key={run.id}
                  anchor={`run-${run.id}`}
                  lead={
                    product === undefined ? undefined : <ProductDot color={productColor(product.place)} />
                  }
                  title={run.what ?? run.agent_name}
                  meta={
                    <Stack gap={4}>
                      <Text size="small" tone="dim">
                        {detailParts.join(' · ')}
                      </Text>
                      <Tag>{shortId(run.id)}</Tag>
                    </Stack>
                  }
                  trail={
                    <Button
                      size="small"
                      kind={act.kind === 'primary' ? 'primary' : 'plain'}
                      label={act.label}
                      href={act.href}
                    />
                  }
                />
              );
            })}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
