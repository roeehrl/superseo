/** Replay and fork forms for RunDetail. Chapter 18b section 2.3. */
import { ActAnswer } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Button, Card, Empty, Field, Note, Rule, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import { isRecord } from './shared.ts';

const { useForm, useGo } = screenHooks('RunDetail');

export function TryDifferentlyCard({ runId, selectedSeq }: { runId: string; selectedSeq: number | null }) {
  const { t } = useWords();
  const go = useGo();
  const [replayInputText, setReplayInputText] = useState('');
  const [replayNote, setReplayNote] = useState('');
  const [forkNote, setForkNote] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);

  const replayForm = useForm('run.replay', {
    initial: { run_id: runId, seq: selectedSeq ?? 0 },
    thenGo: (data) => {
      go('RunDetail', { run: data.run_id });
    },
  });
  const forkForm = useForm('run.fork', {
    initial: { run_id: runId, seq: selectedSeq ?? 0 },
    thenGo: (data) => {
      go('RunDetail', { run: data.run_id });
    },
  });

  if (selectedSeq === null) {
    return (
      <Card level={2} title={t('runDetail.try.title')} anchor="try-differently">
        <Empty>{t('runDetail.try.no_step')}</Empty>
      </Card>
    );
  }

  const submitReplay = () => {
    let parsedInput: Record<string, unknown> | undefined;
    if (replayInputText.trim().length > 0) {
      try {
        const parsed: unknown = JSON.parse(replayInputText);
        if (!isRecord(parsed)) {
          setJsonError(t('runDetail.try.replay.invalid_json'));
          return;
        }
        parsedInput = parsed;
      } catch {
        setJsonError(t('runDetail.try.replay.invalid_json'));
        return;
      }
    }
    setJsonError(null);
    replayForm.set({
      run_id: runId,
      seq: selectedSeq,
      ...(parsedInput === undefined ? {} : { input: parsedInput }),
      ...(replayNote.trim() === '' ? {} : { note: replayNote.trim() }),
    });
    void replayForm.submit();
  };

  const submitFork = () => {
    forkForm.set({
      run_id: runId,
      seq: selectedSeq,
      ...(forkNote.trim() === '' ? {} : { note: forkNote.trim() }),
    });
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
          <Field label={t('runDetail.try.replay.input')}>
            <Textarea
              label={t('runDetail.try.replay.input')}
              value={replayInputText}
              onChange={(value: string) => {
                setReplayInputText(value);
                setJsonError(null);
                replayForm.set({ run_id: runId, seq: selectedSeq });
              }}
              anchor="replay-input"
            />
          </Field>
          {jsonError === null ? null : <Note state="foul" title={jsonError} />}
          <Field label={t('runDetail.try.replay.note')}>
            <Textarea
              label={t('runDetail.try.replay.note')}
              value={replayNote}
              onChange={(value: string) => {
                setReplayNote(value);
                replayForm.set({ ...(value.trim() === '' ? {} : { note: value.trim() }) });
              }}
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
            call={{ operation: 'run.replay', input: { run_id: runId, seq: selectedSeq } }}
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
          <Field label={t('runDetail.try.fork.note')}>
            <Textarea
              label={t('runDetail.try.fork.note')}
              value={forkNote}
              onChange={(value: string) => {
                setForkNote(value);
                forkForm.set({ ...(value.trim() === '' ? {} : { note: value.trim() }) });
              }}
              anchor="fork-note"
            />
          </Field>
          <Button
            label={t('runDetail.try.fork.submit')}
            icon="fork"
            busy={forkForm.act.isBusy}
            disabled={forkForm.act.whyNot !== null}
            reason={forkForm.act.whyNot ?? undefined}
            call={{ operation: 'run.fork', input: { run_id: runId, seq: selectedSeq } }}
            anchor="fork-submit"
            onPress={submitFork}
          />
        </Stack>
      </Stack>
    </Card>
  );
}
