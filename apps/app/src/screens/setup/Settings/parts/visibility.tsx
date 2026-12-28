/** Showing level (`gui.prefs_set`) and observability level (`settings.update`). Chapter 18b section 3.4. */
import type { ObservabilityLevel } from '@superseo/api-contract/manifest/guardrails';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Cols,
  Facts,
  Field,
  Link,
  Row,
  Segments,
  Select,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { useState } from 'react';

const { useRead, useAct, useGo } = screenHooks('Settings');

type SettingsData = DataOf<'main', 'settings.get'>;
type ShowingLevel = DataOf<'main', 'gui.prefs_get'>['showing_level'];

const showingLevels: readonly ShowingLevel[] = ['off', 'result', 'checkpoints', 'steps'];
const showingWords = {
  off: { label: 'settings.showing.level.off', about: 'settings.showing.level.off.about' },
  result: { label: 'settings.showing.level.result', about: 'settings.showing.level.result.about' },
  checkpoints: {
    label: 'settings.showing.level.checkpoints',
    about: 'settings.showing.level.checkpoints.about',
  },
  steps: { label: 'settings.showing.level.steps', about: 'settings.showing.level.steps.about' },
} as const satisfies Record<ShowingLevel, { label: string; about: string }>;

const obsLevels: readonly ObservabilityLevel[] = ['outcomes', 'summaries', 'read', 'full'];
const obsLevelWords = {
  outcomes: 'settings.level.name.outcomes',
  summaries: 'settings.level.name.summaries',
  read: 'settings.level.name.read',
  full: 'settings.level.name.full',
} as const satisfies Record<ObservabilityLevel, string>;

type ObservabilitySubject = SettingsData['level']['subjects'][number]['subject'];
const obsSubjectWords = {
  safety_layers: 'settings.level.subject.safety_layers',
  run_trace: 'settings.level.subject.run_trace',
  base_instructions: 'settings.level.subject.base_instructions',
  playbooks: 'settings.level.subject.playbooks',
  shared_knowledge: 'settings.level.subject.shared_knowledge',
  platform_learning: 'settings.level.subject.platform_learning',
  evaluations: 'settings.level.subject.evaluations',
  model_routes: 'settings.level.subject.model_routes',
} as const satisfies Record<ObservabilitySubject, string>;

export function VisibilitySection({ settings }: { settings: SettingsData }) {
  const { t } = useWords();
  const go = useGo();
  const prefs = useRead('gui.prefs_get', {}, { events: ['gui.*'] });
  const prefsAct = useAct('gui.prefs_set', {
    refresh: ['gui.prefs_get'],
    shows: (input) => [
      {
        operation: 'gui.prefs_get',
        change: (previous) => ({ ...previous, ...input }),
      },
    ],
  });

  const [ownLevel, setOwnLevel] = useState<string | null>(null);
  const [subjectDraft, setSubjectDraft] = useState<Record<string, string>>({});
  const levelWhy = useWhyNot('settings.update');
  const levelAct = useAct('settings.update', {
    refresh: ['settings.get'],
    onDone: () => {
      setOwnLevel(null);
      setSubjectDraft({});
    },
  });

  const ceilingIndex = obsLevels.indexOf(settings.level.ceiling);
  const ownIndex = settings.level.own === null ? ceilingIndex : obsLevels.indexOf(settings.level.own);
  const inForceLevel = obsLevels[Math.min(ownIndex, ceilingIndex)] ?? settings.level.ceiling;
  const isOrgCut = settings.level.own !== null && ownIndex > ceilingIndex;
  const currentOwn = ownLevel ?? settings.level.own ?? '';
  const levelOptions = [
    { value: '', label: t('settings.level.follow', { level: t(obsLevelWords[settings.level.ceiling]) }) },
    ...obsLevels
      .filter((_, index) => index <= ceilingIndex)
      .map((level) => ({ value: level, label: t(obsLevelWords[level]) })),
  ];

  const isDirty = ownLevel !== null || Object.keys(subjectDraft).length > 0;
  useHold('dirty', isDirty);

  return (
    <Cols min={340}>
      <Card
        level={2}
        title={t('settings.showing.title')}
        anchor="showing-level"
        actions={<Tag>{t('settings.showing.tag')}</Tag>}
        footer={
          <Text size="small" tone="dim">
            {t('settings.showing.foot')}
          </Text>
        }
      >
        <Reading read={prefs}>
          {(data) => (
            <Stack gap={12}>
              <Segments<ShowingLevel>
                label={t('settings.showing.title')}
                value={data.showing_level}
                anchor="showing-level-segments"
                options={showingLevels.map((level) => ({
                  value: level,
                  label: t(showingWords[level].label),
                  call: { operation: 'gui.prefs_set', input: { showing_level: level } },
                }))}
                onChange={(next) => {
                  if (next === data.showing_level) return;
                  void prefsAct.act({ showing_level: next });
                }}
              />
              <Facts
                items={showingLevels.map((level) => ({
                  key: level,
                  term: t(showingWords[level].label),
                  value: t(showingWords[level].about),
                }))}
              />
              <ActAnswer
                act={prefsAct}
                label={t('settings.showing.title')}
                done={t('settings.showing.saved')}
              />
            </Stack>
          )}
        </Reading>
      </Card>

      <Card
        level={2}
        title={t('settings.level.title')}
        anchor="level"
        footer={
          <Row justify="end" gap={12}>
            <Link href={go.to('Instructions')}>{t('screen.Instructions')}</Link>
            <Link href={go.to('Knowledge')}>{t('screen.Knowledge')}</Link>
          </Row>
        }
      >
        <Stack gap={12}>
          <Row wrap gap={8}>
            <Chip state="magenta">
              {t('settings.level.in_force', { level: t(obsLevelWords[inForceLevel]) })}
            </Chip>
            <Chip state="plain">
              {t('settings.level.ceiling', { level: t(obsLevelWords[settings.level.ceiling]) })}
            </Chip>
          </Row>
          {isOrgCut ? (
            <Text size="tiny" tone="foul">
              {t('settings.level.cut', { level: t(obsLevelWords[settings.level.ceiling]) })}
            </Text>
          ) : null}
          <Text size="small" tone="dim">
            {t('settings.level.about')}
          </Text>
          <Field label={t('settings.level.own')}>
            <Select
              label={t('settings.level.own')}
              closeLabel={t('answer.close')}
              value={currentOwn}
              options={levelOptions}
              disabled={levelWhy !== null}
              anchor="level-own-select"
              onChange={(next) => setOwnLevel(next)}
            />
          </Field>
          <Table
            label={t('settings.level.subjects.title')}
            rows={settings.level.subjects}
            keyOf={(row) => row.subject}
            anchorOf={(row) => `level-subject-${row.subject}`}
            dense
            minWidth={560}
            columns={[
              {
                key: 'subject',
                head: t('settings.level.subject.col'),
                share: 1.4,
                cell: (row) => <Text size="small">{t(obsSubjectWords[row.subject])}</Text>,
              },
              {
                key: 'ceiling',
                head: t('settings.level.subject.ceiling'),
                share: 0.75,
                cell: (row) => <Text size="small">{t(obsLevelWords[row.ceiling])}</Text>,
              },
              {
                key: 'own',
                head: t('settings.level.subject.own'),
                share: 1.55,
                cell: (row) => {
                  const value = subjectDraft[row.subject] ?? row.own ?? '';
                  const subCeiling = obsLevels.indexOf(row.ceiling);
                  const options = [
                    { value: '', label: t('settings.level.subject.default') },
                    ...obsLevels
                      .filter((_, index) => index <= subCeiling)
                      .map((level) => ({ value: level, label: t(obsLevelWords[level]) })),
                  ];
                  return (
                    <Select
                      label={t(obsSubjectWords[row.subject])}
                      closeLabel={t('answer.close')}
                      value={value}
                      options={options}
                      disabled={levelWhy !== null}
                      anchor={`level-subject-select-${row.subject}`}
                      onChange={(next) =>
                        setSubjectDraft((previous) => ({ ...previous, [row.subject]: next }))
                      }
                    />
                  );
                },
              },
              {
                key: 'in_force',
                head: t('settings.level.subject.in_force'),
                share: 0.75,
                cell: (row) => (
                  <Col gap={2}>
                    <Text size="small" weight={600}>
                      {t(obsLevelWords[row.in_force])}
                    </Text>
                    {row.own !== null && obsLevels.indexOf(row.own) > obsLevels.indexOf(row.ceiling) ? (
                      <Text size="tiny" tone="foul">
                        {t('settings.level.cut', { level: t(obsLevelWords[row.ceiling]) })}
                      </Text>
                    ) : null}
                  </Col>
                ),
              },
            ]}
          />
          <Row>
            <ActButton
              act={levelAct}
              input={{
                ...(ownLevel === null
                  ? {}
                  : { level_own: ownLevel === '' ? null : (ownLevel as ObservabilityLevel) }),
                ...(Object.keys(subjectDraft).length === 0
                  ? {}
                  : {
                      level_own_overrides: Object.fromEntries(
                        Object.entries(subjectDraft).map(([subject, value]) => [
                          subject,
                          value === '' ? null : (value as ObservabilityLevel),
                        ]),
                      ),
                    }),
              }}
              label={t('settings.level.save')}
              kind="ink"
              anchor="level-save"
              disabled={!isDirty}
              done={t('settings.level.saved')}
            />
            {isDirty ? (
              <Button
                label={t('answer.cancel')}
                kind="ghost"
                onPress={() => {
                  setOwnLevel(null);
                  setSubjectDraft({});
                }}
              />
            ) : null}
          </Row>
        </Stack>
      </Card>
    </Cols>
  );
}
