/** Pull requests (with IndexNow), proposed plan items, and earned links. Chapter 18a section 10.1. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { RouteMark, TierMark } from '@superseo/screens/records';
import { Button, Card, Chip, Drawer, Empty, Facts, Link, Note, Row, Stack, Table, Text } from '@superseo/ui';
import { useState } from 'react';
import { toMetricWindow } from './shared.tsx';

const { useRead, useReadPages, useAct, useGo } = screenHooks('ProductSearch');

type PullRequest = DataOf<'main', 'source.pull_request_list'>['items'][number];

const prStateWords = {
  opening: 'productSearch.prs.state_opening',
  refused: 'productSearch.prs.state_refused',
  open: 'productSearch.prs.state_open',
  merged: 'productSearch.prs.state_merged',
  closed: 'productSearch.prs.state_closed',
} as const satisfies Record<PullRequest['state'], string>;

const fileChangeWords = {
  added: 'productSearch.prs.change_added',
  changed: 'productSearch.prs.change_changed',
  removed: 'productSearch.prs.change_removed',
} as const;

const indexnowStateWords = {
  queued: 'productSearch.prs.indexnow_state_queued',
  received: 'productSearch.prs.indexnow_state_received',
  key_pending: 'productSearch.prs.indexnow_state_key_pending',
  refused: 'productSearch.prs.indexnow_state_refused',
} as const;

function PullRequestDrawer({
  pr,
  onClose,
  onDone,
}: {
  pr: PullRequest;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const detail = useRead(
    'source.pull_request_get',
    pr.placement_id !== null
      ? { placement_id: pr.placement_id }
      : pr.draft_id !== null
        ? { draft_id: pr.draft_id }
        : null,
    { events: ['placement.*', 'pull_request.*'] },
  );
  const indexnow = useAct('source.indexnow_submit', {
    refresh: ['source.pull_request_get'],
    onDone: () => onDone(t('productSearch.prs.indexnow_sent')),
  });

  return (
    <Drawer
      open
      title={pr.title || t('productSearch.prs.drawer_title')}
      closeLabel={t('productSearch.close')}
      onClose={onClose}
      anchor="pr-drawer"
    >
      <Reading read={detail}>
        {(data) => (
          <Stack gap={16}>
            <Facts
              items={[
                {
                  key: 'number',
                  term: t('productSearch.prs.number'),
                  value: data.number !== null ? `#${data.number}` : '—',
                },
                { key: 'state', term: t('productSearch.prs.state'), value: t(prStateWords[data.state]) },
                {
                  key: 'live',
                  term: t('productSearch.prs.live'),
                  value:
                    data.live_at !== null ? format.dateTime(data.live_at) : t('productSearch.prs.live_no'),
                },
              ]}
            />
            {data.description !== null && data.description !== '' ? (
              <Stack gap={4}>
                <Text weight={600}>{t('productSearch.prs.description')}</Text>
                <Text>{data.description}</Text>
              </Stack>
            ) : null}
            {data.change_set.length > 0 ? (
              <Stack gap={6}>
                <Text weight={600}>{t('productSearch.prs.changes')}</Text>
                {data.change_set.map((file) => (
                  <Row key={file.path} justify="spread" gap={8}>
                    <Text size="small" face="mono">
                      {file.path}
                    </Text>
                    <Chip state="plain">{t(fileChangeWords[file.change])}</Chip>
                  </Row>
                ))}
              </Stack>
            ) : null}
            <Stack gap={8}>
              <Row justify="spread" gap={8}>
                <Text weight={600}>{t('productSearch.prs.indexnow_title')}</Text>
                {data.placement_id !== null && data.live_at !== null ? (
                  <ActButton
                    act={indexnow}
                    input={{ placement_id: data.placement_id }}
                    label={t('productSearch.prs.indexnow_submit')}
                    size="small"
                    anchor="indexnow-submit"
                  />
                ) : null}
              </Row>
              {indexnow.now.state === 'ok'
                ? indexnow.now.data.sites
                    .filter((s) => s.state === 'needs_key_file')
                    .map((site) => (
                      <Note
                        key={site.source_id}
                        state="watch"
                        title={t('productSearch.prs.indexnow_needs_key', { url: site.key_file.url })}
                      />
                    ))
                : null}
              {data.indexnow.length === 0 ? (
                <Text size="small" tone="faint">
                  {t('productSearch.prs.indexnow_empty')}
                </Text>
              ) : (
                data.indexnow.map((entry) => (
                  <Row key={`${entry.source_id}-${entry.asked_at}`} wrap gap={8}>
                    <Text size="small" face="mono">
                      {entry.origin}
                    </Text>
                    <Chip state={entry.state === 'refused' ? 'foul' : 'plain'}>
                      {t(indexnowStateWords[entry.state])}
                    </Chip>
                    <Text size="small" tone="dim">
                      {format.dateTime(entry.asked_at)}
                    </Text>
                  </Row>
                ))
              )}
            </Stack>
          </Stack>
        )}
      </Reading>
    </Drawer>
  );
}

export function PullsAndPlanSection({
  productId,
  productKey,
  window,
  range,
  isArchived,
  onDone,
}: {
  productId: string;
  productKey: string;
  window: string;
  range: { readonly from: string; readonly to: string } | null;
  isArchived: boolean;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const archivedReason = isArchived ? t('productSearch.archived.about') : undefined;
  const { clock } = useEngine();
  const go = useGo();
  const [openPr, setOpenPr] = useState<PullRequest | null>(null);

  const pulls = useReadPages(
    'source.pull_request_list',
    { product_id: productId, limit: 50 },
    {
      events: ['placement.*', 'pull_request.*'],
      idOf: (row: PullRequest) => row.placement_id ?? row.draft_id ?? row.title,
    },
  );
  const plan = useRead(
    'plan.get',
    { product_id: productId, surface: 'search', states: ['proposed'] },
    { events: ['plan_item.*', 'decision.*'] },
  );
  const links = useReadPages(
    'metric.earned_link_list',
    {
      product_id: productId,
      window: toMetricWindow(window, range, clock.now().getTime()),
      limit: 50,
    },
    { events: ['placement.*'] },
  );

  const openPrAct = useAct('source.pull_request_open', {
    refresh: ['source.pull_request_list'],
    onDone: () => onDone(t('productSearch.prs.opened')),
  });
  const acceptItem = useAct('plan.item_accept', {
    refresh: ['plan.get'],
    onDone: () => onDone(t('productSearch.plan.accepted')),
  });
  const updateLink = useAct('metric.earned_link_update', {
    refresh: ['metric.earned_link_list'],
    onDone: () => onDone(t('productSearch.links.updated')),
  });

  return (
    <Stack gap={16}>
      <Card level={2} title={t('productSearch.prs.title')} note={t('productSearch.prs.note')}>
        <ActAnswer act={openPrAct} label={t('productSearch.prs.open_pr')} />
        <ListReading read={pulls} empty={<Empty icon="pr">{t('productSearch.prs.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('productSearch.prs.title')}
                rows={items}
                keyOf={(row) => row.placement_id ?? row.draft_id ?? row.title}
                anchorOf={(row) => `pull-request-${row.placement_id ?? row.draft_id ?? row.number ?? 0}`}
                columns={[
                  {
                    key: 'title',
                    head: t('productSearch.prs.pr_title'),
                    cell: (row) => (
                      <Stack gap={2}>
                        <Text weight={600}>{row.title}</Text>
                        {row.number === null ? null : (
                          <Text size="small" face="mono" tone="dim">
                            {`#${row.number}${row.repository ? ` · ${row.repository}` : ''}`}
                          </Text>
                        )}
                      </Stack>
                    ),
                  },
                  {
                    key: 'state',
                    head: t('productSearch.prs.state'),
                    cell: (row) => (
                      <Chip
                        state={
                          row.state === 'merged'
                            ? 'fair'
                            : row.state === 'refused'
                              ? 'foul'
                              : row.state === 'open'
                                ? 'sea'
                                : 'plain'
                        }
                      >
                        {t(prStateWords[row.state])}
                      </Chip>
                    ),
                  },
                  {
                    key: 'files',
                    head: t('productSearch.prs.files'),
                    numeric: true,
                    cell: (row) => (row.files === null ? '—' : format.number(row.files)),
                  },
                  {
                    key: 'actions',
                    head: t('productSearch.actions'),
                    quiet: true,
                    cell: (row) => (
                      <Row wrap gap={6}>
                        <Button
                          label={t('productSearch.prs.open_drawer')}
                          name={t('productSearch.prs.open_drawer_one', { title: row.title })}
                          size="small"
                          onPress={() => setOpenPr(row)}
                          anchor={`pr-details-${row.placement_id ?? row.draft_id ?? 0}`}
                        />
                        {row.draft_id !== null && row.state === 'refused' ? (
                          <ActButton
                            act={openPrAct}
                            input={{ draft_id: row.draft_id }}
                            label={t('productSearch.prs.open_pr')}
                            name={t('productSearch.prs.open_pr_one', { title: row.title })}
                            size="small"
                            disabled={isArchived}
                            reason={archivedReason}
                            elsewhere
                            anchor={`pr-open-${row.draft_id}`}
                          />
                        ) : null}
                        {row.draft_id !== null ? (
                          <Link href={go.to('Draft', { draft: row.draft_id })}>
                            {t('productSearch.open_draft')}
                          </Link>
                        ) : null}
                      </Row>
                    ),
                  },
                ]}
              />
              {pulls.hasMore ? (
                <Button label={t('productSearch.show_more')} onPress={pulls.more} anchor="prs-more" />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      <Card
        level={2}
        title={t('productSearch.plan.title')}
        actions={
          <Button
            label={t('productSearch.open_plan')}
            size="small"
            kind="ghost"
            href={go.to('ProductPlan', { product: productKey })}
          />
        }
      >
        <ActAnswer act={acceptItem} label={t('productSearch.plan.add')} />
        <Reading read={plan}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty icon="compass">{t('productSearch.plan.empty')}</Empty>
            ) : (
              <Stack gap={12}>
                {data.items.map((item) => (
                  <Row key={item.id} justify="spread" wrap gap={12}>
                    <Stack gap={4}>
                      <Text weight={600}>{item.title}</Text>
                      <Text size="small" tone="dim">
                        {item.reason}
                      </Text>
                      <Row wrap gap={6}>
                        {item.route !== null ? <RouteMark route={item.route} /> : null}
                        {item.text_tier !== null ? <TierMark tier={item.text_tier} /> : null}
                      </Row>
                    </Stack>
                    <ActButton
                      act={acceptItem}
                      input={{ item_id: item.id }}
                      label={t('productSearch.plan.add')}
                      name={t('productSearch.plan.add_one', { title: item.title })}
                      size="small"
                      disabled={isArchived}
                      reason={archivedReason}
                      elsewhere
                      anchor={`accept-plan-${item.id}`}
                    />
                  </Row>
                ))}
              </Stack>
            )
          }
        </Reading>
      </Card>

      <Card
        level={2}
        title={t('productSearch.links.title')}
        note={
          links.beside !== null
            ? `${t('productSearch.links.rule')} · ${t('productSearch.links.counts', {
                sites: format.number(links.beside.counts.sites),
                newSites: format.number(links.beside.counts.new_sites),
                links: format.number(links.beside.counts.links),
                mentions: format.number(links.beside.counts.mentions),
              })}`
            : t('productSearch.links.rule')
        }
      >
        <ActAnswer act={updateLink} label={t('productSearch.links.not_ours')} />
        <ListReading read={links} empty={<Empty icon="link">{t('productSearch.links.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('productSearch.links.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `link-${row.id}`}
                columns={[
                  {
                    key: 'from',
                    head: t('productSearch.links.from'),
                    cell: (row) => (
                      <Text size="small" face="mono">
                        {row.from_url}
                      </Text>
                    ),
                  },
                  {
                    key: 'kind',
                    head: t('productSearch.links.kind'),
                    cell: (row) => (
                      <Chip state={row.is_link ? 'fair' : 'watch'}>
                        {row.is_link
                          ? t('productSearch.links.kind_link')
                          : t('productSearch.links.kind_mention')}
                      </Chip>
                    ),
                  },
                  {
                    key: 'visits',
                    head: t('productSearch.links.visits'),
                    numeric: true,
                    cell: (row) => (row.visits === null ? '—' : format.number(row.visits)),
                  },
                  {
                    key: 'actions',
                    head: t('productSearch.actions'),
                    quiet: true,
                    cell: (row) => (
                      <ActButton
                        act={updateLink}
                        input={{ earned_link_id: row.id, about_product: row.about_product === false }}
                        label={
                          row.about_product === false
                            ? t('productSearch.links.is_ours')
                            : t('productSearch.links.not_ours')
                        }
                        name={
                          row.about_product === false
                            ? t('productSearch.links.is_ours_one', { url: row.from_url })
                            : t('productSearch.links.not_ours_one', { url: row.from_url })
                        }
                        size="small"
                        disabled={isArchived}
                        reason={archivedReason}
                        elsewhere
                        anchor={`link-toggle-${row.id}`}
                      />
                    ),
                  },
                ]}
              />
              {links.hasMore ? (
                <Button label={t('productSearch.show_more')} onPress={links.more} anchor="links-more" />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      {openPr === null ? null : (
        <PullRequestDrawer pr={openPr} onClose={() => setOpenPr(null)} onDone={onDone} />
      )}
    </Stack>
  );
}
