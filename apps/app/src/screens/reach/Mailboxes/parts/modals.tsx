/** Modals for Mailboxes: pause, settings, add/import/lift do-not-contact entries. */
import { ActButton, FaultNote, RefusalNote } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Checkbox,
  Field,
  Input,
  Modal,
  Note,
  Row,
  Select,
  Stack,
  Text,
  Textarea,
  Waiting,
} from '@superseo/ui';
import { useState } from 'react';
import {
  type MailboxDetail,
  type MailboxSummary,
  type SuppressionItem,
  weekdayNumbers,
  weekdayWords,
} from './shared.ts';

const { useForm } = screenHooks('Mailboxes');

type ImportResult = DataOf<'main', 'suppression.import'>;

function PauseMailboxForm({ mailbox, onClose }: { mailbox: MailboxSummary; onClose: () => void }) {
  const { t } = useWords();
  const form = useForm('outreach.mailbox_pause', {
    initial: { mailbox_id: mailbox.id, reason: '' },
    refresh: ['outreach.mailbox_list', 'outreach.mailbox_get'],
    onDone: () => onClose(),
  });
  const reasonField = form.field('reason');

  return (
    <Stack gap={12}>
      <Field label={t('mailboxes.pause_modal.reason')} error={reasonField.error}>
        <Textarea
          label={t('mailboxes.pause_modal.reason')}
          value={reasonField.value ?? ''}
          onChange={(val) => reasonField.onChange(val)}
          anchor="pause-mailbox-reason"
        />
      </Field>
      <Row wrap gap={8}>
        <Button label={t('mailboxes.cancel')} onPress={onClose} />
        <ActButton form={form} label={t('mailboxes.pause')} kind="primary" anchor="pause-mailbox-submit" />
      </Row>
    </Stack>
  );
}

export function PauseMailboxModal({
  mailbox,
  onClose,
}: {
  mailbox: MailboxSummary | null;
  onClose: () => void;
}) {
  const { t } = useWords();
  return (
    <Modal
      open={mailbox !== null}
      title={t('mailboxes.pause_modal.title', { address: mailbox?.address ?? '' })}
      closeLabel={t('mailboxes.close')}
      onClose={onClose}
      anchor="pause-mailbox-modal"
    >
      {mailbox ? <PauseMailboxForm mailbox={mailbox} onClose={onClose} /> : null}
    </Modal>
  );
}

function SettingsMailboxForm({
  mailbox,
  detail,
  onClose,
}: {
  mailbox: MailboxSummary;
  detail: MailboxDetail;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  const ceilingMax = detail.ramp.ceiling_may_be;
  const ceilingWhy = detail.ramp.ceiling_why;
  const [ceilingText, setCeilingText] = useState(String(mailbox.cap.ceiling));
  const [ceilingLocalError, setCeilingLocalError] = useState<string | undefined>(undefined);

  const form = useForm('outreach.mailbox_update', {
    initial: {
      mailbox_id: mailbox.id,
      sender_name: mailbox.sender_name,
      cap_ceiling: mailbox.cap.ceiling,
      header_unsubscribe: mailbox.header_unsubscribe,
      sending_hours: mailbox.sending_hours,
    },
    source: {
      sender_name: mailbox.sender_name,
      cap_ceiling: mailbox.cap.ceiling,
      header_unsubscribe: mailbox.header_unsubscribe,
      sending_hours: mailbox.sending_hours,
    },
    refresh: ['outreach.mailbox_list', 'outreach.mailbox_get'],
    onDone: () => onClose(),
  });

  const senderField = form.field('sender_name');
  const ceilingField = form.field('cap_ceiling');
  const hoursField = form.field('sending_hours');
  const headerField = form.field('header_unsubscribe');

  const fromError = form.errors['sending_hours.from'] ?? hoursField.error;
  const toError = form.errors['sending_hours.to'];
  const daysError = form.errors['sending_hours.days'];

  const toggleDay = (day: (typeof weekdayNumbers)[number], checked: boolean) => {
    const current = hoursField.value ?? mailbox.sending_hours;
    const nextDays = checked
      ? [...new Set([...current.days, day])].sort((a, b) => a - b)
      : current.days.filter((d) => d !== day);
    hoursField.onChange({
      ...current,
      days: nextDays,
    });
  };

  return (
    <Stack gap={12}>
      <Note title={t('mailboxes.settings_modal.note')}>
        {ceilingWhy ? <Text size="small">{ceilingWhy}</Text> : null}
      </Note>
      <ChangedNote
        changed={form.changed}
        labels={{
          sender_name: t('mailboxes.settings_modal.sender_name'),
          cap_ceiling: t('mailboxes.settings_modal.ceiling', { max: format.number(ceilingMax) }),
          sending_hours: t('mailboxes.settings_modal.from'),
          header_unsubscribe: t('mailboxes.settings_modal.header_unsub'),
        }}
      />
      <Field label={t('mailboxes.settings_modal.sender_name')} error={senderField.error}>
        <Input
          label={t('mailboxes.settings_modal.sender_name')}
          value={senderField.value ?? ''}
          onChange={(val) => senderField.onChange(val)}
          anchor="settings-sender-name"
        />
      </Field>
      <Field
        label={t('mailboxes.settings_modal.ceiling', { max: format.number(ceilingMax) })}
        error={ceilingLocalError ?? ceilingField.error}
      >
        <Input
          label={t('mailboxes.settings_modal.ceiling', { max: format.number(ceilingMax) })}
          value={ceilingText}
          onChange={(val) => {
            setCeilingText(val);
            const trimmed = val.trim();
            if (!/^\d+$/.test(trimmed)) {
              setCeilingLocalError(t('mailboxes.settings_modal.ceiling_invalid'));
              return;
            }
            const parsed = Number.parseInt(trimmed, 10);
            if (parsed < 1) {
              setCeilingLocalError(t('mailboxes.settings_modal.ceiling_invalid'));
              return;
            }
            setCeilingLocalError(undefined);
            ceilingField.onChange(parsed);
          }}
          anchor="settings-ceiling"
        />
      </Field>
      {hoursField.value ? (
        <Stack gap={12}>
          <Field label={t('mailboxes.settings_modal.days')} error={daysError}>
            <Row wrap gap={8}>
              {weekdayNumbers.map((day) => (
                <Checkbox
                  key={day}
                  label={t(weekdayWords[day])}
                  checked={hoursField.value?.days.includes(day) ?? false}
                  onChange={(checked) => toggleDay(day, checked)}
                  anchor={`settings-day-${day}`}
                />
              ))}
            </Row>
          </Field>
          <Field label={t('mailboxes.settings_modal.from')} error={fromError}>
            <Input
              label={t('mailboxes.settings_modal.from')}
              value={hoursField.value.from}
              onChange={(val) =>
                hoursField.onChange({
                  days: hoursField.value?.days ?? [1, 2, 3, 4, 5],
                  from: val,
                  to: hoursField.value?.to ?? '12:00',
                })
              }
              anchor="settings-hours-from"
            />
          </Field>
          <Field label={t('mailboxes.settings_modal.to')} error={toError}>
            <Input
              label={t('mailboxes.settings_modal.to')}
              value={hoursField.value.to}
              onChange={(val) =>
                hoursField.onChange({
                  days: hoursField.value?.days ?? [1, 2, 3, 4, 5],
                  from: hoursField.value?.from ?? '08:00',
                  to: val,
                })
              }
              anchor="settings-hours-to"
            />
          </Field>
        </Stack>
      ) : null}
      <Checkbox
        label={t('mailboxes.settings_modal.header_unsub')}
        checked={headerField.value ?? true}
        onChange={(checked) => headerField.onChange(checked)}
        anchor="settings-header-unsub"
      />
      <Row wrap gap={8}>
        <Button label={t('mailboxes.cancel')} onPress={onClose} />
        <ActButton
          form={form}
          label={t('mailboxes.save')}
          kind="ink"
          disabled={ceilingLocalError !== undefined}
          reason={ceilingLocalError}
          anchor="settings-mailbox-submit"
        />
      </Row>
    </Stack>
  );
}

export function SettingsMailboxModal({
  mailbox,
  detailRead,
  onClose,
}: {
  mailbox: MailboxSummary | null;
  detailRead: Read<MailboxDetail>;
  onClose: () => void;
}) {
  const { t } = useWords();
  const detail =
    mailbox !== null && detailRead.state === 'ready' && detailRead.data.id === mailbox.id
      ? detailRead.data
      : null;

  return (
    <Modal
      open={mailbox !== null}
      title={t('mailboxes.settings_modal.title', { address: mailbox?.address ?? '' })}
      closeLabel={t('mailboxes.close')}
      onClose={onClose}
      anchor="settings-mailbox-modal"
    >
      {mailbox === null ? null : detail !== null ? (
        <SettingsMailboxForm key={mailbox.id} mailbox={mailbox} detail={detail} onClose={onClose} />
      ) : detailRead.state === 'refused' && detailRead.refusal !== null ? (
        <Stack gap={12}>
          <RefusalNote refusal={detailRead.refusal} />
          <Button label={t('mailboxes.close')} onPress={onClose} />
        </Stack>
      ) : detailRead.state === 'failed' && detailRead.fault !== null ? (
        <Stack gap={12}>
          <FaultNote fault={detailRead.fault} onRetry={detailRead.retry} />
          <Button label={t('mailboxes.close')} onPress={onClose} />
        </Stack>
      ) : (
        <Waiting label={t('mailboxes.settings_modal.title', { address: mailbox.address })} />
      )}
    </Modal>
  );
}

function AddSuppressionForm({ onClose }: { onClose: () => void }) {
  const { t } = useWords();
  const form = useForm('suppression.add', {
    initial: { kind: 'address', value: '', reason: '' },
    refresh: ['suppression.list', 'outreach.mailbox_list', 'outreach.mailbox_get'],
    onDone: () => onClose(),
  });
  const kindField = form.field('kind');
  const valueField = form.field('value');
  const reasonField = form.field('reason');

  return (
    <Stack gap={12}>
      <Field label={t('mailboxes.add_modal.kind')} error={kindField.error}>
        <Select
          label={t('mailboxes.add_modal.kind')}
          value={kindField.value ?? 'address'}
          onChange={(val) => kindField.onChange(val as 'address' | 'domain')}
          options={[
            { value: 'address', label: t('mailboxes.dnc.kind.address') },
            { value: 'domain', label: t('mailboxes.dnc.kind.domain') },
          ]}
          closeLabel={t('mailboxes.close')}
          anchor="add-suppression-kind"
        />
      </Field>
      <Field label={t('mailboxes.add_modal.value')} error={valueField.error}>
        <Input
          label={t('mailboxes.add_modal.value')}
          value={valueField.value ?? ''}
          onChange={(val) => valueField.onChange(val)}
          placeholder={t('mailboxes.add_modal.value_placeholder')}
          anchor="add-suppression-value"
        />
      </Field>
      <Field label={t('mailboxes.add_modal.reason')} error={reasonField.error}>
        <Textarea
          label={t('mailboxes.add_modal.reason')}
          value={reasonField.value ?? ''}
          onChange={(val) => reasonField.onChange(val)}
          placeholder={t('mailboxes.add_modal.reason_placeholder')}
          anchor="add-suppression-reason"
        />
      </Field>
      <Row wrap gap={8}>
        <Button label={t('mailboxes.cancel')} onPress={onClose} />
        <ActButton
          form={form}
          label={t('mailboxes.add_modal.submit')}
          kind="ink"
          anchor="add-suppression-submit"
        />
      </Row>
    </Stack>
  );
}

export function AddSuppressionModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useWords();
  return (
    <Modal
      open={open}
      title={t('mailboxes.add_modal.title')}
      closeLabel={t('mailboxes.close')}
      onClose={onClose}
      anchor="add-suppression-modal"
    >
      {open ? <AddSuppressionForm onClose={onClose} /> : null}
    </Modal>
  );
}

function ImportSuppressionForm({ onClose }: { onClose: () => void }) {
  const { t, format } = useWords();
  const [raw, setRaw] = useState('');
  const [summary, setSummary] = useState<ImportResult | null>(null);
  const form = useForm('suppression.import', {
    initial: { entries: [], reason: '' },
    refresh: ['suppression.list'],
    onDone: (data) => {
      setSummary(data);
      setRaw('');
    },
  });
  const reasonField = form.field('reason');

  const updateRaw = (next: string) => {
    setRaw(next);
    setSummary(null);
    const entries = next
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((value) => ({ value }));
    form.set({ entries });
  };

  return (
    <Stack gap={12}>
      {summary !== null ? (
        <Note
          state={summary.left_out.length > 0 ? 'watch' : 'fair'}
          title={t('mailboxes.import_modal.done', {
            added: format.number(summary.added),
            were_there: format.number(summary.were_there),
            left_out: format.number(summary.left_out.length),
          })}
          anchor="import-summary"
        >
          <Stack gap={4}>
            {summary.stopped.people > 0 || summary.stopped.messages > 0 ? (
              <Text size="small">
                {t('mailboxes.import_modal.stopped', {
                  people: format.number(summary.stopped.people),
                  messages: format.number(summary.stopped.messages),
                })}
              </Text>
            ) : null}
            {summary.left_out.map((item) => (
              <Text key={`${item.row}-${item.value}`} size="small">
                {t('mailboxes.import_modal.left_out_row', {
                  row: format.number(item.row),
                  value: item.value,
                  why: item.why,
                })}
              </Text>
            ))}
          </Stack>
        </Note>
      ) : null}
      <Field label={t('mailboxes.import_modal.values')} error={form.errors.entries}>
        <Textarea
          label={t('mailboxes.import_modal.values')}
          value={raw}
          onChange={updateRaw}
          anchor="import-suppression-values"
        />
      </Field>
      <Field label={t('mailboxes.import_modal.reason')} error={reasonField.error}>
        <Input
          label={t('mailboxes.import_modal.reason')}
          value={reasonField.value ?? ''}
          onChange={(val) => reasonField.onChange(val)}
          anchor="import-suppression-reason"
        />
      </Field>
      <Row wrap gap={8}>
        <Button
          label={t(summary !== null ? 'mailboxes.import_modal.done_button' : 'mailboxes.cancel')}
          onPress={onClose}
        />
        <ActButton
          form={form}
          label={t('mailboxes.import_modal.submit')}
          kind="ink"
          anchor="import-suppression-submit"
        />
      </Row>
    </Stack>
  );
}

export function ImportSuppressionModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useWords();
  return (
    <Modal
      open={open}
      title={t('mailboxes.import_modal.title')}
      closeLabel={t('mailboxes.close')}
      onClose={onClose}
      anchor="import-suppression-modal"
    >
      {open ? <ImportSuppressionForm onClose={onClose} /> : null}
    </Modal>
  );
}

function LiftSuppressionForm({ entry, onClose }: { entry: SuppressionItem; onClose: () => void }) {
  const { t } = useWords();
  const form = useForm('suppression.remove', {
    initial: { suppression_id: entry.id, reason: '' },
    refresh: ['suppression.list'],
    onDone: () => onClose(),
  });
  const reasonField = form.field('reason');

  return (
    <Stack gap={12}>
      <Note state="watch" title={t('mailboxes.lift_modal.note')} />
      <Text size="small" face="mono" weight={600}>
        {entry.value}
      </Text>
      <Field label={t('mailboxes.lift_modal.reason')} error={reasonField.error}>
        <Textarea
          label={t('mailboxes.lift_modal.reason')}
          value={reasonField.value ?? ''}
          onChange={(val) => reasonField.onChange(val)}
          placeholder={t('mailboxes.lift_modal.reason_placeholder')}
          anchor="lift-suppression-reason"
        />
      </Field>
      <Row wrap gap={8}>
        <Button label={t('mailboxes.cancel')} onPress={onClose} />
        <ActButton
          form={form}
          label={t('mailboxes.lift_modal.submit')}
          kind="danger"
          anchor="lift-suppression-submit"
        />
      </Row>
    </Stack>
  );
}

export function LiftSuppressionModal({
  entry,
  onClose,
}: {
  entry: SuppressionItem | null;
  onClose: () => void;
}) {
  const { t } = useWords();
  return (
    <Modal
      open={entry !== null}
      title={t('mailboxes.lift_modal.title', { value: entry?.value ?? '' })}
      closeLabel={t('mailboxes.close')}
      onClose={onClose}
      anchor="lift-suppression-modal"
    >
      {entry ? <LiftSuppressionForm key={entry.id} entry={entry} onClose={onClose} /> : null}
    </Modal>
  );
}
