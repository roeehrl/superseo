/** Runner releases table, publish modal (`release.runner_publish`), and withdraw (`release.runner_withdraw`). */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Checkbox,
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
import { channelWords, refreshReleases, standingWords } from './runners.ts';

const { useReadPages, useAct, useForm } = screenHooks('AdminRunners');

const imageNamePattern = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const digestPattern = /^sha256:[0-9a-f]{64}$/;

function parseImages(raw: string): { images: Record<string, string>; badLine: string | null } {
  const images: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) return { images, badLine: trimmed };
    const name = trimmed.slice(0, eq).trim();
    const digest = trimmed.slice(eq + 1).trim();
    if (!imageNamePattern.test(name) || !digestPattern.test(digest)) {
      return { images, badLine: trimmed };
    }
    images[name] = digest;
  }
  return { images, badLine: null };
}

function PublishModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useWords();
  const { words } = useEngine();
  const [imagesText, setImagesText] = useState('');
  const [hasNewKey, setHasNewKey] = useState(false);
  const [newPublicKey, setNewPublicKey] = useState('');
  const [signedByKeyId, setSignedByKeyId] = useState('');
  const [signedBySig, setSignedBySig] = useState('');
  const form = useForm('release.runner_publish', {
    initial: { channel: 'early' as const, notes: '' },
    refresh: refreshReleases,
    onDone: () => {
      setImagesText('');
      setHasNewKey(false);
      setNewPublicKey('');
      setSignedByKeyId('');
      setSignedBySig('');
      onClose();
    },
  });
  const version = form.field('version');
  const channel = form.field('channel');
  const commit = form.field('commit_sha');
  const signature = form.field('signature');
  const keyId = form.field('signing_key_id');
  const newKey = form.field('new_key');
  const notes = form.field('notes');
  const images = form.field('images');

  const syncNewKey = (enabled: boolean, pub: string, byKey: string, bySig: string) => {
    if (!enabled) {
      newKey.onChange(undefined);
      return;
    }
    const pubTrim = pub.trim();
    const byKeyTrim = byKey.trim();
    const bySigTrim = bySig.trim();
    newKey.onChange({
      public_key: pubTrim,
      ...(byKeyTrim && bySigTrim ? { signed_by: { signing_key_id: byKeyTrim, signature: bySigTrim } } : {}),
    });
  };

  const { images: parsedImages, badLine } = parseImages(imagesText);
  const imagesError =
    badLine !== null ? t('adminRunners.releases.field_images_bad', { line: badLine }) : images.error;
  const newKeyIncomplete =
    hasNewKey && (!newPublicKey.trim() || Boolean(signedByKeyId.trim()) !== Boolean(signedBySig.trim()));
  const incomplete =
    !version.value?.trim() ||
    !commit.value?.trim() ||
    badLine !== null ||
    Object.keys(parsedImages).length === 0 ||
    !signature.value?.trim() ||
    !keyId.value?.trim() ||
    newKeyIncomplete;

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
        <Field label={t('adminRunners.releases.field_images')} error={imagesError}>
          <Textarea
            value={imagesText}
            onChange={(text) => {
              setImagesText(text);
              images.onChange(parseImages(text).images);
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
        <Checkbox
          label={t('adminRunners.releases.field_new_key_toggle')}
          checked={hasNewKey}
          onChange={(checked) => {
            setHasNewKey(checked);
            syncNewKey(checked, newPublicKey, signedByKeyId, signedBySig);
          }}
          anchor="publish-new-key-toggle"
        />
        {hasNewKey ? (
          <Col gap={12}>
            <Field label={t('adminRunners.releases.field_new_public_key')} error={newKey.error}>
              <Input
                value={newPublicKey}
                onChange={(v) => {
                  setNewPublicKey(v);
                  syncNewKey(true, v, signedByKeyId, signedBySig);
                }}
                mono
                anchor="publish-new-public-key"
              />
            </Field>
            <Field label={t('adminRunners.releases.field_signed_by_key')}>
              <Input
                value={signedByKeyId}
                onChange={(v) => {
                  setSignedByKeyId(v);
                  syncNewKey(true, newPublicKey, v, signedBySig);
                }}
                mono
                anchor="publish-signed-by-key"
              />
            </Field>
            <Field label={t('adminRunners.releases.field_signed_by_sig')}>
              <Input
                value={signedBySig}
                onChange={(v) => {
                  setSignedBySig(v);
                  syncNewKey(true, newPublicKey, signedByKeyId, v);
                }}
                mono
                anchor="publish-signed-by-sig"
              />
            </Field>
          </Col>
        ) : null}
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
                  cell: ({ runner }) => {
                    if (runner === null) return <Chip>{'—'}</Chip>;
                    const key = runner.channel as keyof typeof channelWords;
                    return <Chip>{key in channelWords ? t(channelWords[key]) : runner.channel}</Chip>;
                  },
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
