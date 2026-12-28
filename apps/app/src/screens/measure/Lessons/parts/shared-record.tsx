/** Shared learning record card (`lesson.shared_get`) and six-step timeline. Chapter 18a §12.6, §14 row 14. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Cols, Facts, Row, Stack, Text, Way } from '@superseo/ui';
import {
  directionWords,
  evidenceClassWords,
  heldForWords,
  platformDecisionWords,
  relatesSaysWords,
  sharedProductTypeWords,
  sizeBandWords,
} from './shared.ts';

const { useRead } = screenHooks('Lessons');

const sharedStatusWord = (status: 'left' | 'would_leave' | 'stays') => {
  switch (status) {
    case 'left':
      return 'lessons.shared.status.left' as const;
    case 'would_leave':
      return 'lessons.shared.status.would_leave' as const;
    case 'stays':
      return 'lessons.shared.status.stays' as const;
  }
};

const sharedStatusTone = (status: 'left' | 'would_leave' | 'stays') => {
  switch (status) {
    case 'left':
      return 'sea' as const;
    case 'would_leave':
      return 'watch' as const;
    case 'stays':
      return 'plain' as const;
  }
};

export function SharedRecordCard({ lessonId }: { lessonId: string | null }) {
  const { t, format } = useWords();
  const shared = useRead('lesson.shared_get', lessonId === null ? null : { lesson_id: lessonId }, {
    events: ['lesson.*'],
  });

  return (
    <Card level={2} title={t('lessons.shared.title')} anchor="shared-record">
      <Cols min={280} gap={24}>
        <Stack gap={12}>
          <Text size="large" weight={600}>
            {t('lessons.shared.headline')}
          </Text>
          <Cols min={200} gap={16}>
            <Stack gap={4}>
              <Text size="label" face="mono" tone="fair">
                {t('lessons.shared.leaves_heading')}
              </Text>
              <Text size="small">{t('lessons.shared.leaves_1')}</Text>
              <Text size="small">{t('lessons.shared.leaves_2')}</Text>
              <Text size="small">{t('lessons.shared.leaves_3')}</Text>
              <Text size="small">{t('lessons.shared.leaves_4')}</Text>
            </Stack>
            <Stack gap={4}>
              <Text size="label" face="mono" tone="foul">
                {t('lessons.shared.never_heading')}
              </Text>
              <Text size="small">{t('lessons.shared.never_1')}</Text>
              <Text size="small">{t('lessons.shared.never_2')}</Text>
              <Text size="small">{t('lessons.shared.never_3')}</Text>
              <Text size="small">{t('lessons.shared.never_4')}</Text>
            </Stack>
          </Cols>
        </Stack>

        <Stack gap={8}>
          {lessonId === null ? (
            <Text size="small" tone="dim">
              {t('lessons.shared.select_hint')}
            </Text>
          ) : (
            <Reading read={shared}>
              {(data) => {
                const recordFacts = [
                  ...(data.record.claim === null
                    ? []
                    : [{ key: 'claim', term: t('lessons.shared.field.claim'), value: data.record.claim }]),
                  ...(data.record.surface === null
                    ? []
                    : [
                        {
                          key: 'surface',
                          term: t('lessons.shared.field.surface'),
                          value: data.record.surface,
                        },
                      ]),
                  ...(data.record.product_type === null
                    ? []
                    : [
                        {
                          key: 'product_type',
                          term: t('lessons.shared.field.product_type'),
                          value: t(sharedProductTypeWords[data.record.product_type]),
                        },
                      ]),
                  ...(data.record.place === null
                    ? []
                    : [{ key: 'place', term: t('lessons.shared.field.place'), value: data.record.place }]),
                  ...(data.record.mechanism === null
                    ? []
                    : [
                        {
                          key: 'mechanism',
                          term: t('lessons.shared.field.mechanism'),
                          value: data.record.mechanism,
                        },
                      ]),
                  ...(data.record.direction === null
                    ? []
                    : [
                        {
                          key: 'direction',
                          term: t('lessons.shared.field.direction'),
                          value: t(directionWords[data.record.direction]),
                        },
                      ]),
                  ...(data.record.evidence_class === null
                    ? []
                    : [
                        {
                          key: 'evidence_class',
                          term: t('lessons.shared.field.evidence_class'),
                          value: t(evidenceClassWords[data.record.evidence_class]),
                        },
                      ]),
                  ...(data.record.size === null
                    ? []
                    : [
                        {
                          key: 'size',
                          term: t('lessons.shared.field.size'),
                          value: t(sizeBandWords[data.record.size]),
                        },
                      ]),
                  ...(data.record.held_for === null
                    ? []
                    : [
                        {
                          key: 'held_for',
                          term: t('lessons.shared.field.held_for'),
                          value: t(heldForWords[data.record.held_for]),
                        },
                      ]),
                  ...(data.record.relates_to === null || data.record.relates_to.says === null
                    ? []
                    : [
                        {
                          key: 'relates_to',
                          term: t('lessons.shared.field.relates_to'),
                          value: t(relatesSaysWords[data.record.relates_to.says]),
                        },
                      ]),
                ];

                return (
                  <Stack gap={8}>
                    <Row wrap gap={8}>
                      <Chip state={sharedStatusTone(data.status)}>{t(sharedStatusWord(data.status))}</Chip>
                      <Chip state={data.is_sharing_on ? 'fair' : 'plain'} plain>
                        {data.is_sharing_on
                          ? t('lessons.shared.sharing_on')
                          : t('lessons.shared.sharing_off')}
                      </Chip>
                    </Row>
                    <Text size="small">{data.why}</Text>
                    {recordFacts.length === 0 ? null : <Facts items={recordFacts} />}
                    <Facts
                      items={[
                        {
                          key: 'exact',
                          term: t('lessons.shared.reference'),
                          value:
                            data.reference ??
                            (data.is_exact ? t('lessons.shared.exact') : t('lessons.shared.preview')),
                        },
                        ...(data.left_at === null
                          ? []
                          : [
                              {
                                key: 'left',
                                term: t('lessons.shared.status.left'),
                                value: format.dateTime(data.left_at),
                              },
                            ]),
                        ...(data.platform_decision === null
                          ? []
                          : [
                              {
                                key: 'decision',
                                term: t('lessons.shared.decision'),
                                value: `${t(platformDecisionWords[data.platform_decision])}${
                                  data.platform_reason === null ? '' : ` — ${data.platform_reason}`
                                }`,
                              },
                            ]),
                      ]}
                    />
                  </Stack>
                );
              }}
            </Reading>
          )}
        </Stack>
      </Cols>
    </Card>
  );
}

export function LessonStepsCard() {
  const { t } = useWords();
  return (
    <Card level={2} title={t('lessons.steps.title')} note={t('lessons.steps.note')} anchor="lesson-steps">
      <Way
        label={t('lessons.steps.title')}
        words={{
          done: t('lessons.steps.done'),
          now: t('lessons.steps.now'),
          ahead: t('lessons.steps.ahead'),
          failed: t('lessons.steps.failed'),
        }}
        steps={[
          { key: '1', label: t('lessons.steps.1'), note: t('lessons.steps.1_note'), state: 'done' },
          { key: '2', label: t('lessons.steps.2'), note: t('lessons.steps.2_note'), state: 'done' },
          { key: '3', label: t('lessons.steps.3'), note: t('lessons.steps.3_note'), state: 'done' },
          { key: '4', label: t('lessons.steps.4'), note: t('lessons.steps.4_note'), state: 'done' },
          { key: '5', label: t('lessons.steps.5'), note: t('lessons.steps.5_note'), state: 'done' },
          { key: '6', label: t('lessons.steps.6'), note: t('lessons.steps.6_note'), state: 'now' },
        ]}
      />
    </Card>
  );
}
