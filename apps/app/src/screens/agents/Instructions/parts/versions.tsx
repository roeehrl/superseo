/** Versions history, diff, test bench, activate, rollback. Chapter 18b section 2.4. */
import { ActAnswer, ActButton, isHidden, LevelPlaceholder, ListReading } from '@superseo/screens/answer';
import { type DataOf, type InputOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Empty, List, ListRow, Note, Row, Stack, Tag, Text } from '@superseo/ui';
import {
  authorKindWords,
  judgePrefersWords,
  type TestBenchInfo,
  testStateWords,
  versionStateTone,
  versionStateWords,
} from './shared.ts';

const { useAct, useGo } = screenHooks('Instructions');

type ListReadLike<Data> = Parameters<typeof ListReading<Data>>[0]['read'];

export function VersionsCard({
  read,
  testBench,
  onSelectVersion,
  selectedVersion,
  compareVersion,
  onClearCompare,
}: {
  read: ListReadLike<DataOf<'main', 'instruction.version_list'>>;
  testBench: TestBenchInfo | null;
  selectedVersion: string | null;
  compareVersion?: string | null;
  onSelectVersion: (v: string) => void;
  onClearCompare?: () => void;
}) {
  const { t, format } = useWords();
  const go = useGo();

  const activate = useAct('instruction.activate', {
    refresh: ['instruction.version_list', 'instruction.get', 'instruction.list'],
  });
  const rollback = useAct('instruction.rollback', {
    refresh: ['instruction.version_list', 'instruction.get', 'instruction.list'],
  });
  const runTest = useAct('instruction.test', {
    refresh: ['instruction.version_list'],
  });

  const loadedVersions = read.items;
  const activateId = (activate.asked() as InputOf<'main', 'instruction.activate'> | null)?.version_id;
  const rollbackId = (rollback.asked() as InputOf<'main', 'instruction.rollback'> | null)?.version_id;
  const activateTarget = loadedVersions.find((v) => v.id === activateId) ?? null;
  const rollbackTarget = loadedVersions.find((v) => v.id === rollbackId) ?? null;

  const compareFrom =
    compareVersion !== null && compareVersion !== undefined
      ? (loadedVersions.find((v) => String(v.version) === selectedVersion) ??
        loadedVersions.find((v) => v.state === 'current') ??
        null)
      : null;
  const compareTo =
    compareVersion !== null && compareVersion !== undefined
      ? (loadedVersions.find((v) => String(v.version) === compareVersion) ?? null)
      : null;

  return (
    <Card level={2} title={t('instructions.versions.title')}>
      <Stack gap={16}>
        {testBench === null ? null : (
          <Note
            state={testBench.can_run ? 'plain' : 'watch'}
            title={
              testBench.can_run
                ? testBench.estimated_cost_micros !== null
                  ? t('instructions.versions.run_test_cost', {
                      cost: format.money(testBench.estimated_cost_micros),
                    })
                  : t('instructions.versions.run_test')
                : (testBench.why_not ?? t('instructions.versions.test_cannot_run'))
            }
          />
        )}

        {compareVersion !== null && compareVersion !== undefined ? (
          <Note
            state="magenta"
            title={
              compareFrom && compareTo
                ? t('instructions.versions.comparing', {
                    from: compareFrom.version,
                    to: compareTo.version,
                  })
                : t('instructions.versions.compare_missing')
            }
            actions={
              onClearCompare ? (
                <Button
                  label={t('instructions.versions.compare_clear')}
                  size="small"
                  kind="ghost"
                  onPress={onClearCompare}
                />
              ) : null
            }
          >
            {compareTo && !isHidden(compareTo.diff) ? (
              <Text size="small">
                {t('instructions.versions.compare_summary', {
                  added: compareTo.diff.added.length,
                  rewritten: compareTo.diff.rewritten.length,
                  retired: compareTo.diff.retired.length,
                })}
              </Text>
            ) : null}
          </Note>
        ) : null}

        <ListReading read={read} empty={<Empty>{t('instructions.versions.empty')}</Empty>}>
          {(versions) => (
            <Stack gap={12}>
              {versions.map((ver) => {
                const isSelected = selectedVersion === String(ver.version);
                const diff = ver.diff;
                const isDefaultedLesson =
                  ver.author.lesson !== null && ver.author.lesson.defaulted_at !== null;
                const isUntested = ver.test === null;

                return (
                  <Card
                    key={ver.id}
                    level={3}
                    title={t('instructions.prompt.version', { version: ver.version })}
                    anchor={`version-${ver.version}`}
                    actions={
                      <Row wrap gap={8}>
                        {isSelected ? (
                          <Chip state="magenta">{t('instructions.versions.selected')}</Chip>
                        ) : null}
                        <Chip state={versionStateTone[ver.state]}>{t(versionStateWords[ver.state])}</Chip>
                        {isDefaultedLesson ? (
                          <Chip state="magenta">{t('instructions.versions.applied_without_you')}</Chip>
                        ) : null}
                        <Tag>{t(authorKindWords[ver.author.kind])}</Tag>
                      </Row>
                    }
                  >
                    <Stack gap={8}>
                      <Row wrap gap={8}>
                        <Text size="small" tone="dim">
                          {format.dateTime(ver.created_at)}
                        </Text>
                        {ver.author.actor ? (
                          <Text size="small" tone="dim">
                            {ver.author.actor.name}
                          </Text>
                        ) : null}
                        {ver.author.lesson ? (
                          <Button
                            label={t('instructions.versions.open_lesson')}
                            size="small"
                            kind="ghost"
                            href={go.to('Lessons', { lesson: ver.author.lesson.id })}
                          />
                        ) : null}
                      </Row>

                      {isHidden(ver.note) ? (
                        <LevelPlaceholder hidden={ver.note} />
                      ) : ver.note ? (
                        <Text size="small">{ver.note}</Text>
                      ) : null}

                      {/* Diff block */}
                      {isHidden(diff) ? (
                        <LevelPlaceholder hidden={diff} />
                      ) : (
                        (() => {
                          const realRewritten = diff.rewritten.filter(
                            (r) => r.before.trim() !== r.after.trim(),
                          );
                          if (
                            diff.added.length === 0 &&
                            realRewritten.length === 0 &&
                            diff.retired.length === 0
                          ) {
                            return null;
                          }
                          return (
                            <Stack gap={4}>
                              <List label={t('instructions.prompt.version', { version: ver.version })}>
                                {diff.added.map((a) => (
                                  <ListRow
                                    key={`add-${a.id}`}
                                    anchor={`diff-${ver.version}`}
                                    title={t('instructions.versions.diff_added', { text: a.text })}
                                  />
                                ))}
                                {realRewritten.map((r) => (
                                  <ListRow
                                    key={`rw-${r.id}`}
                                    anchor={`diff-${ver.version}`}
                                    title={t('instructions.versions.diff_rewritten', {
                                      before: r.before,
                                      after: r.after,
                                    })}
                                  />
                                ))}
                                {diff.retired.map((r) => (
                                  <ListRow
                                    key={`ret-${r.id}`}
                                    anchor={`diff-${ver.version}`}
                                    title={t('instructions.versions.diff_retired', { text: r.text })}
                                  />
                                ))}
                              </List>
                            </Stack>
                          );
                        })()
                      )}

                      {/* Test status */}
                      {ver.test === null ? (
                        <Text size="small" tone="dim">
                          {t('instructions.versions.not_tested')}
                        </Text>
                      ) : (
                        <Stack gap={4}>
                          <Row wrap gap={8}>
                            <Chip
                              state={
                                ver.test.state === 'done'
                                  ? 'sea'
                                  : ver.test.state === 'failed'
                                    ? 'foul'
                                    : 'watch'
                              }
                            >
                              {t(testStateWords[ver.test.state])}
                            </Chip>
                            {ver.test.cost_micros !== null ? (
                              <Text size="small" tone="dim">
                                {t('instructions.versions.test_compare', {
                                  cost: format.money(ver.test.cost_micros),
                                })}
                              </Text>
                            ) : null}
                          </Row>
                          {ver.test.state === 'failed' && ver.test.failed_reason ? (
                            <Row wrap gap={8}>
                              <Text size="small">
                                {t('instructions.versions.test_failed', { reason: ver.test.failed_reason })}
                              </Text>
                              {ver.test.failed_run_id ? (
                                <Button
                                  label={t('instructions.versions.test_open_run')}
                                  size="small"
                                  kind="ghost"
                                  href={go.to('RunDetail', { run: ver.test.failed_run_id })}
                                />
                              ) : null}
                            </Row>
                          ) : null}
                          {ver.test.results.length > 0 ? (
                            <List label={t('instructions.versions.test_results')}>
                              {ver.test.results.map((res) => {
                                const caseMeta = ver.test?.cases.find((c) => c.id === res.case_id) ?? null;
                                const checksLabel = t('instructions.versions.test_checks', {
                                  passed: res.version.checks_passed,
                                  total: res.version.checks,
                                });
                                return (
                                  <ListRow
                                    key={res.case_id}
                                    title={caseMeta ? `${caseMeta.name} · ${checksLabel}` : checksLabel}
                                    meta={
                                      <Stack gap={4}>
                                        {res.judge ? (
                                          <Text size="small" tone="dim">
                                            {t('instructions.versions.test_prefers', {
                                              prefers: t(judgePrefersWords[res.judge.prefers]),
                                              score: format.number(res.judge.score),
                                            })}
                                          </Text>
                                        ) : null}
                                        {res.version.failed_checks.length > 0 ? (
                                          <Text size="small">
                                            {t('instructions.versions.test_failed_checks', {
                                              checks: res.version.failed_checks.join(', '),
                                            })}
                                          </Text>
                                        ) : null}
                                        <Row wrap gap={12}>
                                          <Stack gap={2}>
                                            <Text size="small" weight={600}>
                                              {t('instructions.versions.test_output_version')}
                                            </Text>
                                            <Text size="small">{res.version.output}</Text>
                                            {res.version.duration_ms !== null ? (
                                              <Text size="small" tone="dim">
                                                {t('instructions.versions.test_metrics', {
                                                  duration: format.duration(res.version.duration_ms, 'short'),
                                                  cost: format.money(res.version.cost_micros),
                                                })}
                                              </Text>
                                            ) : null}
                                          </Stack>
                                          {res.against ? (
                                            <Stack gap={2}>
                                              <Text size="small" weight={600}>
                                                {t('instructions.versions.test_output_against')}
                                              </Text>
                                              <Text size="small">{res.against.output}</Text>
                                              {res.against.duration_ms !== null ? (
                                                <Text size="small" tone="dim">
                                                  {t('instructions.versions.test_metrics', {
                                                    duration: format.duration(
                                                      res.against.duration_ms,
                                                      'short',
                                                    ),
                                                    cost: format.money(res.against.cost_micros),
                                                  })}
                                                </Text>
                                              ) : null}
                                            </Stack>
                                          ) : null}
                                        </Row>
                                      </Stack>
                                    }
                                  />
                                );
                              })}
                            </List>
                          ) : null}
                        </Stack>
                      )}

                      {/* Actions */}
                      <Row wrap gap={8}>
                        {ver.state === 'draft' ? (
                          <ActButton
                            act={activate}
                            input={{ version_id: ver.id }}
                            label={t(
                              isUntested
                                ? 'instructions.versions.activate_untested'
                                : 'instructions.versions.activate',
                              { version: ver.version },
                            )}
                            kind="danger"
                            size="small"
                            anchor={`activate-${ver.version}`}
                            elsewhere
                          />
                        ) : null}
                        {ver.state === 'superseded' && ver.made_current_at !== null ? (
                          <ActButton
                            act={rollback}
                            input={{ version_id: ver.id }}
                            label={t('instructions.versions.rollback', { version: ver.version })}
                            kind="danger"
                            size="small"
                            anchor={`rollback-${ver.version}`}
                            elsewhere
                          />
                        ) : null}
                        {testBench !== null ? (
                          <ActButton
                            act={runTest}
                            input={{ version_id: ver.id }}
                            label={
                              testBench.estimated_cost_micros !== null
                                ? t('instructions.versions.run_test_cost', {
                                    cost: format.money(testBench.estimated_cost_micros),
                                  })
                                : t('instructions.versions.run_test')
                            }
                            size="small"
                            disabled={!testBench.can_run}
                            reason={testBench.why_not ?? undefined}
                            anchor={`test-${ver.version}`}
                            elsewhere
                          />
                        ) : null}
                        {!isSelected ? (
                          <Button
                            label={t('instructions.prompt.version', { version: ver.version })}
                            size="small"
                            kind="ghost"
                            onPress={() => onSelectVersion(String(ver.version))}
                          />
                        ) : null}
                      </Row>
                    </Stack>
                  </Card>
                );
              })}

              <ActAnswer
                act={activate}
                label={t('instructions.versions.activate', {
                  version: activateTarget ? activateTarget.version : '',
                })}
                done={
                  activate.now.state === 'ok'
                    ? t('instructions.versions.activate_done', { version: activate.now.data.version })
                    : undefined
                }
              />
              <ActAnswer
                act={rollback}
                label={t('instructions.versions.rollback', {
                  version: rollbackTarget ? rollbackTarget.version : '',
                })}
                done={
                  rollback.now.state === 'ok'
                    ? t('instructions.versions.rollback_done', { version: rollback.now.data.version })
                    : undefined
                }
              />
              <ActAnswer
                act={runTest}
                label={t('instructions.versions.run_test')}
                done={t('instructions.versions.test_started')}
              />
            </Stack>
          )}
        </ListReading>
      </Stack>
    </Card>
  );
}
