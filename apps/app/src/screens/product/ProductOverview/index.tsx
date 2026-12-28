/** The overview of one product: `/p/:product`. Chapter 18a section 9.1. */
import { windowWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { RunsAloneUntil } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Button, Card, Grow, MainAside, Row, Segments, Stack, Text } from '@superseo/ui';
import { PauseCard, PlanCard, Supervisor } from './parts/beside.tsx';
import { Campaigns } from './parts/campaigns.tsx';
import { Changes } from './parts/changes.tsx';
import { FunnelCard } from './parts/funnel.tsx';
import { askedWindow } from './parts/overview.ts';
import { Questions, type QuestionWords } from './parts/questions.tsx';
import { WhereFound } from './parts/rose.tsx';
import { OfProduct, useTold } from './parts/shared.tsx';
import { Tasks } from './parts/tasks.tsx';

const { useRead, useParams, useGo } = screenHooks('ProductOverview');

const windows = ['28d', 'prev', '6w'] as const;

function useQuestionWords(): QuestionWords {
  const { t } = useWords();
  return {
    title: t('productOverview.question.title'),
    none: t('productOverview.question.none'),
    answer: t('productOverview.question.answer'),
    answerOne: (question) => t('productOverview.question.answer_one', { question }),
    claim: (claim) => t('productOverview.question.claim', { claim }),
    until: (at) => t('productOverview.question.until', { at }),
    wentOn: t('productOverview.question.went_on'),
    choices: t('productOverview.question.choices'),
    own: t('productOverview.question.own'),
    fact: t('productOverview.question.fact'),
    factAbout: t('productOverview.question.fact_about'),
    send: t('productOverview.question.send'),
    needed: t('productOverview.question.needed'),
    answered: t('productOverview.question.answered'),
    answeredFact: t('productOverview.question.answered_fact'),
  };
}

function OneProduct({ product }: { product: Product }) {
  const { t, format, locale } = useWords();
  const { platform } = useEngine();
  const [{ window }, setParams] = useParams();
  const go = useGo();
  const [told, tell] = useTold();
  const words = useQuestionWords();
  const read = useRead(
    'product.get',
    { product_id: product.id, window: askedWindow(window) },
    { events: ['product.*', 'pause.*', 'placement.*', 'connection.*', 'round.*'] },
  );
  const runway = useRead(
    'queue.runway_get',
    { product_id: product.id },
    {
      events: [
        'runway.low',
        'standing.*',
        'approval.*',
        'decision.*',
        'pause.*',
        'connection.*',
        'mailbox.*',
      ],
    },
  );
  const profile = useRead(
    'product.profile_get',
    { product_id: product.id },
    { events: ['product.*', 'decision.*'] },
  );
  const data = read.state === 'ready' ? read.data : null;
  const zone = runway.state === 'ready' ? runway.data.time_zone : platform.device.timeZone;
  const isListed = windows.some((one) => one === window);

  return (
    <Stack gap={16}>
      <Row wrap gap={12}>
        <Segments
          label={t('productOverview.window')}
          value={window}
          onChange={(next) => setParams({ window: next })}
          options={[
            ...windows.map((value) => ({ value, label: windowWord(locale, value) })),
            ...(isListed
              ? []
              : [
                  {
                    value: window,
                    label:
                      data === null
                        ? windowWord(locale, 'dates')
                        : t('window.between', {
                            from: format.day(data.window.from),
                            to: format.day(data.window.to),
                          }),
                  },
                ]),
          ]}
          anchor="window"
        />
        <Grow />
        <Button
          label={t('productOverview.origin')}
          icon="sounding"
          href={go.to('NumberLineage', { product: product.key, window })}
          anchor="origin"
        />
        <Button
          label={t('productOverview.show_work')}
          icon="pulse"
          href={go.to('Runs', { product: product.key })}
          anchor="show-work"
        />
      </Row>
      {told}
      <Card label={t('productOverview.alone')} anchor="runs-alone">
        <Reading read={runway}>
          {(horizon) => (
            <Stack gap={12}>
              <RunsAloneUntil data={horizon} product={product.id} />
              <Row wrap gap={8}>
                <Text size="small" tone="dim">
                  {t('productOverview.alone_about')}
                </Text>
                <Button
                  label={t('productOverview.standing')}
                  size="small"
                  kind="ghost"
                  href={go.to('StandingApprovals', { product: product.key })}
                  anchor="open-standing"
                />
              </Row>
            </Stack>
          )}
        </Reading>
      </Card>
      <WhereFound read={read} product={product} window={window} />
      <FunnelCard
        product={product}
        window={window}
        days={data?.window ?? null}
        hasLeads={data?.surfaces.includes('outreach') === true}
      />
      <MainAside
        aside={
          <Stack>
            <PlanCard product={product} />
            <Supervisor product={product} />
            <Reading read={profile}>
              {({ open_questions }) => (
                <Questions
                  product_id={product.id}
                  questions={open_questions}
                  outside={profile.outside}
                  words={words}
                  onDone={tell}
                />
              )}
            </Reading>
            <PauseCard product={product} read={read} />
          </Stack>
        }
      >
        <Changes product={product} window={window} days={data?.window ?? null} />
        <Campaigns product={product} />
        <Tasks product={product} zone={zone} />
      </MainAside>
    </Stack>
  );
}

function ProductOverview() {
  const { t } = useWords();
  const [{ product }] = useParams();
  const go = useGo();
  return (
    <OfProduct
      address={product}
      title={t('screen.ProductOverview')}
      gone={{
        says: t('productOverview.gone', { product }),
        action: t('productOverview.all_products'),
        href: go.to('Products', {}),
      }}
    >
      {(one) => <OneProduct key={one.id} product={one} />}
    </OfProduct>
  );
}

export default defineScreen('ProductOverview', {
  Component: ProductOverview,
  title: (t) => t('screen.ProductOverview'),
});
