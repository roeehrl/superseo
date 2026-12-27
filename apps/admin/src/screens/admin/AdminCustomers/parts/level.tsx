/**
 * How much of the platform's own material an organization sees: the ceiling, and the level of each of the eight
 * subjects. The locked layers are in full at every level, so there is nothing to choose for them (16 section 13.2).
 */
import { observabilityWord } from '@superseo/i18n';
import { ActButton, Reading } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Chip,
  Col,
  Drawer,
  Field,
  Note,
  Radios,
  Select,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { type Ceiling, dot, isBlank, type Level, levels, orgReadings, type Subject } from './customer.ts';
import { ReasonField } from './reason.tsx';

const { useRead, useForm } = screenHooks('AdminCustomers');

const refresh = ['level.get', ...orgReadings] as const;

export const levelAbout = {
  outcomes: 'adminCustomers.level.outcomes',
  summaries: 'adminCustomers.level.summaries',
  read: 'adminCustomers.level.read',
  full: 'adminCustomers.level.full',
} as const satisfies Record<Level, string>;

const subjectWords = {
  safety_layers: 'adminCustomers.subject.safety_layers',
  run_trace: 'adminCustomers.subject.run_trace',
  base_instructions: 'adminCustomers.subject.base_instructions',
  playbooks: 'adminCustomers.subject.playbooks',
  shared_knowledge: 'adminCustomers.subject.shared_knowledge',
  platform_learning: 'adminCustomers.subject.platform_learning',
  evaluations: 'adminCustomers.subject.evaluations',
  model_routes: 'adminCustomers.subject.model_routes',
} as const satisfies Record<Subject['key'], string>;

const fromWords = {
  fixed: 'adminCustomers.level.fixed',
  ceiling: 'adminCustomers.level.from_ceiling',
  override: 'adminCustomers.level.override',
} as const satisfies Record<Subject['comes_from'], string>;

function CeilingForm({ ceiling }: { ceiling: Ceiling }) {
  const { t, locale } = useWords();
  const form = useForm('level.set', {
    initial: { org_id: ceiling.org_id, level: ceiling.level },
    source: { level: ceiling.level },
    refresh,
  });
  const level = form.field('level');
  const reason = form.field('reason');
  const isSame = level.value === ceiling.level;
  const isEmpty = isBlank(reason.value);
  return (
    <Col gap={12}>
      <ChangedNote changed={form.changed} labels={{ level: t('adminCustomers.level.ceiling') }} />
      <Radios
        label={t('adminCustomers.level.ceiling')}
        value={level.value ?? null}
        onChange={level.onChange}
        options={levels.map((value) => ({
          value,
          label: observabilityWord(locale, value),
          detail: t(levelAbout[value]),
          anchor: `ceiling-${value}`,
        }))}
      />
      <ReasonField
        label={t('adminCustomers.reason.label')}
        hint={t('adminCustomers.reason.hint')}
        field={reason}
        anchor="ceiling-reason"
      />
      <ActButton
        form={form}
        label={t('adminCustomers.level.set')}
        anchor="ceiling-set"
        disabled={isSame || isEmpty}
        reason={
          isSame ? t('adminCustomers.level.same') : isEmpty ? t('adminCustomers.reason.first') : undefined
        }
        done={t('adminCustomers.level.done')}
      />
    </Col>
  );
}

const follows = 'ceiling';

function SubjectForm({ org, subject }: { org: string; subject: Subject & { key: Overridable } }) {
  const { t, locale } = useWords();
  const { words } = useEngine();
  const now = subject.comes_from === 'override' ? subject.level : null;
  const form = useForm('level.override_set', {
    initial: { org_id: org, subject: subject.key, level: now },
    record: subject.key,
    source: { level: now },
    refresh,
  });
  const level = form.field('level');
  const reason = form.field('reason');
  const isSame = level.value === now;
  const isEmpty = isBlank(reason.value);
  return (
    <Col gap={12}>
      <ChangedNote changed={form.changed} labels={{ level: t('adminCustomers.level.level') }} />
      <Text size="small" tone="dim">
        {subject.covers}
      </Text>
      <Field label={t('adminCustomers.level.level')} error={level.error}>
        <Select
          options={[
            { value: follows, label: t('adminCustomers.level.follow') },
            ...levels.map((value) => ({ value, label: observabilityWord(locale, value) })),
          ]}
          value={level.value ?? follows}
          onChange={(value) => level.onChange(value === follows ? null : (value as Level))}
          closeLabel={words('answer.close')}
          anchor="subject-level"
        />
      </Field>
      <ReasonField
        label={t('adminCustomers.reason.label')}
        hint={t('adminCustomers.reason.hint')}
        field={reason}
        anchor="subject-reason"
      />
      <ActButton
        form={form}
        label={t('adminCustomers.level.set_one')}
        kind="ink"
        anchor="subject-set"
        disabled={isSame || isEmpty}
        reason={
          isSame ? t('adminCustomers.level.same') : isEmpty ? t('adminCustomers.reason.first') : undefined
        }
        done={t('adminCustomers.level.done')}
      />
    </Col>
  );
}

type Overridable = Exclude<Subject['key'], 'safety_layers'>;
const isOverridable = (subject: Subject): subject is Subject & { key: Overridable } =>
  subject.comes_from !== 'fixed' && subject.key !== 'safety_layers';

function Seen({ ceiling }: { ceiling: Ceiling }) {
  const { t, format, locale } = useWords();
  const { words } = useEngine();
  const why = useWhyNot('level.override_set');
  const [open, setOpen] = useState<Subject['key'] | null>(null);
  const { subjects, set, starting_level, own_level, org_id } = ceiling;
  const opened = subjects.filter(isOverridable).find(({ key }) => key === open);
  return (
    <Stack>
      <Text size="small" tone="dim">
        {[
          t('adminCustomers.level.starting', { level: observabilityWord(locale, starting_level) }),
          set === null
            ? t('adminCustomers.level.never')
            : t('adminCustomers.level.set_by', {
                at: format.date(set.at),
                name: set.by,
                reason: set.reason,
              }),
          own_level === null
            ? t('adminCustomers.level.no_own')
            : t('adminCustomers.level.own', { level: observabilityWord(locale, own_level) }),
        ].join(dot)}
      </Text>
      <CeilingForm ceiling={ceiling} />
      <Table
        label={t('adminCustomers.level.subjects')}
        rows={subjects}
        keyOf={({ key }) => key}
        anchorOf={({ key }) => `level-${key}`}
        minWidth={640}
        columns={[
          {
            key: 'subject',
            head: t('adminCustomers.level.subject'),
            share: 1.8,
            text: ({ key }) => t(subjectWords[key]),
            cell: ({ key, covers }) => (
              <Col gap={2}>
                <Text weight={600}>{t(subjectWords[key])}</Text>
                <Text size="small" tone="dim">
                  {covers}
                </Text>
              </Col>
            ),
          },
          {
            key: 'level',
            head: t('adminCustomers.level.level'),
            text: ({ level }) => observabilityWord(locale, level),
            cell: ({ level, in_force, comes_from }) => (
              <Col gap={2}>
                <Text>{observabilityWord(locale, level)}</Text>
                {in_force === level || comes_from === 'fixed' ? null : (
                  <Text size="small" tone="dim">
                    {t('adminCustomers.level.in_force', { level: observabilityWord(locale, in_force) })}
                  </Text>
                )}
              </Col>
            ),
          },
          {
            key: 'shows',
            head: t('adminCustomers.level.shows'),
            share: 1.8,
            text: ({ shows }) => shows,
            cell: ({ shows }) => (
              <Text size="small" tone="dim">
                {shows}
              </Text>
            ),
          },
          {
            key: 'from',
            head: t('adminCustomers.level.from'),
            share: 1.3,
            text: ({ comes_from }) => t(fromWords[comes_from]),
            cell: ({ comes_from, set: own }) => (
              <Col gap={2}>
                {comes_from === 'override' ? (
                  <Chip state="sea" plain>
                    {t(fromWords.override)}
                  </Chip>
                ) : (
                  <Text size="small" tone="dim">
                    {t(fromWords[comes_from])}
                  </Text>
                )}
                {own === null ? null : (
                  <Text size="small" tone="faint">
                    {t('adminCustomers.level.set_by', {
                      at: format.date(own.at),
                      name: own.by,
                      reason: own.reason,
                    })}
                  </Text>
                )}
              </Col>
            ),
          },
          {
            key: 'do',
            head: t('adminCustomers.change.do'),
            quiet: true,
            share: 0.8,
            text: () => '',
            cell: (subject) =>
              isOverridable(subject) ? (
                <Button
                  label={t('adminCustomers.change.change')}
                  name={t('adminCustomers.change.change_one', { name: t(subjectWords[subject.key]) })}
                  size="small"
                  disabled={why !== null}
                  reason={why ?? undefined}
                  anchor={`change-${subject.key}`}
                  onPress={() => setOpen(subject.key)}
                />
              ) : (
                <Text size="small" tone="faint">
                  {t('adminCustomers.level.no_choice')}
                </Text>
              ),
          },
        ]}
      />
      <Note title={t('adminCustomers.level.rules')} anchor="level-rules">
        <Text>{t('adminCustomers.level.rules_about')}</Text>
      </Note>
      {opened === undefined ? null : (
        <Drawer
          open
          title={t(subjectWords[opened.key])}
          closeLabel={words('answer.close')}
          onClose={() => setOpen(null)}
          anchor="one-subject"
        >
          <SubjectForm key={opened.key} org={org_id} subject={opened} />
        </Drawer>
      )}
    </Stack>
  );
}

export function WhatItSees({ org, name }: { org: string; name: string }) {
  const { t } = useWords();
  // The platform has no event for a ceiling. An act of the page reads it again.
  const read = useRead('level.get', { org_id: org }, { events: [] });
  return (
    <Card
      title={t('adminCustomers.level.title', { name })}
      level={2}
      note={t('adminCustomers.level.about')}
      anchor="what-it-sees"
    >
      <Reading read={read}>{(ceiling) => <Seen ceiling={ceiling} />}</Reading>
    </Card>
  );
}
