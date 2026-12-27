/** Replay and fork forms for RunDetail. Chapter 18b section 2.3. */
import { ActAnswer } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Button, Card, Empty, Field, Note, Rule, Stack, Text, Textarea } from '@superseo/ui';
import { useEffect, useState } from 'react';
import { isRecord } from './shared.ts';

const { useForm, useGo } = screenHooks('RunDetail');

export function TryDifferentlyCard({ runId, selectedSeq }: { runId: string; selectedSeq: number | null }) {
  const { t } = useWords();
  const go = useGo();
  const [replayInputText, setReplayInputText] = useState('');
  const [replayNote, setReplayNote] = useState('');
  const [forkNote, setForkNote] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);

  useEffect(() => {
    setReplayInputText('');
    setReplayNote('');
    setForkNote('');
    setJsonError(null);
  }, [runId, selectedSeq]);

  const hasUnsavedRawInput = selectedSeq !== null && jsonError !== null;
  useHold('dirty', hasUnsavedRawInput);

  const recordKey = `${runId}:${selectedSeq ?? 'none'}`;

  const replayForm = useForm('run.replay', {
    record: recordKey,
    initial: { run_id: runId, seq: selectedSeq ?? 0 },
    thenGo: (data) => {
      go('RunDetail', { run: data.run_id });
    },
  });
  const forkForm = useForm('run.fork', {
    record: recordKey,
    initial: { run_id: runId, seq: selectedSeq ?? 0 },
    thenGo: (data) => {
      go('RunDetail', { run: data.run_id });
    },
  });

  const replayInputField = replayForm.field('input');
  const replayNoteField = replayForm.field('note');
  const forkNoteField = forkForm.field('note');

  if (selectedSeq === null) {
    return (
      <Card level={2} title={t('runDetail.try.title')} anchor="try-differently">
        <Empty>{t('runDetail.try.no_step')}</Empty>
      </Card>
    );
  }

  const handleReplayInputChange = (value: string) => {
    setReplayInputText(value);
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      setJsonError(null);
      replayInputField.onChange(undefined);
      return;
    }
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (!isRecord(parsed)) {
        setJsonError(t('runDetail.try.replay.invalid_json'));
        replayInputField.onChange(undefined);
        return;
      }
      setJsonError(null);
      replayInputField.onChange(parsed);
    } catch {
      setJsonError(t('runDetail.try.replay.invalid_json'));
      replayInputField.onChange(undefined);
    }
  };

  const handleReplayNoteChange = (value: string) => {
    setReplayNote(value);
    const trimmed = value.trim();
    replayNoteField.onChange(trimmed === '' ? undefined : trimmed);
  };

  const handleForkNoteChange = (value: string) => {
    setForkNote(value);
    const trimmed = value.trim();
    forkNoteField.onChange(trimmed === '' ? undefined : trimmed);
  };

  const submitReplay = () => {
    if (jsonError !== null) return;
    void replayForm.submit();
  };

  const submitFork = () => {
    void forkForm.submit();
  };

  return (
    <Card level={2} title={t('runDetail.try.title')} anchor="try-differently">
      <Stack gap={16}>
        <Text size="small" tone="dim">
          {t('runDetail.try.sub')}
        </Text>

        <Stack gap={8}>
          <Text weight={600} size="small">
            {t('runDetail.try.replay.title', { seq: selectedSeq })}
          </Text>
          <ChangedNote
            changed={replayForm.changed}
            labels={{
              input: t('runDetail.try.replay.input'),
              note: t('runDetail.try.replay.note'),
            }}
          />
          <ActAnswer act={replayForm.act} label={t('runDetail.try.replay.submit')} />
          {replayForm.stray.length > 0 ? <Note state="foul" title={replayForm.stray.join(' · ')} /> : null}
          <Field label={t('runDetail.try.replay.input')} error={jsonError ?? replayInputField.error}>
            <Textarea
              label={t('runDetail.try.replay.input')}
              value={replayInputText}
              onChange={handleReplayInputChange}
              anchor="replay-input"
            />
          </Field>
          <Field label={t('runDetail.try.replay.note')} error={replayNoteField.error}>
            <Textarea
              label={t('runDetail.try.replay.note')}
              value={replayNote}
              onChange={handleReplayNoteChange}
              anchor="replay-note"
            />
          </Field>
          <Button
            label={t('runDetail.try.replay.submit')}
            kind="primary"
            icon="history"
            busy={replayForm.act.isBusy}
            disabled={replayForm.act.whyNot !== null}
            reason={replayForm.act.whyNot ?? undefined}
            call={{ operation: 'run.replay', input: replayForm.shown }}
            anchor="replay-submit"
            onPress={submitReplay}
          />
        </Stack>

        <Rule />

        <Stack gap={8}>
          <Text weight={600} size="small">
            {t('runDetail.try.fork.title', { seq: selectedSeq })}
          </Text>
          <ChangedNote changed={forkForm.changed} labels={{ note: t('runDetail.try.fork.note') }} />
          <ActAnswer act={forkForm.act} label={t('runDetail.try.fork.submit')} />
          {forkForm.stray.length > 0 ? <Note state="foul" title={forkForm.stray.join(' · ')} /> : null}
          <Field label={t('runDetail.try.fork.note')} error={forkNoteField.error}>
            <Textarea
              label={t('runDetail.try.fork.note')}
              value={forkNote}
              onChange={handleForkNoteChange}
              anchor="fork-note"
            />
          </Field>
          <Button
            label={t('runDetail.try.fork.submit')}
            icon="fork"
            busy={forkForm.act.isBusy}
            disabled={forkForm.act.whyNot !== null}
            reason={forkForm.act.whyNot ?? undefined}
            call={{ operation: 'run.fork', input: forkForm.shown }}
            anchor="fork-submit"
            onPress={submitFork}
          />
        </Stack>
      </Stack>
    </Card>
  );
}
