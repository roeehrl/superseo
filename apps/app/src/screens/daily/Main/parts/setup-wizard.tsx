/** First-time organization setup wizard on Main (`/today`). */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Cols,
  Field,
  Input,
  Note,
  Row,
  Select,
  Stack,
  Text,
  Waiting,
  Way,
  type WayStep,
} from '@superseo/ui';
import { useMemo, useState } from 'react';

const { useRead, useReadPages, useAct, useGo } = screenHooks('Main');

const fallbackTimeZones = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Dublin',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Amsterdam',
  'Europe/Madrid',
  'Asia/Jerusalem',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
] as const;

const languageChoices = ['en', 'he', 'de', 'es', 'fr', 'pt-BR', 'ja', 'ar', 'it', 'nl', 'ko', 'zh'] as const;

const budgetPresets = [
  {
    key: '10',
    day: '10',
    month: '100',
    labelKey: 'main.setup.step2.preset_10',
    a11yKey: 'main.setup.step2.preset_10_label',
  },
  {
    key: '15',
    day: '15',
    month: '150',
    labelKey: 'main.setup.step2.preset_15',
    a11yKey: 'main.setup.step2.preset_15_label',
  },
  {
    key: '30',
    day: '30',
    month: '300',
    labelKey: 'main.setup.step2.preset_30',
    a11yKey: 'main.setup.step2.preset_30_label',
  },
] as const;

function readTimeZones(current: string | null): string[] {
  let list: string[];
  try {
    const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
    list =
      typeof intl.supportedValuesOf === 'function'
        ? intl.supportedValuesOf('timeZone')
        : [...fallbackTimeZones];
  } catch {
    list = [...fallbackTimeZones];
  }
  const unique = new Set<string>(list.length > 0 ? list : fallbackTimeZones);
  if (current !== null && current !== '') unique.add(current);
  return [...unique];
}

function parseUsdToMicros(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const num = Number.parseFloat(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 1_000_000);
}

function microsToUsdInput(micros: number): string {
  const dollars = micros / 1_000_000;
  return Number.isInteger(dollars) ? String(dollars) : dollars.toFixed(2);
}

export function SetupWizard({
  productsCount,
  anchorNoProduct,
}: {
  productsCount: number;
  anchorNoProduct: boolean;
}) {
  const { t, format } = useWords();
  const go = useGo();

  const orgRead = useRead('org.get', {}, { events: ['org.*'] });
  const settingsRead = useRead('settings.get', {}, { events: ['org.*'] });
  const budgetRead = useRead('budget.get', {}, { events: ['budget.*'] });
  const notifPrefRead = useRead('notification.pref_get', {}, { events: ['notification.*'] });
  const connections = useReadPages('connection.list', { limit: 100 }, { events: ['connection.*'] });
  useEveryPage(connections);

  const orgUpdate = useAct('org.update', {
    refresh: ['org.get', 'settings.get'],
    onDone: () => {
      setNameDraft(null);
      setZoneDraft(null);
      setDefaultLangDraft(null);
    },
  });
  const settingsUpdate = useAct('settings.update', {
    refresh: ['settings.get', 'org.get'],
    onDone: () => setOtherLangsDraft(null),
  });
  const saveDayBudget = useAct('budget.set', { refresh: ['budget.get'] });
  const saveMonthBudget = useAct('budget.set', { refresh: ['budget.get'] });
  const testSend = useAct('notification.test_send');

  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [zoneDraft, setZoneDraft] = useState<string | null>(null);
  const [defaultLangDraft, setDefaultLangDraft] = useState<string | null>(null);
  const [otherLangsDraft, setOtherLangsDraft] = useState<string[] | null>(null);
  const [dayBudgetDraft, setDayBudgetDraft] = useState<string | null>(null);
  const [monthBudgetDraft, setMonthBudgetDraft] = useState<string | null>(null);
  const [skippedConnections, setSkippedConnections] = useState(false);

  const orgData = orgRead.state === 'ready' ? orgRead.data : null;
  const settingsData = settingsRead.state === 'ready' ? settingsRead.data : null;
  const budgetData = budgetRead.state === 'ready' ? budgetRead.data : null;
  const notifData = notifPrefRead.state === 'ready' ? notifPrefRead.data : null;

  const orgName = nameDraft ?? orgData?.name ?? '';
  const timeZone = zoneDraft ?? orgData?.time_zone ?? settingsData?.general.time_zone ?? 'UTC';
  const defaultLanguage =
    defaultLangDraft ?? orgData?.default_language ?? settingsData?.general.default_language ?? 'en';
  const otherLanguages =
    otherLangsDraft ?? settingsData?.general.other_languages ?? orgData?.other_languages ?? [];

  const timeZoneOptions = useMemo(
    () => readTimeZones(timeZone).map((zone) => ({ value: zone, label: format.timeZone(zone) })),
    [format.timeZone, timeZone],
  );
  const languageOptions = useMemo(() => {
    const codes = new Set<string>(languageChoices);
    if (defaultLanguage !== '') codes.add(defaultLanguage);
    return [...codes].map((code) => ({ value: code, label: format.language(code) }));
  }, [defaultLanguage, format.language]);
  const otherLanguageCodes = useMemo(() => {
    const codes = new Set<string>(languageChoices);
    for (const code of otherLanguages) codes.add(code);
    codes.delete(defaultLanguage);
    return [...codes];
  }, [defaultLanguage, otherLanguages]);

  const orgDayBudget =
    budgetData?.budgets.find((b) => b.subject === 'organization' && b.period === 'day') ?? null;
  const orgMonthBudget =
    budgetData?.budgets.find((b) => b.subject === 'organization' && b.period === 'month') ?? null;

  const dayInput =
    dayBudgetDraft ?? (orgDayBudget !== null ? microsToUsdInput(orgDayBudget.amount_micros) : '15');
  const monthInput =
    monthBudgetDraft ?? (orgMonthBudget !== null ? microsToUsdInput(orgMonthBudget.amount_micros) : '150');
  const dayMicros = parseUsdToMicros(dayInput);
  const monthMicros = parseUsdToMicros(monthInput);

  const emailEnabledCount =
    notifData !== null ? notifData.switches.filter((entry) => entry.channels.email.is_on).length : 0;
  const pushDevices = notifData?.push_devices ?? 0;
  const connectedCount =
    connections.state === 'ready'
      ? connections.items.filter((conn) => conn.state === 'healthy' || conn.state === 'degraded').length
      : 0;

  const step1Done =
    orgData !== null &&
    orgData.name.trim() !== '' &&
    orgData.time_zone.trim() !== '' &&
    orgData.default_language.trim() !== '';
  const step2Done = orgDayBudget !== null;
  const step3Done = testSend.now.state === 'ok' || pushDevices > 0 || emailEnabledCount > 0;
  const step4Done = connectedCount > 0 || skippedConnections;
  const step5Done = productsCount > 0;

  const firstTodoIdx = [step1Done, step2Done, step3Done, step4Done, step5Done].findIndex((done) => !done);
  const stateOf = (done: boolean, idx: number): WayStep['state'] =>
    done ? 'done' : idx === firstTodoIdx ? 'now' : 'ahead';

  const steps: WayStep[] = [
    { key: 'workspace', label: t('main.setup.step1.title'), state: stateOf(step1Done, 0) },
    { key: 'budget', label: t('main.setup.step2.title'), state: stateOf(step2Done, 1) },
    { key: 'notifications', label: t('main.setup.step3.title'), state: stateOf(step3Done, 2) },
    { key: 'connections', label: t('main.setup.step4.title'), state: stateOf(step4Done, 3) },
    { key: 'product', label: t('main.setup.step5.title'), state: stateOf(step5Done, 4) },
  ];

  const workspaceReadOnly = orgUpdate.whyNot !== null;
  const languagesReadOnly = settingsUpdate.whyNot !== null;
  const budgetReadOnly = saveDayBudget.whyNot !== null || saveMonthBudget.whyNot !== null;
  const showReadOnlyNote = workspaceReadOnly || budgetReadOnly;
  const savedName = orgData?.name ?? '';
  const savedZone = orgData?.time_zone ?? settingsData?.general.time_zone ?? 'UTC';
  const savedDefaultLang = orgData?.default_language ?? settingsData?.general.default_language ?? 'en';
  const isWorkspaceDirty =
    orgName.trim() !== savedName.trim() || timeZone !== savedZone || defaultLanguage !== savedDefaultLang;
  const savedOtherLangs = settingsData?.general.other_languages ?? orgData?.other_languages ?? [];
  const isOtherLangsDirty =
    otherLanguages.length !== savedOtherLangs.length ||
    otherLanguages.some((code) => !savedOtherLangs.includes(code));

  const testDoneMessage =
    testSend.now.state === 'ok'
      ? testSend.now.data.devices.length > 0
        ? t('main.setup.step3.test_sent_devices', { count: testSend.now.data.devices.length })
        : t('main.setup.step3.test_sent_no_devices')
      : t('main.setup.step3.test_sent');

  const toggleOtherLanguage = (code: string) => {
    const exists = otherLanguages.includes(code);
    const next = exists ? otherLanguages.filter((item) => item !== code) : [...otherLanguages, code];
    setOtherLangsDraft(next);
  };

  const budgetCurrentLabel =
    orgDayBudget !== null && orgMonthBudget !== null
      ? t('main.setup.step2.current', {
          day: format.money(orgDayBudget.amount_micros),
          month: format.money(orgMonthBudget.amount_micros),
        })
      : orgDayBudget !== null
        ? t('main.setup.step2.current_day_only', { day: format.money(orgDayBudget.amount_micros) })
        : orgMonthBudget !== null
          ? t('main.setup.step2.current_month_only', { month: format.money(orgMonthBudget.amount_micros) })
          : t('main.setup.step2.not_set');

  return (
    <Stack gap={16} anchor={anchorNoProduct ? 'no-product' : undefined}>
      <Card anchor="org-setup-wizard" title={t('main.setup.title')} note={t('main.setup.sub')} level={2}>
        <Stack gap={20}>
          <Way
            label={t('main.setup.steps_label')}
            steps={steps}
            words={{
              done: t('main.setup.step_state.done'),
              now: t('main.setup.step_state.now'),
              ahead: t('main.setup.step_state.ahead'),
              failed: t('main.setup.step_state.failed'),
            }}
          />

          {showReadOnlyNote ? <Note state="plain" title={t('main.setup.role_readonly')} /> : null}

          <Stack gap={16}>
            <Card
              title={t('main.setup.step1.title')}
              note={t('main.setup.step1.summary')}
              level={3}
              actions={
                <Chip state={step1Done ? 'fair' : 'sea'}>
                  {t(step1Done ? 'main.setup.status.done' : 'main.setup.status.pending')}
                </Chip>
              }
            >
              <Reading read={orgRead} loading={<Waiting label={t('main.setup.loading')} lines={2} />}>
                {() => (
                  <Stack gap={12}>
                    <Cols min={240} gap={12}>
                      <Field label={t('main.setup.step1.name')}>
                        <Input
                          anchor="setup-org-name"
                          value={orgName}
                          onChange={setNameDraft}
                          disabled={workspaceReadOnly}
                          maxLength={120}
                        />
                      </Field>
                      <Field label={t('main.setup.step1.time_zone')}>
                        <Select
                          anchor="setup-org-timezone"
                          label={t('main.setup.step1.time_zone')}
                          value={timeZone}
                          onChange={setZoneDraft}
                          options={timeZoneOptions}
                          closeLabel={t('main.setup.close')}
                          disabled={workspaceReadOnly}
                        />
                      </Field>
                      <Field label={t('main.setup.step1.default_language')}>
                        <Select
                          anchor="setup-org-default-language"
                          label={t('main.setup.step1.default_language')}
                          value={defaultLanguage}
                          onChange={(next) => {
                            setDefaultLangDraft(next);
                            if (otherLanguages.includes(next)) {
                              setOtherLangsDraft(otherLanguages.filter((item) => item !== next));
                            }
                          }}
                          options={languageOptions}
                          closeLabel={t('main.setup.close')}
                          disabled={workspaceReadOnly}
                        />
                      </Field>
                    </Cols>

                    <Row gap={8} wrap>
                      <ActButton
                        act={orgUpdate}
                        input={{
                          name: orgName.trim(),
                          time_zone: timeZone,
                          default_language: defaultLanguage,
                        }}
                        label={t('main.setup.step1.save_workspace')}
                        kind="ink"
                        size="small"
                        anchor="setup-save-workspace"
                        disabled={orgName.trim() === '' || !isWorkspaceDirty}
                        elsewhere
                      />
                    </Row>
                    <ActAnswer
                      act={orgUpdate}
                      label={t('main.setup.step1.save_workspace')}
                      done={t('main.setup.step1.workspace_saved')}
                    />

                    <Reading
                      read={settingsRead}
                      loading={<Waiting label={t('main.setup.loading')} lines={1} />}
                    >
                      {() => (
                        <Stack gap={8}>
                          <Field
                            label={t('main.setup.step1.other_languages')}
                            hint={t('main.setup.step1.other_languages_hint')}
                            group
                          >
                            <Row gap={6} wrap>
                              {otherLanguageCodes.map((code) => {
                                const selected = otherLanguages.includes(code);
                                return (
                                  <Button
                                    key={code}
                                    label={format.language(code)}
                                    size="small"
                                    kind={selected ? 'ink' : 'plain'}
                                    pressed={selected}
                                    disabled={languagesReadOnly}
                                    anchor={`setup-lang-${code}`}
                                    onPress={() => toggleOtherLanguage(code)}
                                  />
                                );
                              })}
                            </Row>
                          </Field>
                          <Row gap={8} wrap>
                            <ActButton
                              act={settingsUpdate}
                              input={{ other_languages: otherLanguages }}
                              label={t('main.setup.step1.save_languages')}
                              size="small"
                              anchor="setup-save-languages"
                              disabled={!isOtherLangsDirty}
                              elsewhere
                            />
                          </Row>
                          <ActAnswer
                            act={settingsUpdate}
                            label={t('main.setup.step1.save_languages')}
                            done={t('main.setup.step1.languages_saved')}
                          />
                        </Stack>
                      )}
                    </Reading>
                  </Stack>
                )}
              </Reading>
            </Card>

            <Card
              title={t('main.setup.step2.title')}
              note={t('main.setup.step2.summary')}
              level={3}
              actions={
                <Chip state={step2Done ? 'fair' : 'magenta'}>
                  {t(step2Done ? 'main.setup.status.done' : 'main.setup.status.pending')}
                </Chip>
              }
            >
              <Reading read={budgetRead} loading={<Waiting label={t('main.setup.loading')} lines={2} />}>
                {(budget) => (
                  <Stack gap={12}>
                    {orgDayBudget === null ? (
                      <Note state="watch" title={t('main.setup.step2.fallback_note')} />
                    ) : null}

                    <Text size="small" tone="dim">
                      {budgetCurrentLabel}
                    </Text>

                    {budget.plan_day_limit_micros !== null ? (
                      <Text size="tiny" tone="faint">
                        {t('main.setup.step2.plan_limit', {
                          limit: format.money(budget.plan_day_limit_micros),
                        })}
                      </Text>
                    ) : null}

                    <Field label={t('main.setup.step2.presets')} group>
                      <Row gap={8} wrap>
                        {budgetPresets.map((preset) => {
                          const selected =
                            dayInput.trim() === preset.day && monthInput.trim() === preset.month;
                          return (
                            <Button
                              key={preset.key}
                              label={t(preset.labelKey)}
                              name={t(preset.a11yKey)}
                              size="small"
                              kind={selected ? 'ink' : 'plain'}
                              pressed={selected}
                              disabled={budgetReadOnly}
                              anchor={`setup-budget-preset-${preset.key}`}
                              onPress={() => {
                                setDayBudgetDraft(preset.day);
                                setMonthBudgetDraft(preset.month);
                              }}
                            />
                          );
                        })}
                      </Row>
                    </Field>

                    <Cols min={240} gap={12}>
                      <Field
                        label={t('main.setup.step2.day_label')}
                        error={dayMicros === null ? t('main.setup.step2.invalid_amount') : undefined}
                      >
                        <Input
                          anchor="setup-budget-day"
                          type="number"
                          value={dayInput}
                          onChange={setDayBudgetDraft}
                          disabled={budgetReadOnly}
                        />
                      </Field>
                      <Field
                        label={t('main.setup.step2.month_label')}
                        error={monthMicros === null ? t('main.setup.step2.invalid_amount') : undefined}
                      >
                        <Input
                          anchor="setup-budget-month"
                          type="number"
                          value={monthInput}
                          onChange={setMonthBudgetDraft}
                          disabled={budgetReadOnly}
                        />
                      </Field>
                    </Cols>

                    <Row gap={8} wrap>
                      <ActButton
                        act={saveDayBudget}
                        input={{
                          subject: 'organization',
                          period: 'day',
                          amount_micros: dayMicros ?? 0,
                        }}
                        label={t('main.setup.step2.save_day')}
                        kind="ink"
                        size="small"
                        anchor="setup-budget-save-day"
                        disabled={dayMicros === null}
                        elsewhere
                      />
                      <ActButton
                        act={saveMonthBudget}
                        input={{
                          subject: 'organization',
                          period: 'month',
                          amount_micros: monthMicros ?? 0,
                        }}
                        label={t('main.setup.step2.save_month')}
                        size="small"
                        anchor="setup-budget-save-month"
                        disabled={monthMicros === null}
                        elsewhere
                      />
                    </Row>
                    <ActAnswer
                      act={saveDayBudget}
                      label={t('main.setup.step2.save_day')}
                      done={t('main.setup.step2.saved_day')}
                    />
                    <ActAnswer
                      act={saveMonthBudget}
                      label={t('main.setup.step2.save_month')}
                      done={t('main.setup.step2.saved_month')}
                    />
                  </Stack>
                )}
              </Reading>
            </Card>

            <Card
              title={t('main.setup.step3.title')}
              note={t('main.setup.step3.summary')}
              level={3}
              actions={
                <Chip state={step3Done ? 'fair' : 'sea'}>
                  {t(step3Done ? 'main.setup.status.done' : 'main.setup.status.pending')}
                </Chip>
              }
            >
              <Reading read={notifPrefRead} loading={<Waiting label={t('main.setup.loading')} lines={1} />}>
                {() => (
                  <Stack gap={12}>
                    <Text size="small" tone="dim">
                      {t('main.setup.step3.summary_counts', {
                        email: t('main.setup.step3.email_alerts', { count: emailEnabledCount }),
                        devices: t('main.setup.step3.devices', { count: pushDevices }),
                      })}
                    </Text>
                    <Text size="small" tone="faint">
                      {t('main.setup.step3.email_note')}
                    </Text>
                    <Row gap={8} wrap>
                      <ActButton
                        act={testSend}
                        input={{}}
                        label={t('main.setup.step3.send_test')}
                        size="small"
                        anchor="setup-notifications-test"
                        elsewhere
                      />
                      <Button
                        label={t('main.setup.step3.open_settings')}
                        size="small"
                        href={go.to('Notifications', {})}
                        anchor="setup-notifications-open"
                      />
                    </Row>
                    <ActAnswer
                      act={testSend}
                      label={t('main.setup.step3.send_test')}
                      done={testDoneMessage}
                    />
                  </Stack>
                )}
              </Reading>
            </Card>

            <Card
              title={t('main.setup.step4.title')}
              note={t('main.setup.step4.summary')}
              level={3}
              actions={
                <Chip state={connectedCount > 0 ? 'fair' : skippedConnections ? 'plain' : 'sea'}>
                  {t(
                    connectedCount > 0
                      ? 'main.setup.status.done'
                      : skippedConnections
                        ? 'main.setup.status.skipped'
                        : 'main.setup.status.optional',
                  )}
                </Chip>
              }
            >
              <ListReading
                read={connections}
                loading={<Waiting label={t('main.setup.loading')} lines={1} />}
                empty={
                  <Stack gap={12}>
                    <Text size="small" tone="dim">
                      {skippedConnections ? t('main.setup.step4.skipped_note') : t('main.setup.step4.none')}
                    </Text>
                    <Row gap={8} wrap>
                      <Button
                        label={t('main.setup.step4.connect')}
                        size="small"
                        href={go.to('Connections', {})}
                        anchor="setup-connections-open"
                      />
                      <Button
                        label={t('main.setup.step4.accounts')}
                        size="small"
                        href={go.to('Accounts', {})}
                        anchor="setup-accounts-open"
                      />
                      {!skippedConnections ? (
                        <Button
                          label={t('main.setup.step4.skip')}
                          size="small"
                          kind="ghost"
                          anchor="setup-connections-skip"
                          onPress={() => setSkippedConnections(true)}
                        />
                      ) : null}
                    </Row>
                  </Stack>
                }
              >
                {() => (
                  <Stack gap={12}>
                    <Text size="small" tone="dim">
                      {connectedCount > 0
                        ? t('main.setup.step4.count', { count: connectedCount })
                        : skippedConnections
                          ? t('main.setup.step4.skipped_note')
                          : t('main.setup.step4.none')}
                    </Text>
                    <Row gap={8} wrap>
                      <Button
                        label={t('main.setup.step4.connect')}
                        size="small"
                        href={go.to('Connections', {})}
                        anchor="setup-connections-open"
                      />
                      <Button
                        label={t('main.setup.step4.accounts')}
                        size="small"
                        href={go.to('Accounts', {})}
                        anchor="setup-accounts-open"
                      />
                      {connectedCount === 0 && !skippedConnections ? (
                        <Button
                          label={t('main.setup.step4.skip')}
                          size="small"
                          kind="ghost"
                          anchor="setup-connections-skip"
                          onPress={() => setSkippedConnections(true)}
                        />
                      ) : null}
                    </Row>
                  </Stack>
                )}
              </ListReading>
            </Card>

            <Card
              title={t('main.setup.step5.title')}
              note={t('main.setup.step5.summary')}
              level={3}
              actions={
                <Chip state={step5Done ? 'fair' : 'magenta'}>
                  {t(step5Done ? 'main.setup.status.done' : 'main.setup.status.pending')}
                </Chip>
              }
            >
              <Row gap={12} wrap align="center">
                <Col grow>
                  <Text size="small" tone="dim">
                    {step5Done ? t('main.setup.step5.done', { count: productsCount }) : t('main.new.about')}
                  </Text>
                </Col>
                <Button
                  label={t('main.new.register')}
                  kind="ink"
                  href={go.to('Onboard1Register', {})}
                  anchor="register"
                />
              </Row>
            </Card>
          </Stack>
        </Stack>
      </Card>
    </Stack>
  );
}
