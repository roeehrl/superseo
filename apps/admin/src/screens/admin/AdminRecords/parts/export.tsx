/** Export modal for the platform audit log (Admin only). */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Col, Link, Modal, Mono, Note, Select, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { type RecordsRange, rangeDays } from './records.ts';

const { useForm } = screenHooks('AdminRecords');

export function ExportAction({ range }: { range: RecordsRange }) {
  const { t } = useWords();
  const { clock, words } = useEngine();
  const [open, setOpen] = useState(false);
  const days = rangeDays(range, clock.now());
  const form = useForm('audit.export', {
    initial: { format: 'csv' as const, ...days },
    record: range,
  });
  const formatField = form.field('format');

  return (
    <>
      <Button
        label={t('adminRecords.export.button')}
        icon="download"
        anchor="export-open"
        onPress={() => setOpen(true)}
      />
      <Modal
        open={open}
        title={t('adminRecords.export.title')}
        closeLabel={words('answer.close')}
        onClose={() => setOpen(false)}
        anchor="export-modal"
      >
        <Stack gap={12}>
          <Text size="small" tone="dim">
            {t('adminRecords.export.about')}
          </Text>
          <Text size="small" face="mono" anchor="export-range">
            {days.from && days.to
              ? t('adminRecords.export.range_days', { from: days.from, to: days.to })
              : t('adminRecords.export.range_all')}
          </Text>
          <Col gap={4}>
            <Select
              label={t('adminRecords.export.format')}
              value={formatField.value ?? 'csv'}
              onChange={(value) => formatField.onChange(value)}
              options={[
                { value: 'csv', label: t('adminRecords.export.format_csv') },
                { value: 'json', label: t('adminRecords.export.format_json') },
              ]}
              closeLabel={words('answer.close')}
              anchor="export-format"
            />
          </Col>
          {form.act.now.state === 'ok' ? (
            <Note
              state="fair"
              title={t('adminRecords.export.done', {
                name: form.act.now.data.name,
                count: form.act.now.data.row_count,
              })}
              told
              anchor="export-done"
            >
              <Col gap={4}>
                <Text size="small" tone="dim">
                  {t('adminRecords.export.download_path')}
                </Text>
                <Link href={form.act.now.data.path}>
                  <Mono>{form.act.now.data.path}</Mono>
                </Link>
              </Col>
            </Note>
          ) : null}
          <ActButton form={form} label={t('adminRecords.export.submit')} kind="ink" anchor="export-submit" />
        </Stack>
      </Modal>
    </>
  );
}
