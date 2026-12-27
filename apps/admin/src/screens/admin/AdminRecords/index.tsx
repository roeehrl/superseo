/** Records: `/records`. Chapter 18b section 5.5. */
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Kpis, PageHead, Row, Segments, Stack } from '@superseo/ui';
import { AuditPart } from './parts/audit.tsx';
import { ExportAction } from './parts/export.tsx';
import { LoginsPart } from './parts/logins.tsx';
import { isUuid, partWords, rangeBounds, rangeWords } from './parts/records.ts';
import { ReleasesPart } from './parts/releases.tsx';
import { RequestsPart, ViewAsPart } from './parts/secondary.tsx';

const { useReadPages, useParams } = screenHooks('AdminRecords');

function AdminRecords() {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const [params, setParams] = useParams();
  const bounds = rangeBounds(params.range, clock.now());

  const audit = useReadPages(
    'audit.list',
    {
      limit: 25,
      ...bounds,
      ...(params.q === null ? {} : { words: params.q }),
      ...(params.effect === 'all' ? {} : { effect: params.effect }),
      ...(params.group === null ? {} : { group: params.group }),
      ...(params.org === null ? {} : { org_id: params.org }),
      ...(isUuid(params.by) ? { identity_id: params.by } : {}),
    },
    { events: [] },
  );
  const calls = useReadPages(
    'audit.call_list',
    {
      limit: 25,
      ...bounds,
      ...(params.server === 'all' ? {} : { server: params.server }),
      ...(params.org === null ? {} : { org_id: params.org }),
      ...(isUuid(params.by) ? { identity_id: params.by } : {}),
    },
    { events: [] },
  );
  const viewAs = useReadPages('support.view_as_list', { limit: 25 }, { events: [] });
  const releases = useReadPages('release.list', { limit: 25 }, { events: [] });

  const auditCounts = audit.beside?.counts ?? null;
  const callCounts = calls.beside?.counts ?? null;
  const viewAsCounts = viewAs.beside?.counts ?? null;
  const live = releases.beside?.live ?? [];

  const sections = {
    audit: (
      <AuditPart
        key="audit"
        list={audit}
        range={params.range}
        q={params.q}
        effect={params.effect}
        group={params.group}
        org={params.org}
        by={params.by}
        onChange={(next) => setParams(next)}
      />
    ),
    logins: (
      <LoginsPart
        key="logins"
        calls={calls}
        range={params.range}
        server={params.server}
        org={params.org}
        by={params.by}
        onServer={(server) => setParams({ server })}
      />
    ),
    requests: <RequestsPart key="requests" org={params.org} />,
    viewas: <ViewAsPart key="viewas" list={viewAs} />,
    releases: <ReleasesPart key="releases" list={releases} />,
  } as const;
  const ordered = [
    params.part,
    ...(['audit', 'logins', 'requests', 'viewas', 'releases'] as const).filter((k) => k !== params.part),
  ];

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('adminRecords.eyebrow')}
        title={t('adminRecords.title')}
        sub={t('adminRecords.sub')}
        actions={
          <Row wrap gap={8} align="end">
            <Segments
              label={t('adminRecords.range.label')}
              value={params.range}
              onChange={(range) => setParams({ range })}
              options={(['24h', '7d', '28d', 'all'] as const).map((value) => ({
                value,
                label: t(rangeWords[value]),
                anchor: `range-${value}`,
              }))}
            />
            <ExportAction range={params.range} />
          </Row>
        }
      />
      <Kpis
        items={[
          {
            key: 'audit',
            label: t('adminRecords.counts.audit'),
            value: auditCounts === null ? '—' : format.number(auditCounts.total),
            source:
              auditCounts === null ? '' : t('adminRecords.counts.audit_named', { count: auditCounts.named }),
          },
          {
            key: 'calls',
            label: t('adminRecords.counts.calls'),
            value: callCounts === null ? '—' : format.number(callCounts.total),
            source:
              callCounts === null
                ? ''
                : t('adminRecords.counts.calls_refused', {
                    refused: callCounts.refused,
                    waiting: callCounts.waiting,
                  }),
          },
          {
            key: 'viewas',
            label: t('adminRecords.counts.viewas'),
            value: viewAsCounts === null ? '—' : format.number(viewAsCounts.all),
            source:
              viewAs.beside == null
                ? ''
                : t('adminRecords.counts.viewas_open', { count: viewAs.beside.open.length }),
          },
          {
            key: 'releases',
            label: t('adminRecords.counts.releases'),
            value:
              releases.items.length === 0 && releases.state === 'loading'
                ? '—'
                : format.number(releases.items.length),
            source:
              live.length === 0
                ? ''
                : t('adminRecords.counts.releases_live', {
                    summary: live.map((r) => `${r.kind} ${r.version}`).join(', '),
                  }),
          },
        ]}
      />
      <Segments
        label={t('adminRecords.part.label')}
        value={params.part}
        onChange={(part) => setParams({ part })}
        options={(['audit', 'logins', 'requests', 'viewas', 'releases'] as const).map((value) => ({
          value,
          label: t(partWords[value]),
          anchor: `part-${value}`,
        }))}
      />
      {ordered.map((key) => sections[key])}
    </Stack>
  );
}

export default defineScreen('AdminRecords', {
  Component: AdminRecords,
  title: (t) => t('screen.AdminRecords'),
});
