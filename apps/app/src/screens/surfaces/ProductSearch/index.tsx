/** Search for one product: `/p/:product/search`. Chapter 18a section 10.1. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import { Button, Grow, Note, PageHead, Row, Segments, Stack } from '@superseo/ui';
import { AuditSection } from './parts/audit.tsx';
import { DayByDay } from './parts/chart.tsx';
import { PagesSection } from './parts/pages.tsx';
import { PullsAndPlanSection } from './parts/pulls.tsx';
import { QueriesSection } from './parts/queries.tsx';
import { isDatePair, OfProduct, toScreenWindow, useTold } from './parts/shared.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('ProductSearch');

const windowOptions = ['28d', 'prev', '6w', '3m', '16m'] as const;
const windowWords = {
  '28d': 'productSearch.window.28d',
  prev: 'productSearch.window.prev',
  '6w': 'productSearch.window.6w',
  '3m': 'productSearch.window.3m',
  '16m': 'productSearch.window.16m',
} as const;

function SearchView({ product }: { product: Product }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const [params, setParams] = useParams();
  const go = useGo();
  const [told, tell] = useTold();

  const window = params.window;
  const engine = params.engine === 'google' || params.engine === 'bing' ? params.engine : undefined;
  const groupId = params.group;

  const report = useRead(
    'metric.search_report',
    {
      product_id: product.id,
      by: 'date',
      window: window as '28d',
      ...(engine === undefined ? {} : { engine }),
      ...(groupId === null ? {} : { group_id: groupId }),
      limit: 200,
    },
    { events: ['round.*', 'placement.*'] },
  );
  const audit = useRead(
    'source.audit_get',
    { product_id: product.id, engine: 'search' },
    { events: ['run.*', 'placement.*'] },
  );
  const pages = useReadPages(
    'source.page_list',
    {
      product_id: product.id,
      window: window as '28d',
      ...(groupId === null ? {} : { query_group_id: groupId }),
      limit: 50,
    },
    { events: ['placement.*', 'run.*'] },
  );
  const isArchived = product.state === 'archived';
  const archivedReason = isArchived ? t('productSearch.archived.about') : undefined;
  const auditStart = useAct('source.audit_start', {
    refresh: ['source.audit_get', 'source.finding_list'],
    onDone: () => tell(t('productSearch.audit_started')),
  });

  const rep = report.state === 'ready' ? report.data : null;
  const title =
    rep === null
      ? t('productSearch.title.default', { product: product.name })
      : rep.state === 'not_connected'
        ? t('productSearch.title.no_source', { product: product.name })
        : rep.totals !== null
          ? t('productSearch.title.clicks', { clicks: format.number(rep.totals.clicks) })
          : t('productSearch.title.default', { product: product.name });

  const auditData = audit.state === 'ready' ? audit.data : null;
  const siteSourceId = auditData?.audit?.source_id ?? pages.items[0]?.source_id ?? null;
  const estimateCost = auditData?.estimate.cost_micros;
  const runAuditLabel =
    estimateCost !== undefined
      ? t('productSearch.run_audit_cost', { cost: format.money(estimateCost) })
      : t('productSearch.run_audit');

  const isListedWindow = windowOptions.some((one) => one === window);

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('productSearch.eyebrow', { product: product.name })}
        title={title}
        sub={t('productSearch.sub')}
        actions={
          <>
            {siteSourceId !== null ? (
              <ActButton
                act={auditStart}
                input={{ source_id: siteSourceId, engine: 'search' }}
                label={runAuditLabel}
                icon="refresh"
                disabled={isArchived}
                reason={archivedReason}
                anchor="run-audit"
                elsewhere
              />
            ) : (
              <Button
                label={t('productSearch.run_audit')}
                disabled
                reason={t('productSearch.no_site_source')}
                anchor="run-audit"
              />
            )}
            <Button
              label={t('productSearch.open_sources')}
              href={go.to('AnswerSources', { product: product.key })}
              anchor="open-sources"
            />
            <Button
              label={t('productSearch.open_chats')}
              kind="ghost"
              href={go.to('Chats', {})}
              anchor="open-chats"
            />
          </>
        }
      />
      <ActAnswer act={auditStart} label={t('productSearch.run_audit')} />
      {told}
      {isArchived ? (
        <Note state="watch" title={t('productSearch.archived.title')} anchor="archived-readonly">
          {t('productSearch.archived.about')}
        </Note>
      ) : null}
      <Row wrap gap={12}>
        <Segments
          label={t('productSearch.window')}
          value={window}
          onChange={(next) => setParams({ window: next })}
          options={[
            ...windowOptions.map((value) => ({ value, label: t(windowWords[value]) })),
            ...(isListedWindow
              ? []
              : [
                  {
                    value: window,
                    label: isDatePair(window)
                      ? t('productSearch.window.dates', {
                          from: format.day(window.slice(0, 10)),
                          to: format.day(window.slice(11, 21)),
                        })
                      : window,
                  },
                ]),
          ]}
          anchor="window"
        />
        <Segments
          label={t('productSearch.engine')}
          value={engine ?? rep?.engine ?? 'google'}
          onChange={(next) => setParams({ engine: next })}
          options={[
            { value: 'google', label: t('productSearch.engine.google') },
            { value: 'bing', label: t('productSearch.engine.bing') },
          ]}
          anchor="engine"
        />
        <Grow />
        <Button
          label={t('productSearch.open_numbers')}
          size="small"
          kind="ghost"
          href={go.to('ProductNumbers', {
            product: product.key,
            window: toScreenWindow(window, rep?.window ?? null, clock.now().getTime()),
          })}
        />
        <Button
          label={t('productSearch.open_placements')}
          size="small"
          kind="ghost"
          href={go.to('Placements', { product: product.key })}
        />
      </Row>

      <DayByDay productId={product.id} productKey={product.key} window={window} report={report} />
      <QueriesSection
        productId={product.id}
        window={window}
        engine={engine}
        groupId={groupId}
        onSelectGroup={(next) => setParams({ group: next })}
        pages={pages.items}
        isArchived={isArchived}
        onDone={tell}
      />
      <PagesSection
        productId={product.id}
        window={window}
        pages={pages}
        isArchived={isArchived}
        onDone={tell}
      />
      <AuditSection
        productId={product.id}
        productKey={product.key}
        audit={audit}
        isArchived={isArchived}
        onDone={tell}
      />
      <PullsAndPlanSection
        productId={product.id}
        productKey={product.key}
        window={window}
        range={rep?.window ?? null}
        isArchived={isArchived}
        onDone={tell}
      />
    </Stack>
  );
}

function ProductSearch() {
  const { t } = useWords();
  const [{ product }] = useParams();
  const go = useGo();
  return (
    <OfProduct
      address={product}
      title={t('screen.ProductSearch')}
      gone={{
        says: t('productSearch.gone', { product }),
        action: t('productSearch.all_products'),
        href: go.to('Products', {}),
      }}
    >
      {(one) => <SearchView key={one.id} product={one} />}
    </OfProduct>
  );
}

export default defineScreen('ProductSearch', {
  Component: ProductSearch,
  title: (t) => t('screen.ProductSearch'),
});
