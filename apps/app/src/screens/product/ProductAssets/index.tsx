/** Assets of one product: `/p/:product/assets`. Chapter 18a section 9.5. */
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import {
  Announce,
  Button,
  Card,
  Chip,
  Empty,
  Grow,
  Kpis,
  MainAside,
  Note,
  PageHead,
  Row,
  Segments,
  Stack,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { OfProduct } from '../ProductOverview/parts/shared.tsx';
import { CapturePlanCard, NeedsWorkCard, WhereUsedCard } from './parts/aside.tsx';
import {
  type Asset,
  assetKindKeys,
  assetStateChip,
  assetStateKeys,
  checkChip,
  checkLabelKeys,
  storeGroupLabel,
} from './parts/helpers.ts';
import { AssetDetailModal, UploadAssetModal } from './parts/modals.tsx';

const { useRead, useReadPages, useParams, useGo } = screenHooks('ProductAssets');

function OneProductAssets({ product }: { product: Product }) {
  const { t, format } = useWords();
  const [{ state }, setParams] = useParams();
  const go = useGo();
  const isArchived = product.state === 'archived';
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [told, setTold] = useState<string | null>(null);

  const listRead = useReadPages(
    'asset.list',
    {
      product_id: product.id,
      ...(state === null ? {} : { state }),
      limit: 50,
    },
    { events: ['run.*', 'product.*'] },
  );
  const allAssetsRead = useReadPages(
    'asset.list',
    { product_id: product.id, limit: 50 },
    { events: ['run.*', 'product.*'] },
  );
  const allAssetsLoaded = useEveryPage(allAssetsRead);

  const experimentsRead = useRead(
    'store.experiment_list',
    { product_id: product.id, limit: 20 },
    { events: ['experiment.*'] },
  );
  const captureRead = useRead('asset.capture_plan_get', { product_id: product.id }, { events: ['run.*'] });
  const planRead = useRead('plan.get', { product_id: product.id }, { events: ['decision.*'] });

  const counts = listRead.beside?.counts ?? null;
  const frozenByStore = new Map<string, { element: string; read_after: string | null }>();
  if (experimentsRead.state === 'ready') {
    for (const exp of experimentsRead.data.items) {
      if (exp.state === 'running') {
        frozenByStore.set(exp.store, {
          element: exp.element,
          read_after: exp.read_after,
        });
      }
    }
  }

  const groupAssets = (items: readonly Asset[]) => {
    const groups = new Map<string, Asset[]>();
    for (const asset of items) {
      const key = asset.store ?? 'none';
      const arr = groups.get(key) ?? [];
      arr.push(asset);
      groups.set(key, arr);
    }
    return [...groups.entries()];
  };

  const title =
    counts === null
      ? t('productAssets.title.loading', { product: product.name })
      : counts.current + counts.needs_update + counts.missing === 0
        ? t('productAssets.title.empty', { product: product.name })
        : t('productAssets.title.summary', {
            current: counts.current,
            needsUpdate: counts.needs_update,
            missing: counts.missing,
          });

  return (
    <Stack gap={24}>
      <PageHead
        title={title}
        sub={t('productAssets.sub')}
        actions={
          <Row wrap gap={8}>
            <Button
              label={t('productAssets.upload')}
              icon="upload"
              disabled={isArchived}
              reason={isArchived ? t('productAssets.archived.about') : undefined}
              onPress={() => setUploadOpen(true)}
              anchor="open-upload"
            />
          </Row>
        }
      />

      <Announce>
        {told === null ? null : <Note state="fair" icon="check" title={told} anchor="told" />}
      </Announce>

      {isArchived ? (
        <Note state="watch" title={t('productAssets.archived.title')} anchor="archived-readonly">
          {t('productAssets.archived.about')}
        </Note>
      ) : null}

      <Row wrap gap={12}>
        <Segments
          label={t('productAssets.filter.label')}
          value={state ?? 'all'}
          onChange={(next) =>
            setParams({
              state: next === 'all' ? undefined : (next as 'current' | 'needs_update' | 'missing'),
            })
          }
          options={[
            { value: 'all', label: t('productAssets.filter.all') },
            { value: 'current', label: t('productAssets.filter.current') },
            { value: 'needs_update', label: t('productAssets.filter.needs_update') },
            { value: 'missing', label: t('productAssets.filter.missing') },
          ]}
          anchor="state-filter"
        />
        <Grow />
      </Row>

      <Kpis
        items={[
          {
            key: 'current',
            anchor: 'kpi-current',
            label: t('productAssets.kpi.current'),
            value: counts === null ? '' : format.number(counts.current),
            gap: counts === null ? '–' : undefined,
            source: t('productAssets.kpi.current_note'),
          },
          {
            key: 'needs_update',
            anchor: 'kpi-needs-update',
            label: t('productAssets.kpi.needs_update'),
            value: counts === null ? '' : format.number(counts.needs_update),
            gap: counts === null ? '–' : undefined,
            source: t('productAssets.kpi.needs_update_note'),
          },
          {
            key: 'missing',
            anchor: 'kpi-missing',
            label: t('productAssets.kpi.missing'),
            value: counts === null ? '' : format.number(counts.missing),
            gap: counts === null ? '–' : undefined,
            source: t('productAssets.kpi.missing_note'),
          },
          {
            key: 'rule',
            anchor: 'kpi-demo-rule',
            label: t('productAssets.kpi.rule_label'),
            value: t('productAssets.kpi.rule_title'),
            source: t('productAssets.kpi.rule_body'),
          },
        ]}
      />

      <MainAside
        aside={
          <Stack gap={16}>
            <CapturePlanCard
              product={product}
              captureRead={captureRead}
              isArchived={isArchived}
              onDone={(msg) => setTold(msg)}
            />
            <WhereUsedCard assets={allAssetsRead.items} complete={allAssetsLoaded} />
            <NeedsWorkCard
              product={product}
              assets={allAssetsRead.items}
              complete={allAssetsLoaded}
              planRead={planRead}
            />
          </Stack>
        }
      >
        <ListReading
          read={listRead}
          empty={
            <Empty
              icon="image"
              action={
                <Button
                  label={t('productAssets.upload')}
                  icon="upload"
                  disabled={isArchived}
                  reason={isArchived ? t('productAssets.archived.about') : undefined}
                  onPress={() => setUploadOpen(true)}
                />
              }
            >
              {state === null
                ? `${t('productAssets.group.empty_all')} ${t('productAssets.group.empty_next')}`
                : t('productAssets.group.empty')}
            </Empty>
          }
        >
          {(items) => (
            <Stack gap={16}>
              {groupAssets(items).map(([storeKey, groupItems]) => {
                const frozen = storeKey === 'none' ? undefined : frozenByStore.get(storeKey);
                return (
                  <Card
                    key={storeKey}
                    title={storeGroupLabel(storeKey === 'none' ? null : storeKey, t)}
                    level={2}
                    anchor={`set-${storeKey}`}
                  >
                    <Stack gap={12}>
                      {frozen === undefined ? null : (
                        <Note
                          state="sea"
                          title={
                            frozen.read_after
                              ? t('productAssets.group.frozen', {
                                  day: format.day(frozen.read_after),
                                  element: frozen.element,
                                })
                              : t('productAssets.group.frozen_no_day', {
                                  element: frozen.element,
                                })
                          }
                          actions={
                            <Button
                              label={t('productAssets.open_experiment')}
                              size="small"
                              href={go.to('ProductStores', { product: product.key })}
                            />
                          }
                          anchor={`frozen-${storeKey}`}
                        />
                      )}
                      {groupItems.map((asset) => (
                        <Stack key={asset.id} gap={4} anchor={`asset-${asset.id}`}>
                          <Row wrap gap={8}>
                            <Text weight={600}>{asset.name}</Text>
                            <Chip state={assetStateChip[asset.state]}>{t(assetStateKeys[asset.state])}</Chip>
                            {asset.check === null ? null : (
                              <Chip state={checkChip[asset.check.result]}>
                                {t(checkLabelKeys[asset.check.result])}
                              </Chip>
                            )}
                            <Grow />
                            <Button
                              label={t('productAssets.asset.open', { name: asset.name })}
                              size="small"
                              onPress={() => setSelectedAssetId(asset.id)}
                              anchor={`open-asset-${asset.id}`}
                            />
                          </Row>
                          <Row wrap gap={8}>
                            <Text size="small" tone="dim">
                              {t(assetKindKeys[asset.kind])}
                            </Text>
                            {asset.width_px && asset.height_px ? (
                              <Text size="tiny" face="mono" tone="faint">
                                {t('productAssets.asset.size', {
                                  w: asset.width_px,
                                  h: asset.height_px,
                                })}
                              </Text>
                            ) : asset.duration_seconds ? (
                              <Text size="tiny" face="mono" tone="faint">
                                {t('productAssets.asset.duration', {
                                  seconds: asset.duration_seconds,
                                })}
                              </Text>
                            ) : null}
                            {asset.shows_version ? (
                              <Text size="tiny" tone="faint">
                                {t('productAssets.asset.version', {
                                  version: asset.shows_version,
                                })}
                              </Text>
                            ) : null}
                            <Text size="tiny" tone="faint">
                              {asset.where_used.length === 0
                                ? t('productAssets.asset.unused')
                                : t('productAssets.asset.used_in', {
                                    count: asset.where_used.length,
                                  })}
                            </Text>
                          </Row>
                          {asset.check?.result === 'fail' ? (
                            <Text size="small" tone="foul">
                              {t('productAssets.check.cannot_use')}
                            </Text>
                          ) : null}
                        </Stack>
                      ))}
                    </Stack>
                  </Card>
                );
              })}
            </Stack>
          )}
        </ListReading>
      </MainAside>

      {selectedAssetId === null ? null : (
        <AssetDetailModal
          assetId={selectedAssetId}
          isArchived={isArchived}
          onClose={() => setSelectedAssetId(null)}
          onDone={(msg) => setTold(msg)}
        />
      )}
      <UploadAssetModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        product={product}
        onDone={(msg) => setTold(msg)}
      />
    </Stack>
  );
}

function ProductAssetsScreen() {
  const { t } = useWords();
  const [{ product }] = useParams();
  const go = useGo();
  return (
    <OfProduct
      address={product}
      title={t('screen.ProductAssets')}
      gone={{
        says: t('productAssets.gone', { product }),
        action: t('productAssets.all_products'),
        href: go.to('Products', {}),
      }}
    >
      {(one) => <OneProductAssets key={one.id} product={one} />}
    </OfProduct>
  );
}

export default defineScreen('ProductAssets', {
  Component: ProductAssetsScreen,
  title: (t) => t('screen.ProductAssets'),
});
