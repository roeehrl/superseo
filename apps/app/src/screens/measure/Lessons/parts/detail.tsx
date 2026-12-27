/** Detail card for an opened Lesson: evidence, diff, prediction, runs, and acts. Chapter 18a §12.6, §14 row 39. */
import { instructionLayers } from '@superseo/api-contract/manifest/agents';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ActorName, Outside, RecordLink } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Del,
  Facts,
  Ins,
  List,
  ListRow,
  Note,
  Row,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import {
  agentTypeWords,
  evidenceKindWords,
  runStateWords,
  scopeWords,
  stateChip,
  stateWords,
} from './shared.ts';

const { useRead, useAct, useGo } = screenHooks('Lessons');

export function LessonDetailCard({
  lessonId,
  products,
  onClose,
  onReject,
  onRollback,
  onDone,
}: {
  lessonId: string;
  products: readonly Product[];
  onClose: () => void;
  onReject: () => void;
  onRollback: () => void;
  onDone: (message: string) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();

  const detail = useRead('lesson.get', { lesson_id: lessonId }, { events: ['lesson.*', 'decision.*'] });
  const accept = useAct('lesson.accept', {
    refresh: ['lesson.list', 'lesson.get'],
    onDone: () => onDone(t('lessons.accept_done')),
  });
  const undo = useAct('decision.undo', {
    refresh: ['lesson.list', 'lesson.get'],
    onDone: () => onDone(t('lessons.undo_done')),
  });
  const rejectWhyNot = useWhyNot('lesson.reject');
  const rollbackWhyNot = useWhyNot('lesson.rollback');

  if (detail.state === 'refused' && detail.refusal.reason === 'not_found') {
    return (
      <Card level={2} title={t('lessons.detail.not_found')}>
        <Button label={t('lessons.detail.back_to_list')} href={go.to('Lessons', {})} />
      </Card>
    );
  }

  return (
    <Card
      level={2}
      edge="sea"
      title={t('lessons.detail.title')}
      anchor="lesson-detail"
      actions={
        <Button
          label={t('lessons.detail.back_to_list')}
          size="small"
          kind="ghost"
          icon="x"
          onPress={onClose}
        />
      }
    >
      <Reading read={detail}>
        {(lesson) => {
          const isDefaulted = lesson.defaulted_at !== null && lesson.state === 'applied';
          const isProposed = lesson.state === 'proposed';
          const waitsForPerson = lesson.rests_on_outside_text || lesson.default_action === 'wait';
          const outsideByEvidence = new Map<string, (typeof detail.outside)[number]>();
          const matchedOutside = new Set<string>();
          for (const ev of lesson.evidence) {
            if (ev.is_from_outside) {
              const found = detail.outside.find((o) => o.source.includes(ev.id));
              if (found !== undefined) {
                outsideByEvidence.set(`${ev.kind}:${ev.id}`, found);
                matchedOutside.add(found.source);
              }
            }
          }
          const remainingOutside = detail.outside.filter((o) => !matchedOutside.has(o.source));
          const layerNumber =
            lesson.change === null
              ? null
              : (instructionLayers.find((entry) => entry.stored_as === lesson.change?.layer && !entry.locked)
                  ?.number ?? null);
          const productIdForLink = lesson.product?.id ?? lesson.change?.product_id ?? null;
          const productKey =
            productIdForLink === null ? undefined : products.find((p) => p.id === productIdForLink)?.key;
          const instructionsParams =
            lesson.instruction_version === null
              ? null
              : {
                  ...(layerNumber === null ? {} : { layer: String(layerNumber) }),
                  ...(productKey === undefined ? {} : { product: productKey }),
                  ...(lesson.change?.agent_type === null || lesson.change?.agent_type === undefined
                    ? {}
                    : { role: lesson.change.agent_type }),
                  version: String(lesson.instruction_version.version),
                };

          return (
            <Stack gap={16}>
              <Row wrap gap={8}>
                <Chip state={isDefaulted ? 'sea' : stateChip[lesson.state]}>
                  {isDefaulted ? t('lessons.state.decided_without_you') : t(stateWords[lesson.state])}
                </Chip>
                <Tag>{t(scopeWords[lesson.scope])}</Tag>
                {lesson.product === null ? null : <Tag>{lesson.product.name}</Tag>}
                {instructionsParams === null ? null : (
                  <Button
                    label={t('lessons.detail.review_instructions')}
                    size="small"
                    kind="ghost"
                    iconEnd="right"
                    href={go.to('Instructions', instructionsParams)}
                  />
                )}
              </Row>

              <Text size="large" weight={600}>
                {lesson.statement}
              </Text>

              {isDefaulted && lesson.defaulted_at !== null ? (
                <Note
                  state="sea"
                  anchor="default"
                  title={t('lessons.table.decided_without_you', { at: format.dateTime(lesson.defaulted_at) })}
                  actions={
                    <ActButton
                      act={undo}
                      input={{ record_kind: 'org_lesson', record_id: lesson.id }}
                      label={t('lessons.undo')}
                      size="small"
                      icon="history"
                      anchor="undo"
                      elsewhere
                    />
                  }
                />
              ) : isProposed ? (
                <Note
                  state={waitsForPerson ? 'watch' : 'plain'}
                  anchor="default"
                  title={
                    waitsForPerson
                      ? t('lessons.table.outside_never_default')
                      : lesson.answer_by === null
                        ? t('lessons.table.waits_for_you')
                        : t('lessons.table.default_apply', { at: format.dateTime(lesson.answer_by) })
                  }
                />
              ) : null}

              {lesson.prediction.is_up_for_rollback ? (
                <Note state="foul" title={t('lessons.table.up_for_rollback')} />
              ) : null}

              {lesson.rejected !== null ? (
                <Note state="plain" title={t('lessons.detail.rejected_reason')}>
                  <Stack gap={4}>
                    <Text size="small">{lesson.rejected.reason}</Text>
                    <Row wrap gap={8}>
                      {lesson.rejected.by === null ? null : <ActorName actor={lesson.rejected.by} />}
                      <Text size="tiny" face="mono" tone="faint">
                        {format.dateTime(lesson.rejected.at)}
                      </Text>
                    </Row>
                  </Stack>
                </Note>
              ) : null}
              {lesson.rolled_back !== null ? (
                <Note state="foul" title={t('lessons.detail.rolled_back_reason')}>
                  <Stack gap={4}>
                    <Text size="small">{lesson.rolled_back.reason}</Text>
                    <Row wrap gap={8}>
                      {lesson.rolled_back.by === null ? null : <ActorName actor={lesson.rolled_back.by} />}
                      <Text size="tiny" face="mono" tone="faint">
                        {format.dateTime(lesson.rolled_back.at)}
                      </Text>
                    </Row>
                  </Stack>
                </Note>
              ) : null}

              <Stack gap={6}>
                <Text size="label" face="mono" tone="faint">
                  {t('lessons.detail.diff')}
                </Text>
                {lesson.change === null ? (
                  <Text size="small" tone="dim">
                    {t('lessons.table.no_diff')}
                  </Text>
                ) : (
                  <Stack gap={4} anchor="diff">
                    {lesson.change.before === null ? null : (
                      <Text size="small">
                        <Del>{lesson.change.before}</Del>
                      </Text>
                    )}
                    {lesson.change.text === null ? null : (
                      <Text size="small">
                        <Ins>{lesson.change.text}</Ins>
                      </Text>
                    )}
                  </Stack>
                )}
              </Stack>

              <Stack gap={6}>
                <Text size="label" face="mono" tone="faint">
                  {t('lessons.detail.evidence')}
                </Text>
                {lesson.evidence.length === 0 ? (
                  <Text size="small" tone="dim">
                    {t('lessons.detail.evidence_empty')}
                  </Text>
                ) : (
                  <Stack anchor="evidence">
                    <List label={t('lessons.detail.evidence')}>
                      {lesson.evidence.map((ev, index) => {
                        const outsideText = ev.is_from_outside
                          ? outsideByEvidence.get(`${ev.kind}:${ev.id}`)
                          : undefined;
                        return (
                          <ListRow
                            key={`${ev.kind}-${ev.id}`}
                            title={ev.text ?? t(evidenceKindWords[ev.kind])}
                            meta={`${t(evidenceKindWords[ev.kind])}${ev.at === null ? '' : ` · ${format.date(ev.at)}`}`}
                            trail={ev.is_from_outside ? <Tag>{t('lessons.detail.outside_tag')}</Tag> : null}
                          >
                            {outsideText === undefined ? null : (
                              <Outside text={outsideText} anchor={`evidence-outside-${index}`} />
                            )}
                          </ListRow>
                        );
                      })}
                    </List>
                  </Stack>
                )}
                {remainingOutside.length === 0 ? null : (
                  <Stack gap={8}>
                    <Text size="label" face="mono" tone="faint">
                      {t('lessons.detail.outside_texts')}
                    </Text>
                    {remainingOutside.map((entry, idx) => (
                      <Outside key={`${entry.source}-${idx}`} text={entry} anchor={`outside-${idx}`} />
                    ))}
                  </Stack>
                )}
              </Stack>

              <Facts
                items={[
                  {
                    key: 'prediction',
                    term: t('lessons.detail.prediction'),
                    value: `${lesson.prediction.text} · ${
                      lesson.prediction.held === null
                        ? t('lessons.detail.prediction_pending')
                        : lesson.prediction.held
                          ? t('lessons.detail.prediction_held')
                          : t('lessons.detail.prediction_failed')
                    }${
                      lesson.prediction.failures > 0
                        ? ` · ${t('lessons.detail.prediction_failures', {
                            count: lesson.prediction.failures,
                          })}`
                        : ''
                    }`,
                  },
                  ...(lesson.grade === null
                    ? []
                    : [
                        {
                          key: 'grade',
                          term: t('lessons.detail.grade'),
                          value: `${
                            lesson.grade.supports
                              ? t('lessons.detail.grade_supports')
                              : t('lessons.detail.grade_not_supports')
                          } — ${lesson.grade.reason}`,
                        },
                      ]),
                  {
                    key: 'since',
                    term: t('lessons.detail.since'),
                    value: t('lessons.detail.since_drafts', {
                      written: format.number(lesson.since.drafts.written),
                      rewritten: format.number(lesson.since.drafts.rewritten),
                      sent_back: format.number(lesson.since.drafts.sent_back),
                    }),
                  },
                ]}
              />

              <Stack gap={6}>
                <Text size="label" face="mono" tone="faint">
                  {t('lessons.detail.runs')}
                </Text>
                {lesson.runs.items.length === 0 ? (
                  <Text size="small" tone="dim">
                    {t('lessons.detail.runs_empty')}
                  </Text>
                ) : (
                  <List label={t('lessons.detail.runs')}>
                    {lesson.runs.items.slice(0, 5).map((run) => (
                      <ListRow
                        key={run.id}
                        title={t(agentTypeWords[run.agent_type])}
                        meta={format.dateTime(run.created_at)}
                        trail={<Tag>{t(runStateWords[run.state])}</Tag>}
                      >
                        <RecordLink kind="runs" id={run.id}>
                          {t('lessons.detail.runs')}
                        </RecordLink>
                      </ListRow>
                    ))}
                  </List>
                )}
              </Stack>

              <Row wrap gap={8}>
                {isProposed ? (
                  <>
                    <ActButton
                      act={accept}
                      input={{ id: lesson.id }}
                      label={t('lessons.accept')}
                      kind="ink"
                      icon="check"
                      anchor="accept"
                      elsewhere
                    />
                    <Button
                      label={t('lessons.reject')}
                      onPress={onReject}
                      anchor="reject"
                      disabled={rejectWhyNot !== null}
                      reason={rejectWhyNot ?? undefined}
                    />
                  </>
                ) : null}
                {lesson.state === 'applied' ? (
                  <Button
                    label={t('lessons.rollback')}
                    kind="danger"
                    onPress={onRollback}
                    anchor="rollback"
                    disabled={rollbackWhyNot !== null}
                    reason={rollbackWhyNot ?? undefined}
                  />
                ) : null}
              </Row>
              <ActAnswer act={accept} label={t('lessons.accept')} />
              <ActAnswer act={undo} label={t('lessons.undo')} />
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
