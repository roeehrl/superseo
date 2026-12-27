/** Left-out tactics and automatic-decision summary for Onboard4Plan (18a §7.5). */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Card, Col, Dot, Empty, List, ListRow, MainAside, Stack, Text } from '@superseo/ui';

const { useAct } = screenHooks('Onboard4Plan');

type LeftOut = DataOf<'main', 'plan.get'>['left_out'][number];
type DecisionsPage = DataOf<'main', 'decision.list'>;

export function LeftOutAndDefaults({
  productId,
  leftOut,
  decisions,
}: {
  productId: string;
  leftOut: readonly LeftOut[];
  decisions: DecisionsPage | null;
}) {
  const { t } = useWords();
  const propose = useAct('plan.item_propose', { refresh: ['plan.get', 'decision.list'] });

  return (
    <MainAside
      width="normal"
      aside={
        <Card
          title={t('onboard4Plan.defaults.title')}
          level={2}
          note={
            decisions !== null
              ? t('onboard4Plan.defaults.note', { hours: decisions.default_wait_hours })
              : undefined
          }
        >
          <Stack gap={8}>
            <Text size="small" tone="dim">
              {t('onboard4Plan.defaults.summary', {
                hours: decisions?.default_wait_hours ?? 24,
              })}
            </Text>
            {decisions !== null ? (
              <Text weight={600} size="small">
                {t('onboard4Plan.defaults.counts', {
                  waiting: decisions.waiting,
                  defaulted: decisions.decided_by_default,
                })}
              </Text>
            ) : (
              <Text size="small" tone="faint">
                {t('onboard4Plan.defaults.empty')}
              </Text>
            )}
          </Stack>
        </Card>
      }
    >
      <Card
        title={t('onboard4Plan.left_out.title')}
        level={2}
        note={t('onboard4Plan.left_out.note')}
        body="flush"
      >
        <ActAnswer
          act={propose}
          label={t('onboard4Plan.left_out.add_anyway')}
          done={t('onboard4Plan.left_out.added_ok')}
        />
        {leftOut.length === 0 ? (
          <Col pad={16}>
            <Empty>{t('onboard4Plan.left_out.empty')}</Empty>
          </Col>
        ) : (
          <List label={t('onboard4Plan.left_out.title')}>
            {leftOut.map((tactic, index) => (
              <ListRow
                key={tactic.what}
                anchor={`left-out-${index + 1}`}
                top
                last={index === leftOut.length - 1}
                lead={<Dot state="plain" />}
                title={tactic.what}
                meta={tactic.why}
                trail={
                  <ActButton
                    act={propose}
                    input={{
                      product_id: productId,
                      title: tactic.what,
                      detail: tactic.why,
                      surface: 'search',
                      reasoning: t('onboard4Plan.left_out.reasoning', { why: tactic.why }),
                      confidence: 'medium',
                    }}
                    label={t('onboard4Plan.left_out.add_anyway')}
                    name={t('onboard4Plan.left_out.add_anyway_one', { what: tactic.what })}
                    size="small"
                    elsewhere
                  />
                }
              />
            ))}
          </List>
        )}
      </Card>
    </MainAside>
  );
}
