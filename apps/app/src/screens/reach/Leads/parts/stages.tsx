/** Stage breakdown card matching chapter 21 section 10 (18a §14 row 5). */
import { useWords } from '@superseo/screens/define';
import { Button, Card, Col, Kpis, Row, Text } from '@superseo/ui';
import { type LeadCounts, type LeadStage, stageSubWords, stages, stageWords } from './shared.ts';

export function StageCountsCard({
  counts,
  activeStage,
  onSelect,
}: {
  counts: LeadCounts;
  activeStage: LeadStage | null;
  onSelect: (stage: LeadStage | null) => void;
}) {
  const { t, format } = useWords();

  return (
    <Card
      level={2}
      title={t('leads.stages.title')}
      note={t('leads.stages.note', { count: counts.all })}
      footer={t('leads.stages.footer')}
    >
      <Kpis
        items={stages.map((stage) => {
          const value = counts.by_stage[stage];
          const isSelected = activeStage === stage;
          return {
            key: stage,
            anchor: `stage-${stage}`,
            label: t(stageWords[stage]),
            value: format.number(value),
            drawing: (
              <Row>
                <Text
                  size="small"
                  weight={isSelected ? 600 : 400}
                  tone={stage === 'in_conversation' ? 'magenta' : 'faint'}
                >
                  {t(stageSubWords[stage])}
                </Text>
              </Row>
            ),
            source: (
              <Col gap={4}>
                <Button
                  label={isSelected ? t('leads.table.filter.all_stages') : t(stageWords[stage])}
                  size="small"
                  kind="ghost"
                  onPress={() => onSelect(isSelected ? null : stage)}
                  anchor={`stage-filter-${stage}`}
                />
              </Col>
            ),
          };
        })}
      />
    </Card>
  );
}
