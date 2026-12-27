/** The profile and the facts of one product: `/p/:product/profile`. Chapter 18a section 9.2. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import { Button, Cols, MainAside, Note, PageHead, Stack, Text, useAnchorRegistry } from '@superseo/ui';
import { useState } from 'react';
import { Questions, type QuestionWords } from '../ProductOverview/parts/questions.tsx';
import { OfProduct, separator, useTold } from '../ProductOverview/parts/shared.tsx';
import { Audiences } from './parts/audiences.tsx';
import { FactSheet } from './parts/facts.tsx';
import { TwoLists } from './parts/lists.tsx';
import { Names } from './parts/names.tsx';
import { NeverSayList } from './parts/never-say.tsx';
import { Notes } from './parts/notes.tsx';
import { TheProfile, Versions } from './parts/profile.tsx';
import { Sources } from './parts/sources.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('ProductProfile');

function useQuestionWords(): QuestionWords {
  const { t } = useWords();
  return {
    title: t('productProfile.question.title'),
    none: t('productProfile.question.none'),
    answer: t('productProfile.question.answer'),
    answerOne: (question) => t('productProfile.question.answer_one', { question }),
    claim: (claim) => t('productProfile.question.claim', { claim }),
    until: (at) => t('productProfile.question.until', { at }),
    wentOn: t('productProfile.question.went_on'),
    choices: t('productProfile.question.choices'),
    own: t('productProfile.question.own'),
    fact: t('productProfile.question.fact'),
    factAbout: t('productProfile.question.fact_about'),
    send: t('productProfile.question.send'),
    needed: t('productProfile.question.needed'),
    answered: t('productProfile.question.answered'),
    answeredFact: t('productProfile.question.answered_fact'),
  };
}

/** The version of the address, where it names one. Any other word opens the newest. */
const versionOf = (text: string | null): number | null =>
  text !== null && /^[1-9]\d{0,5}$/.test(text) ? Number(text) : null;

function OneProduct({ product }: { product: Product }) {
  const { t, format } = useWords();
  const go = useGo();
  const anchors = useAnchorRegistry();
  const [params, setParams] = useParams();
  const [isListed, setListed] = useState(false);
  const [told, tell] = useTold();
  const words = useQuestionWords();
  const version = versionOf(params.version);
  const of = { product_id: product.id };

  const newest = useRead('product.profile_get', of, { events: ['product.*', 'decision.*'] });
  const older = useRead('product.profile_get', version === null ? null : { ...of, version }, {
    events: ['product.*'],
  });
  const profile = version === null ? newest : older;
  // No event tells of a change of the sheet, the list or the sources yet: what a run or a draft does to them comes here.
  const facts = useReadPages(
    'fact.list',
    { ...of, limit: 200 },
    { events: ['product.*', 'draft.*', 'standing.*', 'run.done'] },
  );
  const neverSay = useReadPages(
    'fact.never_say_list',
    { ...of, limit: 200 },
    { events: ['product.*', 'draft.*', 'run.done'] },
  );
  const sources = useReadPages('source.list', { ...of, limit: 200 }, { events: ['product.*', 'run.done'] });
  const hasFacts = useEveryPage(facts);
  const hasNeverSay = useEveryPage(neverSay);
  useEveryPage(sources);
  const learn = useAct('product.learn', {
    refresh: ['product.profile_get', 'product.list'],
    onDone: () => go('Onboard2Learning', { product: product.key }),
  });

  const confirmed = facts.items.filter(({ state }) => state === 'confirmed').length;
  const waiting = facts.items.filter(({ state }) => state === 'proposed');
  const title = !hasFacts
    ? t('productProfile.title.loading', { product: product.name })
    : [
        t('productProfile.title.confirmed', { count: confirmed }),
        ...(waiting.length === 0 ? [] : [t('productProfile.title.waits', { count: waiting.length })]),
      ].join(' ');
  const read = newest.state === 'ready' ? newest.data : null;
  const shown = profile.state === 'ready' ? profile.data.profile : null;
  // The answered ones are those of the open version, and the open ones are always those of the newest.
  const answered = (shown?.questions ?? []).flatMap((question) =>
    question.answered === null
      ? []
      : [
          {
            question,
            says: t('productProfile.question.answered_by', {
              name: question.answered.by?.name ?? t('productProfile.platform'),
              day: format.date(question.answered.at),
            }),
          },
        ],
  );

  return (
    <Stack gap={16}>
      <PageHead
        eyebrow={
          shown === null
            ? undefined
            : [
                t('productProfile.version', { version: format.number(shown.version) }),
                t('productProfile.changed', {
                  day: format.date(shown.saved.at),
                  name:
                    shown.saved.by?.name ??
                    t(shown.run_id === null ? 'productProfile.platform' : 'productProfile.learner'),
                }),
              ].join(separator)
        }
        title={title}
        sub={t('productProfile.sub', { product: product.name })}
        actions={
          <>
            <Button
              label={t('productProfile.versions')}
              icon="history"
              anchor="open-versions"
              disabled={read === null || read.versions.length === 0}
              onPress={() => setListed(true)}
            />
            <ActButton
              act={learn}
              input={of}
              label={t('productProfile.learn')}
              icon="refresh"
              anchor="learn"
            />
            {waiting.length === 0 ? null : (
              <Button
                label={t('productProfile.waiting', { count: waiting.length })}
                kind="ink"
                iconEnd="arrowdown"
                anchor="to-waiting"
                onPress={() => anchors?.byTestId(`confirm-${waiting[0]?.id ?? ''}`)?.focus()}
              />
            )}
          </>
        }
      />
      {version === null ? null : (
        <Note
          icon="history"
          title={t('productProfile.old', { version: format.number(version) })}
          anchor="old-version"
          actions={
            <Button
              label={t('productProfile.to_newest')}
              size="small"
              onPress={() => setParams({ version: null })}
            />
          }
        />
      )}
      <MainAside
        width="wide"
        aside={
          <TwoLists
            product={product}
            factsStopped={facts.beside?.stopped_28_days ?? null}
            neverSayStopped={neverSay.beside?.stopped_28_days ?? null}
          />
        }
      >
        <Reading read={profile}>
          {(data) => (
            <TheProfile
              product={product}
              read={data}
              outside={profile.outside}
              isOld={version !== null}
              facts={waiting}
              neverSay={neverSay.items.filter(({ state }) => state === 'proposed')}
              isWhole={hasFacts && hasNeverSay}
            />
          )}
        </Reading>
      </MainAside>
      <FactSheet product={product} list={facts} isWhole={hasFacts} sources={sources.items} />
      <Cols min={420}>
        <NeverSayList product={product} list={neverSay} isWhole={hasNeverSay} />
        <Names product={product} trademarks={neverSay.beside?.trademarks ?? []} />
      </Cols>
      <Audiences product={product} />
      <MainAside
        width="wide"
        aside={
          <Stack gap={12}>
            {told}
            <Reading read={newest}>
              {({ open_questions }) => (
                <Questions
                  product_id={product.id}
                  questions={open_questions}
                  answered={answered}
                  outside={newest.outside}
                  words={words}
                  onDone={tell}
                >
                  <Text size="small" tone="dim">
                    {t('productProfile.question.foot')}
                  </Text>
                </Questions>
              )}
            </Reading>
          </Stack>
        }
      >
        <Sources product={product} list={sources} />
      </MainAside>
      <Notes product={product} />
      {isListed && read !== null ? (
        <Versions
          versions={read.versions}
          open={version}
          onClose={() => setListed(false)}
          onOpen={(next) => {
            setListed(false);
            setParams({ version: next === null ? null : String(next) });
          }}
        />
      ) : null}
    </Stack>
  );
}

function ProductProfile() {
  const { t } = useWords();
  const [{ product }] = useParams();
  const go = useGo();
  return (
    <OfProduct
      address={product}
      title={t('screen.ProductProfile')}
      gone={{
        says: t('productProfile.gone', { product }),
        action: t('productProfile.all_products'),
        href: go.to('Products', {}),
      }}
    >
      {(one) => <OneProduct key={one.id} product={one} />}
    </OfProduct>
  );
}

export default defineScreen('ProductProfile', {
  Component: ProductProfile,
  title: (t) => t('screen.ProductProfile'),
});
