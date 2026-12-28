/** Prompts list and single prompt detail: `/p/:product/answers/prompts[/:prompt]`. Chapter 18a §10.3. */
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import { Button, Grow, Note, PageHead, Row, Segments, Stack } from '@superseo/ui';
import { PromptDetail } from './parts/detail.tsx';
import { PromptSetSection } from './parts/set.tsx';
import { OfProduct, useTold } from './parts/shared.tsx';

const { useParams, useGo } = screenHooks('AnswerPrompt');

const windowOptions = ['28d', 'prev', '6w'] as const;
const windowWords = {
  '28d': 'answerPrompt.window.28d',
  prev: 'answerPrompt.window.prev',
  '6w': 'answerPrompt.window.6w',
} as const;

const sortOptions = ['most_to_gain', 'share', 'newest', 'text'] as const;
const sortWords = {
  most_to_gain: 'answerPrompt.sort.most_to_gain',
  share: 'answerPrompt.sort.share',
  newest: 'answerPrompt.sort.newest',
  text: 'answerPrompt.sort.text',
} as const;

function PromptView({ product }: { product: Product }) {
  const { t } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const [told, tell] = useTold();

  const isArchived = product.state === 'archived';
  const promptId = params.prompt;
  const window = params.window;
  const sort = params.sort ?? 'most_to_gain';

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('answerPrompt.eyebrow', { product: product.name })}
        title={
          promptId !== null
            ? t('answerPrompt.title.one')
            : t('answerPrompt.title.list', { product: product.name })
        }
        sub={t('answerPrompt.sub')}
        actions={
          <>
            {promptId !== null ? (
              <Button
                label={t('answerPrompt.back_to_list')}
                href={go.to('AnswerPrompt', { product: product.key })}
                anchor="back-to-prompts"
              />
            ) : null}
            <Button
              label={t('answerPrompt.open_answers')}
              kind="ghost"
              href={go.to('ProductAIAnswers', { product: product.key })}
              anchor="open-answers"
            />
          </>
        }
      />
      {told}
      {isArchived ? (
        <Note state="watch" title={t('answerPrompt.archived.title')} anchor="archived-readonly">
          {t('answerPrompt.archived.about')}
        </Note>
      ) : null}

      <Row wrap gap={8} anchor="answers-subtabs">
        <Button
          label={t('answerPrompt.tabs.visibility')}
          size="small"
          kind="ghost"
          href={go.to('ProductAIAnswers', { product: product.key })}
        />
        <Button
          label={t('answerPrompt.tabs.prompts')}
          size="small"
          kind="ink"
          href={go.to('AnswerPrompt', { product: product.key })}
        />
        <Button
          label={t('answerPrompt.tabs.sources')}
          size="small"
          kind="ghost"
          href={go.to('AnswerSources', { product: product.key })}
        />
        <Button
          label={t('answerPrompt.tabs.readiness')}
          size="small"
          kind="ghost"
          href={go.to('AgentReadiness', { product: product.key })}
        />
      </Row>

      <Row wrap gap={12}>
        <Segments
          label={t('answerPrompt.window')}
          value={window}
          onChange={(next) => setParams({ window: next })}
          options={windowOptions.map((value) => ({ value, label: t(windowWords[value]) }))}
          anchor="window"
        />
        <Grow />
        <Segments
          label={t('answerPrompt.sort')}
          value={sort}
          onChange={(next) => setParams({ sort: next })}
          options={sortOptions.map((value) => ({ value, label: t(sortWords[value]) }))}
          anchor="sort"
        />
      </Row>

      {promptId !== null ? (
        <PromptDetail
          productId={product.id}
          productKey={product.key}
          promptId={promptId}
          window={window}
          isArchived={isArchived}
          onDone={tell}
        />
      ) : null}

      <PromptSetSection
        productId={product.id}
        productKey={product.key}
        window={window}
        sort={sort}
        isArchived={isArchived}
        onDone={tell}
      />
    </Stack>
  );
}

function AnswerPrompt() {
  const { t } = useWords();
  const [{ product }] = useParams();
  const go = useGo();
  return (
    <OfProduct
      address={product}
      title={t('screen.AnswerPrompt')}
      gone={{
        says: t('answerPrompt.gone', { product }),
        action: t('answerPrompt.all_products'),
        href: go.to('Products', {}),
      }}
    >
      {(one) => <PromptView key={one.id} product={one} />}
    </OfProduct>
  );
}

export default defineScreen('AnswerPrompt', {
  Component: AnswerPrompt,
  title: (t) => t('screen.AnswerPrompt'),
});
