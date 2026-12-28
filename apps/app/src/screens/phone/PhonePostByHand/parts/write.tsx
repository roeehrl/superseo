/** "Write here first" editor with `draft.save` and dry-run `draft.check`. Chapter 18b section 6.4. */
import { checkWord } from '@superseo/i18n';
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Button, Card, Chip, Field, Note, Row, Stack, Text, Textarea } from '@superseo/ui';
import { countWords, type Draft, postRefresh, type Version } from './post.ts';

const { useAct, useForm } = screenHooks('PhonePostByHand');

export function WriteHereFirst({
  draft,
  version,
  onSaved,
  onClose,
}: {
  draft: Draft;
  version: Version | null;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { t, locale } = useWords();
  const initialBody = version?.body ?? '';
  const form = useForm('draft.save', {
    record: draft.id,
    initial: { draft_id: draft.id, body: initialBody },
    source: { body: initialBody },
    sourceBy: draft.author?.name,
    refresh: [...postRefresh],
    onDone: onSaved,
  });
  const check = useAct('draft.check');
  const whyNotSave = useWhyNot('draft.save');
  const bodyField = form.field('body');
  const text = bodyField.value ?? '';
  const words = countWords(text);
  const whyDisabled =
    whyNotSave ??
    (text.trim() === ''
      ? t('phonePostByHand.write.empty')
      : form.isDirty
        ? undefined
        : t('phonePostByHand.write.unchanged'));

  return (
    <Card title={t('phonePostByHand.write.title')} level={2} anchor="write-editor">
      <Stack gap={12}>
        <ChangedNote changed={form.changed} labels={{ body: t('phonePostByHand.write.label') }} />
        <Field
          label={t('phonePostByHand.write.label')}
          hint={t('phonePostByHand.write.hint', { count: words })}
          error={bodyField.error}
        >
          <Textarea
            value={text}
            onChange={bodyField.onChange}
            rows={7}
            disabled={whyNotSave !== null}
            anchor="write-body"
          />
        </Field>
        <Row wrap gap={8}>
          <ActButton
            act={check}
            input={{
              draft_id: draft.id,
              ...(draft.task_id === null ? {} : { task_id: draft.task_id }),
              venue_id: draft.venue_id,
              body: text,
            }}
            label={t('phonePostByHand.write.check')}
            icon="check"
            size="small"
            disabled={text.trim() === ''}
            elsewhere
            anchor="check-draft"
          />
          <ActButton
            form={form}
            label={t('phonePostByHand.write.save')}
            kind="ink"
            size="small"
            disabled={whyDisabled !== undefined}
            reason={whyDisabled}
            anchor="save-draft"
          />
          <Button
            label={t('phonePostByHand.write.cancel')}
            kind="ghost"
            size="small"
            onPress={() => {
              form.reset();
              onClose();
            }}
            anchor="cancel-write"
          />
        </Row>
        <ActAnswer act={check} label={t('phonePostByHand.write.check')} />
        {check.now.state === 'ok' ? (
          <Note
            state={check.now.data.passes ? 'fair' : 'watch'}
            title={t(
              check.now.data.passes
                ? 'phonePostByHand.write.check.passed'
                : 'phonePostByHand.write.check.flagged',
            )}
            anchor="check-result"
          >
            <Stack gap={4}>
              {check.now.data.problems.map((problem, index) => (
                <Text key={`${problem.check}-${problem.id ?? index}`} size="small">
                  {t('phonePostByHand.write.check.problem', {
                    check: checkWord(locale, problem.check),
                    reason: problem.reason,
                  })}
                </Text>
              ))}
              {check.now.data.checks.some((one) => one.coverage === 'code_part') ? (
                <Text size="small" tone="dim">
                  {t('phonePostByHand.write.check.coverage_code')}
                </Text>
              ) : null}
              <Row wrap gap={4}>
                {check.now.data.checks.map((one) => (
                  <Chip
                    key={one.check}
                    state={
                      one.state === 'pass'
                        ? 'fair'
                        : one.state === 'fail'
                          ? 'foul'
                          : one.state === 'warn'
                            ? 'watch'
                            : 'plain'
                    }
                  >
                    {checkWord(locale, one.check)}
                  </Chip>
                ))}
              </Row>
            </Stack>
          </Note>
        ) : null}
      </Stack>
    </Card>
  );
}
