/** Trace export and standing trace destination. Chapter 18b section 3.5. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { Card, Facts, Field, Input, Row, Select, Stack, Text } from '@superseo/ui';
import { useState } from 'react';

const { useRead, useAct } = screenHooks('Data');

type Carries = NonNullable<DataOf<'main', 'run.trace_destination_get'>['destination']>['carries'];

export function TracesSection() {
  const { t, format } = useWords();
  const dest = useRead('run.trace_destination_get', {}, { events: ['run.*'] });

  const [urlDraft, setUrlDraft] = useState<string | null>(null);
  const [carriesDraft, setCarriesDraft] = useState<Carries | null>(null);
  const [headerDraft, setHeaderDraft] = useState('');
  const [runIdsDraft, setRunIdsDraft] = useState('');
  const [exportTo, setExportTo] = useState<'file' | 'destination'>('file');

  useHold(
    'dirty',
    urlDraft !== null || carriesDraft !== null || headerDraft !== '' || runIdsDraft.trim() !== '',
  );

  const clearDrafts = () => {
    setUrlDraft(null);
    setCarriesDraft(null);
    setHeaderDraft('');
  };

  const saveDestAct = useAct('run.trace_destination_set', {
    forgets: true,
    refresh: ['run.trace_destination_get'],
    onDone: clearDrafts,
  });
  const clearDestAct = useAct('run.trace_destination_set', {
    forgets: true,
    refresh: ['run.trace_destination_get'],
    onDone: clearDrafts,
  });
  const exportAct = useAct('run.trace_export', {
    refresh: ['file.list'],
  });

  const runIds = runIdsDraft
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  return (
    <Card level={2} title={t('data.traces.title')} anchor="traces-card">
      <Stack gap={16}>
        <Reading read={dest}>
          {({ destination }) => {
            const urlValue = urlDraft ?? destination?.url ?? '';
            const carriesValue = carriesDraft ?? destination?.carries ?? 'time_and_cost';
            return (
              <Stack gap={12}>
                {destination === null ? (
                  <Text size="small" tone="dim">
                    {t('data.traces.none')}
                  </Text>
                ) : (
                  <Facts
                    items={[
                      { key: 'url', term: t('data.traces.url'), value: destination.url },
                      {
                        key: 'carries',
                        term: t('data.traces.carries'),
                        value:
                          destination.carries === 'content'
                            ? t('data.traces.carries.content')
                            : t('data.traces.carries.time_and_cost'),
                      },
                      {
                        key: 'header',
                        term: t('data.traces.header'),
                        value:
                          destination.header_set_at === null
                            ? t('data.traces.header_none')
                            : t('data.traces.header_set', { at: format.dateTime(destination.header_set_at) }),
                      },
                    ]}
                  />
                )}

                <Field label={t('data.traces.url')}>
                  <Input
                    value={urlValue}
                    onChange={(value) => setUrlDraft(value)}
                    anchor="trace-dest-url"
                    maxLength={2000}
                  />
                </Field>
                <Field label={t('data.traces.carries')}>
                  <Select
                    label={t('data.traces.carries')}
                    closeLabel={t('answer.close')}
                    value={carriesValue}
                    options={[
                      { value: 'time_and_cost' as const, label: t('data.traces.carries.time_and_cost') },
                      { value: 'content' as const, label: t('data.traces.carries.content') },
                    ]}
                    anchor="trace-dest-carries"
                    onChange={(next) => setCarriesDraft(next)}
                  />
                </Field>
                <Field label={t('data.traces.header')} hint={t('data.traces.header_hint')}>
                  <Input
                    value={headerDraft}
                    onChange={setHeaderDraft}
                    secret
                    anchor="trace-dest-header"
                    maxLength={4000}
                  />
                </Field>
                <Row wrap gap={8}>
                  <ActButton
                    act={saveDestAct}
                    input={{
                      url: urlValue.trim(),
                      carries: carriesValue,
                      ...(headerDraft.trim() === '' ? {} : { header: headerDraft.trim() }),
                    }}
                    label={t('data.traces.save')}
                    kind="ink"
                    size="small"
                    anchor="trace-dest-save"
                    disabled={urlValue.trim() === ''}
                    elsewhere
                  />
                  {destination === null ? null : (
                    <ActButton
                      act={clearDestAct}
                      input={{ url: null }}
                      label={t('data.traces.clear')}
                      kind="danger"
                      size="small"
                      anchor="trace-dest-clear"
                      elsewhere
                    />
                  )}
                </Row>
                <ActAnswer act={saveDestAct} label={t('data.traces.save')} done={t('data.traces.saved')} />
                <ActAnswer
                  act={clearDestAct}
                  label={t('data.traces.clear')}
                  done={t('data.traces.cleared')}
                />
              </Stack>
            );
          }}
        </Reading>

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('data.traces.export.title')}
          </Text>
          <Row wrap align="end" gap={12}>
            <Field label={t('data.traces.export.runs')}>
              <Input
                value={runIdsDraft}
                onChange={setRunIdsDraft}
                anchor="trace-export-runs"
                maxLength={1000}
              />
            </Field>
            <Field label={t('data.traces.export.to')}>
              <Select
                label={t('data.traces.export.to')}
                closeLabel={t('answer.close')}
                value={exportTo}
                options={[
                  { value: 'file' as const, label: t('data.traces.export.to_file') },
                  { value: 'destination' as const, label: t('data.traces.export.to_dest') },
                ]}
                anchor="trace-export-to"
                onChange={setExportTo}
              />
            </Field>
            <ActButton
              act={exportAct}
              input={{ run_ids: runIds, to: exportTo }}
              label={t('data.traces.export.action')}
              size="small"
              anchor="trace-export-button"
              disabled={runIds.length === 0}
              done={
                exportAct.now.state === 'ok'
                  ? t('data.traces.export.done', { count: exportAct.now.data.files.length })
                  : undefined
              }
            />
          </Row>
        </Stack>
      </Stack>
    </Card>
  );
}
