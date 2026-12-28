/** Instructions: `/agents/instructions`. Chapter 18b section 2.4. */
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, MainAside, PageHead, Row, Segments, Select, Stack } from '@superseo/ui';
import { LayerEditorCard } from './parts/editor.tsx';
import { AssembledPromptCard } from './parts/prompt.tsx';
import { LevelSubjectsCard, RoleSummaryCard, SavedCasesCard } from './parts/side.tsx';
import { VersionsCard } from './parts/versions.tsx';

const { useRead, useReadPages, useParams, useGo } = screenHooks('Instructions');

function Instructions() {
  const { t } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];

  const typesRead = useRead('agent.type_list', {}, { events: ['run.*'] });
  const types = typesRead.state === 'ready' ? typesRead.data.items : [];

  const chosenType =
    types.find((one) => one.type === params.role || one.id === params.role) ??
    types.find((one) => one.type === 'drafter') ??
    types[0] ??
    null;

  const chosenProduct =
    params.product === null ? null : (products.find((p) => p.key === params.product) ?? null);

  const layerInput = chosenType
    ? {
        ...(chosenType.is_own && chosenType.id
          ? { agent_id: chosenType.id }
          : { agent_type: chosenType.type as 'drafter' }),
        ...(chosenProduct ? { product_id: chosenProduct.id } : {}),
      }
    : null;

  const layersRead = useRead('instruction.list', layerInput, { events: ['lesson.*'] });
  const layers = layersRead.state === 'ready' ? layersRead.data.items : [];

  const promptRead = useRead('instruction.get', layerInput, { events: ['lesson.*'] });

  const chosenLayer =
    params.layer === null
      ? (layers.find((l) => !l.is_platform) ?? layers[0] ?? null)
      : (layers.find((l) => String(l.layer) === params.layer || l.name === params.layer) ??
        layers[0] ??
        null);

  const versionsRead = useReadPages(
    'instruction.version_list',
    chosenLayer?.instruction_id ? { instruction_id: chosenLayer.instruction_id, limit: 25 } : null,
    { events: ['lesson.*'] },
  );

  const summaryRead = useRead(
    'draft.summary',
    {
      days: 28,
      ...(chosenType && !chosenType.is_own ? { role: chosenType.type as 'drafter' } : {}),
      ...(chosenProduct ? { product_id: chosenProduct.id } : {}),
    },
    { events: ['draft.*', 'placement.*'] },
  );

  const casesRead = useReadPages('instruction.case_list', { limit: 50 }, { events: [] });
  const settingsRead = useRead('settings.get', {}, { events: [] });

  const view = params.view === 'plain' ? 'plain' : 'by_layer';
  const title = chosenType
    ? t('instructions.title.role', { name: chosenType.name })
    : t('instructions.title.default');

  const existingItems =
    promptRead.state === 'ready' && chosenLayer !== null
      ? (promptRead.data.blocks.find((b) => b.layer === chosenLayer.layer)?.items ?? [])
      : [];

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('instructions.eyebrow')}
        title={title}
        sub={t('instructions.sub')}
        actions={
          <Button label={t('instructions.picker.open_agents')} kind="ghost" href={go.to('Agents', {})} />
        }
      />

      <Row wrap gap={12}>
        <Select
          label={t('instructions.picker.role')}
          value={chosenType ? (chosenType.id ?? chosenType.type) : null}
          onChange={(next) => setParams({ role: next, layer: null, version: null })}
          options={types.map((one) => ({
            value: one.id ?? one.type,
            label: one.name,
          }))}
          closeLabel={t('instructions.picker.close')}
          anchor="picker-role"
        />
        <Select
          label={t('instructions.picker.product')}
          value={params.product ?? 'all'}
          onChange={(next) => setParams({ product: next === 'all' ? null : next })}
          options={[
            { value: 'all', label: t('instructions.picker.product_all') },
            ...products.map((p) => ({ value: p.key, label: p.name })),
          ]}
          closeLabel={t('instructions.picker.close')}
          anchor="picker-product"
        />
        <Segments<'by_layer' | 'plain'>
          label={t('instructions.picker.view')}
          value={view}
          onChange={(next) => setParams({ view: next })}
          anchor="picker-view"
          options={[
            { value: 'by_layer', label: t('instructions.picker.view.by_layer') },
            { value: 'plain', label: t('instructions.picker.view.plain') },
          ]}
        />
        {layers.length > 0 ? (
          <Select
            label={t('instructions.picker.layer')}
            value={chosenLayer ? String(chosenLayer.layer) : null}
            onChange={(next) => setParams({ layer: next, version: null })}
            options={layers.map((l) => ({
              value: String(l.layer),
              label: `${l.layer}. ${l.name}`,
            }))}
            closeLabel={t('instructions.picker.close')}
            anchor="picker-layer"
          />
        ) : null}
      </Row>

      <MainAside
        width="wide"
        aside={
          <Stack gap={16}>
            <RoleSummaryCard read={summaryRead} />
            <LevelSubjectsCard read={settingsRead} />
            <SavedCasesCard
              read={casesRead}
              tasks={casesRead.beside?.tasks ?? []}
              neededCases={casesRead.beside?.needed_cases ?? 3}
            />
          </Stack>
        }
      >
        <Stack gap={16}>
          <AssembledPromptCard
            read={promptRead}
            view={view}
            onSelectLayer={(num) => setParams({ layer: String(num), version: null })}
          />
          <LayerEditorCard
            key={`${chosenLayer?.layer ?? 'none'}-${chosenType?.type ?? ''}-${chosenProduct?.id ?? ''}`}
            layer={chosenLayer}
            productId={chosenProduct?.id}
            agentType={chosenType && !chosenType.is_own ? chosenType.type : undefined}
            agentId={chosenType?.is_own && chosenType.id ? chosenType.id : undefined}
            existingItems={existingItems}
          />
          <VersionsCard
            read={versionsRead}
            testBench={versionsRead.beside?.test_bench ?? null}
            selectedVersion={params.version}
            compareVersion={params.compare}
            onSelectVersion={(v) => setParams({ version: v })}
            onClearCompare={() => setParams({ compare: null })}
          />
        </Stack>
      </MainAside>
    </Stack>
  );
}

export default defineScreen('Instructions', {
  Component: Instructions,
  title: (t) => t('screen.Instructions'),
});
