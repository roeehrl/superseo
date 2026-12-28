/** Modals for SequenceDetail: edit sequence, enroll people, and ask for release. */
import { emailPacing } from '@superseo/api-contract/manifest/guardrails';
import { ActButton, FaultNote, RefusalNote } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Checkbox,
  Field,
  Input,
  Link,
  Modal,
  Note,
  Row,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { type SequenceDetailData, type SequencePreviewData, weekdayNumbers, weekdayWords } from './shared.ts';

const { useForm, useGo } = screenHooks('SequenceDetail');

type EnrollResult = DataOf<'main', 'outreach.sequence_enroll'>;

interface StepEdit {
  readonly position: number;
  readonly subject: string | null;
  readonly body: string;
  readonly wait_days: number;
}

const toStepEdits = (sequence: SequenceDetailData): StepEdit[] =>
  sequence.step_texts.map((step) => ({
    position: step.position,
    subject: step.subject,
    body: step.body,
    wait_days: step.wait_days,
  }));

function EditSequenceForm({ sequence, onClose }: { sequence: SequenceDetailData; onClose: () => void }) {
  const { t } = useWords();
  const initialSteps = toStepEdits(sequence);
  const [capText, setCapText] = useState(String(sequence.cap_per_day));
  const [capError, setCapError] = useState<string | undefined>(undefined);
  const [waitErrors, setWaitErrors] = useState<Readonly<Record<number, string>>>({});
  const [waitTexts, setWaitTexts] = useState<Readonly<Record<number, string>>>(() =>
    Object.fromEntries(initialSteps.map((s, idx) => [idx, String(s.wait_days)])),
  );

  const form = useForm('outreach.sequence_update', {
    initial: {
      sequence_id: sequence.id,
      name: sequence.name,
      mailbox_id: sequence.mailbox?.id ?? null,
      cap_per_day: sequence.cap_per_day,
      not_before: sequence.not_before,
      not_after: sequence.not_after,
      sending_hours: sequence.sending_hours,
      opt_out_line: sequence.opt_out_line ?? '',
      note: sequence.note ?? '',
      steps: initialSteps,
    },
    source: {
      name: sequence.name,
      mailbox_id: sequence.mailbox?.id ?? null,
      cap_per_day: sequence.cap_per_day,
      not_before: sequence.not_before,
      not_after: sequence.not_after,
      sending_hours: sequence.sending_hours,
      opt_out_line: sequence.opt_out_line ?? '',
      note: sequence.note ?? '',
      steps: initialSteps,
    },
    refresh: ['outreach.sequence_get', 'outreach.sequence_preview'],
    onDone: () => onClose(),
  });

  const nameField = form.field('name');
  const mailboxField = form.field('mailbox_id');
  const capField = form.field('cap_per_day');
  const notBeforeField = form.field('not_before');
  const notAfterField = form.field('not_after');
  const hoursField = form.field('sending_hours');
  const optOutField = form.field('opt_out_line');
  const noteField = form.field('note');
  const stepsField = form.field('steps');

  const steps = (stepsField.value ?? []) as readonly StepEdit[];
  const customHours = hoursField.value ?? null;
  const fromError = form.errors['sending_hours.from'] ?? hoursField.error;
  const toError = form.errors['sending_hours.to'];
  const daysError = form.errors['sending_hours.days'];

  const hasWaitError = Object.keys(waitErrors).length > 0;
  const firstLocalError = capError ?? Object.values(waitErrors)[0];

  const setSteps = (next: readonly StepEdit[]) => {
    stepsField.onChange(
      next.map((step, index) => ({
        ...step,
        position: index + 1,
      })),
    );
  };

  const toggleDay = (day: (typeof weekdayNumbers)[number], checked: boolean) => {
    if (customHours === null) return;
    const nextDays = checked
      ? [...new Set([...customHours.days, day])].sort((a, b) => a - b)
      : customHours.days.filter((d) => d !== day);
    hoursField.onChange({ ...customHours, days: nextDays });
  };

  return (
    <Stack gap={12}>
      <ChangedNote
        changed={form.changed}
        labels={{
          name: t('sequenceDetail.edit.name'),
          mailbox_id: t('sequenceDetail.edit.mailbox_id'),
          cap_per_day: t('sequenceDetail.edit.cap'),
          not_before: t('sequenceDetail.edit.not_before'),
          not_after: t('sequenceDetail.edit.not_after'),
          sending_hours: t('sequenceDetail.edit.sending_hours'),
          opt_out_line: t('sequenceDetail.edit.opt_out'),
          note: t('sequenceDetail.edit.note'),
          steps: t('sequenceDetail.edit.steps_title'),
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
      <Field label={t('sequenceDetail.edit.mailbox_id')} error={mailboxField.error}>
        <Input
          label={t('sequenceDetail.edit.mailbox_id')}
          value={mailboxField.value ?? ''}
          onChange={(val) => mailboxField.onChange(val.trim() === '' ? null : val.trim())}
          anchor="edit-sequence-mailbox"
        />
        <Text size="tiny" tone="faint">
          {t('sequenceDetail.edit.mailbox_note')}
        </Text>
      </Field>
      <Field label={t('sequenceDetail.edit.cap')} error={capError ?? capField.error}>
        <Input
          label={t('sequenceDetail.edit.cap')}
          value={capText}
          onChange={(val) => {
            setCapText(val);
            const trimmed = val.trim();
            if (!/^\d+$/.test(trimmed) || Number.parseInt(trimmed, 10) < 1) {
              setCapError(t('sequenceDetail.edit.invalid_number'));
              return;
            }
            setCapError(undefined);
            capField.onChange(Number.parseInt(trimmed, 10));
          }}
          anchor="edit-sequence-cap"
        />
      </Field>
      <Field label={t('sequenceDetail.edit.not_before')} error={notBeforeField.error}>
        <Input
          label={t('sequenceDetail.edit.not_before')}
          value={notBeforeField.value ?? ''}
          onChange={(val) => notBeforeField.onChange(val.trim() === '' ? null : val.trim())}
          anchor="edit-sequence-not-before"
        />
      </Field>
      <Field label={t('sequenceDetail.edit.not_after')} error={notAfterField.error}>
        <Input
          label={t('sequenceDetail.edit.not_after')}
          value={notAfterField.value ?? ''}
          onChange={(val) => notAfterField.onChange(val.trim() === '' ? null : val.trim())}
          anchor="edit-sequence-not-after"
        />
      </Field>
      <Stack gap={8}>
        <Checkbox
          label={t('sequenceDetail.edit.sending_hours_custom')}
          checked={customHours !== null}
          onChange={(checked) =>
            hoursField.onChange(checked ? { days: [1, 2, 3, 4, 5], from: '08:00', to: '12:00' } : null)
          }
          anchor="edit-sequence-hours-toggle"
        />
        {customHours !== null ? (
          <Stack gap={8}>
            <Field label={t('sequenceDetail.edit.sending_hours_days')} error={daysError}>
              <Row wrap gap={8}>
                {weekdayNumbers.map((day) => (
                  <Checkbox
                    key={day}
                    label={t(weekdayWords[day])}
                    checked={customHours.days.includes(day)}
                    onChange={(checked) => toggleDay(day, checked)}
                    anchor={`edit-sequence-day-${day}`}
                  />
                ))}
              </Row>
            </Field>
            <Field label={t('sequenceDetail.edit.sending_hours_from')} error={fromError}>
              <Input
                label={t('sequenceDetail.edit.sending_hours_from')}
                value={customHours.from}
                onChange={(val) => hoursField.onChange({ ...customHours, from: val })}
                anchor="edit-sequence-hours-from"
              />
            </Field>
            <Field label={t('sequenceDetail.edit.sending_hours_to')} error={toError}>
              <Input
                label={t('sequenceDetail.edit.sending_hours_to')}
                value={customHours.to}
                onChange={(val) => hoursField.onChange({ ...customHours, to: val })}
                anchor="edit-sequence-hours-to"
              />
            </Field>
          </Stack>
        ) : null}
      </Stack>
      <Stack gap={8}>
        <Row wrap gap={8}>
          <Text size="small" weight={600}>
            {t('sequenceDetail.edit.steps_title')}
          </Text>
          {steps.length < emailPacing.sequence_steps_most ? (
            <Button
              label={t('sequenceDetail.add_step')}
              size="small"
              onPress={() => {
                const nextIndex = steps.length;
                setSteps([
                  ...steps,
                  {
                    position: nextIndex + 1,
                    subject: nextIndex === 0 ? '' : null,
                    body: '',
                    wait_days: nextIndex === 0 ? 0 : 3,
                  },
                ]);
                setWaitTexts((prev) => ({ ...prev, [nextIndex]: nextIndex === 0 ? '0' : '3' }));
              }}
              anchor="edit-add-step"
            />
          ) : null}
        </Row>
        {stepsField.error ? (
          <Text size="tiny" tone="foul">
            {stepsField.error}
          </Text>
        ) : null}
        {steps.map((step, index) => (
          <Card
            key={`step-edit-${index + 1}`}
            ground="chart"
            label={t('sequenceDetail.edit.step_label', { n: index + 1 })}
            actions={
              <Button
                label={t('sequenceDetail.remove_step')}
                size="small"
                kind="ghost"
                onPress={() => {
                  const nextSteps = steps.filter((_, i) => i !== index);
                  setSteps(nextSteps);
                  setWaitTexts(
                    Object.fromEntries(nextSteps.map((s, i) => [i, String(i === 0 ? 0 : s.wait_days)])),
                  );
                  setWaitErrors({});
                }}
                anchor={`edit-remove-step-${index + 1}`}
              />
            }
          >
            <Stack gap={8}>
              <Field
                label={t('sequenceDetail.edit.step_subject')}
                error={form.errors[`steps.${index}.subject`]}
              >
                <Input
                  label={t('sequenceDetail.edit.step_subject')}
                  value={step.subject ?? ''}
                  onChange={(val) => {
                    const next = steps.map((item, i) =>
                      i === index ? { ...item, subject: val === '' ? null : val } : item,
                    );
                    setSteps(next);
                  }}
                  anchor={`edit-step-subject-${index + 1}`}
                />
              </Field>
              <Field label={t('sequenceDetail.edit.step_body')} error={form.errors[`steps.${index}.body`]}>
                <Textarea
                  label={t('sequenceDetail.edit.step_body')}
                  value={step.body}
                  onChange={(val) => {
                    const next = steps.map((item, i) => (i === index ? { ...item, body: val } : item));
                    setSteps(next);
                  }}
                  anchor={`edit-step-body-${index + 1}`}
                />
              </Field>
              {index > 0 ? (
                <Field
                  label={t('sequenceDetail.edit.step_wait')}
                  error={waitErrors[index] ?? form.errors[`steps.${index}.wait_days`]}
                >
                  <Input
                    label={t('sequenceDetail.edit.step_wait')}
                    value={waitTexts[index] ?? String(step.wait_days)}
                    onChange={(val) => {
                      setWaitTexts((prev) => ({ ...prev, [index]: val }));
                      const trimmed = val.trim();
                      if (!/^\d+$/.test(trimmed)) {
                        setWaitErrors((prev) => ({
                          ...prev,
                          [index]: t('sequenceDetail.edit.step_wait_invalid'),
                        }));
                        return;
                      }
                      const parsed = Number.parseInt(trimmed, 10);
                      if (parsed < 0 || parsed > 60) {
                        setWaitErrors((prev) => ({
                          ...prev,
                          [index]: t('sequenceDetail.edit.step_wait_invalid'),
                        }));
                        return;
                      }
                      setWaitErrors((prev) => {
                        const copy = { ...prev };
                        delete copy[index];
                        return copy;
                      });
                      const next = steps.map((item, i) =>
                        i === index ? { ...item, wait_days: parsed } : item,
                      );
                      setSteps(next);
                    }}
                    anchor={`edit-step-wait-${index + 1}`}
                  />
                </Field>
              ) : null}
            </Stack>
          </Card>
        ))}
      </Stack>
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
      <Row wrap gap={8}>
        <Button label={t('sequenceDetail.cancel')} onPress={onClose} />
        <ActButton
          form={form}
          label={t('sequenceDetail.save')}
          kind="ink"
          disabled={capError !== undefined || hasWaitError}
          reason={firstLocalError}
          anchor="edit-sequence-submit"
        />
      </Row>
    </Stack>
  );
}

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
  return (
    <Modal
      open={open}
      title={t('sequenceDetail.edit.title')}
      closeLabel={t('sequenceDetail.close')}
      onClose={onClose}
      anchor="edit-sequence-modal"
    >
      {open ? <EditSequenceForm sequence={sequence} onClose={onClose} /> : null}
    </Modal>
  );
}

function EnrollForm({ sequenceId, onClose }: { sequenceId: string; onClose: () => void }) {
  const { t } = useWords();
  const go = useGo();
  const [batchRaw, setBatchRaw] = useState('');
  const [result, setResult] = useState<EnrollResult | null>(null);
  const form = useForm('outreach.sequence_enroll', {
    initial: { sequence_id: sequenceId },
    refresh: ['outreach.sequence_get', 'outreach.sequence_preview'],
    onDone: (data) => {
      setResult(data);
      setBatchRaw('');
    },
  });

  const leadField = form.field('lead_id');
  const personField = form.field('person_id');
  const lineField = form.field('personal_line');
  const factField = form.field('lead_fact_id');

  const updateBatch = (next: string) => {
    setBatchRaw(next);
    setResult(null);
    const people = next
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((lead_id) => ({ lead_id, personal_line: null, lead_fact_id: null }));
    form.set({ people: people.length > 0 ? people : undefined });
  };

  return (
    <Stack gap={12}>
      <Note title={t('sequenceDetail.enroll.note')}>
        <Row wrap gap={6}>
          <Text size="small">{t('sequenceDetail.enroll.leads_hint')}</Text>
          <Link href={go.to('Leads', {})}>
            <Text size="small">{t('sequenceDetail.open_leads')}</Text>
          </Link>
        </Row>
      </Note>
      {result !== null ? (
        <Note
          state={result.left_out.length > 0 ? 'watch' : 'fair'}
          title={[
            t('sequenceDetail.enroll.added', { count: result.added.length }),
            result.left_out.length > 0
              ? t('sequenceDetail.enroll.left_out', { count: result.left_out.length })
              : null,
          ]
            .filter(Boolean)
            .join(' ')}
          anchor="enroll-summary"
        >
          <Stack gap={4}>
            {result.left_out.map((item, idx) => (
              <Text key={`${item.lead_id ?? item.person_id ?? 'row'}-${idx}`} size="small">
                {t('sequenceDetail.enroll.left_out_row', {
                  who: item.person_id ?? item.lead_id ?? String(idx + 1),
                  why: item.why,
                })}
              </Text>
            ))}
          </Stack>
        </Note>
      ) : null}
      <Field label={t('sequenceDetail.enroll.lead_id')} error={leadField.error}>
        <Input
          label={t('sequenceDetail.enroll.lead_id')}
          value={leadField.value ?? ''}
          onChange={(val) => {
            setResult(null);
            leadField.onChange(val === '' ? undefined : val);
          }}
          anchor="enroll-lead-id"
        />
      </Field>
      <Field label={t('sequenceDetail.enroll.person_id')} error={personField.error}>
        <Input
          label={t('sequenceDetail.enroll.person_id')}
          value={personField.value ?? ''}
          onChange={(val) => {
            setResult(null);
            personField.onChange(val === '' ? undefined : val);
          }}
          anchor="enroll-person-id"
        />
      </Field>
      <Field label={t('sequenceDetail.enroll.personal_line')} error={lineField.error}>
        <Textarea
          label={t('sequenceDetail.enroll.personal_line')}
          value={lineField.value ?? ''}
          onChange={(val) => {
            setResult(null);
            lineField.onChange(val === '' ? null : val);
          }}
          anchor="enroll-personal-line"
        />
      </Field>
      <Field label={t('sequenceDetail.enroll.lead_fact_id')} error={factField.error}>
        <Input
          label={t('sequenceDetail.enroll.lead_fact_id')}
          value={factField.value ?? ''}
          onChange={(val) => {
            setResult(null);
            factField.onChange(val === '' ? null : val);
          }}
          anchor="enroll-lead-fact-id"
        />
      </Field>
      <Field label={t('sequenceDetail.enroll.batch_label')} error={form.errors.people}>
        <Textarea
          label={t('sequenceDetail.enroll.batch_label')}
          value={batchRaw}
          onChange={updateBatch}
          anchor="enroll-batch"
        />
      </Field>
      <Row wrap gap={8}>
        <Button
          label={t(result !== null ? 'sequenceDetail.enroll.done_button' : 'sequenceDetail.cancel')}
          onPress={onClose}
        />
        <ActButton form={form} label={t('sequenceDetail.add_people')} kind="ink" anchor="enroll-submit" />
      </Row>
    </Stack>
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
  return (
    <Modal
      open={open}
      title={t('sequenceDetail.enroll.title')}
      closeLabel={t('sequenceDetail.close')}
      onClose={onClose}
      anchor="enroll-modal"
    >
      {open ? <EnrollForm sequenceId={sequenceId} onClose={onClose} /> : null}
    </Modal>
  );
}

function StartSequenceForm({
  sequenceId,
  previewRead,
  onClose,
}: {
  sequenceId: string;
  previewRead: Read<SequencePreviewData>;
  onClose: () => void;
}) {
  const { t } = useWords();
  const go = useGo();
  const preview = previewRead.state === 'ready' ? previewRead.data : null;
  const form = useForm('outreach.sequence_start', {
    initial: {
      sequence_id: sequenceId,
      ...(preview?.fingerprint ? { fingerprint: preview.fingerprint } : {}),
    },
    refresh: ['outreach.sequence_get', 'outreach.sequence_preview'],
  });
  const outcome = form.act.now;
  const isFinished = outcome.state === 'released' || outcome.state === 'waits' || outcome.state === 'ok';

  const noteField = form.field('note');
  const formFingerprint = form.values.fingerprint ?? null;
  const fingerprintChanged =
    preview?.fingerprint !== undefined &&
    preview?.fingerprint !== null &&
    formFingerprint !== null &&
    formFingerprint !== preview.fingerprint;

  const canStart = previewRead.state === 'ready' && preview !== null && preview.may_start;
  const disabledReason =
    previewRead.state === 'loading'
      ? t('sequenceDetail.start.preview_loading')
      : preview === null
        ? t('sequenceDetail.start.preview_missing')
        : !preview.may_start
          ? (preview.problems[0] ?? t('sequenceDetail.start.blocked'))
          : undefined;

  return (
    <Stack gap={12}>
      <Note title={t('sequenceDetail.start.note')} state="sea" />
      {previewRead.state === 'refused' && previewRead.refusal !== null ? (
        <RefusalNote refusal={previewRead.refusal} />
      ) : previewRead.state === 'failed' && previewRead.fault !== null ? (
        <FaultNote fault={previewRead.fault} onRetry={previewRead.retry} />
      ) : null}
      {preview && !preview.may_start ? (
        <Note state="watch" title={t('sequenceDetail.start.blocked')} anchor="start-blocked">
          <Stack gap={4}>
            {preview.problems.map((problem) => (
              <Text key={problem} size="small">
                {problem}
              </Text>
            ))}
          </Stack>
        </Note>
      ) : null}
      {fingerprintChanged && preview?.fingerprint ? (
        <Note
          state="watch"
          title={t('sequenceDetail.start.fingerprint_changed')}
          anchor="start-fingerprint-changed"
          actions={
            <Button
              label={t('sequenceDetail.start.fingerprint_refresh')}
              size="small"
              onPress={() => form.set({ fingerprint: preview.fingerprint ?? undefined })}
              anchor="start-refresh-fingerprint"
            />
          }
        />
      ) : null}
      <Field label={t('sequenceDetail.start.request_note')} error={noteField.error}>
        <Textarea
          label={t('sequenceDetail.start.request_note')}
          value={noteField.value ?? ''}
          onChange={(val) => noteField.onChange(val === '' ? undefined : val)}
          anchor="start-sequence-note"
        />
      </Field>
      {outcome.state === 'released' ? (
        <Note
          state="fair"
          title={t('sequenceDetail.start.released_standing')}
          anchor="released"
          actions={
            <Button
              label={t('sequenceDetail.open_standing')}
              size="small"
              href={go.to('StandingApprovalDetail', { standing: outcome.under.standing_approval_id })}
            />
          }
        />
      ) : outcome.state === 'waits' ? (
        <Note
          state="magenta"
          title={t('sequenceDetail.start.queued_approval')}
          anchor="waits"
          actions={
            <Button
              label={t('sequenceDetail.open_approval')}
              size="small"
              href={go.to('ApprovalDetail', { approval: outcome.approval.id })}
            />
          }
        />
      ) : outcome.state === 'ok' ? (
        <Note
          state="sea"
          title={t('sequenceDetail.start.queued_approval')}
          anchor="waits"
          actions={
            <Button
              label={t('sequenceDetail.open_approval')}
              size="small"
              href={go.to('ApprovalDetail', { approval: outcome.data.approval_id })}
            />
          }
        />
      ) : null}
      <Row wrap gap={8}>
        <Button label={t(isFinished ? 'sequenceDetail.close' : 'sequenceDetail.cancel')} onPress={onClose} />
        {isFinished ? null : (
          <ActButton
            form={form}
            label={t('sequenceDetail.start.submit')}
            kind="primary"
            disabled={!canStart}
            reason={disabledReason}
            anchor="start-sequence-submit"
          />
        )}
      </Row>
    </Stack>
  );
}

export function StartSequenceModal({
  open,
  sequenceId,
  previewRead,
  onClose,
}: {
  open: boolean;
  sequenceId: string;
  previewRead: Read<SequencePreviewData>;
  onClose: () => void;
}) {
  const { t } = useWords();
  return (
    <Modal
      open={open}
      title={t('sequenceDetail.start.title')}
      closeLabel={t('sequenceDetail.close')}
      onClose={onClose}
      anchor="start-sequence-modal"
    >
      {open ? (
        <StartSequenceForm sequenceId={sequenceId} previewRead={previewRead} onClose={onClose} />
      ) : null}
    </Modal>
  );
}
