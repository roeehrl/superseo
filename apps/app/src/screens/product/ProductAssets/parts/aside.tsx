/** Capture plan aside, script editor (asset.capture_plan_save), where-used aggregation, and needs-work card. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Facts,
  Field,
  HBar,
  Input,
  Modal,
  Note,
  Row,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { type Asset, assetKindKeys, type CapturePlan, runStateKeys } from './helpers.ts';

const { useAct, useForm, useGo } = screenHooks('ProductAssets');

type CaptureSize = CapturePlan['scenes'][number]['sizes'][number];
type CaptureSceneInput = {
  id?: string;
  name: string;
  steps: { text: string; still?: boolean }[];
  sizes: {
    kind: CaptureSize['kind'];
    store?: CaptureSize['store'];
    store_size?: string;
    width_px: number;
    height_px: number;
  }[];
  languages: string[];
  duration_seconds: number | null;
  repository_path: string | null;
  demo_source_id: string | null;
};

function toSceneInput(one: CapturePlan['scenes'][number]): CaptureSceneInput {
  return {
    id: one.id,
    name: one.name,
    steps: one.steps,
    sizes: one.sizes.map((sz) => ({
      kind: sz.kind,
      ...(sz.store === undefined ? {} : { store: sz.store }),
      ...(sz.store_size === undefined ? {} : { store_size: sz.store_size }),
      width_px: sz.width_px,
      height_px: sz.height_px,
    })),
    languages: one.languages,
    duration_seconds: one.duration_seconds,
    repository_path: one.repository_path,
    demo_source_id: one.demo_source?.id ?? null,
  };
}

function parseOptionalInt(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!/^\d+$/.test(trimmed)) return Number.NaN;
  return Number(trimmed);
}

function parseLanguages(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((part) => part.trim())
    .filter((part) => part !== '');
}

export function CapturePlanCard({
  product,
  captureRead,
  isArchived = false,
  onDone,
}: {
  product: Product;
  captureRead: Read<DataOf<'main', 'asset.capture_plan_get'>>;
  isArchived?: boolean;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const archivedReason = isArchived ? t('productAssets.archived.about') : undefined;
  const go = useGo();
  const [editOpen, setEditOpen] = useState(false);
  const [startedSessionId, setStartedSessionId] = useState<string | null>(null);

  const startCapture = useAct('asset.capture_start', {
    refresh: ['asset.capture_plan_get'],
    onDone: (started) => {
      setStartedSessionId(started.session_id);
      onDone(t('productAssets.capture_started'));
    },
  });

  const plan = captureRead.state === 'ready' ? captureRead.data : null;
  const hasDemo = plan !== null && plan.demo_sources.length > 0;
  const failedScene = plan?.scenes.find((scene) => scene.last_run?.state === 'failed') ?? null;
  const activeRun =
    plan?.scenes.find(
      (scene) =>
        scene.last_run?.state === 'queued' ||
        scene.last_run?.state === 'running' ||
        scene.last_run?.state === 'waiting',
    ) ?? null;

  return (
    <Card
      title={t('productAssets.capture.title')}
      level={2}
      anchor="capture-plan"
      actions={
        hasDemo ? (
          <Chip state="sea">{t('productAssets.capture.ready')}</Chip>
        ) : plan !== null ? (
          <Chip state="watch">{t('productAssets.capture.no_demo')}</Chip>
        ) : undefined
      }
      footer={
        <Row wrap gap={8}>
          <Button
            label={t('productAssets.edit_script')}
            size="small"
            icon="edit"
            disabled={isArchived}
            reason={archivedReason}
            onPress={() => setEditOpen(true)}
            anchor="open-edit-script"
          />
          <Button
            label={t('productAssets.past_runs')}
            size="small"
            kind="ghost"
            href={go.to('Runs', { product: product.key })}
            anchor="past-runs"
          />
          {startedSessionId !== null ? (
            <Button
              label={t('productAssets.watch_recording')}
              size="small"
              kind="ghost"
              href={go.to('BrowserSession', { session: startedSessionId })}
              anchor="watch-recording"
            />
          ) : activeRun !== null ? (
            <Button
              label={t('productAssets.watch_recording')}
              size="small"
              kind="ghost"
              href={go.to('Runs', { product: product.key })}
              anchor="watch-recording"
            />
          ) : null}
        </Row>
      }
    >
      <Stack gap={12}>
        <ActAnswer act={startCapture} label={t('productAssets.capture.record_one')} />
        <Reading read={captureRead}>
          {(loaded) => (
            <Stack gap={12}>
              {loaded.demo_sources.length === 0 ? (
                <Note state="watch" title={t('productAssets.capture.no_demo')} anchor="no-demo-source">
                  {t('productAssets.capture.no_demo_why')}
                </Note>
              ) : null}
              {failedScene?.last_run ? (
                <Note
                  state="foul"
                  title={t('productAssets.capture.last_failed', {
                    n: failedScene.scene,
                    name: failedScene.name,
                    error: failedScene.last_run.error ?? '',
                  })}
                  anchor="capture-failed"
                />
              ) : null}
              <Facts
                termWidth={112}
                items={[
                  {
                    key: 'dur',
                    term: t('productAssets.capture.duration'),
                    value:
                      loaded.duration_seconds === null
                        ? t('productAssets.capture.unknown')
                        : t('productAssets.capture.duration_sec', {
                            seconds: loaded.duration_seconds,
                          }),
                  },
                  {
                    key: 'demo',
                    term: t('productAssets.capture.demo_sources'),
                    value:
                      loaded.demo_sources.length === 0
                        ? t('productAssets.capture.unknown')
                        : format.list(loaded.demo_sources.map((s) => s.name)),
                  },
                ]}
              />

              {loaded.scenes.length === 0 ? (
                <Text size="small" tone="dim">
                  {t('productAssets.capture.empty')}
                </Text>
              ) : (
                <Table
                  label={t('productAssets.capture.title')}
                  rows={loaded.scenes}
                  keyOf={({ id }) => id}
                  anchorOf={({ scene }) => `scene-${scene}`}
                  columns={[
                    {
                      key: 'scene',
                      head: t('productAssets.capture.col_n'),
                      share: 0.4,
                      cell: (one) => (
                        <Text size="small" face="mono" tone="faint">
                          {one.scene}
                        </Text>
                      ),
                    },
                    {
                      key: 'name',
                      head: t('productAssets.capture.col_scene'),
                      share: 1.8,
                      cell: (one) => (
                        <Stack gap={2}>
                          <Text size="small" weight={600}>
                            {one.name}
                          </Text>
                          <Text size="tiny" tone="faint">
                            {t('productAssets.capture.steps_count', { count: one.steps.length })}
                          </Text>
                          {one.last_run?.state ? (
                            <Text size="tiny" tone="dim">
                              {t(runStateKeys[one.last_run.state])}
                            </Text>
                          ) : null}
                        </Stack>
                      ),
                    },
                    {
                      key: 'action',
                      head: t('productAssets.capture.col_action'),
                      quiet: true,
                      share: 1,
                      cell: (one) => (
                        <ActButton
                          act={startCapture}
                          input={{ capture_script_id: one.id }}
                          label={t('productAssets.capture.record_named', { name: one.name })}
                          size="small"
                          disabled={isArchived || !one.can_record}
                          reason={archivedReason ?? one.cannot_record ?? undefined}
                          elsewhere
                          anchor={`record-scene-${one.scene}`}
                        />
                      ),
                    },
                  ]}
                />
              )}
            </Stack>
          )}
        </Reading>
      </Stack>

      {editOpen && plan !== null ? (
        <EditScriptModal product={product} plan={plan} onClose={() => setEditOpen(false)} onDone={onDone} />
      ) : null}
    </Card>
  );
}

interface DraftSize {
  kind: CaptureSize['kind'];
  store: string;
  store_size: string;
  width: string;
  height: string;
}

interface DraftScene {
  id?: string;
  name: string;
  stepsText: string;
  sizes: DraftSize[];
  languagesText: string;
  duration: string;
  repository_path: string;
  demo_source_id: string;
}

function EditScriptModal({
  product,
  plan,
  onClose,
  onDone,
}: {
  product: Product;
  plan: CapturePlan;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  useHold('dialog', true);
  const [scenes, setScenes] = useState<DraftScene[]>(
    plan.scenes.map((one) => ({
      id: one.id,
      name: one.name,
      stepsText: one.steps.map((s) => s.text).join('\n'),
      sizes: one.sizes.map((sz) => ({
        kind: sz.kind,
        store: sz.store ?? '',
        store_size: sz.store_size ?? '',
        width: String(sz.width_px),
        height: String(sz.height_px),
      })),
      languagesText: one.languages.join(', '),
      duration: one.duration_seconds === null ? '' : String(one.duration_seconds),
      repository_path: one.repository_path ?? '',
      demo_source_id: one.demo_source?.id ?? plan.demo_sources[0]?.id ?? '',
    })),
  );

  const sourceScenes = plan.scenes.map(toSceneInput);

  const form = useForm('asset.capture_plan_save', {
    initial: {
      product_id: product.id,
      scenes: sourceScenes,
    },
    source: {
      product_id: product.id,
      scenes: sourceScenes,
    },
    refresh: ['asset.capture_plan_get', 'asset.list'],
    onDone: () => {
      onDone(t('productAssets.script_saved'));
      onClose();
    },
  });

  const sync = (next: DraftScene[]) => {
    setScenes(next);
    form.field('scenes').onChange(
      next.map((scene) => ({
        ...(scene.id === undefined ? {} : { id: scene.id }),
        name: scene.name,
        steps: scene.stepsText
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line !== '')
          .map((text) => ({ text })),
        sizes: scene.sizes.map((sz) => ({
          kind: sz.kind,
          ...(sz.store === '' ? {} : { store: sz.store as NonNullable<CaptureSize['store']> }),
          ...(sz.store_size.trim() === '' ? {} : { store_size: sz.store_size.trim() }),
          width_px: parseOptionalInt(sz.width) ?? Number.NaN,
          height_px: parseOptionalInt(sz.height) ?? Number.NaN,
        })),
        languages: parseLanguages(scene.languagesText),
        duration_seconds: parseOptionalInt(scene.duration),
        repository_path: scene.repository_path.trim() === '' ? null : scene.repository_path.trim(),
        demo_source_id: scene.demo_source_id === '' ? null : scene.demo_source_id,
      })),
    );
  };

  const sceneErrors = (idx: number) =>
    Object.entries(form.errors)
      .filter(([key]) => key.startsWith(`scenes.${idx}.`) || key === `scenes.${idx}`)
      .filter(
        ([key]) =>
          key !== `scenes.${idx}.name` &&
          key !== `scenes.${idx}.steps` &&
          key !== `scenes.${idx}.duration_seconds` &&
          key !== `scenes.${idx}.demo_source_id` &&
          key !== `scenes.${idx}.repository_path` &&
          key !== `scenes.${idx}.languages` &&
          key !== `scenes.${idx}.sizes`,
      )
      .map(([, msg]) => msg);

  return (
    <Modal
      open
      title={t('productAssets.script.title')}
      closeLabel={t('productAssets.close')}
      onClose={onClose}
      anchor="edit-script-modal"
      footer={
        <>
          <Button label={t('answer.cancel')} onPress={onClose} />
          <ActButton
            form={form}
            label={t('productAssets.script.save')}
            kind="ink"
            anchor="edit-script-save"
          />
        </>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('productAssets.script.about')}
        </Text>
        <ChangedNote changed={form.changed} labels={{ scenes: t('productAssets.capture.title') }} />
        {form.field('scenes').error ? (
          <Note state="foul" title={form.field('scenes').error} anchor="script-scenes-error" />
        ) : null}
        {scenes.map((scene, idx) => {
          const extraErrors = sceneErrors(idx);
          const durationError =
            form.errors[`scenes.${idx}.duration_seconds`] ??
            (scene.duration.trim() !== '' && !/^\d+$/.test(scene.duration.trim())
              ? t('productAssets.script.invalid_duration')
              : undefined);
          return (
            <Stack key={scene.id ?? `new-${idx}`} gap={8}>
              <Row wrap gap={8}>
                <Field
                  label={t('productAssets.script.scene_name', { n: idx + 1 })}
                  error={form.errors[`scenes.${idx}.name`]}
                >
                  <Input
                    value={scene.name}
                    onChange={(name) => sync(scenes.map((s, i) => (i === idx ? { ...s, name } : s)))}
                    anchor={`script-name-${idx + 1}`}
                  />
                </Field>
                <Button
                  label={t('productAssets.script.remove_scene')}
                  size="small"
                  kind="ghost"
                  onPress={() => sync(scenes.filter((_, i) => i !== idx))}
                />
              </Row>
              <Field
                label={t('productAssets.script.steps')}
                hint={t('productAssets.script.steps_hint')}
                error={form.errors[`scenes.${idx}.steps`]}
              >
                <Textarea
                  value={scene.stepsText}
                  onChange={(stepsText) => sync(scenes.map((s, i) => (i === idx ? { ...s, stepsText } : s)))}
                  rows={3}
                  anchor={`script-steps-${idx + 1}`}
                />
              </Field>
              <Row wrap gap={12}>
                <Field label={t('productAssets.script.duration')} error={durationError}>
                  <Input
                    value={scene.duration}
                    onChange={(duration) => sync(scenes.map((s, i) => (i === idx ? { ...s, duration } : s)))}
                    anchor={`script-duration-${idx + 1}`}
                  />
                </Field>
                <Field
                  label={t('productAssets.script.demo_source')}
                  error={form.errors[`scenes.${idx}.demo_source_id`]}
                >
                  <Select
                    value={scene.demo_source_id}
                    onChange={(demo_source_id) =>
                      sync(scenes.map((s, i) => (i === idx ? { ...s, demo_source_id } : s)))
                    }
                    closeLabel={t('productAssets.close')}
                    options={[
                      { value: '', label: t('productAssets.script.demo_none') },
                      ...plan.demo_sources.map((src) => ({ value: src.id, label: src.name })),
                    ]}
                    anchor={`script-demo-${idx + 1}`}
                  />
                </Field>
              </Row>
              <Row wrap gap={12}>
                <Field
                  label={t('productAssets.script.repository_path')}
                  hint={t('productAssets.script.repository_path_hint')}
                  error={form.errors[`scenes.${idx}.repository_path`]}
                >
                  <Input
                    value={scene.repository_path}
                    onChange={(repository_path) =>
                      sync(scenes.map((s, i) => (i === idx ? { ...s, repository_path } : s)))
                    }
                    anchor={`script-repo-${idx + 1}`}
                  />
                </Field>
                <Field
                  label={t('productAssets.script.languages')}
                  error={form.errors[`scenes.${idx}.languages`]}
                >
                  <Input
                    value={scene.languagesText}
                    onChange={(languagesText) =>
                      sync(scenes.map((s, i) => (i === idx ? { ...s, languagesText } : s)))
                    }
                    anchor={`script-languages-${idx + 1}`}
                  />
                </Field>
              </Row>
              <Stack gap={6}>
                <Text size="small" weight={600}>
                  {t('productAssets.script.sizes')}
                </Text>
                {form.errors[`scenes.${idx}.sizes`] ? (
                  <Text size="small" tone="foul">
                    {form.errors[`scenes.${idx}.sizes`]}
                  </Text>
                ) : null}
                {scene.sizes.length === 0 ? (
                  <Text size="tiny" tone="faint">
                    {t('productAssets.script.sizes_empty')}
                  </Text>
                ) : (
                  scene.sizes.map((sz, szIdx) => (
                    <Row key={`${idx}-sz-${szIdx}`} wrap gap={8}>
                      <Field label={t('productAssets.script.size_kind')}>
                        <Select
                          value={sz.kind}
                          onChange={(kind) =>
                            sync(
                              scenes.map((s, i) =>
                                i === idx
                                  ? {
                                      ...s,
                                      sizes: s.sizes.map((one, j) =>
                                        j === szIdx ? { ...one, kind: kind as CaptureSize['kind'] } : one,
                                      ),
                                    }
                                  : s,
                              ),
                            )
                          }
                          closeLabel={t('productAssets.close')}
                          options={Object.entries(assetKindKeys).map(([value, key]) => ({
                            value,
                            label: t(key),
                          }))}
                          anchor={`script-size-kind-${idx + 1}-${szIdx + 1}`}
                        />
                      </Field>
                      <Field label={t('productAssets.script.size_store')}>
                        <Select
                          value={sz.store}
                          onChange={(store) =>
                            sync(
                              scenes.map((s, i) =>
                                i === idx
                                  ? {
                                      ...s,
                                      sizes: s.sizes.map((one, j) => (j === szIdx ? { ...one, store } : one)),
                                    }
                                  : s,
                              ),
                            )
                          }
                          closeLabel={t('productAssets.close')}
                          options={[
                            { value: '', label: t('productAssets.upload.store_none') },
                            { value: 'app_store', label: t('productAssets.group.app_store') },
                            { value: 'google_play', label: t('productAssets.group.google_play') },
                            {
                              value: 'chrome_web_store',
                              label: t('productAssets.group.chrome_web_store'),
                            },
                          ]}
                          anchor={`script-size-store-${idx + 1}-${szIdx + 1}`}
                        />
                      </Field>
                      <Field label={t('productAssets.script.size_store_size')}>
                        <Input
                          value={sz.store_size}
                          onChange={(store_size) =>
                            sync(
                              scenes.map((s, i) =>
                                i === idx
                                  ? {
                                      ...s,
                                      sizes: s.sizes.map((one, j) =>
                                        j === szIdx ? { ...one, store_size } : one,
                                      ),
                                    }
                                  : s,
                              ),
                            )
                          }
                          anchor={`script-size-name-${idx + 1}-${szIdx + 1}`}
                        />
                      </Field>
                      <Field label={t('productAssets.script.size_width')}>
                        <Input
                          value={sz.width}
                          onChange={(width) =>
                            sync(
                              scenes.map((s, i) =>
                                i === idx
                                  ? {
                                      ...s,
                                      sizes: s.sizes.map((one, j) => (j === szIdx ? { ...one, width } : one)),
                                    }
                                  : s,
                              ),
                            )
                          }
                          anchor={`script-size-w-${idx + 1}-${szIdx + 1}`}
                        />
                      </Field>
                      <Field label={t('productAssets.script.size_height')}>
                        <Input
                          value={sz.height}
                          onChange={(height) =>
                            sync(
                              scenes.map((s, i) =>
                                i === idx
                                  ? {
                                      ...s,
                                      sizes: s.sizes.map((one, j) =>
                                        j === szIdx ? { ...one, height } : one,
                                      ),
                                    }
                                  : s,
                              ),
                            )
                          }
                          anchor={`script-size-h-${idx + 1}-${szIdx + 1}`}
                        />
                      </Field>
                      <Button
                        label={t('productAssets.script.size_remove')}
                        size="small"
                        kind="ghost"
                        onPress={() =>
                          sync(
                            scenes.map((s, i) =>
                              i === idx ? { ...s, sizes: s.sizes.filter((_, j) => j !== szIdx) } : s,
                            ),
                          )
                        }
                      />
                    </Row>
                  ))
                )}
                <Button
                  label={t('productAssets.script.add_size')}
                  size="small"
                  kind="ghost"
                  onPress={() =>
                    sync(
                      scenes.map((s, i) =>
                        i === idx
                          ? {
                              ...s,
                              sizes: [
                                ...s.sizes,
                                {
                                  kind: 'screenshot',
                                  store: '',
                                  store_size: '',
                                  width: '1290',
                                  height: '2796',
                                },
                              ],
                            }
                          : s,
                      ),
                    )
                  }
                  anchor={`script-add-size-${idx + 1}`}
                />
              </Stack>
              {extraErrors.map((msg, errIdx) => (
                <Text key={`${idx}-err-${errIdx}`} size="small" tone="foul">
                  {msg}
                </Text>
              ))}
            </Stack>
          );
        })}
        <Button
          label={t('productAssets.script.add_scene')}
          size="small"
          onPress={() =>
            sync([
              ...scenes,
              {
                name: '',
                stepsText: '',
                sizes: [],
                languagesText: '',
                duration: '',
                repository_path: '',
                demo_source_id: plan.demo_sources[0]?.id ?? '',
              },
            ])
          }
          anchor="script-add-scene"
        />
      </Stack>
    </Modal>
  );
}

export function WhereUsedCard({ assets, complete }: { assets: readonly Asset[]; complete: boolean }) {
  const { t } = useWords();
  const counts = new Map<string, number>();
  for (const asset of assets) {
    for (const use of asset.where_used) {
      counts.set(use.name, (counts.get(use.name) ?? 0) + 1);
    }
  }
  const rows = [...counts.entries()].toSorted((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map(([, n]) => n));

  return (
    <Card title={t('productAssets.used.title')} level={2} anchor="where-used">
      {!complete ? (
        <Text size="small" tone="dim">
          {t('productAssets.used.loading')}
        </Text>
      ) : rows.length === 0 ? (
        <Text size="small" tone="dim">
          {t('productAssets.used.empty')}
        </Text>
      ) : (
        <Stack gap={4}>
          {rows.map(([name, count]) => (
            <HBar key={name} label={name} share={count / max} value={String(count)} />
          ))}
        </Stack>
      )}
    </Card>
  );
}

export function NeedsWorkCard({
  product,
  assets,
  complete,
  planRead,
}: {
  product: Product;
  assets: readonly Asset[];
  complete: boolean;
  planRead: Read<DataOf<'main', 'plan.get'>>;
}) {
  const { t } = useWords();
  const go = useGo();
  const open = assets.filter((one) => one.state !== 'current');
  const planTitles = new Map<string, string>();
  if (planRead.state === 'ready') {
    for (const item of planRead.data.items) {
      planTitles.set(item.id, item.title);
    }
  }

  return (
    <Card
      title={t('productAssets.work.title')}
      level={2}
      note={complete ? t('productAssets.work.count', { count: open.length }) : undefined}
      anchor="needs-work"
      actions={
        <Button
          label={t('productAssets.open_plan')}
          size="small"
          kind="ghost"
          iconEnd="right"
          href={go.to('ProductPlan', { product: product.key })}
          anchor="open-plan"
        />
      }
    >
      {!complete ? (
        <Text size="small" tone="dim">
          {t('productAssets.used.loading')}
        </Text>
      ) : open.length === 0 ? (
        <Text size="small" tone="dim">
          {t('productAssets.work.empty')}
        </Text>
      ) : (
        <Stack gap={8}>
          {open.map((asset) => {
            const linkedTitle = asset.plan_item
              ? (planTitles.get(asset.plan_item.id) ?? asset.plan_item.title)
              : null;
            return (
              <Stack key={asset.id} gap={2}>
                <Text size="small" weight={600}>
                  {asset.name}
                </Text>
                {asset.state_reason ? (
                  <Text size="small" tone="dim">
                    {asset.state_reason}
                  </Text>
                ) : null}
                <Text size="tiny" tone="faint">
                  {linkedTitle
                    ? t('productAssets.work.plan_item', { title: linkedTitle })
                    : t('productAssets.work.no_plan')}
                </Text>
              </Stack>
            );
          })}
        </Stack>
      )}
    </Card>
  );
}
