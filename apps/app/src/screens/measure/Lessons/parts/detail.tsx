/** Detail card for an opened Lesson: evidence, diff, prediction, runs, and acts. Chapter 18a §12.6, §14 row 39. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { RecordLink } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Code,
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
import { evidenceKindWords, scopeWords, stateChip, stateWords } from './shared.ts';

const { useRead, useAct, useGo } = screenHooks('Lessons');

export function LessonDetailCard({
  lessonId,
  onClose,
  onReject,
  onRollback,
  onDone,
}: {
  lessonId: string;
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
    onDone: () => onDone(t('lessons.state.proposed')),
  });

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

          return (
            <Stack gap={16}>
              <Row wrap gap={8}>
                <Chip state={isDefaulted ? 'sea' : stateChip[lesson.state]}>
                  {t(stateWords[lesson.state])}
                </Chip>
                <Tag>{t(scopeWords[lesson.scope])}</Tag>
                {lesson.product === null ? null : <Tag>{lesson.product.name}</Tag>}
                {lesson.instruction_version === null ? null : (
                  <Button
                    label={t('lessons.detail.review_instructions')}
                    size="small"
                    kind="ghost"
                    iconEnd="right"
                    href={go.to('Instructions', {
                      layer: lesson.instruction_version.instruction_id,
                    })}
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
                  title={t('lessons.table.default_apply', { at: format.dateTime(lesson.defaulted_at) })}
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
                  {lesson.rejected.reason}
                </Note>
              ) : null}
              {lesson.rolled_back !== null ? (
                <Note state="foul" title={t('lessons.detail.rolled_back_reason')}>
                  {lesson.rolled_back.reason}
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
                  <Stack gap={6}>
                    <Code label={t('lessons.detail.diff')} anchor="diff">
                      {[
                        ...(lesson.change.before === null
                          ? []
                          : [{ kind: 'warning' as const, text: `− ${lesson.change.before}\n` }]),
                        ...(lesson.change.text === null
                          ? []
                          : [{ kind: 'string' as const, text: `+ ${lesson.change.text}` }]),
                      ]}
                    </Code>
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
                      {lesson.evidence.map((ev) => (
                        <ListRow
                          key={`${ev.kind}-${ev.id}`}
                          title={ev.text ?? ev.id}
                          meta={`${t(evidenceKindWords[ev.kind])}${ev.at === null ? '' : ` · ${format.date(ev.at)}`}`}
                          trail={ev.is_from_outside ? <Tag>{t('lessons.detail.outside_tag')}</Tag> : null}
                        />
                      ))}
                    </List>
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
                        title={run.agent_type}
                        meta={format.dateTime(run.created_at)}
                        trail={<Tag>{run.state}</Tag>}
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
                    <Button label={t('lessons.reject')} onPress={onReject} anchor="reject" />
                  </>
                ) : null}
                {lesson.state === 'applied' ? (
                  <Button
                    label={t('lessons.rollback')}
                    kind="danger"
                    onPress={onRollback}
                    anchor="rollback"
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
