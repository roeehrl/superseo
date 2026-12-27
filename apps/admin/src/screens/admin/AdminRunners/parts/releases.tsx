/** Runner releases table, publish modal (`release.runner_publish`), and withdraw (`release.runner_withdraw`). */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Field,
  Input,
  Modal,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { refreshReleases, standingWords } from './runners.ts';

const { useReadPages, useAct, useForm } = screenHooks('AdminRunners');

function parseImages(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return out;
}

function PublishModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useWords();
  const { words } = useEngine();
  const [imagesText, setImagesText] = useState('');
  const form = useForm('release.runner_publish', {
    initial: { channel: 'early' as const, notes: '' },
    refresh: refreshReleases,
    onDone: () => {
      setImagesText('');
      onClose();
    },
  });
  const version = form.field('version');
  const channel = form.field('channel');
  const commit = form.field('commit_sha');
  const signature = form.field('signature');
  const keyId = form.field('signing_key_id');
  const notes = form.field('notes');
  const images = form.field('images');

  const parsedImages = parseImages(imagesText);
  const incomplete =
    !version.value?.trim() ||
    !commit.value?.trim() ||
    Object.keys(parsedImages).length === 0 ||
    !signature.value?.trim() ||
    !keyId.value?.trim();

  return (
    <Modal
      open={open}
      title={t('adminRunners.releases.publish_title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="publish-release-modal"
    >
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t('adminRunners.releases.publish_about')}
        </Text>
        <Field
          label={t('adminRunners.releases.field_version')}
          hint={t('adminRunners.releases.field_version_hint')}
          error={version.error}
        >
          <Input value={version.value ?? ''} onChange={version.onChange} mono anchor="publish-version" />
        </Field>
        <Select
          label={t('adminRunners.releases.field_channel')}
          value={channel.value ?? 'early'}
          onChange={(v) => channel.onChange(v)}
          options={[
            { value: 'early', label: t('adminRunners.channel.early') },
            { value: 'stable', label: t('adminRunners.channel.stable') },
          ]}
          closeLabel={words('answer.close')}
          anchor="publish-channel"
        />
        <Field label={t('adminRunners.releases.field_commit')} error={commit.error}>
          <Input value={commit.value ?? ''} onChange={commit.onChange} mono anchor="publish-commit" />
        </Field>
        <Field label={t('adminRunners.releases.field_images')} error={images.error}>
          <Textarea
            value={imagesText}
            onChange={(text) => {
              setImagesText(text);
              images.onChange(parseImages(text));
            }}
            rows={2}
            mono
            anchor="publish-images"
          />
        </Field>
        <Field label={t('adminRunners.releases.field_signature')} error={signature.error}>
          <Input
            value={signature.value ?? ''}
            onChange={signature.onChange}
            mono
            anchor="publish-signature"
          />
        </Field>
        <Field label={t('adminRunners.releases.field_key_id')} error={keyId.error}>
          <Input value={keyId.value ?? ''} onChange={keyId.onChange} mono anchor="publish-key-id" />
        </Field>
        <Field label={t('adminRunners.releases.field_notes')} error={notes.error}>
          <Input value={notes.value ?? ''} onChange={notes.onChange} anchor="publish-notes" />
        </Field>
        <ActButton
          form={form}
          label={t('adminRunners.releases.publish_submit')}
          done={t('adminRunners.releases.publish_done')}
          kind="danger"
          anchor="publish-submit"
          disabled={incomplete}
          reason={incomplete ? t('adminRunners.releases.publish_incomplete') : undefined}
        />
      </Col>
    </Modal>
  );
}

export function ReleasesCard() {
  const { t, format } = useWords();
  const [publishOpen, setPublishOpen] = useState(false);
  const list = useReadPages('release.list', { kinds: ['runner'], limit: 25 }, { events: [] });
  const withdraw = useAct('release.runner_withdraw', { refresh: refreshReleases });

  return (
    <Stack gap={12}>
      <Card
        title={t('adminRunners.releases.title')}
        level={2}
        body="flush"
        actions={
          <Button
            label={t('adminRunners.releases.publish_open')}
            icon="plus"
            size="small"
            anchor="publish-open"
            onPress={() => setPublishOpen(true)}
          />
        }
      >
        <ActAnswer
          act={withdraw}
          label={t('adminRunners.releases.withdraw')}
          done={t('adminRunners.releases.withdrawn')}
        />
        <ListReading read={list} empty={<Empty icon="tag">{t('adminRunners.releases.empty')}</Empty>}>
          {(items) => (
            <Table
              label={t('adminRunners.releases.title')}
              rows={items}
              keyOf={({ id }) => id}
              anchorOf={({ id }) => `release-${id}`}
              minWidth={720}
              columns={[
                {
                  key: 'version',
                  head: t('adminRunners.releases.version'),
                  text: ({ version }) => version,
                  cell: ({ version }) => (
                    <Text weight={600} face="mono">
                      {version}
                    </Text>
                  ),
                },
                {
                  key: 'channel',
                  head: t('adminRunners.releases.channel'),
                  cell: ({ runner }) => <Chip>{runner?.channel ?? '—'}</Chip>,
                },
                {
                  key: 'runners',
                  head: t('adminRunners.releases.runners'),
                  cell: ({ runner }) => (
                    <Text size="small" face="mono">
                      {format.number(runner?.runners ?? 0)}
                    </Text>
                  ),
                },
                {
                  key: 'standing',
                  head: t('adminRunners.releases.standing'),
                  cell: ({ standing }) => (
                    <Chip state={standing === 'offered' || standing === 'live' ? 'fair' : 'plain'}>
                      {t(standingWords[standing])}
                    </Chip>
                  ),
                },
                {
                  key: 'released',
                  head: t('adminRunners.releases.released'),
                  cell: ({ released_at }) => (
                    <Text size="small" face="mono">
                      {format.date(released_at)}
                    </Text>
                  ),
                },
                {
                  key: 'withdraw',
                  head: t('adminRunners.releases.withdraw'),
                  quiet: true,
                  cell: (one) =>
                    one.standing === 'offered' ? (
                      <ActButton
                        act={withdraw}
                        input={{ release_id: one.id }}
                        label={t('adminRunners.releases.withdraw')}
                        name={t('adminRunners.releases.withdraw_one', { version: one.version })}
                        size="small"
                        kind="danger"
                        elsewhere
                        anchor={`withdraw-${one.id}`}
                      />
                    ) : null,
                },
              ]}
            />
          )}
        </ListReading>
      </Card>
      <PublishModal open={publishOpen} onClose={() => setPublishOpen(false)} />
    </Stack>
  );
}
