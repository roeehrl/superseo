/** ProductOpenSource: `/p/:product/oss`. Chapter 18a section 10.7. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { useEveryPage, useWhyNot } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { MissingNumber, Outside, TierMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Empty,
  Grow,
  Kpis,
  List,
  ListRow,
  MainAside,
  Note,
  PageHead,
  Row,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { Chart } from '@superseo/ui/charts';
import { useState } from 'react';
import {
  type DraftRow,
  InstallPathDialog,
  installStateWords,
  LabelsDialog,
  listingStateWords,
  lookupOf,
  OfProduct,
  ReleaseDraftDialog,
  resultWords,
  type TaskRow,
  taskStateWords,
} from './parts/dialogs.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('ProductOpenSource');

const resultChipState = {
  pass: 'fair',
  fail: 'foul',
  warn: 'watch',
  not_applicable: 'plain',
  could_not_check: 'plain',
} as const;

const releaseTaskKinds = new Set(['oss.release_notes']);

function dayMs(day: string): number {
  return Date.parse(`${day}T00:00:00.000Z`);
}

function gateLabel(
  gate: { state: string; says: string; needs: string | null } | null | undefined,
  metText: string,
  missingText: (missing: string) => string,
): { text: string; tone: 'fair' | 'watch' } | null {
  if (gate === null || gate === undefined) return null;
  if (gate.state === 'open') return { text: metText, tone: 'fair' };
  return { text: missingText(gate.needs ?? gate.says), tone: 'watch' };
}

function OneProduct({ product }: { product: Product }) {
  const { t, format } = useWords();
  const go = useGo();
  const [showRelease, setShowRelease] = useState(false);
  const [labelTask, setLabelTask] = useState<TaskRow | null>(null);
  const [showInstall, setShowInstall] = useState(false);

  const whyNotRelease = useWhyNot('source.release_draft_save');
  const whyNotLabels = useWhyNot('source.label_set');
  const whyNotInstall = useWhyNot('source.install_save');

  const metrics = useRead(
    'metric.query',
    {
      product_id: product.id,
      surface: 'oss',
      window: '28d',
      series: 'day',
      limit: 50,
    },
    { events: ['product.*'] },
  );
  const annotations = useRead(
    'metric.annotation_list',
    { product_id: product.id, limit: 20 },
    { events: ['product.*'] },
  );
  const tasks = useReadPages(
    'task.list',
    { product_id: product.id, engine: 'oss', limit: 50 },
    { events: ['task.*'] },
  );
  const audit = useRead('source.audit_get', { product_id: product.id, engine: 'oss' }, { events: ['run.*'] });
  const findings = useReadPages(
    'source.finding_list',
    { product_id: product.id, engine: 'oss', limit: 50 },
    { events: ['run.*'] },
  );
  const drafts = useReadPages('draft.list', { product_id: product.id, limit: 50 }, { events: ['draft.*'] });
  useEveryPage(drafts);

  const standings = useRead(
    'standing.list',
    { product_id: product.id, kinds: ['reply_api'], states: ['active'], limit: 20 },
    { events: ['standing.*'] },
  );
  const listings = useReadPages(
    'venue.listing_list',
    { product_id: product.id, limit: 50 },
    { events: ['venue.*'] },
  );
  const installs = useReadPages(
    'source.install_list',
    { product_id: product.id, limit: 50 },
    { events: ['product.*'] },
  );

  const startAudit = useAct('source.audit_start', {
    refresh: ['source.audit_get', 'source.finding_list'],
  });
  const openPr = useAct('source.pull_request_open', {
    refresh: ['source.finding_list', 'draft.list'],
  });
  const checkList = useAct('venue.listing_check', {
    refresh: ['venue.listing_list'],
  });

  const metricItems = metrics.state === 'ready' ? metrics.data.items : [];
  const exactMetric = (key: string) => metricItems.find((item) => item.metric === key);
  const starsMetric = exactMetric('github.stars');
  const clonersMetric = exactMetric('github.cloners');
  const visitorsMetric = exactMetric('github.visitors');
  const viewsMetric = exactMetric('github.views');
  const referrersMetric = exactMetric('github.referrers');
  const installsMetric = exactMetric('pkg.downloads');
  const downloadsMetric = exactMetric('github.release_downloads');

  const starsSeries = (starsMetric?.series ?? []).flatMap((point) =>
    point.value === null ? [] : [{ x: dayMs(point.day), y: point.value, hollow: point.is_provisional }],
  );
  const clonersSeries = (clonersMetric?.series ?? []).flatMap((point) =>
    point.value === null ? [] : [{ x: dayMs(point.day), y: point.value, hollow: point.is_provisional }],
  );

  const marks =
    annotations.state === 'ready'
      ? annotations.data.items.map((ann) => ({
          id: ann.id,
          at: dayMs(ann.starts_on),
          label: ann.note || ann.kind,
          tone: 'ink' as const,
        }))
      : [];

  const auditSourceId = audit.state === 'ready' ? (audit.data.audit?.source_id ?? null) : null;
  const auditEstimate = audit.state === 'ready' ? audit.data.estimate.cost_micros : null;
  const hasReplyStanding = standings.state === 'ready' && standings.data.items.length > 0;

  const draftByTask = new Map<string, DraftRow>();
  for (const draft of drafts.items) {
    if (draft.task_id !== null) draftByTask.set(draft.task_id, draft);
  }
  const releaseTasks = tasks.items.filter((task) => releaseTaskKinds.has(task.kind));
  const issueTasks = tasks.items.filter((task) => !releaseTaskKinds.has(task.kind));

  const title =
    starsMetric?.value !== null &&
    starsMetric?.value !== undefined &&
    clonersMetric?.value !== null &&
    clonersMetric?.value !== undefined
      ? t('productOpenSource.title.stars', {
          product: product.name,
          stars: format.number(starsMetric.value),
          cloners: format.number(clonersMetric.value),
        })
      : t('productOpenSource.title.summary', { product: product.name });

  const metText = t('productOpenSource.lists.gate_met');
  const missingText = (missing: string) => t('productOpenSource.lists.gate_missing', { missing });
  const kpiSourceOf = (metric: (typeof metricItems)[number] | undefined) =>
    metric?.last_day !== null && metric?.last_day !== undefined
      ? t('productOpenSource.kpi.as_of', { day: format.day(metric.last_day) })
      : t('productOpenSource.kpi.not_connected');

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('productOpenSource.eyebrow.dated', { product: product.name })}
        title={title}
        sub={t('productOpenSource.sub')}
        actions={
          <>
            <Button
              label={t('productOpenSource.action.readiness')}
              icon="pulse"
              href={go.to('AgentReadiness', { product: product.key })}
              anchor="open-readiness"
            />
            <Button
              label={t('productOpenSource.action.placements')}
              icon="link"
              href={go.to('Placements', { product: product.key })}
              anchor="open-placements"
            />
            <Button
              label={t('productOpenSource.action.approvals')}
              icon="approve"
              href={go.to('Approvals', { product: product.key })}
              anchor="open-approvals"
            />
            <Button
              label={t('productOpenSource.action.connections')}
              icon="plug"
              href={go.to('Connections', {})}
              anchor="open-connections"
            />
          </>
        }
      />

      <Kpis
        items={[
          {
            key: 'stars',
            label: t('productOpenSource.kpi.stars'),
            value:
              starsMetric?.value !== null && starsMetric?.value !== undefined
                ? format.number(starsMetric.value)
                : '–',
            source: kpiSourceOf(starsMetric),
          },
          {
            key: 'cloners',
            label: t('productOpenSource.kpi.cloners'),
            value:
              clonersMetric?.value !== null && clonersMetric?.value !== undefined
                ? format.number(clonersMetric.value)
                : '–',
            source: kpiSourceOf(clonersMetric),
          },
          {
            key: 'visitors',
            label: t('productOpenSource.kpi.visitors'),
            value:
              visitorsMetric?.value !== null && visitorsMetric?.value !== undefined
                ? format.number(visitorsMetric.value)
                : '–',
            source: kpiSourceOf(visitorsMetric),
          },
          {
            key: 'views',
            label: t('productOpenSource.kpi.views'),
            value:
              viewsMetric?.value !== null && viewsMetric?.value !== undefined
                ? format.number(viewsMetric.value)
                : '–',
            source: kpiSourceOf(viewsMetric),
          },
          {
            key: 'installs',
            label: t('productOpenSource.kpi.installs'),
            value:
              installsMetric?.value !== null && installsMetric?.value !== undefined
                ? format.number(installsMetric.value)
                : '–',
            source: kpiSourceOf(installsMetric),
          },
          {
            key: 'downloads',
            label: t('productOpenSource.kpi.downloads'),
            value:
              downloadsMetric?.value !== null && downloadsMetric?.value !== undefined
                ? format.number(downloadsMetric.value)
                : '–',
            source: kpiSourceOf(downloadsMetric),
          },
        ]}
      />

      <MainAside
        width="wide"
        aside={
          <Card
            title={t('productOpenSource.release.title')}
            level={2}
            anchor="release"
            actions={
              <Button
                label={t('productOpenSource.release.notes_action')}
                size="small"
                disabled={whyNotRelease !== null}
                reason={whyNotRelease ?? undefined}
                onPress={() => setShowRelease(true)}
                anchor="open-release-draft"
              />
            }
          >
            <ListReading
              read={tasks}
              empty={<Empty icon="tag">{t('productOpenSource.release.empty')}</Empty>}
            >
              {() =>
                releaseTasks.length === 0 ? (
                  <Empty icon="tag">{t('productOpenSource.release.empty')}</Empty>
                ) : (
                  <List label={t('productOpenSource.release.title')}>
                    {releaseTasks.map((task) => {
                      const draft = draftByTask.get(task.id);
                      const stateWord = lookupOf(taskStateWords, task.state);
                      const stateLabel = stateWord !== undefined ? t(stateWord) : task.state;
                      return (
                        <ListRow
                          key={task.id}
                          title={task.title}
                          meta={
                            <Row wrap gap={6}>
                              <Chip state={task.state === 'done' ? 'fair' : 'plain'}>{stateLabel}</Chip>
                              {task.due_date !== null ? (
                                <Text size="small" tone="dim">
                                  {format.day(task.due_date)}
                                </Text>
                              ) : null}
                            </Row>
                          }
                          trail={
                            draft !== undefined ? (
                              <Button
                                label={t('productOpenSource.action.review_draft')}
                                size="small"
                                kind="ghost"
                                href={go.to('Draft', { draft: draft.id })}
                              />
                            ) : undefined
                          }
                        />
                      );
                    })}
                  </List>
                )
              }
            </ListReading>
          </Card>
        }
      >
        <Card title={t('productOpenSource.chart.stars_title')} level={2} anchor="stars">
          <Chart
            label={t('productOpenSource.chart.stars_label', { product: product.name })}
            series={[
              {
                id: 'stars',
                label: t('productOpenSource.chart.stars_series'),
                kind: 'line',
                tone: 'ours',
                values: starsSeries,
              },
            ]}
            marks={marks}
            x={{ format: (ms) => format.day(new Date(ms).toISOString().slice(0, 10)) }}
            y={{ format: (v) => format.number(v), whole: true }}
            words={{
              at: t('productOpenSource.chart.stars_at'),
              gap: t('productOpenSource.chart.stars_gap'),
              noted: t('productOpenSource.chart.stars_noted'),
            }}
            none={{
              says: t('productOpenSource.chart.stars_none'),
              why: t('productOpenSource.chart.stars_none_why'),
              close: {
                label: t('productOpenSource.kpi.not_connected_close'),
                href: go.to('Connections', {}),
              },
            }}
            survey={{
              from: [
                {
                  source: t('productOpenSource.chart.source_github'),
                  date: starsMetric?.last_day ? format.day(starsMetric.last_day) : undefined,
                },
              ],
            }}
            form="drawing"
          />
        </Card>
      </MainAside>

      <Card title={t('productOpenSource.chart.traffic_title')} level={2} anchor="traffic">
        <Stack gap={16}>
          {clonersMetric === undefined || clonersMetric.value === null ? (
            <MissingNumber
              gone={{
                gap: 'not_connected',
                why: t('productOpenSource.kpi.not_connected_why'),
                connection: true,
              }}
            />
          ) : (
            <Chart
              label={t('productOpenSource.chart.traffic_label', { product: product.name })}
              series={[
                {
                  id: 'cloners',
                  label: t('productOpenSource.chart.traffic_series'),
                  kind: 'bar',
                  tone: 'ink',
                  values: clonersSeries,
                },
              ]}
              x={{ format: (ms) => format.day(new Date(ms).toISOString().slice(0, 10)) }}
              y={{ format: (v) => format.number(v), whole: true }}
              words={{
                at: t('productOpenSource.chart.stars_at'),
                gap: t('productOpenSource.chart.stars_gap'),
              }}
              none={{
                says: t('productOpenSource.chart.traffic_none'),
                why: t('productOpenSource.chart.traffic_none_why'),
                close: {
                  label: t('productOpenSource.kpi.not_connected_close'),
                  href: go.to('Connections', {}),
                },
              }}
              survey={{
                from: [
                  {
                    source: t('productOpenSource.chart.source_traffic'),
                    date: clonersMetric.last_day ? format.day(clonersMetric.last_day) : undefined,
                  },
                ],
              }}
              form="drawing"
            />
          )}
          <Stack gap={6}>
            <Text size="small" weight={600}>
              {t('productOpenSource.chart.referrers_title')}
            </Text>
            {referrersMetric === undefined || referrersMetric.value === null ? (
              <Text size="small" tone="dim">
                {referrersMetric === undefined
                  ? t('productOpenSource.kpi.not_connected')
                  : t('productOpenSource.chart.referrers_empty')}
              </Text>
            ) : (
              <Text size="small">
                {t('productOpenSource.chart.referrers_value', {
                  value: format.number(referrersMetric.value),
                })}
              </Text>
            )}
          </Stack>
        </Stack>
      </Card>

      <Card
        title={t('productOpenSource.health.title')}
        level={2}
        note={
          audit.state === 'ready' && audit.data.audit !== null
            ? t('productOpenSource.health.counts', {
                pass: audit.data.audit.counts.pass,
                warn: audit.data.audit.counts.warn,
                fail: audit.data.audit.counts.fail,
              })
            : undefined
        }
        actions={
          <Row wrap gap={8}>
            {auditSourceId !== null ? (
              <ActButton
                act={startAudit}
                input={{ source_id: auditSourceId, engine: 'oss' }}
                label={
                  auditEstimate !== null
                    ? t('productOpenSource.action.run_audit_cost', { cost: format.money(auditEstimate) })
                    : t('productOpenSource.action.run_audit')
                }
                size="small"
                anchor="run-audit"
                elsewhere
              />
            ) : null}
            {audit.state === 'ready' && audit.data.audit?.run_id ? (
              <Button
                label={t('productOpenSource.action.show_work')}
                size="small"
                kind="ghost"
                href={go.to('RunDetail', { run: audit.data.audit.run_id })}
              />
            ) : null}
          </Row>
        }
      >
        <ActAnswer
          act={startAudit}
          label={t('productOpenSource.action.run_audit')}
          done={t('productOpenSource.health.audit_started')}
        />
        <ActAnswer
          act={openPr}
          label={t('productOpenSource.action.open_pr')}
          done={t('productOpenSource.health.pr_opened')}
        />
        <ListReading
          read={findings}
          empty={<Empty icon="shield">{t('productOpenSource.health.empty')}</Empty>}
        >
          {(items) => (
            <List label={t('productOpenSource.health.title')}>
              {items.map((finding) => {
                const matchingDraft = finding.task_id !== null ? draftByTask.get(finding.task_id) : undefined;
                const findingOutside = findings.outside.filter(
                  (entry) =>
                    entry.source.startsWith(`finding ${finding.id}`) ||
                    entry.source === `finding:${finding.id}`,
                );
                return (
                  <ListRow
                    key={finding.id}
                    anchor={`finding-${finding.id}`}
                    title={finding.what}
                    meta={
                      <Row wrap gap={6}>
                        <Chip state={resultChipState[finding.result]}>{t(resultWords[finding.result])}</Chip>
                        {finding.address !== null ? (
                          <Text size="small" face="mono" tone="dim">
                            {finding.address}
                          </Text>
                        ) : null}
                        {finding.pull_request !== null ? (
                          <Chip state="sea">
                            {t('productOpenSource.health.pr_number', { number: finding.pull_request.number })}
                          </Chip>
                        ) : null}
                      </Row>
                    }
                    trail={
                      matchingDraft !== undefined ? (
                        <Row wrap gap={6}>
                          <Button
                            label={t('productOpenSource.action.review_draft')}
                            size="small"
                            kind="ghost"
                            href={go.to('Draft', { draft: matchingDraft.id })}
                          />
                          <ActButton
                            act={openPr}
                            input={{ draft_id: matchingDraft.id }}
                            label={t('productOpenSource.action.open_pr')}
                            size="small"
                            anchor={`open-pr-${finding.id}`}
                            elsewhere
                          />
                        </Row>
                      ) : undefined
                    }
                  >
                    {findingOutside.map((entry, idx) => (
                      <Outside key={`${entry.source}-${idx}`} text={entry} short />
                    ))}
                  </ListRow>
                );
              })}
            </List>
          )}
        </ListReading>
      </Card>

      <MainAside
        width="wide"
        aside={
          <Card
            title={t('productOpenSource.lists.title')}
            level={2}
            actions={
              <Button
                label={t('productOpenSource.action.add_install')}
                size="small"
                disabled={whyNotInstall !== null}
                reason={whyNotInstall ?? undefined}
                onPress={() => setShowInstall(true)}
                anchor="add-install"
              />
            }
          >
            <ActAnswer
              act={checkList}
              label={t('productOpenSource.action.check_list')}
              done={t('productOpenSource.lists.checked')}
            />
            <Stack gap={16}>
              <Stack gap={8}>
                <Text size="small" weight={600}>
                  {t('productOpenSource.lists.curated_heading')}
                </Text>
                <ListReading
                  read={listings}
                  empty={
                    <Text size="small" tone="dim">
                      {t('productOpenSource.lists.empty_lists')}
                    </Text>
                  }
                >
                  {(items) => (
                    <List label={t('productOpenSource.lists.curated_heading')}>
                      {items.map((listing) => {
                        const gate = gateLabel(listing.gate, metText, missingText);
                        const stateWord = lookupOf(listingStateWords, listing.state);
                        const stateLabel = stateWord !== undefined ? t(stateWord) : listing.state;
                        const listingOutside = listings.outside.filter((entry) =>
                          entry.source.startsWith(`venue_listing:${listing.id}#`),
                        );
                        return (
                          <ListRow
                            key={listing.id}
                            anchor={`list-${listing.id}`}
                            title={listing.venue.name}
                            meta={
                              <Stack gap={4}>
                                <Row wrap gap={6}>
                                  <Chip state="plain">{stateLabel}</Chip>
                                  {gate !== null ? <Chip state={gate.tone}>{gate.text}</Chip> : null}
                                  {listing.is_outdated ? (
                                    <Chip state="watch">{t('productOpenSource.lists.outdated')}</Chip>
                                  ) : null}
                                </Row>
                                {listing.rule !== null ? (
                                  <Text size="small" tone="dim">
                                    {t('productOpenSource.lists.rule', { rule: listing.rule })}
                                  </Text>
                                ) : null}
                              </Stack>
                            }
                            trail={
                              <ActButton
                                act={checkList}
                                input={{ listing_id: listing.id }}
                                label={t('productOpenSource.action.check_list')}
                                size="small"
                                anchor={`check-list-${listing.id}`}
                                elsewhere
                              />
                            }
                          >
                            {listingOutside.map((entry, idx) => (
                              <Outside key={`${entry.source}-${idx}`} text={entry} short />
                            ))}
                          </ListRow>
                        );
                      })}
                    </List>
                  )}
                </ListReading>
              </Stack>

              <Stack gap={8}>
                <Text size="small" weight={600}>
                  {t('productOpenSource.lists.installs_heading')}
                </Text>
                <ListReading
                  read={installs}
                  empty={
                    <Text size="small" tone="dim">
                      {t('productOpenSource.lists.empty_installs')}
                    </Text>
                  }
                >
                  {(items) => (
                    <List label={t('productOpenSource.lists.installs_heading')}>
                      {items.map((inst) => {
                        const gate = gateLabel(inst.gate, metText, missingText);
                        const stateWord = lookupOf(installStateWords, inst.state);
                        const stateLabel = stateWord !== undefined ? t(stateWord) : inst.state;
                        const installOutside = installs.outside.filter(
                          (entry) =>
                            entry.source.startsWith(`Install path ${inst.id} `) ||
                            entry.source.startsWith(`install_path:${inst.id}`),
                        );
                        return (
                          <ListRow
                            key={inst.id}
                            title={inst.name}
                            meta={
                              <Stack gap={4}>
                                <Row wrap gap={6}>
                                  <Chip state="plain">{stateLabel}</Chip>
                                  {gate !== null ? <Chip state={gate.tone}>{gate.text}</Chip> : null}
                                </Row>
                                {inst.rule !== null ? (
                                  <Text size="small" tone="dim">
                                    {t('productOpenSource.lists.rule', { rule: inst.rule })}
                                  </Text>
                                ) : null}
                                {inst.install_line !== '' ? (
                                  <Text size="small" face="mono" tone="dim">
                                    {inst.install_line}
                                  </Text>
                                ) : null}
                              </Stack>
                            }
                          >
                            {installOutside.map((entry, idx) => (
                              <Outside key={`${entry.source}-${idx}`} text={entry} short />
                            ))}
                          </ListRow>
                        );
                      })}
                    </List>
                  )}
                </ListReading>
              </Stack>
            </Stack>
          </Card>
        }
      >
        <Card
          title={t('productOpenSource.issues.title')}
          level={2}
          body="flush"
          actions={
            <Button
              label={t('productOpenSource.action.inbox')}
              size="small"
              kind="ghost"
              href={go.to('Inbox', { product: product.key })}
            />
          }
          footer={
            <Row wrap gap={8}>
              <Text size="small" tone="dim">
                {hasReplyStanding
                  ? t('productOpenSource.issues.standing_yes')
                  : t('productOpenSource.issues.standing_no')}
              </Text>
              <Grow />
              <Button
                label={t('productOpenSource.action.standing')}
                size="small"
                kind="ghost"
                href={go.to('StandingApprovals', { product: product.key })}
              />
            </Row>
          }
        >
          <ListReading read={tasks} empty={<Empty icon="chat">{t('productOpenSource.issues.empty')}</Empty>}>
            {() =>
              issueTasks.length === 0 ? (
                <Empty icon="chat">{t('productOpenSource.issues.empty')}</Empty>
              ) : (
                <Table
                  label={t('productOpenSource.issues.title')}
                  rows={issueTasks}
                  keyOf={(row) => row.id}
                  anchorOf={(row) => `issue-${row.id}`}
                  columns={[
                    {
                      key: 'item',
                      head: t('productOpenSource.issues.col_item'),
                      text: (row) => row.title,
                      cell: (row) => (
                        <Stack gap={4}>
                          <Text size="small" weight={600}>
                            {row.title}
                          </Text>
                          {row.text_tier !== null ? <TierMark tier={row.text_tier} /> : null}
                        </Stack>
                      ),
                    },
                    {
                      key: 'state',
                      head: t('productOpenSource.issues.col_state'),
                      text: (row) => {
                        const w = lookupOf(taskStateWords, row.state);
                        return w !== undefined ? t(w) : row.state;
                      },
                      cell: (row) => {
                        const w = lookupOf(taskStateWords, row.state);
                        return <Chip state="plain">{w !== undefined ? t(w) : row.state}</Chip>;
                      },
                    },
                    {
                      key: 'next',
                      head: t('productOpenSource.issues.col_next'),
                      quiet: true,
                      cell: (row) => {
                        const draft = draftByTask.get(row.id);
                        return (
                          <Row wrap gap={4}>
                            {draft !== undefined ? (
                              <Button
                                label={
                                  draft.kind === 'brief'
                                    ? t('productOpenSource.action.open_brief')
                                    : t('productOpenSource.action.review_draft')
                                }
                                size="small"
                                href={go.to(draft.kind === 'brief' ? 'Brief' : 'Draft', {
                                  draft: draft.id,
                                })}
                              />
                            ) : null}
                            {row.kind === 'oss.first_issues' ? (
                              <Button
                                label={t('productOpenSource.action.set_labels')}
                                size="small"
                                kind="ghost"
                                disabled={whyNotLabels !== null}
                                reason={whyNotLabels ?? undefined}
                                onPress={() => setLabelTask(row)}
                                anchor={`set-labels-${row.id}`}
                              />
                            ) : null}
                          </Row>
                        );
                      },
                    },
                  ]}
                />
              )
            }
          </ListReading>
        </Card>
      </MainAside>

      <Note state="fair" icon="shieldok" title={t('productOpenSource.standing.note')} />

      {showRelease ? (
        <ReleaseDraftDialog drafts={drafts.items} onClose={() => setShowRelease(false)} />
      ) : null}
      {labelTask !== null ? <LabelsDialog task={labelTask} onClose={() => setLabelTask(null)} /> : null}
      {showInstall ? (
        <InstallPathDialog productId={product.id} onClose={() => setShowInstall(false)} />
      ) : null}
    </Stack>
  );
}

function ProductOpenSource() {
  const { t } = useWords();
  const [{ product }] = useParams();
  const go = useGo();
  return (
    <OfProduct
      address={product}
      title={t('screen.ProductOpenSource')}
      gone={{
        says: t('productOpenSource.gone', { product }),
        action: t('productOpenSource.all_products'),
        href: go.to('Products', {}),
      }}
    >
      {(one) => <OneProduct key={one.id} product={one} />}
    </OfProduct>
  );
}

export default defineScreen('ProductOpenSource', {
  Component: ProductOpenSource,
  title: (t) => t('screen.ProductOpenSource'),
});
