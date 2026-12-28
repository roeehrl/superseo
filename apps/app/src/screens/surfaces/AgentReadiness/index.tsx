/** Agent readiness: `/p/:product/answers/readiness`. Chapter 18a section 10.5. */
import { LevelPlaceholder, ListReading, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Drawer,
  Empty,
  Facts,
  Link,
  Note,
  PageHead,
  Progress,
  Row,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { Sounding } from '@superseo/ui/charts';
import { useState } from 'react';
import { AddInstallPathDialog, StartTrialDialog } from './parts/dialogs.tsx';
import {
  installKindWords,
  installStateWords,
  OfProduct,
  prStateWords,
  trialKindWords,
  trialResultWords,
  trialStateWords,
  useTold,
} from './parts/shared.tsx';

const { useRead, useReadPages, useParams, useGo } = screenHooks('AgentReadiness');

function TrialDrawer({ trialId, onClose }: { trialId: string; onClose: () => void }) {
  const { t, format } = useWords();
  const go = useGo();
  const detail = useRead('source.trial_get', { trial_id: trialId }, { events: ['run.*'] });
  return (
    <Drawer
      open
      title={t('agentReadiness.trials.drawer_title')}
      closeLabel={t('agentReadiness.close')}
      onClose={onClose}
      anchor="trial-drawer"
    >
      <Reading read={detail}>
        {(data) => {
          const withheld = detail.placeholder.filter(
            (p) => p.subject === 'run_trace' || p.subject.startsWith('trial'),
          );
          return (
            <Stack gap={16}>
              <Facts
                items={[
                  { key: 'agent', term: t('agentReadiness.trials.agent'), value: data.agent },
                  { key: 'kind', term: t('agentReadiness.trials.kind'), value: t(trialKindWords[data.kind]) },
                  ...(data.model !== ''
                    ? [{ key: 'model', term: t('agentReadiness.trials.model'), value: data.model }]
                    : []),
                  {
                    key: 'state',
                    term: t('agentReadiness.trials.state'),
                    value: t(trialStateWords[data.state]),
                  },
                  {
                    key: 'result',
                    term: t('agentReadiness.trials.result'),
                    value: data.result !== null ? t(trialResultWords[data.result]) : '—',
                  },
                  {
                    key: 'cost',
                    term: t('agentReadiness.trials.cost'),
                    value: format.money(data.cost_micros),
                  },
                  ...(data.transcript_file_id !== null
                    ? [
                        {
                          key: 'transcript',
                          term: t('agentReadiness.trials.transcript_file'),
                          value: data.transcript_file_id,
                        },
                      ]
                    : []),
                ]}
              />
              <Stack gap={4}>
                <Text weight={600}>{t('agentReadiness.trials.instruction')}</Text>
                <Text size="small">{data.instruction}</Text>
              </Stack>
              {data.check_command !== null && data.check_command !== '' ? (
                <Stack gap={4}>
                  <Text weight={600}>{t('agentReadiness.trials.check_command')}</Text>
                  <Text size="small" face="mono">
                    {data.check_command}
                  </Text>
                </Stack>
              ) : null}
              {data.state === 'failed' ? (
                <Note state="watch" title={t('agentReadiness.trials.failed_note')}>
                  {data.failed_reason !== null ? <Text size="small">{data.failed_reason}</Text> : null}
                </Note>
              ) : null}
              {data.result === 'stopped' && data.stopped_at !== null ? (
                <Note state="foul" title={t('agentReadiness.trials.stopped_note')}>
                  <Text size="small">{data.stopped_at}</Text>
                </Note>
              ) : null}
              {withheld.map((hidden) => (
                <LevelPlaceholder key={hidden.subject} hidden={hidden} />
              ))}
              {data.run_id !== null ? (
                <Row>
                  <Button
                    label={t('agentReadiness.open_run')}
                    href={go.to('RunDetail', { run: data.run_id })}
                    anchor="open-trial-run"
                  />
                </Row>
              ) : null}
            </Stack>
          );
        }}
      </Reading>
    </Drawer>
  );
}

function ReadinessView({ product }: { product: Product }) {
  const { t, format } = useWords();
  const go = useGo();
  const [told, tell] = useTold();
  const [addingPath, setAddingPath] = useState(false);
  const [startingTrial, setStartingTrial] = useState(false);
  const [openTrialId, setOpenTrialId] = useState<string | null>(null);

  const trials = useReadPages(
    'source.trial_list',
    { product_id: product.id, limit: 50 },
    { events: ['run.*'] },
  );
  const allTrialsLoaded = useEveryPage(trials);
  const paths = useReadPages(
    'source.install_list',
    { product_id: product.id, limit: 50 },
    { events: ['run.*', 'placement.*'] },
  );
  const pulls = useReadPages(
    'source.pull_request_list',
    { product_id: product.id, limit: 50 },
    {
      events: ['placement.*', 'pull_request.*'],
      idOf: (row: { placement_id: string | null; draft_id: string | null; title: string }) =>
        row.placement_id ?? row.draft_id ?? row.title,
    },
  );
  const fetches = useRead(
    'metric.query',
    { product_id: product.id, surface: 'answers', window: '28d', limit: 20 },
    { events: ['round.*'] },
  );
  const resultWords = {
    pass: 'agentReadiness.oss_checks.result.pass',
    fail: 'agentReadiness.oss_checks.result.fail',
    warn: 'agentReadiness.oss_checks.result.warn',
    not_applicable: 'agentReadiness.oss_checks.result.not_applicable',
    could_not_check: 'agentReadiness.oss_checks.result.could_not_check',
  } as const;
  const labelForResult = (result: string) =>
    Object.hasOwn(resultWords, result) ? t(resultWords[result as keyof typeof resultWords]) : result;
  const isArchived = product.state === 'archived';
  const archivedReason = isArchived ? t('agentReadiness.archived.about') : undefined;
  const share = useRead(
    'sample.share',
    { product_id: product.id, window: '28d', by: 'engine' },
    { events: ['round.*'] },
  );
  const promptShares = useRead(
    'sample.share',
    { product_id: product.id, window: '28d', by: 'prompt' },
    { events: ['round.*'] },
  );
  const answersAudit = useRead(
    'source.audit_get',
    { product_id: product.id, engine: 'answers' },
    { events: ['run.*'] },
  );
  const answersFindings = useReadPages(
    'source.finding_list',
    { product_id: product.id, engine: 'answers', limit: 50 },
    { events: ['run.*'] },
  );
  const ossFindings = useReadPages(
    'source.finding_list',
    { product_id: product.id, engine: 'oss', limit: 50 },
    { events: ['run.*'] },
  );
  const listings = useReadPages(
    'venue.listing_list',
    { product_id: product.id, limit: 50 },
    { events: ['venue.*'] },
  );

  const finished = trials.items.filter((tr) => tr.state === 'finished');
  const succeeded = finished.filter((tr) => tr.result === 'succeeded').length;
  const title =
    allTrialsLoaded && finished.length > 0
      ? t('agentReadiness.title.counts', {
          succeeded: format.number(succeeded),
          total: format.number(finished.length),
          product: product.name,
        })
      : t('agentReadiness.title.default', { product: product.name });

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('agentReadiness.eyebrow', { product: product.name })}
        title={title}
        sub={t('agentReadiness.sub')}
        actions={
          <>
            <Button
              label={t('agentReadiness.open_oss')}
              kind="ghost"
              href={go.to('ProductOpenSource', { product: product.key })}
            />
            <Button
              label={t('agentReadiness.run_test')}
              icon="refresh"
              disabled={isArchived}
              reason={archivedReason}
              kind="ink"
              onPress={() => setStartingTrial(true)}
              anchor="start-trial"
            />
          </>
        }
      />
      {told}
      {isArchived ? (
        <Note state="watch" title={t('agentReadiness.archived.title')} anchor="archived-readonly">
          {t('agentReadiness.archived.about')}
        </Note>
      ) : null}

      <Row wrap gap={8} anchor="answers-subtabs">
        <Button
          label={t('agentReadiness.tabs.visibility')}
          size="small"
          kind="ghost"
          href={go.to('ProductAIAnswers', { product: product.key })}
        />
        <Button
          label={t('agentReadiness.tabs.prompts')}
          size="small"
          kind="ghost"
          href={go.to('AnswerPrompt', { product: product.key })}
        />
        <Button
          label={t('agentReadiness.tabs.sources')}
          size="small"
          kind="ghost"
          href={go.to('AnswerSources', { product: product.key })}
        />
        <Button
          label={t('agentReadiness.tabs.readiness')}
          size="small"
          kind="ink"
          href={go.to('AgentReadiness', { product: product.key })}
        />
      </Row>

      <Card
        level={2}
        title={t('agentReadiness.paths.title')}
        actions={
          <Button
            label={t('agentReadiness.paths.add')}
            icon="plus"
            size="small"
            disabled={isArchived}
            reason={archivedReason}
            onPress={() => setAddingPath(true)}
            anchor="add-install-path"
          />
        }
      >
        <ListReading read={paths} empty={<Empty icon="code">{t('agentReadiness.paths.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('agentReadiness.paths.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `path-${row.id}`}
                columns={[
                  {
                    key: 'name',
                    head: t('agentReadiness.paths.name'),
                    cell: (row) => (
                      <Stack gap={2}>
                        <Text weight={600}>{row.name}</Text>
                        {row.install_line !== '' ? (
                          <Text size="small" face="mono" tone="dim">
                            {row.install_line}
                          </Text>
                        ) : null}
                      </Stack>
                    ),
                  },
                  {
                    key: 'kind',
                    head: t('agentReadiness.paths.kind'),
                    cell: (row) => t(installKindWords[row.kind]),
                  },
                  {
                    key: 'state',
                    head: t('agentReadiness.paths.state'),
                    cell: (row) => (
                      <Chip
                        state={row.state === 'live' ? 'fair' : row.state === 'planned' ? 'plain' : 'watch'}
                      >
                        {t(installStateWords[row.state])}
                      </Chip>
                    ),
                  },
                  {
                    key: 'rule',
                    head: t('agentReadiness.paths.rule'),
                    cell: (row) => (
                      <Stack gap={2}>
                        {row.rule !== null ? (
                          <Text size="small" tone="dim">
                            {row.rule}
                          </Text>
                        ) : (
                          <Text size="small" tone="faint">
                            —
                          </Text>
                        )}
                        {row.gate !== null && row.gate.state !== 'open' ? (
                          <Chip state="watch">
                            {row.gate.state === 'blocked_until' && row.gate.opens_on !== null
                              ? t('agentReadiness.paths.gate_blocked_until', {
                                  day: format.day(row.gate.opens_on),
                                })
                              : row.gate.state === 'blocked_on' && row.gate.needs !== null
                                ? t('agentReadiness.paths.gate_blocked_on', { needs: row.gate.needs })
                                : t('agentReadiness.paths.gate_unknown')}
                          </Chip>
                        ) : null}
                      </Stack>
                    ),
                  },
                  {
                    key: 'test',
                    head: t('agentReadiness.paths.check'),
                    cell: (row) =>
                      row.last_test === null ? (
                        <Text size="small" tone="faint">
                          {t('agentReadiness.paths.not_run')}
                        </Text>
                      ) : (
                        <Row wrap gap={4}>
                          {row.last_test.systems.map((sys, idx) => (
                            <Chip
                              key={sys.system}
                              state={sys.result === 'passed' ? 'fair' : 'foul'}
                              anchor={`step-${row.id}-${idx + 1}`}
                            >
                              {`${sys.system} · ${sys.result === 'passed' ? t('agentReadiness.paths.passed') : t('agentReadiness.paths.failed')}`}
                            </Chip>
                          ))}
                        </Row>
                      ),
                  },
                ]}
              />
              {paths.hasMore ? (
                <Button label={t('agentReadiness.show_more')} onPress={paths.more} anchor="paths-more" />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      <Card level={2} title={t('agentReadiness.trials.title')}>
        <ListReading read={trials} empty={<Empty icon="pulse">{t('agentReadiness.trials.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('agentReadiness.trials.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `trial-${row.id}`}
                columns={[
                  { key: 'agent', head: t('agentReadiness.trials.agent'), cell: (row) => row.agent },
                  {
                    key: 'state',
                    head: t('agentReadiness.trials.state'),
                    cell: (row) => (
                      <Chip
                        state={
                          row.state === 'failed'
                            ? 'watch'
                            : row.result === 'succeeded' || row.result === 'picked'
                              ? 'fair'
                              : row.result === 'stopped'
                                ? 'foul'
                                : 'sea'
                        }
                      >
                        {row.state === 'finished' && row.result !== null
                          ? t(trialResultWords[row.result])
                          : t(trialStateWords[row.state])}
                      </Chip>
                    ),
                  },
                  {
                    key: 'stopped_at',
                    head: t('agentReadiness.trials.failed_or_stopped'),
                    cell: (row) =>
                      row.state === 'failed'
                        ? (row.failed_reason ?? t('agentReadiness.trials.failed_note'))
                        : (row.stopped_at ?? '—'),
                  },
                  {
                    key: 'cost',
                    head: t('agentReadiness.trials.cost'),
                    numeric: true,
                    cell: (row) => format.money(row.cost_micros),
                  },
                  {
                    key: 'actions',
                    head: t('agentReadiness.actions'),
                    quiet: true,
                    cell: (row) => (
                      <Button
                        label={t('agentReadiness.trials.details')}
                        name={t('agentReadiness.trials.details_one', { agent: row.agent })}
                        size="small"
                        onPress={() => setOpenTrialId(row.id)}
                        anchor={`trial-open-${row.id}`}
                      />
                    ),
                  },
                ]}
              />
              {trials.hasMore ? (
                <Button label={t('agentReadiness.show_more')} onPress={trials.more} anchor="trials-more" />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      <Card level={2} title={t('agentReadiness.fetches.title')}>
        <Reading read={fetches}>
          {(data) => {
            const seen = new Set<string>();
            const rows = data.items
              .map((row) => {
                const dimParts = Object.entries(row.dimensions)
                  .filter(([, val]) => val !== null && val !== '')
                  .map(([, val]) => String(val));
                const baseLabel = dimParts.length > 0 ? `${row.name} — ${dimParts.join(' · ')}` : row.name;
                return { row, baseLabel };
              })
              .filter(({ row, baseLabel }) => {
                const dedupeKey = `${row.metric}|${baseLabel}|${row.value ?? row.state}`;
                if (seen.has(dedupeKey)) return false;
                seen.add(dedupeKey);
                return true;
              });
            return rows.length === 0 ? (
              <Empty icon="search">{t('agentReadiness.fetches.empty')}</Empty>
            ) : (
              <Table
                label={t('agentReadiness.fetches.title')}
                rows={rows}
                keyOf={({ row }) => row.lineage}
                columns={[
                  {
                    key: 'name',
                    head: t('agentReadiness.fetches.metric'),
                    share: 2.5,
                    cell: ({ baseLabel }) => <Text size="small">{baseLabel}</Text>,
                  },
                  {
                    key: 'value',
                    head: t('agentReadiness.fetches.value'),
                    numeric: true,
                    share: 1,
                    cell: ({ row }) =>
                      row.value !== null ? (
                        <Text size="small" face="mono">
                          {format.number(row.value)}
                        </Text>
                      ) : row.state === 'not_connected' ? (
                        <Text size="small" tone="faint">
                          {t('agentReadiness.fetches.not_connected')}
                        </Text>
                      ) : (
                        <Text size="small" tone="faint">
                          {t('agentReadiness.fetches.not_in_yet')}
                        </Text>
                      ),
                  },
                ]}
              />
            );
          }}
        </Reading>
      </Card>

      <Card
        level={2}
        title={t('agentReadiness.share.title')}
        actions={
          <Button
            label={t('agentReadiness.open_prompts')}
            size="small"
            kind="ghost"
            href={go.to('AnswerPrompt', { product: product.key })}
          />
        }
      >
        <Stack gap={16}>
          <Reading read={share}>
            {(data) =>
              data.items.length === 0 ? (
                <Empty icon="sounding">{t('agentReadiness.share.empty')}</Empty>
              ) : (
                <Stack gap={12}>
                  {data.items.map((item) => {
                    const ratio = item.base > 0 ? Math.max(0, Math.min(1, item.count / item.base)) : 0;
                    return (
                      <Stack key={item.engine ?? 'pooled'} gap={4}>
                        <Text weight={600}>{item.engine_name ?? item.name}</Text>
                        {item.value === null ? (
                          <Stack gap={4}>
                            <Progress
                              label={t('agentReadiness.share.label', {
                                engine: item.engine_name ?? item.name,
                                count: item.count,
                                base: format.number(item.base),
                              })}
                              share={ratio}
                              value={
                                item.base > 0
                                  ? t('agentReadiness.share.count_of_base', {
                                      count: item.count,
                                      base: format.number(item.base),
                                    })
                                  : '—'
                              }
                              state="plain"
                            />
                            <Text size="small" tone="dim">
                              {item.thin_cells > 0
                                ? t('agentReadiness.share.thin_cells', {
                                    count: item.count,
                                    base: format.number(item.base),
                                    cells: format.number(item.thin_cells),
                                  })
                                : t('agentReadiness.share.thin', {
                                    count: item.count,
                                    base: format.number(item.base),
                                  })}
                            </Text>
                          </Stack>
                        ) : (
                          <Sounding
                            value={item.value}
                            low={item.low ?? undefined}
                            high={item.high ?? undefined}
                            says={format.percent(item.value)}
                            label={t('agentReadiness.share.label', {
                              engine: item.engine_name ?? item.name,
                              count: item.count,
                              base: format.number(item.base),
                            })}
                          />
                        )}
                      </Stack>
                    );
                  })}
                </Stack>
              )
            }
          </Reading>
          {(() => {
            const promptRows =
              promptShares.state === 'ready'
                ? promptShares.data.items.filter(
                    (item): item is typeof item & { prompt_id: string } => item.prompt_id !== null,
                  )
                : [];
            if (promptRows.length === 0) return null;
            return (
              <Stack gap={8}>
                <Text size="small" weight={600}>
                  {t('agentReadiness.share.matrix_title')}
                </Text>
                <Table
                  label={t('agentReadiness.share.matrix_title')}
                  rows={promptRows}
                  keyOf={(row) => `${row.prompt_id}-${row.engine ?? 'pooled'}`}
                  columns={[
                    {
                      key: 'prompt',
                      head: t('agentReadiness.share.col_prompt'),
                      share: 2.4,
                      cell: (row) => (
                        <Link href={go.to('AnswerPrompt', { product: product.key, prompt: row.prompt_id })}>
                          {row.name}
                        </Link>
                      ),
                    },
                    {
                      key: 'share',
                      head: t('agentReadiness.share.col_share'),
                      share: 1.4,
                      cell: (row) => {
                        const ratio =
                          row.value !== null ? row.value : row.base > 0 ? row.count / row.base : 0;
                        const label =
                          row.value !== null
                            ? format.percent(row.value)
                            : `${format.number(row.count)} / ${format.number(row.base)}`;
                        return row.value !== null && row.low !== null && row.high !== null ? (
                          <Sounding
                            value={row.value}
                            low={row.low}
                            high={row.high}
                            says={label}
                            label={`${row.name}: ${label}`}
                          />
                        ) : (
                          <Stack gap={4}>
                            <Text size="small" face="mono">
                              {label}
                            </Text>
                            <Progress
                              label={row.name}
                              share={Math.max(0, Math.min(1, ratio))}
                              value={label}
                              state="plain"
                            />
                          </Stack>
                        );
                      },
                    },
                  ]}
                />
              </Stack>
            );
          })()}
        </Stack>
      </Card>

      <Card
        level={2}
        title={t('agentReadiness.answers_checks.title')}
        note={
          answersAudit.state === 'ready' && answersAudit.data.audit !== null
            ? t('agentReadiness.answers_checks.counts', {
                pass: answersAudit.data.audit.counts.pass,
                warn: answersAudit.data.audit.counts.warn,
                fail: answersAudit.data.audit.counts.fail,
              })
            : undefined
        }
        actions={
          answersAudit.state === 'ready' && answersAudit.data.audit?.run_id ? (
            <Button
              label={t('agentReadiness.answers_checks.open_run')}
              size="small"
              kind="ghost"
              href={go.to('RunDetail', { run: answersAudit.data.audit.run_id })}
            />
          ) : null
        }
      >
        <ListReading
          read={answersFindings}
          empty={<Empty icon="check">{t('agentReadiness.answers_checks.empty')}</Empty>}
        >
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('agentReadiness.answers_checks.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `answers-finding-${row.id}`}
                columns={[
                  {
                    key: 'check',
                    head: t('agentReadiness.oss_checks.col_check'),
                    share: 1.4,
                    cell: (row) => (
                      <Text size="small" face="mono">
                        {row.check}
                      </Text>
                    ),
                  },
                  {
                    key: 'result',
                    head: t('agentReadiness.oss_checks.col_result'),
                    share: 0.8,
                    cell: (row) => (
                      <Chip state={row.result === 'pass' ? 'fair' : row.result === 'fail' ? 'foul' : 'watch'}>
                        {labelForResult(row.result)}
                      </Chip>
                    ),
                  },
                  {
                    key: 'what',
                    head: t('agentReadiness.oss_checks.col_what'),
                    share: 2.2,
                    cell: (row) => row.what,
                  },
                ]}
              />
              {answersFindings.hasMore ? (
                <Button
                  label={t('agentReadiness.show_more')}
                  onPress={answersFindings.more}
                  anchor="answers-findings-more"
                />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      <Card level={2} title={t('agentReadiness.oss_checks.title')}>
        <ListReading
          read={ossFindings}
          empty={<Empty icon="check">{t('agentReadiness.oss_checks.empty')}</Empty>}
        >
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('agentReadiness.oss_checks.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `oss-finding-${row.id}`}
                columns={[
                  {
                    key: 'check',
                    head: t('agentReadiness.oss_checks.col_check'),
                    share: 1.4,
                    cell: (row) => (
                      <Text size="small" face="mono">
                        {row.check}
                      </Text>
                    ),
                  },
                  {
                    key: 'result',
                    head: t('agentReadiness.oss_checks.col_result'),
                    share: 0.8,
                    cell: (row) => (
                      <Chip state={row.result === 'pass' ? 'fair' : row.result === 'fail' ? 'foul' : 'watch'}>
                        {labelForResult(row.result)}
                      </Chip>
                    ),
                  },
                  {
                    key: 'what',
                    head: t('agentReadiness.oss_checks.col_what'),
                    share: 2.2,
                    cell: (row) => row.what,
                  },
                ]}
              />
              {ossFindings.hasMore ? (
                <Button
                  label={t('agentReadiness.show_more')}
                  onPress={ossFindings.more}
                  anchor="oss-findings-more"
                />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      <Card level={2} title={t('agentReadiness.listings.title')}>
        <ListReading read={listings} empty={<Empty icon="list">{t('agentReadiness.listings.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('agentReadiness.listings.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `listing-${row.id}`}
                columns={[
                  {
                    key: 'venue',
                    head: t('agentReadiness.listings.col_name'),
                    cell: (row) => row.venue.name,
                  },
                  {
                    key: 'kind',
                    head: t('agentReadiness.listings.col_kind'),
                    cell: (row) => row.kind.replaceAll('_', ' '),
                  },
                  {
                    key: 'state',
                    head: t('agentReadiness.listings.col_state'),
                    cell: (row) => <Chip state={row.state === 'listed' ? 'fair' : 'plain'}>{row.state}</Chip>,
                  },
                ]}
              />
              {listings.hasMore ? (
                <Button
                  label={t('agentReadiness.show_more')}
                  onPress={listings.more}
                  anchor="listings-more"
                />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      <Card level={2} title={t('agentReadiness.prs.title')}>
        <ListReading read={pulls} empty={<Empty icon="pr">{t('agentReadiness.prs.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('agentReadiness.prs.title')}
                rows={items}
                keyOf={(row) => row.placement_id ?? row.draft_id ?? row.title}
                anchorOf={(row) => `pull-request-${row.placement_id ?? row.draft_id ?? row.number ?? 0}`}
                columns={[
                  { key: 'title', head: t('agentReadiness.prs.pr_title'), cell: (row) => row.title },
                  {
                    key: 'state',
                    head: t('agentReadiness.prs.state'),
                    cell: (row) => <Chip state="plain">{t(prStateWords[row.state])}</Chip>,
                  },
                  {
                    key: 'draft',
                    head: t('agentReadiness.actions'),
                    quiet: true,
                    cell: (row) =>
                      row.draft_id === null ? null : (
                        <Link href={go.to('Draft', { draft: row.draft_id })}>
                          {t('agentReadiness.open_draft')}
                        </Link>
                      ),
                  },
                ]}
              />
              {pulls.hasMore ? (
                <Button label={t('agentReadiness.show_more')} onPress={pulls.more} anchor="prs-more" />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      {addingPath ? (
        <AddInstallPathDialog productId={product.id} onClose={() => setAddingPath(false)} onDone={tell} />
      ) : null}
      {startingTrial ? (
        <StartTrialDialog productId={product.id} onClose={() => setStartingTrial(false)} onDone={tell} />
      ) : null}
      {openTrialId === null ? null : (
        <TrialDrawer trialId={openTrialId} onClose={() => setOpenTrialId(null)} />
      )}
    </Stack>
  );
}

function AgentReadiness() {
  const { t } = useWords();
  const [{ product }] = useParams();
  const go = useGo();
  return (
    <OfProduct
      address={product}
      title={t('screen.AgentReadiness')}
      gone={{
        says: t('agentReadiness.gone', { product }),
        action: t('agentReadiness.all_products'),
        href: go.to('Products', {}),
      }}
    >
      {(one) => <ReadinessView key={one.id} product={one} />}
    </OfProduct>
  );
}

export default defineScreen('AgentReadiness', {
  Component: AgentReadiness,
  title: (t) => t('screen.AgentReadiness'),
});
