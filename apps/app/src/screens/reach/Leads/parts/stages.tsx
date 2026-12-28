/** Stage breakdown card matching chapter 21 section 10 (18a §14 row 5). */
import { useWords } from '@superseo/screens/define';
import { Button, Card, Col, Eyebrow, Kpis, Text, useTheme } from '@superseo/ui';
import { View } from 'react-native';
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
  const { colors, radius, width } = useTheme();

  const items = stages.map((stage) => {
    const value = counts.by_stage[stage];
    const isSelected = activeStage === stage;
    return {
      key: stage,
      anchor: `stage-${stage}`,
      label: t(stageWords[stage]),
      value: format.number(value),
      sub: t(stageSubWords[stage]),
      isSelected,
      highlight: stage === 'in_conversation',
      actionLabel: isSelected ? t('leads.table.filter.all_stages') : t(stageWords[stage]),
      onPress: () => onSelect(isSelected ? null : stage),
    };
  });

  return (
    <Card
      level={2}
      title={t('leads.stages.title')}
      note={t('leads.stages.note', { count: counts.all })}
      footer={t('leads.stages.footer')}
    >
      {width === 'wide' ? (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'nowrap',
            backgroundColor: colors.line,
            gap: 1,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: radius.control,
            overflow: 'hidden',
          }}
        >
          {items.map((item) => (
            <View
              key={item.key}
              testID={item.anchor}
              style={{
                flex: 1,
                minWidth: 0,
                backgroundColor: colors.card,
                paddingVertical: 12,
                paddingHorizontal: 10,
                gap: 4,
              }}
            >
              <Eyebrow lines={1}>{item.label}</Eyebrow>
              <Text size="figure" face="title" weight={600}>
                {item.value}
              </Text>
              <Text
                size="tiny"
                weight={item.isSelected ? 600 : 400}
                tone={item.highlight ? 'magenta' : 'faint'}
                lines={2}
              >
                {item.sub}
              </Text>
              <Col gap={4}>
                <Button
                  label={item.actionLabel}
                  size="small"
                  kind="ghost"
                  onPress={item.onPress}
                  anchor={`stage-filter-${item.key}`}
                />
              </Col>
            </View>
          ))}
        </View>
      ) : (
        <Kpis
          items={items.map((item) => ({
            key: item.key,
            anchor: item.anchor,
            label: item.label,
            value: item.value,
            drawing: (
              <Text
                size="small"
                weight={item.isSelected ? 600 : 400}
                tone={item.highlight ? 'magenta' : 'faint'}
              >
                {item.sub}
              </Text>
            ),
            source: (
              <Col gap={4}>
                <Button
                  label={item.actionLabel}
                  size="small"
                  kind="ghost"
                  onPress={item.onPress}
                  anchor={`stage-filter-${item.key}`}
                />
              </Col>
            ),
          }))}
        />
      )}
    </Card>
  );
}
