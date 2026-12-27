/** Fixed summary of what the platform holds versus what stays on a runner machine (D47, D58). */
import { useWords } from '@superseo/screens/define';
import { Card, Text } from '@superseo/ui';
import { DataTable } from '@superseo/ui/charts';

export function HeldCard() {
  const { t } = useWords();
  return (
    <Card
      title={t('adminRunners.held.title')}
      level={2}
      footer={
        <Text size="small" tone="dim">
          {t('adminRunners.held.cloud_note')}
        </Text>
      }
    >
      <DataTable
        caption={t('adminRunners.held.title')}
        shown
        columns={[{ head: t('adminRunners.held.platform') }, { head: t('adminRunners.held.machine') }]}
        rows={[
          {
            id: 'identity',
            cells: [t('adminRunners.held.row_identity'), t('adminRunners.held.row_profile')],
          },
          {
            id: 'health',
            cells: [t('adminRunners.held.row_health'), t('adminRunners.held.row_content')],
          },
        ]}
      />
    </Card>
  );
}
