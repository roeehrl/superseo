/** Organization name, time zone, languages, reminder times, learning switches, and organization deletion. Chapter 18b section 3.4. */
import { ActButton } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Card, Checkbox, Cols, Field, Input, Row, Select, Stack, Text } from '@superseo/ui';
import { useState } from 'react';

const { useAct, useForm } = screenHooks('Settings');

type OrgData = DataOf<'main', 'org.get'>;
type SettingsData = DataOf<'main', 'settings.get'>;

const splitList = (raw: string): string[] =>
  raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

export function OrganizationSection({ org, settings }: { org: OrgData; settings: SettingsData }) {
  const { t, format } = useWords();
  const orgForm = useForm('org.update', {
    initial: {
      name: org.name,
      time_zone: org.time_zone,
      default_language: org.default_language,
    },
    source: {
      name: org.name,
      time_zone: org.time_zone,
      default_language: org.default_language,
    },
    refresh: ['org.get', 'settings.get'],
  });

  const generalForm = useForm('settings.update', {
    initial: {
      other_languages: settings.general.other_languages,
      reminder_times: settings.general.reminder_times,
      lesson_review: settings.general.lesson_review,
      share_lessons: settings.general.share_lessons,
    },
    source: {
      other_languages: settings.general.other_languages,
      reminder_times: settings.general.reminder_times,
      lesson_review: settings.general.lesson_review,
      share_lessons: settings.general.share_lessons,
    },
    refresh: ['settings.get'],
    onDone: () => {
      setOtherLangsText(null);
      setRemindersText(null);
    },
  });

  const [otherLangsText, setOtherLangsText] = useState<string | null>(null);
  const [remindersText, setRemindersText] = useState<string | null>(null);

  const generalChanged: typeof generalForm.changed =
    generalForm.changed === null
      ? null
      : {
          ...generalForm.changed,
          takeTheirs: () => {
            if (generalForm.changed?.fields.some((field) => field.name === 'other_languages')) {
              setOtherLangsText(null);
            }
            if (generalForm.changed?.fields.some((field) => field.name === 'reminder_times')) {
              setRemindersText(null);
            }
            generalForm.changed?.takeTheirs();
          },
        };

  const deleteAct = useAct('org.delete', { refresh: ['org.get'] });
  const [deleteNote, setDeleteNote] = useState('');
  useHold('dirty', deleteNote.trim() !== '');

  const lessonReviewOptions = [
    { value: 'review' as const, label: t('settings.org.lesson_review.review') },
    { value: 'auto' as const, label: t('settings.org.lesson_review.auto') },
  ];

  return (
    <Cols min={340}>
      <Card level={2} title={t('settings.org.title')} anchor="languages">
        <Stack gap={12}>
          <ChangedNote
            changed={orgForm.changed}
            labels={{
              name: t('settings.org.name'),
              time_zone: t('settings.org.timezone'),
              default_language: t('settings.org.default_lang'),
            }}
          />
          <Field label={t('settings.org.name')} error={orgForm.field('name').error}>
            <Input
              value={orgForm.values.name ?? ''}
              onChange={(value) => orgForm.set({ name: value })}
              anchor="org-name"
              maxLength={120}
            />
          </Field>
          <Field label={t('settings.org.timezone')} error={orgForm.field('time_zone').error}>
            <Input
              value={orgForm.values.time_zone ?? ''}
              onChange={(value) => orgForm.set({ time_zone: value })}
              anchor="org-timezone"
              maxLength={100}
            />
          </Field>
          <Field label={t('settings.org.default_lang')} error={orgForm.field('default_language').error}>
            <Input
              value={orgForm.values.default_language ?? ''}
              onChange={(value) => orgForm.set({ default_language: value })}
              anchor="org-default-language"
              maxLength={20}
            />
          </Field>
          <Row>
            <ActButton
              form={orgForm}
              label={t('settings.org.save')}
              kind="ink"
              anchor="org-save"
              done={t('settings.org.saved')}
            />
          </Row>

          <ChangedNote
            changed={generalChanged}
            labels={{
              other_languages: t('settings.org.other_langs'),
              reminder_times: t('settings.org.reminders'),
              lesson_review: t('settings.org.lesson_review'),
              share_lessons: t('settings.org.share_lessons'),
            }}
          />
          <Field
            label={t('settings.org.other_langs')}
            hint={t('settings.org.other_langs.hint')}
            error={generalForm.field('other_languages').error}
          >
            <Input
              value={otherLangsText ?? (generalForm.values.other_languages ?? []).join(', ')}
              onChange={(value) => {
                setOtherLangsText(value);
                generalForm.set({ other_languages: splitList(value) });
              }}
              anchor="other-languages"
              maxLength={200}
            />
          </Field>
          <Field
            label={t('settings.org.reminders')}
            hint={t('settings.org.reminders.hint')}
            error={generalForm.field('reminder_times').error}
          >
            <Input
              value={remindersText ?? (generalForm.values.reminder_times ?? []).join(', ')}
              onChange={(value) => {
                setRemindersText(value);
                generalForm.set({ reminder_times: splitList(value) });
              }}
              anchor="reminder-times"
              maxLength={120}
            />
          </Field>
          <Field
            label={t('settings.org.lesson_review')}
            hint={t('settings.org.lesson_review.hint')}
            error={generalForm.field('lesson_review').error}
          >
            <Select
              label={t('settings.org.lesson_review')}
              closeLabel={t('answer.close')}
              value={generalForm.values.lesson_review ?? 'review'}
              options={lessonReviewOptions}
              onChange={(value) => generalForm.set({ lesson_review: value })}
              anchor="lesson-review"
            />
          </Field>
          <Checkbox
            label={t('settings.org.share_lessons')}
            checked={generalForm.values.share_lessons ?? false}
            onChange={(value) => generalForm.set({ share_lessons: value })}
            anchor="share-lessons"
          />
          <Text size="tiny" tone="faint">
            {t('settings.org.share_lessons.about')}
          </Text>
          <Row>
            <ActButton
              form={generalForm}
              label={t('settings.org.settings_save')}
              kind="ink"
              anchor="settings-general-save"
              done={t('settings.org.settings_saved')}
            />
          </Row>
          <Text size="tiny" face="mono" tone="faint">
            {t('settings.org.dates_preview', { value: format.dateTime(org.created_at) })}
          </Text>
          <Text size="tiny" face="mono" tone="faint">
            {t('settings.org.numbers_preview', { value: format.number(1840) })}
          </Text>
        </Stack>
      </Card>

      <Card level={2} title={t('settings.delete.title', { name: org.name })} anchor="delete-org">
        <Stack gap={12}>
          <Text size="small" tone="dim">
            {t('settings.delete.about')}
          </Text>
          <Field label={t('settings.delete.note')}>
            <Input value={deleteNote} onChange={setDeleteNote} anchor="delete-org-note" maxLength={1000} />
          </Field>
          <Row>
            <ActButton
              act={deleteAct}
              input={deleteNote.trim() === '' ? {} : { note: deleteNote.trim() }}
              label={t('settings.delete.action')}
              kind="danger"
              anchor="delete-org-button"
              done={t('settings.delete.done')}
            />
          </Row>
        </Stack>
      </Card>
    </Cols>
  );
}
