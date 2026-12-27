/** Who works on the campaign: agents from recent runs and campaign budget spending. Chapter 18a §9.4. */
import { ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { SourceMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { AgentBadge, Button, Card, Empty, Row, Stack, Text } from '@superseo/ui';
import { Bar } from '../../ProductOverview/parts/shared.tsx';
import type { CampaignFull } from './campaign.ts';

const { useReadPages, useGo } = screenHooks('Campaign');

export function WorkCard({ product, campaign }: { product: Product; campaign: CampaignFull }) {
  const { t, format } = useWords();
  const go = useGo();
  const runs = useReadPages('run.list', { product_id: product.id, limit: 30 }, { events: ['run.*'] });

  const uniqueAgents = [
    ...new Map(
      runs.items.map((run) => [
        run.agent_id ?? run.agent_type,
        {
          key: run.agent_id ?? run.agent_type,
          name: run.agent_name,
          isLive: run.state === 'running',
          lastAt: run.finished_at ?? run.started_at ?? run.created_at,
        },
      ]),
    ).values(),
  ];

  const primaryBudget = campaign.budget.budgets[0] ?? null;

  return (
    <Card
      title={t('campaign.work.title')}
      level={2}
      anchor="work"
      actions={
        <Button
          label={t('campaign.work.show')}
          kind="ghost"
          size="small"
          iconEnd="right"
          href={go.to('Runs', { product: product.key })}
          anchor="open-runs"
        />
      }
    >
      <Stack gap={12}>
        <Text size="tiny" tone="faint">
          {t('campaign.work.product_wide_note')}
        </Text>
        <ListReading read={runs} empty={<Empty icon="bot">{t('campaign.work.none')}</Empty>}>
          {() => (
            <Stack gap={8}>
              <Row wrap gap={12}>
                {uniqueAgents.map((agent) => (
                  <Row key={agent.key} gap={6}>
                    <AgentBadge name={agent.name} size="small" live={agent.isLive} />
                    <Stack gap={0}>
                      <Text size="small">{agent.name}</Text>
                      <Text size="tiny" tone="faint">
                        {t('campaign.work.last_run', { at: format.dateTime(agent.lastAt) })}
                      </Text>
                    </Stack>
                  </Row>
                ))}
              </Row>
              {runs.hasMore ? (
                <Row wrap gap={12} align="center">
                  <Text size="small" tone="dim">
                    {t('campaign.work.showing', { count: runs.items.length })}
                  </Text>
                  <Button
                    label={t('campaign.work.show_more')}
                    size="small"
                    busy={runs.isReadingMore}
                    onPress={runs.more}
                    anchor="runs-show-more"
                  />
                </Row>
              ) : null}
            </Stack>
          )}
        </ListReading>
        <Stack gap={6}>
          {primaryBudget === null ? (
            <Row justify="spread">
              <Text size="small" tone="dim">
                {t('campaign.work.spent')}
              </Text>
              <Text size="small" face="mono">
                {format.money(campaign.budget.spent_micros)}
              </Text>
            </Row>
          ) : (
            <Bar
              label={t('campaign.work.spent')}
              share={Math.min(1, primaryBudget.percent / 100)}
              value={t('campaign.work.spent_of', {
                spent: format.money(primaryBudget.spent_micros),
                budget: format.money(primaryBudget.amount_micros),
              })}
              state={primaryBudget.state === 'open' ? 'sea' : 'watch'}
            />
          )}
          <SourceMark
            from={[
              {
                source: t('campaign.work.ledger'),
                through: null,
              },
            ]}
            note={t('campaign.work.runs', { count: campaign.budget.runs })}
          />
        </Stack>
      </Stack>
    </Card>
  );
}
