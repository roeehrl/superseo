/** Capture plan aside, script editor (asset.capture_plan_save), where-used aggregation, and needs-work card. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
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
import { type Asset, type CapturePlan, runStateKeys } from './helpers.ts';

const { useAct, useForm, useGo } = screenHooks('ProductAssets');

export function CapturePlanCard({
  product,
  captureRead,
  onDone,
}: {
  product: Product;
  captureRead: Read<DataOf<'main', 'asset.capture_plan_get'>>;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const go = useGo();
  const [editOpen, setEditOpen] = useState(false);

  const startCapture = useAct('asset.capture_start', {
    refresh: ['asset.capture_plan_get'],
    onDone: () => onDone(t('productAssets.capture_started')),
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
          {activeRun !== null ? (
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
                        : loaded.demo_sources.map((s) => s.name).join(', '),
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
                          disabled={!one.can_record}
                          reason={one.cannot_record ?? undefined}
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

interface DraftScene {
  id?: string;
  name: string;
  stepsText: string;
  duration: string;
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
  const [scenes, setScenes] = useState<DraftScene[]>(
    plan.scenes.map((one) => ({
      id: one.id,
      name: one.name,
      stepsText: one.steps.map((s) => s.text).join('\n'),
      duration: one.duration_seconds === null ? '' : String(one.duration_seconds),
      demo_source_id: one.demo_source?.id ?? plan.demo_sources[0]?.id ?? '',
    })),
  );

  const form = useForm('asset.capture_plan_save', {
    initial: {
      product_id: product.id,
      scenes: plan.scenes.map((one) => ({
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
      })),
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
        sizes: [],
        languages: [],
        duration_seconds: scene.duration.trim() === '' ? null : Number(scene.duration) || null,
        repository_path: null,
        demo_source_id: scene.demo_source_id === '' ? null : scene.demo_source_id,
      })),
    );
  };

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
        {scenes.map((scene, idx) => (
          <Stack key={scene.id ?? `new-${idx}`} gap={8}>
            <Row wrap gap={8}>
              <Field label={t('productAssets.script.scene_name', { n: idx + 1 })}>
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
            <Field label={t('productAssets.script.steps')} hint={t('productAssets.script.steps_hint')}>
              <Textarea
                value={scene.stepsText}
                onChange={(stepsText) => sync(scenes.map((s, i) => (i === idx ? { ...s, stepsText } : s)))}
                rows={3}
                anchor={`script-steps-${idx + 1}`}
              />
            </Field>
            <Row wrap gap={12}>
              <Field label={t('productAssets.script.duration')}>
                <Input
                  value={scene.duration}
                  onChange={(duration) => sync(scenes.map((s, i) => (i === idx ? { ...s, duration } : s)))}
                  anchor={`script-duration-${idx + 1}`}
                />
              </Field>
              <Field label={t('productAssets.script.demo_source')}>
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
          </Stack>
        ))}
        <Button
          label={t('productAssets.script.add_scene')}
          size="small"
          onPress={() =>
            sync([
              ...scenes,
              {
                name: '',
                stepsText: '',
                duration: '',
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
  planRead,
}: {
  product: Product;
  assets: readonly Asset[];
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
      note={t('productAssets.work.count', { count: open.length })}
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
      {open.length === 0 ? (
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
