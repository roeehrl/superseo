/** Releases list and release detail drawer (`release.list` + `release.get`). */
import { ListReading, Reading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Col, Drawer, Empty, Facts, Stack, Table, Text } from '@superseo/ui';
import { useState } from 'react';
import { type ReleaseList, releaseKindWords, releaseStandingState, releaseStandingWords } from './records.ts';

const { useRead } = screenHooks('AdminRecords');

function ReleaseDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const read = useRead('release.get', { release_id: id }, { events: [] });

  return (
    <Drawer
      open
      title={read.state === 'ready' ? read.data.version : t('adminRecords.releases.title')}
      width="wide"
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="release-drawer"
    >
      <Reading read={read}>
        {(rel) => (
          <Stack gap={16}>
            <Facts
              items={[
                { key: 'kind', term: t('adminRecords.releases.kind'), value: t(releaseKindWords[rel.kind]) },
                {
                  key: 'standing',
                  term: t('adminRecords.releases.standing'),
                  value: (
                    <Chip state={releaseStandingState[rel.standing]}>
                      {t(releaseStandingWords[rel.standing])}
                    </Chip>
                  ),
                },
                {
                  key: 'commit',
                  term: t('adminRecords.releases.commit'),
                  value: (
                    <Text size="small" face="mono">
                      {rel.commit_sha}
                    </Text>
                  ),
                },
                {
                  key: 'released',
                  term: t('adminRecords.releases.released'),
                  value: format.dateTime(rel.released_at),
                },
                {
                  key: 'previous',
                  term: t('adminRecords.releases.previous'),
                  value: rel.previous === null ? t('adminRecords.releases.none') : rel.previous.version,
                },
                ...(rel.signature === null
                  ? []
                  : [
                      {
                        key: 'signature',
                        term: t('adminRecords.releases.signature'),
                        value: (
                          <Text size="small" face="mono">
                            {rel.signature}
                          </Text>
                        ),
                      },
                    ]),
              ]}
            />
            {rel.notes ? <Text size="small">{rel.notes}</Text> : null}
            <Card title={t('adminRecords.releases.images')} level={3}>
              {rel.images.length === 0 ? (
                <Text size="small" tone="faint">
                  {t('adminRecords.releases.none')}
                </Text>
              ) : (
                <Col gap={4}>
                  {rel.images.map((img) => (
                    <Text key={img.name} size="small" face="mono">
                      {`${img.name}: ${img.digest}`}
                    </Text>
                  ))}
                </Col>
              )}
            </Card>
            <Card title={t('adminRecords.releases.migrations')} level={3}>
              {rel.migrations.length === 0 ? (
                <Text size="small" tone="faint">
                  {t('adminRecords.releases.none')}
                </Text>
              ) : (
                <Col gap={4}>
                  {rel.migrations.map((m) => (
                    <Text key={m} size="small" face="mono">
                      {m}
                    </Text>
                  ))}
                </Col>
              )}
            </Card>
          </Stack>
        )}
      </Reading>
    </Drawer>
  );
}

export function ReleasesPart({ list }: { list: ReadPages<ReleaseList> }) {
  const { t, format } = useWords();
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <Stack gap={16}>
      <Card
        title={t('adminRecords.releases.title')}
        level={2}
        body="flush"
        footer={
          <Text size="small" tone="dim">
            {t('adminRecords.releases.footer')}
          </Text>
        }
      >
        <ListReading read={list} empty={<Empty icon="tag">{t('adminRecords.releases.empty')}</Empty>}>
          {(items) => (
            <Table
              label={t('adminRecords.releases.title')}
              rows={items}
              keyOf={({ id }) => id}
              anchorOf={({ id }) => `release-${id}`}
              minWidth={760}
              columns={[
                {
                  key: 'version',
                  head: t('adminRecords.releases.version'),
                  text: ({ version }) => version,
                  cell: ({ version }) => (
                    <Text weight={600} face="mono">
                      {version}
                    </Text>
                  ),
                },
                {
                  key: 'kind',
                  head: t('adminRecords.releases.kind'),
                  cell: ({ kind }) => <Chip>{t(releaseKindWords[kind])}</Chip>,
                },
                {
                  key: 'commit',
                  head: t('adminRecords.releases.commit'),
                  cell: ({ commit_sha }) => (
                    <Text size="small" face="mono" tone="dim">
                      {commit_sha.slice(0, 7)}
                    </Text>
                  ),
                },
                {
                  key: 'standing',
                  head: t('adminRecords.releases.standing'),
                  cell: ({ standing }) => (
                    <Chip state={releaseStandingState[standing]}>{t(releaseStandingWords[standing])}</Chip>
                  ),
                },
                {
                  key: 'released',
                  head: t('adminRecords.releases.released'),
                  cell: ({ released_at }) => (
                    <Text size="small" face="mono">
                      {format.dateTime(released_at)}
                    </Text>
                  ),
                },
                {
                  key: 'notes',
                  head: t('adminRecords.releases.notes'),
                  share: 1.5,
                  cell: ({ notes }) => <Text size="small">{notes}</Text>,
                },
                {
                  key: 'open',
                  head: t('adminRecords.releases.view'),
                  quiet: true,
                  cell: (one) => (
                    <Button
                      label={t('adminRecords.releases.view')}
                      name={t('adminRecords.releases.view_one', { version: one.version })}
                      size="small"
                      anchor={`open-release-${one.id}`}
                      onPress={() => setOpenId(one.id)}
                    />
                  ),
                },
              ]}
            />
          )}
        </ListReading>
      </Card>
      {openId === null ? null : <ReleaseDrawer id={openId} onClose={() => setOpenId(null)} />}
    </Stack>
  );
}
