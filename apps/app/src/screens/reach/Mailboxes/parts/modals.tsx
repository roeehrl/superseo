/** Modals for Mailboxes: pause, settings, add/import/lift do-not-contact entries. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Button, Checkbox, Field, Input, Modal, Note, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import type { MailboxSummary, SuppressionItem } from './shared.ts';

const { useForm } = screenHooks('Mailboxes');

export function PauseMailboxModal({
  mailbox,
  onClose,
}: {
  mailbox: MailboxSummary | null;
  onClose: () => void;
}) {
  const { t } = useWords();
  const form = useForm('outreach.mailbox_pause', {
    initial: { mailbox_id: mailbox?.id ?? '', reason: '' },
    refresh: ['outreach.mailbox_list', 'outreach.mailbox_get'],
    onDone: () => onClose(),
  });
  const reasonField = form.field('reason');

  return (
    <Modal
      open={mailbox !== null}
      title={t('mailboxes.pause_modal.title', { address: mailbox?.address ?? '' })}
      closeLabel={t('mailboxes.close')}
      onClose={onClose}
      anchor="pause-mailbox-modal"
      footer={
        <>
          <Button label={t('mailboxes.cancel')} onPress={onClose} />
          <ActButton form={form} label={t('mailboxes.pause')} kind="primary" anchor="pause-mailbox-submit" />
        </>
      }
    >
      <Field label={t('mailboxes.pause_modal.reason')} error={reasonField.error}>
        <Textarea
          label={t('mailboxes.pause_modal.reason')}
          value={reasonField.value ?? ''}
          onChange={(val) => reasonField.onChange(val)}
          anchor="pause-mailbox-reason"
        />
      </Field>
    </Modal>
  );
}

export function SettingsMailboxModal({
  mailbox,
  ceilingMax,
  onClose,
}: {
  mailbox: MailboxSummary | null;
  ceilingMax: number;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  const form = useForm('outreach.mailbox_update', {
    initial: {
      mailbox_id: mailbox?.id ?? '',
      sender_name: mailbox?.sender_name ?? '',
      cap_ceiling: mailbox?.cap.ceiling ?? 20,
      header_unsubscribe: mailbox?.header_unsubscribe ?? true,
      ...(mailbox ? { sending_hours: mailbox.sending_hours } : {}),
    },
    source: mailbox
      ? {
          sender_name: mailbox.sender_name,
          cap_ceiling: mailbox.cap.ceiling,
          header_unsubscribe: mailbox.header_unsubscribe,
          sending_hours: mailbox.sending_hours,
        }
      : undefined,
    refresh: ['outreach.mailbox_list', 'outreach.mailbox_get'],
    onDone: () => onClose(),
  });

  const senderField = form.field('sender_name');
  const ceilingField = form.field('cap_ceiling');
  const hoursField = form.field('sending_hours');
  const headerField = form.field('header_unsubscribe');

  return (
    <Modal
      open={mailbox !== null}
      title={t('mailboxes.settings_modal.title', { address: mailbox?.address ?? '' })}
      closeLabel={t('mailboxes.close')}
      onClose={onClose}
      anchor="settings-mailbox-modal"
      footer={
        <>
          <Button label={t('mailboxes.cancel')} onPress={onClose} />
          <ActButton form={form} label={t('mailboxes.save')} kind="ink" anchor="settings-mailbox-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <Note title={t('mailboxes.settings_modal.note')} />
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
          error={ceilingField.error}
        >
          <Input
            label={t('mailboxes.settings_modal.ceiling', { max: format.number(ceilingMax) })}
            value={ceilingField.value === undefined ? '' : String(ceilingField.value)}
            onChange={(val) => {
              const parsed = Number.parseInt(val, 10);
              ceilingField.onChange(Number.isNaN(parsed) ? undefined : parsed);
            }}
            anchor="settings-ceiling"
          />
        </Field>
        {hoursField.value ? (
          <>
            <Field label={t('mailboxes.settings_modal.from')}>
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
            <Field label={t('mailboxes.settings_modal.to')}>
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
          </>
        ) : null}
        <Checkbox
          label={t('mailboxes.settings_modal.header_unsub')}
          checked={headerField.value ?? true}
          onChange={(checked) => headerField.onChange(checked)}
          anchor="settings-header-unsub"
        />
      </Stack>
    </Modal>
  );
}

export function AddSuppressionModal({ open, onClose }: { open: boolean; onClose: () => void }) {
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
    <Modal
      open={open}
      title={t('mailboxes.add_modal.title')}
      closeLabel={t('mailboxes.close')}
      onClose={onClose}
      anchor="add-suppression-modal"
      footer={
        <>
          <Button label={t('mailboxes.cancel')} onPress={onClose} />
          <ActButton
            form={form}
            label={t('mailboxes.add_modal.submit')}
            kind="ink"
            anchor="add-suppression-submit"
          />
        </>
      }
    >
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
      </Stack>
    </Modal>
  );
}

export function ImportSuppressionModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useWords();
  const [raw, setRaw] = useState('');
  const form = useForm('suppression.import', {
    initial: { entries: [], reason: '' },
    refresh: ['suppression.list'],
    onDone: () => {
      setRaw('');
      onClose();
    },
  });
  const reasonField = form.field('reason');

  const updateRaw = (next: string) => {
    setRaw(next);
    const entries = next
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((value) => ({ value }));
    form.set({ entries });
  };

  return (
    <Modal
      open={open}
      title={t('mailboxes.import_modal.title')}
      closeLabel={t('mailboxes.close')}
      onClose={onClose}
      anchor="import-suppression-modal"
      footer={
        <>
          <Button label={t('mailboxes.cancel')} onPress={onClose} />
          <ActButton
            form={form}
            label={t('mailboxes.import_modal.submit')}
            kind="ink"
            anchor="import-suppression-submit"
          />
        </>
      }
    >
      <Stack gap={12}>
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
      </Stack>
    </Modal>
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
  const form = useForm('suppression.remove', {
    initial: { suppression_id: entry?.id ?? '', reason: '' },
    refresh: ['suppression.list'],
    onDone: () => onClose(),
  });
  const reasonField = form.field('reason');

  return (
    <Modal
      open={entry !== null}
      title={t('mailboxes.lift_modal.title', { value: entry?.value ?? '' })}
      closeLabel={t('mailboxes.close')}
      onClose={onClose}
      anchor="lift-suppression-modal"
      footer={
        <>
          <Button label={t('mailboxes.cancel')} onPress={onClose} />
          <ActButton
            form={form}
            label={t('mailboxes.lift_modal.submit')}
            kind="danger"
            anchor="lift-suppression-submit"
          />
        </>
      }
    >
      <Stack gap={12}>
        <Note state="watch" title={t('mailboxes.lift_modal.note')} />
        <Text size="small" face="mono" weight={600}>
          {entry?.value ?? ''}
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
      </Stack>
    </Modal>
  );
}
