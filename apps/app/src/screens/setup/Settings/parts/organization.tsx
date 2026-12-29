/** Organization name, time zone, languages, reminder times, learning switches, and organization deletion. Chapter 18b section 3.4. */
import { ActButton } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Checkbox,
  Cols,
  Field,
  IconButton,
  Input,
  Row,
  Select,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { languageOptions, timeZoneOptions } from './locale-options.ts';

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
      setLanguageToAdd('');
      setRemindersText(null);
    },
  });

  const [languageToAdd, setLanguageToAdd] = useState('');
  const [remindersText, setRemindersText] = useState<string | null>(null);

  const selectedOtherLangs = generalForm.values.other_languages ?? [];
  const zoneOptions = useMemo(
    () => timeZoneOptions(format.timeZone, [org.time_zone, orgForm.values.time_zone]),
    [format.timeZone, org.time_zone, orgForm.values.time_zone],
  );
  const defaultLangOptions = useMemo(
    () => languageOptions(format.language, [org.default_language, orgForm.values.default_language]),
    [format.language, org.default_language, orgForm.values.default_language],
  );
  const addableLangOptions = useMemo(
    () =>
      languageOptions(format.language, [...settings.general.other_languages, ...selectedOtherLangs]).filter(
        (option) => !selectedOtherLangs.includes(option.value),
      ),
    [format.language, settings.general.other_languages, selectedOtherLangs],
  );

  const generalChanged: typeof generalForm.changed =
    generalForm.changed === null
      ? null
      : {
          ...generalForm.changed,
          takeTheirs: () => {
            if (generalForm.changed?.fields.some((field) => field.name === 'other_languages')) {
              setLanguageToAdd('');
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
            <Select
              label={t('settings.org.timezone')}
              closeLabel={t('answer.close')}
              value={orgForm.values.time_zone ?? ''}
              options={zoneOptions}
              onChange={(value) => orgForm.set({ time_zone: value })}
              anchor="org-timezone"
            />
          </Field>
          <Field label={t('settings.org.default_lang')} error={orgForm.field('default_language').error}>
            <Select
              label={t('settings.org.default_lang')}
              closeLabel={t('answer.close')}
              value={orgForm.values.default_language ?? ''}
              options={defaultLangOptions}
              onChange={(value) => orgForm.set({ default_language: value })}
              anchor="org-default-language"
            />
          </Field>
          <Row>
            <ActButton
              form={orgForm}
              label={t('settings.org.save')}
              kind="ink"
              anchor="org-save"
              disabled={!orgForm.isDirty}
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
            group
          >
            <Stack gap={8} anchor="other-languages">
              {selectedOtherLangs.length === 0 ? (
                <Text size="small" tone="faint">
                  {t('settings.org.other_langs.empty')}
                </Text>
              ) : (
                <Row wrap gap={8}>
                  {selectedOtherLangs.map((code) => {
                    const label = format.language(code);
                    return (
                      <Row key={code} gap={4} align="center" anchor={`other-language-chip-${code}`}>
                        <Tag>{label}</Tag>
                        <IconButton
                          icon="x"
                          size="small"
                          kind="ghost"
                          label={t('settings.org.other_langs.remove', { name: label })}
                          anchor={`other-language-remove-${code}`}
                          onPress={() =>
                            generalForm.set({
                              other_languages: selectedOtherLangs.filter((item) => item !== code),
                            })
                          }
                        />
                      </Row>
                    );
                  })}
                </Row>
              )}
              <Row wrap gap={8} align="center">
                <View style={{ flex: 1, minWidth: 180 }}>
                  <Select
                    label={t('settings.org.other_langs.choose')}
                    closeLabel={t('answer.close')}
                    value={languageToAdd === '' ? null : languageToAdd}
                    empty={t('settings.org.other_langs.choose')}
                    options={addableLangOptions}
                    onChange={(value) => setLanguageToAdd(value)}
                    anchor="other-languages-select"
                  />
                </View>
                <Button
                  label={t('settings.org.other_langs.add')}
                  size="small"
                  anchor="other-languages-add"
                  disabled={languageToAdd === '' || selectedOtherLangs.includes(languageToAdd)}
                  onPress={() => {
                    if (languageToAdd === '' || selectedOtherLangs.includes(languageToAdd)) return;
                    generalForm.set({ other_languages: [...selectedOtherLangs, languageToAdd] });
                    setLanguageToAdd('');
                  }}
                />
              </Row>
            </Stack>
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
              disabled={!generalForm.isDirty}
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
