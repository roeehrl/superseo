/** Running now cards for Runs. Chapter 18b section 2.2. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import {
  Badge,
  Button,
  Card,
  Cols,
  Empty,
  ProductDot,
  Progress,
  productColor,
  Row,
  SectionHead,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { shortId } from './shared.ts';

const { useGo } = screenHooks('Runs');

export function RunningNowSection({ runningRead }: { runningRead: Read<DataOf<'main', 'run.list'>> }) {
  const { t, format } = useWords();
  const go = useGo();
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];

  const count = runningRead.state === 'ready' ? runningRead.data.items.length : 0;

  return (
    <Stack gap={12}>
      <SectionHead
        index={t('runs.running.index')}
        title={t('runs.running.title')}
        actions={count > 0 ? <Badge>{format.number(count)}</Badge> : undefined}
      />
      <Reading read={runningRead}>
        {(data) => {
          if (data.items.length === 0) {
            return (
              <Card level={2} anchor="running">
                <Empty>{t('runs.running.empty')}</Empty>
              </Card>
            );
          }
          return (
            <Card level={2} ground="none" anchor="running">
              <Cols min={340}>
                {data.items.map((run) => {
                  const product =
                    run.product === null ? undefined : products.find((p) => p.id === run.product?.id);
                  const stepLine =
                    run.now === null
                      ? null
                      : run.now.provider !== null
                        ? t('runs.running.step_route', {
                            seq: run.now.seq,
                            name: run.now.name,
                            provider: run.now.provider,
                            tier: run.now.tier ?? '',
                          })
                        : t('runs.running.step', { seq: run.now.seq, name: run.now.name });
                  const stepShare = run.max_steps > 0 ? run.steps_used / run.max_steps : 0;
                  const costShare =
                    run.budget_micros > 0 ? run.cost_with_subagents_micros / run.budget_micros : 0;
                  return (
                    <Card
                      key={run.id}
                      level={2}
                      edge="sea"
                      title={run.agent_name}
                      note={format.duration(run.active_ms, 'short')}
                      anchor={`running-${run.id}`}
                      footer={
                        <Row wrap gap={8}>
                          {product === undefined ? null : <ProductDot color={productColor(product.place)} />}
                          <Text size="small" tone="dim">
                            {run.product?.name ?? t('runs.running.org_label')}
                          </Text>
                          <Tag>{shortId(run.id)}</Tag>
                          <Button
                            size="small"
                            kind="primary"
                            label={t('runs.running.open')}
                            href={go.to('RunDetail', { run: run.id })}
                          />
                        </Row>
                      }
                    >
                      <Stack gap={8}>
                        <Text weight={600}>{run.what ?? run.agent_name}</Text>
                        {stepLine !== null ? (
                          <Text size="small" tone="dim">
                            {stepLine}
                          </Text>
                        ) : null}
                        <Progress
                          label={t('runs.running.progress_label')}
                          share={stepShare}
                          value={t('runs.running.steps_of', {
                            used: run.steps_used,
                            max: run.max_steps,
                          })}
                          state="sea"
                        />
                        <Text size="small" face="mono" tone="faint">
                          {t('runs.running.steps_of', {
                            used: run.steps_used,
                            max: run.max_steps,
                          })}
                        </Text>
                        <Text size="small" face="mono">
                          {t('runs.running.cost_of', {
                            spent: format.money(run.cost_with_subagents_micros),
                            budget: format.money(run.budget_micros),
                          })}
                        </Text>
                        <Progress
                          label={t('runs.running.cost_label')}
                          share={costShare}
                          value={t('runs.running.cost_of', {
                            spent: format.money(run.cost_with_subagents_micros),
                            budget: format.money(run.budget_micros),
                          })}
                          state={costShare >= 0.8 ? 'watch' : 'sea'}
                        />
                      </Stack>
                    </Card>
                  );
                })}
              </Cols>
            </Card>
          );
        }}
      </Reading>
    </Stack>
  );
}
