/** Upload modal (with file.upload_start replay support) and Asset detail modal (asset.get, file.get, asset.save, asset.remove). */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import type { Picked } from '@superseo/screens/platform';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Checkbox,
  Chip,
  Facts,
  Field,
  Input,
  Modal,
  Note,
  Row,
  Select,
  Stack,
  Text,
} from '@superseo/ui';
import { useRef, useState } from 'react';
import {
  assetKindKeys,
  assetStateChip,
  assetStateKeys,
  checkChip,
  checkLabelKeys,
  storeGroupLabel,
} from './helpers.ts';

const { useRead, useAct } = screenHooks('ProductAssets');

export function AssetDetailModal({
  assetId,
  isArchived = false,
  onClose,
  onDone,
}: {
  assetId: string;
  isArchived?: boolean;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const { platform } = useEngine();
  useHold('dialog', true);
  const [seenChecked, setSeenChecked] = useState(false);

  const read = useRead('asset.get', { asset_id: assetId }, { events: ['run.*', 'product.*'] });
  const getFile = useAct('file.get', {
    onDone: (file) => {
      if (file.link !== null) {
        void platform.files.save({
          name: file.name,
          contentType: file.content_type,
          link: file.link,
        });
        onDone(t('productAssets.downloaded', { name: file.name }));
      }
    },
  });
  const markSeen = useAct('asset.save', {
    refresh: ['asset.list', 'asset.get'],
    onDone: () => onDone(t('productAssets.demo_mark_done')),
  });
  const remove = useAct('asset.remove', {
    refresh: ['asset.list'],
    onDone: () => {
      onDone(t('productAssets.removed'));
      onClose();
    },
  });

  return (
    <Modal
      open
      title={t('productAssets.detail.title')}
      closeLabel={t('productAssets.close')}
      onClose={onClose}
      anchor="asset-detail-modal"
      footer={
        <>
          <Button label={t('productAssets.close')} onPress={onClose} />
          {read.state === 'ready' && read.data.file !== null ? (
            <ActButton
              act={getFile}
              input={{ file_id: read.data.file.id }}
              label={t('productAssets.download')}
              icon="download"
              anchor="asset-download"
            />
          ) : null}
          <ActButton
            act={remove}
            input={{ asset_id: assetId }}
            label={t('productAssets.remove')}
            kind="danger"
            disabled={isArchived}
            reason={isArchived ? t('productAssets.archived.about') : undefined}
            anchor="asset-remove"
          />
        </>
      }
    >
      <Reading read={read}>
        {(asset) => (
          <Stack gap={12}>
            <Row wrap gap={8}>
              <Text size="large" weight={600}>
                {asset.name}
              </Text>
              <Chip state={assetStateChip[asset.state]}>{t(assetStateKeys[asset.state])}</Chip>
            </Row>
            {asset.state_reason === null ? null : (
              <Text size="small" tone="dim">
                {asset.state_reason}
              </Text>
            )}
            <Facts
              termWidth={128}
              items={[
                {
                  key: 'kind',
                  term: t('productAssets.detail.kind'),
                  value: t(assetKindKeys[asset.kind]),
                },
                {
                  key: 'store',
                  term: t('productAssets.detail.store'),
                  value: asset.store ? storeGroupLabel(asset.store, t) : t('productAssets.detail.no_store'),
                },
                {
                  key: 'size',
                  term: t('productAssets.detail.size'),
                  value:
                    asset.width_px && asset.height_px
                      ? t('productAssets.asset.size', { w: asset.width_px, h: asset.height_px })
                      : asset.duration_seconds
                        ? t('productAssets.asset.duration', { seconds: asset.duration_seconds })
                        : '–',
                },
                ...(asset.locale
                  ? [{ key: 'locale', term: t('productAssets.detail.locale'), value: asset.locale }]
                  : []),
                ...(asset.shows_version
                  ? [
                      {
                        key: 'version',
                        term: t('productAssets.detail.version'),
                        value: asset.shows_version,
                      },
                    ]
                  : []),
                ...(asset.made === null
                  ? []
                  : [
                      {
                        key: 'made',
                        term: t('productAssets.detail.made'),
                        value:
                          asset.made.how === 'captured'
                            ? t('productAssets.detail.made_captured', {
                                actor: asset.made.by?.name ?? t('productAssets.detail.unknown_actor'),
                                at: format.dateTime(asset.made.at),
                              })
                            : t('productAssets.detail.made_uploaded', {
                                actor: asset.made.by?.name ?? t('productAssets.detail.unknown_actor'),
                                at: format.dateTime(asset.made.at),
                              }),
                      },
                    ]),
              ]}
            />

            {asset.check === null ? null : (
              <Stack gap={8}>
                <Row wrap gap={8}>
                  <Text size="small" weight={600}>
                    {t('productAssets.detail.check')}
                  </Text>
                  <Chip state={checkChip[asset.check.result]}>{t(checkLabelKeys[asset.check.result])}</Chip>
                </Row>
                {asset.check.result === 'fail' ? (
                  <Note state="foul" title={t('productAssets.check.cannot_use')} />
                ) : null}
                {asset.check.reasons.length === 0 ? null : (
                  <Stack gap={4}>
                    {asset.check.reasons.map((reason) => (
                      <Text key={reason} size="small" tone="dim">
                        {reason}
                      </Text>
                    ))}
                  </Stack>
                )}
                {asset.check.result === 'not_run' ? (
                  <Stack gap={8}>
                    <Checkbox
                      checked={seenChecked}
                      onChange={setSeenChecked}
                      disabled={isArchived}
                      label={t('productAssets.detail.confirm_seen')}
                      anchor="demo-seen-check"
                    />
                    <ActButton
                      act={markSeen}
                      input={{
                        product_id: asset.product_id,
                        asset_id: asset.id,
                        demo_data_seen: true,
                      }}
                      disabled={isArchived || !seenChecked}
                      reason={isArchived ? t('productAssets.archived.about') : undefined}
                      label={t('productAssets.detail.mark_seen')}
                      size="small"
                      anchor="demo-seen-submit"
                    />
                  </Stack>
                ) : null}
              </Stack>
            )}

            <Stack gap={4}>
              <Text size="small" weight={600}>
                {t('productAssets.detail.where_used')}
              </Text>
              {asset.where_used.length === 0 ? (
                <Text size="small" tone="dim">
                  {t('productAssets.asset.unused')}
                </Text>
              ) : (
                asset.where_used.map((use, idx) => (
                  <Stack key={`${use.kind}-${use.name}-${idx}`} gap={2}>
                    <Text size="small">{use.name}</Text>
                    {use.waits ? (
                      <Text size="tiny" tone="foul">
                        {t('productAssets.detail.waits')}
                      </Text>
                    ) : null}
                  </Stack>
                ))
              )}
            </Stack>
          </Stack>
        )}
      </Reading>
    </Modal>
  );
}

interface PendingUploadMeta {
  picked: Picked;
  name: string;
  kind: keyof typeof assetKindKeys;
  store: '' | 'app_store' | 'google_play' | 'chrome_web_store';
  storeSize: string;
  locale: string;
  showsVersion: string;
  aiMade: boolean;
}

export function UploadAssetModal({
  open,
  onClose,
  product,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  product: Product;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const { platform } = useEngine();
  useHold('dialog', open);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<keyof typeof assetKindKeys>('screenshot');
  const [store, setStore] = useState<'' | 'app_store' | 'google_play' | 'chrome_web_store'>('');
  const [storeSize, setStoreSize] = useState('');
  const [locale, setLocale] = useState('');
  const [showsVersion, setShowsVersion] = useState('');
  const [aiMade, setAiMade] = useState(false);
  const [demoConfirmed, setDemoConfirmed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retriedRef = useRef(false);
  const pendingRef = useRef<PendingUploadMeta | null>(null);

  const saveUploaded = useAct('asset.save', {
    refresh: ['asset.list'],
    onDone: () => {
      pendingRef.current = null;
      setPicked(null);
      setName('');
      setStore('');
      setStoreSize('');
      setLocale('');
      setShowsVersion('');
      setAiMade(false);
      setDemoConfirmed(false);
      onDone(t('productAssets.saved'));
      onClose();
    },
  });

  const startUpload = useAct('file.upload_start', {
    forgets: true,
    onDone: (target) => {
      const pending = pendingRef.current;
      if (pending === null) {
        setUploading(false);
        return;
      }
      // A repeated file.upload_start may omit upload_url; request a fresh URL with file_id once.
      const uploadUrl = target.upload_url;
      if (!uploadUrl) {
        if (retriedRef.current) {
          setError(t('productAssets.upload.failed'));
          setUploading(false);
          return;
        }
        retriedRef.current = true;
        void startUpload.act({
          name: pending.picked.name,
          content_type: pending.picked.contentType,
          size_bytes: pending.picked.size,
          product_id: product.id,
          file_id: target.file_id,
        });
        return;
      }
      void (async () => {
        try {
          await pending.picked.send(uploadUrl, target.upload_headers);
          await saveUploaded.act({
            product_id: product.id,
            kind: pending.kind,
            ...(pending.name.trim() === '' ? {} : { name: pending.name.trim() }),
            ...(pending.store === '' ? {} : { store: pending.store }),
            ...(pending.storeSize.trim() === '' ? {} : { store_size: pending.storeSize.trim() }),
            ...(pending.locale.trim() === '' ? {} : { locale: pending.locale.trim() }),
            ...(pending.showsVersion.trim() === '' ? {} : { shows_version: pending.showsVersion.trim() }),
            content: {
              file_id: target.file_id,
              made_how: 'uploaded',
              shows_demo_data_only: true,
              ai_made_or_edited: pending.aiMade,
            },
          });
        } catch {
          setError(t('productAssets.upload.failed'));
        } finally {
          setUploading(false);
        }
      })();
    },
  });

  if (!open) return null;

  const handlePick = async () => {
    setError(null);
    const chosen = await platform.files.pick(['image/*', 'video/*']);
    if (chosen !== null) {
      setPicked(chosen);
      if (name.trim() === '') {
        setName(chosen.name);
      }
    }
  };

  const handleSubmit = async () => {
    if (picked === null) {
      setError(t('productAssets.upload.no_file'));
      return;
    }
    if (name.trim() === '') {
      setError(t('productAssets.upload.name_needed'));
      return;
    }
    if (!demoConfirmed) {
      setError(t('productAssets.upload.demo_needed'));
      return;
    }
    setError(null);
    retriedRef.current = false;
    pendingRef.current = {
      picked,
      name,
      kind,
      store,
      storeSize,
      locale,
      showsVersion,
      aiMade,
    };
    setUploading(true);
    await startUpload.act({
      name: picked.name,
      content_type: picked.contentType,
      size_bytes: picked.size,
      product_id: product.id,
    });
    if (startUpload.now.state !== 'ok' && startUpload.now.state !== 'busy') {
      setUploading(false);
    }
  };

  return (
    <Modal
      open
      title={t('productAssets.upload.title')}
      closeLabel={t('productAssets.close')}
      onClose={onClose}
      anchor="upload-modal"
      footer={
        <>
          <Button label={t('answer.cancel')} onPress={onClose} />
          <Button
            label={
              uploading || startUpload.isBusy
                ? t('productAssets.upload.uploading')
                : t('productAssets.upload.submit')
            }
            kind="ink"
            busy={uploading || saveUploaded.isBusy || startUpload.isBusy}
            disabled={startUpload.whyNot !== null || saveUploaded.whyNot !== null}
            reason={startUpload.whyNot ?? saveUploaded.whyNot ?? undefined}
            call={{ operation: 'file.upload_start', input: { name: picked?.name ?? '' } }}
            onPress={() => void handleSubmit()}
            anchor="upload-submit"
          />
        </>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('productAssets.upload.about')}
        </Text>
        <Row wrap gap={8}>
          <Button
            label={t('productAssets.upload.pick')}
            icon="upload"
            onPress={() => void handlePick()}
            anchor="upload-pick"
          />
          <Text size="small" tone="dim">
            {picked === null
              ? t('productAssets.upload.no_file')
              : t('productAssets.upload.picked', {
                  name: picked.name,
                  bytes: format.number(picked.size),
                })}
          </Text>
        </Row>
        <Field label={t('productAssets.upload.name')}>
          <Input value={name} onChange={setName} anchor="upload-name" />
        </Field>
        <Field label={t('productAssets.upload.kind')}>
          <Select
            value={kind}
            onChange={(val) => setKind(val as keyof typeof assetKindKeys)}
            closeLabel={t('productAssets.close')}
            options={Object.entries(assetKindKeys).map(([value, key]) => ({
              value,
              label: t(key),
            }))}
            anchor="upload-kind"
          />
        </Field>
        <Field label={t('productAssets.upload.store')}>
          <Select
            value={store}
            onChange={(val) => setStore(val as '' | 'app_store' | 'google_play' | 'chrome_web_store')}
            closeLabel={t('productAssets.close')}
            options={[
              { value: '', label: t('productAssets.upload.store_none') },
              { value: 'app_store', label: t('productAssets.group.app_store') },
              { value: 'google_play', label: t('productAssets.group.google_play') },
              { value: 'chrome_web_store', label: t('productAssets.group.chrome_web_store') },
            ]}
            anchor="upload-store"
          />
        </Field>
        <Row wrap gap={12}>
          <Field label={t('productAssets.upload.store_size')}>
            <Input value={storeSize} onChange={setStoreSize} anchor="upload-store-size" />
          </Field>
          <Field label={t('productAssets.upload.locale')}>
            <Input value={locale} onChange={setLocale} anchor="upload-locale" />
          </Field>
          <Field label={t('productAssets.upload.version')}>
            <Input value={showsVersion} onChange={setShowsVersion} anchor="upload-version" />
          </Field>
        </Row>
        <Checkbox
          checked={aiMade}
          onChange={setAiMade}
          label={t('productAssets.upload.ai_made')}
          anchor="upload-ai-made"
        />
        <Checkbox
          checked={demoConfirmed}
          onChange={setDemoConfirmed}
          label={t('productAssets.upload.demo_statement')}
          anchor="upload-demo-confirm"
        />
        {error === null ? null : <Note state="foul" title={error} anchor="upload-error" />}
        <ActAnswer act={startUpload} label={t('productAssets.upload.submit')} />
        <ActAnswer act={saveUploaded} label={t('productAssets.upload.submit')} />
      </Stack>
    </Modal>
  );
}
