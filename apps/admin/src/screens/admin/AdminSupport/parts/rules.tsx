/** The fixed rules for "view as" support sessions (chapter 24 section 12). */
import { useWords } from '@superseo/screens/define';
import { Card, Col, Text } from '@superseo/ui';

export function RulesCard() {
  const { t } = useWords();
  return (
    <Card title={t('adminSupport.rules.title')} level={2} anchor="rules">
      <Col gap={8}>
        <Text size="small">{t('adminSupport.rules.length')}</Text>
        <Text size="small">{t('adminSupport.rules.mode')}</Text>
        <Text size="small">{t('adminSupport.rules.session')}</Text>
        <Text size="small" tone="dim">
          {t('adminSupport.rules.walls')}
        </Text>
        <Text size="small" tone="dim">
          {t('adminSupport.rules.blocked')}
        </Text>
        <Text size="small" tone="dim">
          {t('adminSupport.rules.log')}
        </Text>
      </Col>
    </Card>
  );
}
