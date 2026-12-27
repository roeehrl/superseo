/** Runners: `/runners`. Chapter 18b section 5.6. */
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Kpis, MainAside, PageHead, Segments, Stack } from '@superseo/ui';
import { HeldCard } from './parts/held.tsx';
import { RunnersCard } from './parts/list.tsx';
import { OneRunner } from './parts/one.tsx';
import { PolicyCard } from './parts/policy.tsx';
import { ReleasesCard } from './parts/releases.tsx';
import { rangeWords } from './parts/runners.ts';

const { useReadPages, useParams } = screenHooks('AdminRunners');

function AdminRunners() {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const list = useReadPages('runner.list', { limit: 25 }, { events: [] });
  const selectedRunner =
    params.runner === null ? undefined : list.items.find((item) => item.id === params.runner);
  const needsAllPages = params.runner !== null && selectedRunner === undefined && list.hasMore;
  useEveryPage(needsAllPages ? list : { ...list, hasMore: false });
  const counts = list.beside?.counts ?? null;

  const title =
    counts === null
      ? t('screen.AdminRunners')
      : counts.enrolled === 0
        ? t('adminRunners.title.none')
        : counts.online === counts.enrolled
          ? t('adminRunners.title.all', { count: counts.online })
          : t('adminRunners.title.some', { online: counts.online, enrolled: counts.enrolled });

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('adminRunners.eyebrow')}
        title={title}
        sub={t('adminRunners.sub')}
        actions={
          <Segments
            label={t('adminRunners.range.label')}
            value={params.range}
            onChange={(range) => setParams({ range })}
            options={(['24h', '7d', '28d'] as const).map((value) => ({
              value,
              label: t(rangeWords[value]),
              anchor: `range-${value}`,
            }))}
          />
        }
      />
      <Kpis
        items={[
          {
            key: 'enrolled',
            label: t('adminRunners.counts.enrolled'),
            value: counts === null ? '—' : format.number(counts.enrolled),
            source: t('adminRunners.list.title'),
          },
          {
            key: 'online',
            label: t('adminRunners.counts.online'),
            value: counts === null ? '—' : format.number(counts.online),
            source: t('adminRunners.list.title'),
          },
          {
            key: 'off',
            label: t('adminRunners.counts.off'),
            value: counts === null ? '—' : format.number(counts.off),
            source: t('adminRunners.list.title'),
          },
          {
            key: 'refused',
            label: t('adminRunners.counts.refused'),
            value: counts === null ? '—' : format.number(counts.refused),
            source: t('adminRunners.list.title'),
          },
          {
            key: 'current',
            label: t('adminRunners.counts.current'),
            value: counts === null ? '—' : format.number(counts.current),
            source:
              counts === null
                ? ''
                : `${t('adminRunners.counts.refused_for_age')}: ${format.number(counts.refused_for_age)}`,
          },
        ]}
      />
      <MainAside
        aside={
          <Stack>
            <PolicyCard />
            <HeldCard />
          </Stack>
        }
      >
        <Stack>
          <RunnersCard list={list} selected={params.runner} range={params.range} />
          <ReleasesCard />
        </Stack>
      </MainAside>
      {params.runner === null ? null : (
        <OneRunner
          key={params.runner}
          id={params.runner}
          orgId={selectedRunner?.org_id ?? null}
          listState={list.state}
          listLoadingMore={list.hasMore && selectedRunner === undefined}
          range={params.range}
          onClose={() => setParams({ runner: null })}
        />
      )}
    </Stack>
  );
}

export default defineScreen('AdminRunners', {
  Component: AdminRunners,
  title: (t) => t('screen.AdminRunners'),
});
