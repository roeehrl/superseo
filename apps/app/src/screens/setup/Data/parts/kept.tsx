/** Retention periods (`settings.retention_set`) and deleting a class of data (`org.data_delete`). Chapter 18b section 3.5. */
import { type DataClass, dataClasses } from '@superseo/api-contract/ops/main/org';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { Card, Field, Input, Row, Select, Stack, Table, Text } from '@superseo/ui';
import { useState } from 'react';

const { useRead, useAct } = screenHooks('Data');

const dataClassWords = {
  recordings: 'data.kept.class.recordings',
  raw_files: 'data.kept.class.raw_files',
  answers: 'data.kept.class.answers',
  numbers: 'data.kept.class.numbers',
  run_content: 'data.kept.class.run_content',
  mail: 'data.kept.class.mail',
  leads: 'data.kept.class.leads',
  chats: 'data.kept.class.chats',
  files: 'data.kept.class.files',
} as const satisfies Record<DataClass, string>;

export function KeptSection() {
  const { t } = useWords();
  const settings = useRead('settings.get', {}, { events: ['settings.*'] });
  const retentionAct = useAct('settings.retention_set', {
    refresh: ['settings.get'],
    onDone: (_, input) =>
      setDaysDraft((previous) => {
        const next = { ...previous };
        delete next[input.kind];
        return next;
      }),
  });
  const deleteAct = useAct('org.data_delete', { refresh: ['settings.get'] });

  const [daysDraft, setDaysDraft] = useState<Record<string, string>>({});
  const [dataClass, setDataClass] = useState<DataClass>('recordings');
  const [deleteNote, setDeleteNote] = useState('');
  useHold('dirty', Object.keys(daysDraft).length > 0 || deleteNote.trim() !== '');

  return (
    <Stack gap={16}>
      <Card level={2} title={t('data.kept.title')} note={t('data.kept.sub')} anchor="kept-card">
        <Stack gap={12}>
          <ActAnswer act={retentionAct} label={t('data.kept.save')} done={t('data.kept.saved')} />
          <Reading read={settings}>
            {(data) => (
              <Table
                label={t('data.kept.title')}
                rows={data.kept}
                keyOf={(row) => row.kind}
                anchorOf={(row) => `kept-${row.kind}`}
                columns={[
                  {
                    key: 'kind',
                    head: t('data.kept.col.kind'),
                    cell: (row) => (
                      <Text size="small" weight={600}>
                        {row.name}
                      </Text>
                    ),
                  },
                  {
                    key: 'days',
                    head: t('data.kept.col.days'),
                    cell: (row) => {
                      const typed = daysDraft[row.kind] ?? String(row.days);
                      const parsed = /^\d+$/.test(typed.trim()) ? Number(typed.trim()) : NaN;
                      const valid = Number.isInteger(parsed) && parsed >= 1 && parsed <= row.platform_days;
                      return (
                        <Field
                          label={t('data.kept.col.days')}
                          error={valid ? undefined : t('data.kept.invalid', { max: row.platform_days })}
                        >
                          <Input
                            value={typed}
                            onChange={(next) =>
                              setDaysDraft((previous) => ({ ...previous, [row.kind]: next }))
                            }
                            anchor={`kept-days-${row.kind}`}
                            maxLength={6}
                          />
                        </Field>
                      );
                    },
                  },
                  {
                    key: 'max',
                    head: t('data.kept.col.max'),
                    cell: (row) => (
                      <Text size="small" tone="dim">
                        {t('data.kept.days', { count: row.platform_days })}
                      </Text>
                    ),
                  },
                  {
                    key: 'action',
                    head: t('data.kept.col.action'),
                    quiet: true,
                    cell: (row) => {
                      const typed = daysDraft[row.kind] ?? String(row.days);
                      const parsed = /^\d+$/.test(typed.trim()) ? Number(typed.trim()) : NaN;
                      const valid = Number.isInteger(parsed) && parsed >= 1 && parsed <= row.platform_days;
                      return (
                        <Row gap={4}>
                          <ActButton
                            act={retentionAct}
                            input={{ kind: row.kind, days: valid ? parsed : row.days }}
                            label={t('data.kept.save_one', { name: row.name })}
                            size="small"
                            anchor={`kept-save-${row.kind}`}
                            disabled={!valid || parsed === row.days}
                            elsewhere
                          />
                          {row.days === row.platform_days ? null : (
                            <ActButton
                              act={retentionAct}
                              input={{ kind: row.kind, days: null }}
                              label={t('data.kept.reset_one', { name: row.name })}
                              size="small"
                              kind="ghost"
                              anchor={`kept-reset-${row.kind}`}
                              elsewhere
                            />
                          )}
                        </Row>
                      );
                    },
                  },
                ]}
              />
            )}
          </Reading>
        </Stack>
      </Card>

      <Card level={2} title={t('data.kept.delete.title')} anchor="data-delete-card">
        <Stack gap={12}>
          <Text size="small" tone="dim">
            {t('data.kept.delete.about')}
          </Text>
          <Row wrap align="end" gap={12}>
            <Field label={t('data.kept.delete.class')}>
              <Select
                label={t('data.kept.delete.class')}
                closeLabel={t('answer.close')}
                value={dataClass}
                options={dataClasses.map(({ key }) => ({ value: key, label: t(dataClassWords[key]) }))}
                anchor="data-delete-class"
                onChange={setDataClass}
              />
            </Field>
            <Field label={t('data.kept.delete.note')}>
              <Input value={deleteNote} onChange={setDeleteNote} anchor="data-delete-note" maxLength={1000} />
            </Field>
            <ActButton
              act={deleteAct}
              input={{
                data_class: dataClass,
                ...(deleteNote.trim() === '' ? {} : { note: deleteNote.trim() }),
              }}
              label={t('data.kept.delete.action')}
              kind="danger"
              size="small"
              anchor="data-delete-button"
              done={t('data.kept.delete.done')}
            />
          </Row>
        </Stack>
      </Card>
    </Stack>
  );
}
