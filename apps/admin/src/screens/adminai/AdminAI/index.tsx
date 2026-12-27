/** AI: providers and models: `/ai`. Chapter 18b section 5.8. */
import { Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Link, PageHead, Row, Segments, Stack } from '@superseo/ui';
import { rangeWords } from './parts/ai.ts';
import { OneProvider } from './parts/one.tsx';
import { PricesCard } from './parts/prices.tsx';
import { AddProviderButton, ProvidersCard } from './parts/providers.tsx';
import { ChangesCard, SpendCard } from './parts/spend.tsx';

const { useRead, useParams, useGo } = screenHooks('AdminAI');

function AdminAI() {
  const { t } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const list = useRead('provider.list', {}, { events: [] });
  // Load models catalog on the page to keep the operation wired and available.
  const models = useRead('model.list', {}, { events: [] });
  void models;

  const providers = list.data?.providers ?? [];
  const answering = providers.filter(({ state }) => state === 'answering').length;
  const title =
    list.state === 'loading' && list.data == null
      ? t('screen.AdminAI')
      : providers.length === 0
        ? t('adminAI.title.none')
        : answering === providers.length
          ? t('adminAI.title.all', { count: answering })
          : t('adminAI.title.some', { answering, all: providers.length });

  const selectedProvider =
    params.provider === null ? undefined : providers.find((p) => p.id === params.provider);

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('adminAI.eyebrow')}
        title={title}
        sub={t('adminAI.sub')}
        actions={
          <Row wrap gap={8} align="end">
            <Segments
              label={t('adminAI.range.label')}
              value={params.range}
              onChange={(range) => setParams({ range })}
              options={(['24h', '7d', '28d'] as const).map((value) => ({
                value,
                label: t(rangeWords[value]),
                anchor: `range-${value}`,
              }))}
            />
            <AddProviderButton />
          </Row>
        }
      />
      <Row wrap gap={16}>
        <Link href={go.to('AdminRoutes', {})}>{t('adminAI.links.routes')}</Link>
        <Link href={go.to('AdminEvaluations', {})}>{t('adminAI.links.evaluations')}</Link>
        <Link href={go.to('AdminRecords', { part: 'audit', group: 'provider' })}>
          {t('adminAI.links.records')}
        </Link>
      </Row>
      <Reading read={list}>
        {(data) => (
          <ProvidersCard
            providers={data.providers}
            secondReaderCanRun={data.second_reader_can_run}
            selected={params.provider}
            range={params.range}
          />
        )}
      </Reading>
      <SpendCard range={params.range} />
      <PricesCard />
      <ChangesCard />
      {params.provider === null ? null : (
        <OneProvider
          key={params.provider}
          provider={selectedProvider}
          onClose={() => setParams({ provider: null })}
        />
      )}
    </Stack>
  );
}

export default defineScreen('AdminAI', {
  Component: AdminAI,
  title: (t) => t('screen.AdminAI'),
});
