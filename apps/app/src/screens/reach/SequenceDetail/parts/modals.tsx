/** Modals for SequenceDetail: edit sequence, enroll people, and ask for release. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Button, Field, Input, Modal, Note, Stack, Textarea } from '@superseo/ui';
import type { SequenceDetailData, SequencePreviewData } from './shared.ts';

const { useForm } = screenHooks('SequenceDetail');

export function EditSequenceModal({
  open,
  sequence,
  onClose,
}: {
  open: boolean;
  sequence: SequenceDetailData;
  onClose: () => void;
}) {
  const { t } = useWords();
  const form = useForm('outreach.sequence_update', {
    initial: {
      sequence_id: sequence.id,
      name: sequence.name,
      cap_per_day: sequence.cap_per_day,
      opt_out_line: sequence.opt_out_line ?? '',
      note: sequence.note ?? '',
    },
    source: {
      name: sequence.name,
      cap_per_day: sequence.cap_per_day,
      opt_out_line: sequence.opt_out_line ?? '',
      note: sequence.note ?? '',
    },
    refresh: ['outreach.sequence_get', 'outreach.sequence_preview'],
    onDone: () => onClose(),
  });

  const nameField = form.field('name');
  const capField = form.field('cap_per_day');
  const optOutField = form.field('opt_out_line');
  const noteField = form.field('note');

  return (
    <Modal
      open={open}
      title={t('sequenceDetail.edit.title')}
      closeLabel={t('sequenceDetail.close')}
      onClose={onClose}
      anchor="edit-sequence-modal"
      footer={
        <>
          <Button label={t('sequenceDetail.cancel')} onPress={onClose} />
          <ActButton form={form} label={t('sequenceDetail.save')} kind="ink" anchor="edit-sequence-submit" />
        </>
      }
    >
      <Stack gap={12}>
        {sequence.state !== 'draft' ? (
          <Note title={t('sequenceDetail.edit.dirty_warning')} state="watch" />
        ) : null}
        <ChangedNote
          changed={form.changed}
          labels={{
            name: t('sequenceDetail.edit.name'),
            cap_per_day: t('sequenceDetail.edit.cap'),
            opt_out_line: t('sequenceDetail.edit.opt_out'),
            note: t('sequenceDetail.edit.note'),
          }}
        />
        <Field label={t('sequenceDetail.edit.name')} error={nameField.error}>
          <Input
            label={t('sequenceDetail.edit.name')}
            value={nameField.value ?? ''}
            onChange={(val) => nameField.onChange(val)}
            anchor="edit-sequence-name"
          />
        </Field>
        <Field label={t('sequenceDetail.edit.cap')} error={capField.error}>
          <Input
            label={t('sequenceDetail.edit.cap')}
            value={capField.value === undefined ? '' : String(capField.value)}
            onChange={(val) => {
              const parsed = Number.parseInt(val, 10);
              capField.onChange(Number.isNaN(parsed) ? undefined : parsed);
            }}
            anchor="edit-sequence-cap"
          />
        </Field>
        <Field label={t('sequenceDetail.edit.opt_out')} error={optOutField.error}>
          <Input
            label={t('sequenceDetail.edit.opt_out')}
            value={optOutField.value ?? ''}
            onChange={(val) => optOutField.onChange(val)}
            anchor="edit-sequence-opt-out"
          />
        </Field>
        <Field label={t('sequenceDetail.edit.note')} error={noteField.error}>
          <Textarea
            label={t('sequenceDetail.edit.note')}
            value={noteField.value ?? ''}
            onChange={(val) => noteField.onChange(val)}
            anchor="edit-sequence-note"
          />
        </Field>
      </Stack>
    </Modal>
  );
}

export function EnrollModal({
  open,
  sequenceId,
  onClose,
}: {
  open: boolean;
  sequenceId: string;
  onClose: () => void;
}) {
  const { t } = useWords();
  const form = useForm('outreach.sequence_enroll', {
    initial: { sequence_id: sequenceId },
    refresh: ['outreach.sequence_get', 'outreach.sequence_preview'],
    onDone: () => onClose(),
  });

  const leadField = form.field('lead_id');
  const personField = form.field('person_id');
  const lineField = form.field('personal_line');
  const factField = form.field('lead_fact_id');

  return (
    <Modal
      open={open}
      title={t('sequenceDetail.enroll.title')}
      closeLabel={t('sequenceDetail.close')}
      onClose={onClose}
      anchor="enroll-modal"
      footer={
        <>
          <Button label={t('sequenceDetail.cancel')} onPress={onClose} />
          <ActButton form={form} label={t('sequenceDetail.add_people')} kind="ink" anchor="enroll-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <Note title={t('sequenceDetail.enroll.note')} />
        <Field label={t('sequenceDetail.enroll.lead_id')} error={leadField.error}>
          <Input
            label={t('sequenceDetail.enroll.lead_id')}
            value={leadField.value ?? ''}
            onChange={(val) => leadField.onChange(val === '' ? undefined : val)}
            anchor="enroll-lead-id"
          />
        </Field>
        <Field label={t('sequenceDetail.enroll.person_id')} error={personField.error}>
          <Input
            label={t('sequenceDetail.enroll.person_id')}
            value={personField.value ?? ''}
            onChange={(val) => personField.onChange(val === '' ? undefined : val)}
            anchor="enroll-person-id"
          />
        </Field>
        <Field label={t('sequenceDetail.enroll.personal_line')} error={lineField.error}>
          <Textarea
            label={t('sequenceDetail.enroll.personal_line')}
            value={lineField.value ?? ''}
            onChange={(val) => lineField.onChange(val === '' ? null : val)}
            anchor="enroll-personal-line"
          />
        </Field>
        <Field label={t('sequenceDetail.enroll.lead_fact_id')} error={factField.error}>
          <Input
            label={t('sequenceDetail.enroll.lead_fact_id')}
            value={factField.value ?? ''}
            onChange={(val) => factField.onChange(val === '' ? null : val)}
            anchor="enroll-lead-fact-id"
          />
        </Field>
      </Stack>
    </Modal>
  );
}

export function StartSequenceModal({
  open,
  sequenceId,
  preview,
  onClose,
}: {
  open: boolean;
  sequenceId: string;
  preview: SequencePreviewData | null;
  onClose: () => void;
}) {
  const { t } = useWords();
  const form = useForm('outreach.sequence_start', {
    initial: {
      sequence_id: sequenceId,
      ...(preview?.fingerprint ? { fingerprint: preview.fingerprint } : {}),
    },
    refresh: ['outreach.sequence_get', 'outreach.sequence_preview'],
    onDone: () => onClose(),
  });

  const noteField = form.field('note');

  return (
    <Modal
      open={open}
      title={t('sequenceDetail.start.title')}
      closeLabel={t('sequenceDetail.close')}
      onClose={onClose}
      anchor="start-sequence-modal"
      footer={
        <>
          <Button label={t('sequenceDetail.cancel')} onPress={onClose} />
          <ActButton
            form={form}
            label={t('sequenceDetail.start.submit')}
            kind="primary"
            anchor="start-sequence-submit"
          />
        </>
      }
    >
      <Stack gap={12}>
        <Note title={t('sequenceDetail.start.note')} state="sea" />
        <Field label={t('sequenceDetail.start.request_note')} error={noteField.error}>
          <Textarea
            label={t('sequenceDetail.start.request_note')}
            value={noteField.value ?? ''}
            onChange={(val) => noteField.onChange(val === '' ? undefined : val)}
            anchor="start-sequence-note"
          />
        </Field>
      </Stack>
    </Modal>
  );
}
