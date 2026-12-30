/** Open questions card for Onboard3Profile (18a §7.4). */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Card,
  Chip,
  Col,
  Empty,
  Field,
  List,
  ListRow,
  Row,
  Segments,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { sanitizeOptionText, stripMarkdownCodeTicks } from './format.ts';

const { useAct } = screenHooks('Onboard3Profile');

type Question = DataOf<'main', 'product.profile_get'>['open_questions'][number];

const stateKey = {
  open: 'onboard3Profile.questions.state.open',
  went_on: 'onboard3Profile.questions.state.went_on',
  answered: 'onboard3Profile.questions.state.answered',
} as const;

const stateTone = {
  open: 'magenta',
  went_on: 'watch',
  answered: 'fair',
} as const;

export function QuestionsCard({
  productId,
  questions,
}: {
  productId: string;
  questions: readonly Question[];
}) {
  const { t, format } = useWords();
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const answer = useAct('product.question_answer', {
    refresh: ['product.profile_get', 'fact.list'],
  });

  const answeredCount = questions.filter((q) => q.state === 'answered').length;

  return (
    <Card
      title={t('onboard3Profile.questions.title')}
      level={2}
      edge={answeredCount < questions.length ? 'magenta' : 'line'}
      note={t('onboard3Profile.questions.count', {
        answered: answeredCount,
        total: questions.length,
      })}
      body="flush"
    >
      <Stack gap={0}>
        <ActAnswer
          act={answer}
          label={t('onboard3Profile.questions.submit')}
          done={t('onboard3Profile.questions.answered_ok')}
        />
        {questions.length === 0 ? (
          <Col pad={16}>
            <Empty icon="approve">{t('onboard3Profile.questions.empty')}</Empty>
          </Col>
        ) : (
          <List label={t('onboard3Profile.questions.title')}>
            {questions.map((question, index) => {
              const isAnswered = question.state === 'answered';
              const typed = drafts[question.id] ?? question.answer ?? '';
              const metaParts = [
                ...(question.claim !== null
                  ? [
                      t('onboard3Profile.questions.claim_label', {
                        claim: stripMarkdownCodeTicks(question.claim),
                      }),
                    ]
                  : []),
                ...(question.answer_by !== null && !isAnswered
                  ? [
                      t('onboard3Profile.questions.answer_by', {
                        at: format.dateTime(question.answer_by),
                      }),
                    ]
                  : []),
                ...(question.place !== null ? [question.place] : []),
              ];
              return (
                <ListRow
                  key={question.id}
                  anchor={`question-${question.id}`}
                  top
                  last={index === questions.length - 1}
                  title={stripMarkdownCodeTicks(question.question)}
                  meta={
                    metaParts.length > 0 ? (
                      <Text size="tiny" face="mono" tone="faint">
                        {metaParts.join(' · ')}
                      </Text>
                    ) : undefined
                  }
                  trail={<Chip state={stateTone[question.state]}>{t(stateKey[question.state])}</Chip>}
                >
                  {isAnswered ? (
                    <Text size="small" tone="dim">
                      {question.answer ?? ''}
                    </Text>
                  ) : (
                    <Stack gap={8}>
                      {question.choices.length > 0 ? (
                        <Segments
                          label={stripMarkdownCodeTicks(question.question)}
                          value={typed}
                          onChange={(next) => setDrafts((prev) => ({ ...prev, [question.id]: next }))}
                          options={[
                            ...new Set(
                              question.choices
                                .map((c) => stripMarkdownCodeTicks(sanitizeOptionText(c)))
                                .filter((choice) => choice !== ''),
                            ),
                          ].map((choice) => ({
                            value: choice,
                            label: choice,
                          }))}
                        />
                      ) : null}
                      <Field label={t('onboard3Profile.questions.answer_label')}>
                        <Textarea
                          anchor={`question-input-${question.id}`}
                          value={typed}
                          onChange={(next) => setDrafts((prev) => ({ ...prev, [question.id]: next }))}
                          rows={2}
                          placeholder={t('onboard3Profile.questions.answer_placeholder')}
                        />
                      </Field>
                      <Row gap={8} wrap>
                        <ActButton
                          act={answer}
                          input={{
                            product_id: productId,
                            question_id: question.id,
                            answer: typed.trim(),
                          }}
                          label={t('onboard3Profile.questions.submit')}
                          size="small"
                          kind="ink"
                          anchor={`question-submit-${question.id}`}
                          disabled={typed.trim() === ''}
                          elsewhere
                        />
                        <Text size="tiny" tone="faint">
                          {t('onboard3Profile.questions.claim_note')}
                        </Text>
                      </Row>
                    </Stack>
                  )}
                </ListRow>
              );
            })}
          </List>
        )}
      </Stack>
    </Card>
  );
}
