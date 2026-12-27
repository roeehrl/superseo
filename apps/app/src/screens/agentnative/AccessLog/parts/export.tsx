/** The export of the logs. It is made by the worker, and it is listed on Data. */
import { ActButton } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { type InputOf, screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { Button, Field, Modal, Select, Stack, Text } from '@superseo/ui';
import { useState } from 'react';

const { useAct, useGo } = screenHooks('AccessLog');

type Input = InputOf<'main', 'org.export_start'>;

const kinds = [
  { value: 'all', words: 'accessLog.export.all' },
  { value: 'changes', words: 'accessLog.export.changes' },
  { value: 'reads', words: 'accessLog.export.reads' },
  { value: 'calls', words: 'accessLog.export.calls' },
] as const;
type Kind = (typeof kinds)[number]['value'];
/** A spreadsheet holds one log, and JSON all three. */
const holds = {
  all: { records: ['audit_log', 'access_log', 'mcp_calls'], format: 'json' },
  changes: { records: ['audit_log'], format: 'csv' },
  reads: { records: ['access_log'], format: 'csv' },
  calls: { records: ['mcp_calls'], format: 'csv' },
} as const satisfies Record<Kind, Pick<Input, 'records' | 'format'>>;

const dayOf = (at: Date) => at.toISOString().slice(0, 10);

export function ExportLog({ from }: { from: Date }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const [isOpen, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>('all');
  const start = useAct('org.export_start');
  const whyNot = useWhyNot('org.export_start');
  useHold('dialog', isOpen);
  const days = { from: dayOf(from), to: dayOf(clock.now()) };
  const inWords = { from: format.date(days.from), to: format.date(days.to) };
  const { records, format: kindOfFile } = holds[kind];
  const isDone = start.now.state === 'ok';
  return (
    <>
      <Button
        label={t('accessLog.export.open')}
        icon="download"
        anchor="export"
        disabled={whyNot !== null}
        reason={whyNot ?? undefined}
        onPress={() => setOpen(true)}
      />
      <Modal
        open={isOpen}
        title={t('accessLog.export.title')}
        size="small"
        anchor="export-dialog"
        closeLabel={t('accessLog.close')}
        onClose={() => {
          start.close();
          setOpen(false);
        }}
        footer={
          isDone ? (
            <Button
              label={t('accessLog.export.data')}
              kind="ink"
              anchor="to-data"
              {...go.way('Data', { part: 'exports' })}
            />
          ) : undefined
        }
      >
        <Stack gap={12}>
          <Field label={t('accessLog.export.what')}>
            <Select
              label={t('accessLog.export.what')}
              closeLabel={t('accessLog.close')}
              anchor="export-what"
              value={kind}
              onChange={(value) => {
                start.close();
                setKind(value);
              }}
              options={kinds.map(({ value, words }) => ({ value, label: t(words) }))}
            />
          </Field>
          <Text size="small" tone="dim">
            {t('accessLog.export.days', inWords)}
          </Text>
          <ActButton
            act={start}
            input={{
              records: [...records],
              format: kindOfFile,
              name: t('accessLog.export.name', inWords),
              ...days,
            }}
            label={t('accessLog.export.start')}
            done={t('accessLog.export.done')}
            kind="ink"
            anchor="start-export"
            disabled={isDone}
          />
        </Stack>
      </Modal>
    </>
  );
}
