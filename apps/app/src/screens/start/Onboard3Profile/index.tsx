/** Confirm the profile: `/p/[product]/setup/profile`. Chapter 18a section 7.4, section 14 row 2. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { useBareFrame, useProducts } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Col,
  Dot,
  Empty,
  List,
  ListRow,
  MainAside,
  Note,
  PageHead,
  ProductMark,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { productColor } from '@superseo/ui/tokens';
import { useState } from 'react';
import { ProfileAside } from './parts/aside.tsx';
import { FactsCard } from './parts/facts.tsx';
import {
  extractReadItems,
  extractRunNotRead,
  extractUrlKeys,
  isGapCoveredByNotRead,
  isGapCoveredByReadUrls,
  isNotReadGapText,
  normalizeUrlKey,
  stripMarkdownCodeTicks,
} from './parts/format.ts';
import { ProfileCard } from './parts/profile-form.tsx';
import { QuestionsCard } from './parts/questions.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('Onboard3Profile');

function Onboard3Profile() {
  const { t } = useWords();
  const [params] = useParams();
  const go = useGo();
  const products = useProducts();

  const [excludedFactIds, setExcludedFactIds] = useState<ReadonlySet<string>>(() => new Set());
  const [excludedNeverSayIds, setExcludedNeverSayIds] = useState<ReadonlySet<string>>(() => new Set());

  const productRow =
    products.state === 'ready'
      ? (products.data.items.find((item) => item.key === params.product) ?? null)
      : null;

  const productRead = useRead('product.get', productRow === null ? null : { product_id: productRow.id }, {
    events: ['product.*'],
  });
  const profileRead = useRead(
    'product.profile_get',
    productRow === null ? null : { product_id: productRow.id },
    { events: ['product.*'] },
  );
  const audiences = useReadPages(
    'audience.list',
    productRow === null ? null : { product_id: productRow.id, limit: 50 },
    { events: ['product.*'] },
  );
  const sources = useReadPages(
    'source.list',
    productRow === null ? null : { product_id: productRow.id, limit: 50 },
    { events: ['product.*'] },
  );
  useEveryPage(sources);
  const facts = useReadPages(
    'fact.list',
    productRow === null ? null : { product_id: productRow.id, states: ['proposed'], limit: 100 },
    { events: ['product.*'] },
  );
  const factsAll = useEveryPage(facts);
  const neverSay = useReadPages(
    'fact.never_say_list',
    productRow === null ? null : { product_id: productRow.id, limit: 100 },
    { events: ['product.*'] },
  );
  const neverSayAll = useEveryPage(neverSay);
  const runId = productRead.state === 'ready' ? (productRead.data.learner_run?.id ?? null) : null;
  const runRead = useRead('run.get', runId === null ? null : { run_id: runId }, { events: ['run.*'] });

  const confirm = useAct('product.profile_confirm', {
    refresh: ['product.get', 'product.profile_get', 'fact.list', 'fact.never_say_list', 'audience.list'],
    onDone: () => go('Onboard4Plan', { product: params.product }),
  });

  const isConfirmedNow = profileRead.state === 'ready' && profileRead.data.profile?.state === 'confirmed';
  useBareFrame({
    stepNotes: {
      1: t('onboard3Profile.step.1.note'),
      2: t('onboard3Profile.step.2.note'),
      3: isConfirmedNow ? t('onboard3Profile.profile.confirmed') : t('onboard3Profile.step.3.note'),
      4: t('onboard3Profile.step.4.note'),
      5: t('onboard3Profile.step.5.note'),
    },
  });

  const productsWay = go.way('Products');
  const learnWay = go.way('Onboard2Learning', { product: params.product });

  const toggleSet = (setter: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>, id: string) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (products.state !== 'ready') {
    return (
      <Stack gap={24}>
        <PageHead title={t('screen.Onboard3Profile')} />
        <Reading read={products}>{() => null}</Reading>
      </Stack>
    );
  }

  if (productRow === null) {
    return (
      <Stack gap={24}>
        <PageHead title={t('screen.Onboard3Profile')} />
        <Empty icon="alert" action={<Button label={t('onboard3Profile.back_products')} {...productsWay} />}>
          {t('onboard3Profile.not_found')}
        </Empty>
      </Stack>
    );
  }

  const profileData = profileRead.state === 'ready' ? profileRead.data : null;
  const profile = profileData?.profile ?? null;
  const openQuestions = profileData?.open_questions ?? [];
  const isConfirmed = profile?.state === 'confirmed';
  const proposedFactIds = factsAll ? new Set(facts.items.map((item) => item.id)) : null;
  const proposedNeverSayIds = neverSayAll
    ? new Set(neverSay.items.filter((item) => item.state === 'proposed').map((item) => item.id))
    : null;
  const activeExcludedFactIds =
    proposedFactIds !== null
      ? [...excludedFactIds].filter((id) => proposedFactIds.has(id))
      : [...excludedFactIds];
  const activeExcludedNeverSayIds =
    proposedNeverSayIds !== null
      ? [...excludedNeverSayIds].filter((id) => proposedNeverSayIds.has(id))
      : [...excludedNeverSayIds];
  const keptFacts =
    proposedFactIds !== null ? Math.max(0, proposedFactIds.size - activeExcludedFactIds.length) : null;
  const keptNeverSay =
    proposedNeverSayIds !== null
      ? Math.max(0, proposedNeverSayIds.size - activeExcludedNeverSayIds.length)
      : null;
  const keptAudiences = profileData?.proposed.audiences ?? 0;
  const sourceNames = new Map<string, string>(
    sources.state === 'ready' ? sources.items.map((source) => [source.id, source.name]) : [],
  );
  const confirmStale = confirm.now.state === 'refused' && confirm.now.refusal.reason === 'state';

  const title =
    profile === null
      ? t('onboard3Profile.title_empty', { name: productRow.name })
      : openQuestions.length > 0
        ? t('onboard3Profile.title_questions', { name: productRow.name, count: openQuestions.length })
        : t('onboard3Profile.title', { name: productRow.name });

  return (
    <Stack gap={24}>
      <Row gap={16} wrap align="center">
        <ProductMark name={productRow.name} color={productColor(productRow.place)} />
        <Col grow>
          <PageHead
            eyebrow={t('onboard3Profile.eyebrow', { name: productRow.name })}
            title={title}
            actions={<Button label={t('onboard3Profile.save_and_leave')} {...productsWay} />}
          />
        </Col>
      </Row>

      {productRow.state === 'planned' ? (
        <Note state="sea" title={t('onboard3Profile.profile.already_planned')} />
      ) : null}

      {confirmStale ? <Note state="watch" title={t('onboard3Profile.profile.newer_version')} /> : null}

      <ActAnswer
        act={confirm}
        label={t('onboard3Profile.confirm')}
        done={t('onboard3Profile.confirmed_ok')}
      />

      <Reading read={profileRead}>
        {(data) => {
          const readItems = extractReadItems({
            run: runRead.state === 'ready' ? runRead.data : null,
            profile: data.profile,
            facts: facts.state === 'ready' ? facts.items : [],
            sources: sources.state === 'ready' ? sources.items : [],
          });
          const readUrlKeys = new Set<string>();
          for (const item of readItems) {
            if (item.href !== undefined) {
              const key = normalizeUrlKey(item.href);
              if (key !== null) readUrlKeys.add(key);
            }
          }
          if (sources.state === 'ready') {
            for (const source of sources.items) {
              const isRead =
                source.read_state === 'read' ||
                (source.read_count > 0 &&
                  source.last_read_at !== null &&
                  source.read_state !== 'failed' &&
                  source.read_state !== 'needs_sign_in');
              if (!isRead) continue;
              if (source.url !== null) {
                const key = normalizeUrlKey(source.url);
                if (key !== null) readUrlKeys.add(key);
              }
              const nameKey = normalizeUrlKey(source.name);
              if (nameKey !== null) readUrlKeys.add(nameKey);
            }
          }
          if (facts.state === 'ready') {
            for (const fact of facts.items) {
              if (fact.source.url !== null) {
                const key = normalizeUrlKey(fact.source.url);
                if (key !== null) readUrlKeys.add(key);
              }
            }
          }
          if (runRead.state === 'ready') {
            const flatSteps = runRead.data.steps.flatMap((step) => [step, ...step.steps]);
            for (const step of flatSteps) {
              if (step.state !== 'done') continue;
              for (const key of extractUrlKeys(step.name)) readUrlKeys.add(key);
              if (typeof step.summary === 'string') {
                for (const key of extractUrlKeys(step.summary)) readUrlKeys.add(key);
              }
            }
          }
          const runNotRead = extractRunNotRead(
            runRead.state === 'ready' ? runRead.data.result : null,
            readUrlKeys,
          );
          const remainingProfileGaps = (data.profile?.gaps ?? []).filter(
            (gap) => !isGapCoveredByReadUrls(gap, readUrlKeys) && !isGapCoveredByNotRead(gap, runNotRead),
          );
          const notReadProfileGaps =
            runNotRead.length === 0 ? remainingProfileGaps.filter((gap) => isNotReadGapText(gap)) : [];
          const openFactGaps =
            runNotRead.length === 0
              ? remainingProfileGaps.filter((gap) => !isNotReadGapText(gap))
              : remainingProfileGaps;

          return (
            <MainAside
              width="wide"
              aside={
                <Reading read={productRead}>
                  {(product) => (
                    <ProfileAside
                      product={product}
                      productKey={params.product}
                      run={runRead.state === 'ready' ? runRead.data : null}
                      runLoading={runId !== null && (runRead.state === 'loading' || runRead.state === 'idle')}
                      readItems={readItems}
                      profile={data.profile}
                      neverSay={neverSay}
                      excludedNeverSayIds={excludedNeverSayIds}
                      onToggleNeverSay={(id) => toggleSet(setExcludedNeverSayIds, id)}
                    />
                  )}
                </Reading>
              }
            >
              {data.note_for_learner !== null && data.note_for_learner.trim() !== '' ? (
                <Note
                  state="sea"
                  title={t('onboard3Profile.note_for_learner.title')}
                  anchor="note-for-learner"
                >
                  {data.note_for_learner}
                </Note>
              ) : null}

              {data.profile !== null ? (
                <ProfileCard
                  productId={productRow.id}
                  profile={data.profile}
                  audiences={audiences}
                  sourceNames={sourceNames}
                  outside={profileRead.outside}
                  runId={runId}
                />
              ) : (
                <Card title={t('onboard3Profile.profile.title')} level={2}>
                  <Empty icon="doc">{t('onboard3Profile.profile.empty')}</Empty>
                </Card>
              )}

              <QuestionsCard
                productId={productRow.id}
                questions={[...data.open_questions, ...(data.answered_questions ?? [])]}
              />

              <Card
                title={t('onboard3Profile.gaps.title')}
                level={2}
                note={t('onboard3Profile.gaps.note')}
                body="flush"
              >
                <ListReading
                  read={sources}
                  empty={
                    <Col pad={16}>
                      <Empty icon="approve">{t('onboard3Profile.gaps.empty')}</Empty>
                    </Col>
                  }
                >
                  {(sourceItems) => {
                    const notReadSources = sourceItems.filter((source) => {
                      if (
                        source.read_state !== 'failed' &&
                        source.read_state !== 'pending' &&
                        source.read_state !== 'needs_sign_in'
                      ) {
                        return false;
                      }
                      if (source.read_state === 'pending') {
                        if (source.read_count > 0 && source.last_read_at !== null) return false;
                        const urlKey = source.url !== null ? normalizeUrlKey(source.url) : null;
                        const nameKey = normalizeUrlKey(source.name);
                        if (
                          (urlKey !== null && readUrlKeys.has(urlKey)) ||
                          (nameKey !== null && readUrlKeys.has(nameKey))
                        ) {
                          return false;
                        }
                      }
                      return true;
                    });
                    const totalRows = runNotRead.length + notReadProfileGaps.length + notReadSources.length;
                    if (totalRows === 0) {
                      return (
                        <Col pad={16}>
                          <Empty icon="approve">{t('onboard3Profile.gaps.empty')}</Empty>
                        </Col>
                      );
                    }
                    let rowIndex = 0;
                    return (
                      <List label={t('onboard3Profile.gaps.title')}>
                        {runNotRead.map((item) => {
                          rowIndex += 1;
                          return (
                            <ListRow
                              key={`not-read-${item.source}`}
                              top
                              last={rowIndex === totalRows}
                              lead={<Dot state="plain" />}
                              title={item.source}
                              meta={item.why}
                            />
                          );
                        })}
                        {notReadProfileGaps.map((gap, index) => {
                          rowIndex += 1;
                          return (
                            <ListRow
                              key={`gap-${index}`}
                              top
                              last={rowIndex === totalRows}
                              lead={<Dot state="plain" />}
                              title={gap}
                              meta={t('onboard3Profile.gaps.reported_reason')}
                            />
                          );
                        })}
                        {notReadSources.map((source) => {
                          rowIndex += 1;
                          return (
                            <ListRow
                              key={source.id}
                              top
                              last={rowIndex === totalRows}
                              lead={<Dot state={source.read_state === 'failed' ? 'watch' : 'plain'} />}
                              title={source.name}
                              meta={
                                source.read_error ??
                                t(
                                  source.read_state === 'failed'
                                    ? 'onboard3Profile.gaps.failed'
                                    : source.read_state === 'needs_sign_in'
                                      ? 'onboard3Profile.gaps.needs_sign_in'
                                      : 'onboard3Profile.gaps.pending',
                                )
                              }
                            />
                          );
                        })}
                      </List>
                    );
                  }}
                </ListReading>
              </Card>

              {openFactGaps.length > 0 ? (
                <Card
                  title={t('onboard3Profile.open_facts.title')}
                  level={2}
                  note={t('onboard3Profile.open_facts.note')}
                  body="flush"
                >
                  <List label={t('onboard3Profile.open_facts.title')}>
                    {openFactGaps.map((gap, index) => (
                      <ListRow
                        key={`open-fact-${index}`}
                        top
                        last={index === openFactGaps.length - 1}
                        lead={<Dot state="plain" />}
                        title={stripMarkdownCodeTicks(gap)}
                      />
                    ))}
                  </List>
                </Card>
              ) : null}
            </MainAside>
          );
        }}
      </Reading>

      <FactsCard
        productKey={params.product}
        facts={facts}
        sourceNames={sourceNames}
        excludedIds={excludedFactIds}
        onToggleFact={(id) => toggleSet(setExcludedFactIds, id)}
      />

      {profile !== null && profileData !== null ? (
        <Card body="tight">
          <Row gap={16} wrap>
            <Col gap={2} grow>
              <Text weight={600}>
                {keptFacts !== null && keptNeverSay !== null
                  ? t('onboard3Profile.confirm_bar.summary', {
                      facts: keptFacts,
                      never_say: keptNeverSay,
                      audiences: keptAudiences,
                      name: productRow.name,
                    })
                  : t('onboard3Profile.confirm_bar.loading', { name: productRow.name })}
              </Text>
              <Text size="small" tone="dim">
                {t('onboard3Profile.confirm_bar.note')}
              </Text>
            </Col>
            <Button label={t('onboard3Profile.back')} size="large" icon="left" {...learnWay} />
            {isConfirmed ? (
              <Button
                label={t('onboard3Profile.continue_plan')}
                kind="primary"
                size="large"
                iconEnd="arrow"
                anchor="profile-continue-plan"
                {...go.way('Onboard4Plan', { product: params.product })}
              />
            ) : (
              <ActButton
                act={confirm}
                input={{
                  product_id: productRow.id,
                  version: profile.version,
                  fingerprint: profileData.proposed.fingerprint,
                  without_fact_ids: activeExcludedFactIds,
                  without_never_say_ids: activeExcludedNeverSayIds,
                }}
                label={t('onboard3Profile.confirm')}
                kind="primary"
                size="large"
                iconEnd="arrow"
                anchor="profile-confirm"
                elsewhere
              />
            )}
          </Row>
        </Card>
      ) : null}
    </Stack>
  );
}

export default defineScreen('Onboard3Profile', {
  Component: Onboard3Profile,
  title: (t) => t('screen.Onboard3Profile'),
});
