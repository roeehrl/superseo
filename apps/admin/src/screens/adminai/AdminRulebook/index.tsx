/** Rulebook: `/rulebook`. Chapter 18b section 5.13. */
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Empty,
  Kpis,
  Link,
  MainAside,
  PageHead,
  Progress,
  Row,
  SectionHead,
  Stack,
} from '@superseo/ui';
import { useState } from 'react';
import { ChangeReviewPanel, VenueDrawer } from './parts/change.tsx';
import { PlacesCard } from './parts/places.tsx';
import { ProposeVenueModal } from './parts/propose.tsx';
import { DatedChangesCard, DueCard, RequestsCard, ScheduleCard } from './parts/schedule.tsx';
import type { VenueFull } from './parts/types.ts';

const { useReadPages, useParams, useGo } = screenHooks('AdminRulebook');

function AdminRulebook() {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const [proposeOpen, setProposeOpen] = useState(false);
  const [editing, setEditing] = useState<VenueFull | null>(null);

  const list = useReadPages(
    'venue.list',
    {
      limit: 200,
      ...(params.filter === 'due' ? { verify_states: ['due', 'unverified'] } : {}),
      ...(params.filter === 'changed' ? { waiting: true } : {}),
    },
    {
      events: ['venue.check_due', 'venue.verified', 'venue.provisional', 'venue.changed', 'venue.unverified'],
    },
  );
  const isFiltered = params.filter === 'due' || params.filter === 'changed';
  const allList = useReadPages('venue.list', isFiltered ? { limit: 200 } : null, {
    events: ['venue.check_due', 'venue.verified', 'venue.provisional', 'venue.changed', 'venue.unverified'],
  });
  const isKnown = useEveryPage(list);
  const isAllLoaded = useEveryPage(allList);
  const isAllKnown = isFiltered ? isAllLoaded : isKnown;
  const rows = list.items;
  const summaryRows = isFiltered ? allList.items : rows;
  const waitingChanges = (isFiltered ? allList.beside?.waiting_changes : list.beside?.waiting_changes) ?? [];
  const datedChanges = (isFiltered ? allList.beside?.dated_changes : list.beside?.dated_changes) ?? [];

  const networks = summaryRows.filter((r) => r.is_network).length;
  const communities = summaryRows.length - networks;
  const verified = summaryRows.filter((r) => r.verification.state === 'verified').length;
  const due = summaryRows.filter(
    (r) => r.verification.state === 'due' || r.verification.state === 'unverified',
  ).length;
  const overdue = summaryRows.filter((r) => r.is_overdue || r.verification.state === 'unverified').length;
  const provisional = waitingChanges.filter((c) => c.is_provisional).length;
  const overridesCount = summaryRows.reduce(
    (sum, r) => sum + r.overrides.routes + r.overrides.tighter + r.overrides.paused,
    0,
  );
  // Per-place max until the API returns a deduplicated cross-venue organization count.
  const overrideOrgs = summaryRows.reduce((max, r) => Math.max(max, r.overrides.organizations), 0);

  const title =
    !isAllKnown && (isFiltered ? allList.state === 'loading' : list.state === 'loading')
      ? t('adminRulebook.title.loading')
      : summaryRows.length === 0
        ? t('adminRulebook.title.empty')
        : t('adminRulebook.title.summary', {
            total: summaryRows.length,
            due,
            changes: waitingChanges.length,
          });

  const openChangeId = params.change ?? waitingChanges[0]?.id ?? null;

  const openEdit = (venue: VenueFull) => {
    setEditing(venue);
    setProposeOpen(true);
  };

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('adminRulebook.eyebrow')}
        title={title}
        sub={t('adminRulebook.sub')}
        actions={
          <Row wrap gap={8}>
            <Button
              label={t('adminRulebook.actions.add')}
              icon="plus"
              anchor="add-place"
              onPress={() => {
                setEditing(null);
                setProposeOpen(true);
              }}
            />
          </Row>
        }
      />

      <Row wrap gap={16}>
        <Link href={go.to('AdminKnowledge', {})}>{t('adminRulebook.actions.knowledge')}</Link>
        <Link href={go.to('AdminConnectors', {})}>{t('adminRulebook.actions.connectors')}</Link>
      </Row>

      <Kpis
        items={[
          {
            key: 'places',
            label: t('adminRulebook.kpi.places'),
            value: isAllKnown ? format.number(summaryRows.length) : '—',
            source: t('adminRulebook.kpi.places_note', { networks, communities }),
          },
          {
            key: 'verified',
            label: t('adminRulebook.kpi.verified'),
            value: isAllKnown ? format.number(verified) : '—',
            unit: isAllKnown
              ? t('adminRulebook.kpi.verified_unit', { total: summaryRows.length })
              : undefined,
            drawing:
              isAllKnown && summaryRows.length > 0 ? (
                <Progress
                  label={t('adminRulebook.kpi.verified')}
                  share={verified / summaryRows.length}
                  value={`${verified} / ${summaryRows.length}`}
                  state="fair"
                />
              ) : undefined,
            source: t('adminRulebook.kpi.verified_src'),
          },
          {
            key: 'due',
            label: t('adminRulebook.kpi.due'),
            value: isAllKnown ? format.number(due) : '—',
            source: t('adminRulebook.kpi.due_note', { overdue }),
          },
          {
            key: 'changes',
            label: t('adminRulebook.kpi.changes'),
            value: format.number(waitingChanges.length),
            source: t('adminRulebook.kpi.changes_note', { count: provisional }),
          },
          {
            key: 'overrides',
            label: t('adminRulebook.kpi.overrides'),
            value: isAllKnown ? format.number(overridesCount) : '—',
            source: t('adminRulebook.kpi.overrides_note', { orgs: overrideOrgs }),
          },
        ]}
      />

      <ListReading read={list} empty={<Empty icon="book">{t('adminRulebook.table.empty')}</Empty>}>
        {() => (
          <PlacesCard
            rows={rows}
            filter={params.filter}
            selectedVenueId={params.venue}
            provisionalIds={
              new Set(
                waitingChanges.flatMap((c) => (c.is_provisional && c.venue !== null ? [c.venue.id] : [])),
              )
            }
          />
        )}
      </ListReading>

      <SectionHead index="02" title={t('adminRulebook.schedule.section')} level={2} />
      <MainAside
        aside={
          <Stack gap={16}>
            <DueCard />
            <RequestsCard />
          </Stack>
        }
      >
        <Stack gap={16}>
          <ScheduleCard rows={summaryRows} />
          <DatedChangesCard changes={datedChanges} />
        </Stack>
      </MainAside>

      <SectionHead index="03" title={t('adminRulebook.change.section')} level={2} />
      <ChangeReviewPanel changeId={openChangeId} onEdit={openEdit} />

      <ProposeVenueModal
        key={`${editing?.id ?? 'new'}:${proposeOpen ? 'open' : 'closed'}`}
        open={proposeOpen}
        editing={editing}
        onClose={() => setProposeOpen(false)}
      />

      {params.venue === null ? null : (
        <VenueDrawer
          key={params.venue}
          venueId={params.venue}
          onClose={() => setParams({ venue: null })}
          onEdit={openEdit}
        />
      )}
    </Stack>
  );
}

export default defineScreen('AdminRulebook', {
  Component: AdminRulebook,
  title: (t) => t('screen.AdminRulebook'),
});
