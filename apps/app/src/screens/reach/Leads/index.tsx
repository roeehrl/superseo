/** Leads: `/leads`. Chapter 18a section 11.3, chapter 21 section 10. */
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, Card, PageHead, Row, Segments, Select, Stack } from '@superseo/ui';
import { useState } from 'react';
import { BottomCards } from './parts/cards.tsx';
import { AddLeadModal, FindLeadsModal, ImportLeadsModal, MergeLeadsModal } from './parts/modals.tsx';
import { kinds, kindWords, type LeadKind, type LeadStage, stages, stageWords } from './parts/shared.ts';
import { StageCountsCard } from './parts/stages.tsx';
import { LeadsTable } from './parts/table.tsx';

const { useReadPages, useParams, useGo } = screenHooks('Leads');

function Leads() {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];

  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);

  const chosenProduct =
    params.product === null ? null : (products.find((p) => p.key === params.product) ?? null);

  const list = useReadPages(
    'lead.list',
    {
      limit: 50,
      ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }),
      ...(params.stage === null ? {} : { stages: [params.stage] }),
      ...(params.kind === null ? {} : { kinds: [params.kind] }),
      ...(params.sequence === null ? {} : { sequence_id: params.sequence }),
      ...(params.country === null ? {} : { country: params.country }),
    },
    { events: ['lead.*', 'sequence.*', 'run.*'] },
  );
  const suppressions = useReadPages('suppression.list', { limit: 1 }, { events: ['lead.*'] });

  const counts = list.beside?.counts ?? null;
  const dncTotal = suppressions.beside?.counts.all ?? null;
  const firstAudienceId = list.items.find((lead) => lead.audience !== null)?.audience?.id ?? null;

  const title =
    counts === null
      ? t('screen.Leads')
      : counts.all === 0
        ? t('leads.title.none')
        : t('leads.title.summary', {
            total: t('leads.title.total', { count: counts.all }),
            conversation: format.number(counts.by_stage.in_conversation),
            replied: format.number(counts.by_stage.replied),
          });

  const eyebrow = t('leads.eyebrow', {
    scope: chosenProduct === null ? t('leads.eyebrow.all') : chosenProduct.name,
  });

  const hasFilters =
    params.product !== null ||
    params.stage !== null ||
    params.kind !== null ||
    params.sequence !== null ||
    params.country !== null;

  const defaultProductId = chosenProduct?.id ?? products[0]?.id ?? '';
  const defaultProductKey = chosenProduct?.key ?? products[0]?.key ?? '';

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        sub={t('leads.sub')}
        actions={
          <Row wrap gap={8}>
            <Button
              label={
                dncTotal === null
                  ? t('leads.dnc_button')
                  : `${t('leads.dnc_button')} (${format.number(dncTotal)})`
              }
              icon="shield"
              href={go.to('Mailboxes', {})}
              anchor="open-mailboxes-dnc"
            />
            <Button
              label={t('leads.import_leads')}
              onPress={() => setImportOpen(true)}
              anchor="open-import-leads"
            />
            {list.items.length >= 2 ? (
              <Button
                label={t('leads.merge_leads')}
                kind="ghost"
                onPress={() => setMergeOpen(true)}
                anchor="open-merge-leads"
              />
            ) : null}
            <Button
              label={t('leads.add_lead')}
              icon="plus"
              onPress={() => setAddOpen(true)}
              anchor="open-add-lead"
            />
            <Button
              label={t('leads.find_more')}
              kind="sea"
              icon="search"
              onPress={() => setFindOpen(true)}
              anchor="open-find-leads"
            />
          </Row>
        }
      />

      {counts === null ? null : (
        <StageCountsCard
          counts={counts}
          activeStage={params.stage}
          onSelect={(stage) => setParams({ stage })}
        />
      )}

      <Card level={2} title={t('leads.table.title')} body="flush">
        <Stack gap={12}>
          <Row wrap gap={12}>
            <Segments<LeadStage | 'all'>
              label={t('leads.table.filter.stage')}
              value={params.stage ?? 'all'}
              onChange={(next) => setParams({ stage: next === 'all' ? null : next })}
              options={[
                { value: 'all', label: t('leads.table.filter.all_stages') },
                ...stages.map((stage) => ({
                  value: stage,
                  label: t(stageWords[stage]),
                  ...(counts === null ? {} : { count: format.number(counts.by_stage[stage]) }),
                })),
              ]}
            />
            <Select
              label={t('leads.table.filter.product')}
              value={params.product ?? 'all'}
              onChange={(next) => setParams({ product: next === 'all' ? null : next })}
              options={[
                { value: 'all', label: t('leads.table.filter.all_products') },
                ...products.map((p) => ({ value: p.key, label: p.name })),
              ]}
              closeLabel={t('leads.cancel')}
            />
            <Select
              label={t('leads.table.filter.kind')}
              value={params.kind ?? 'all'}
              onChange={(next) => setParams({ kind: next === 'all' ? null : (next as LeadKind) })}
              options={[
                { value: 'all', label: t('leads.kind.all') },
                ...kinds.map((one) => ({ value: one, label: t(kindWords[one]) })),
              ]}
              closeLabel={t('leads.cancel')}
            />
            <Select
              label={t('leads.table.filter.country')}
              value={params.country ?? 'all'}
              onChange={(next) => setParams({ country: next === 'all' ? null : next })}
              options={[
                { value: 'all', label: t('leads.table.filter.all_countries') },
                ...(counts?.countries ?? []).map((entry) => ({
                  value: entry.country,
                  label: `${entry.country} (${format.number(entry.leads)})`,
                })),
              ]}
              closeLabel={t('leads.cancel')}
            />
          </Row>
          <LeadsTable
            list={list}
            hasFilters={hasFilters}
            onClearFilters={() =>
              setParams({ product: null, stage: null, kind: null, sequence: null, country: null })
            }
          />
        </Stack>
      </Card>

      <BottomCards
        productId={chosenProduct?.id ?? null}
        audienceId={firstAudienceId}
        countsBySource={counts?.by_source ?? null}
        totalLeads={counts?.all ?? 0}
      />

      <AddLeadModal open={addOpen} defaultProductId={defaultProductId} onClose={() => setAddOpen(false)} />
      <ImportLeadsModal
        open={importOpen}
        defaultProductId={defaultProductId}
        onClose={() => setImportOpen(false)}
      />
      <FindLeadsModal
        open={findOpen}
        defaultProductId={defaultProductId}
        defaultProductKey={defaultProductKey}
        onClose={() => setFindOpen(false)}
      />
      <MergeLeadsModal open={mergeOpen} leads={list.items} onClose={() => setMergeOpen(false)} />
    </Stack>
  );
}

export default defineScreen('Leads', {
  Component: Leads,
  title: (t) => t('screen.Leads'),
});
