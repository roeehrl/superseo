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
  const isKnown = useEveryPage(list);
  const rows = list.items;
  const waitingChanges = list.beside?.waiting_changes ?? [];
  const datedChanges = list.beside?.dated_changes ?? [];

  const networks = rows.filter((r) => r.is_network).length;
  const communities = rows.length - networks;
  const verified = rows.filter((r) => r.verification.state === 'verified').length;
  const due = rows.filter(
    (r) => r.verification.state === 'due' || r.verification.state === 'unverified',
  ).length;
  const overdue = rows.filter((r) => r.is_overdue || r.verification.state === 'unverified').length;
  const provisional = waitingChanges.filter((c) => c.is_provisional).length;
  const overridesCount = rows.reduce(
    (sum, r) => sum + r.overrides.routes + r.overrides.tighter + r.overrides.paused,
    0,
  );
  // Per-place max until the API returns a deduplicated cross-venue organization count.
  const overrideOrgs = rows.reduce((max, r) => Math.max(max, r.overrides.organizations), 0);

  const title =
    !isKnown && list.state === 'loading'
      ? t('adminRulebook.title.loading')
      : rows.length === 0
        ? t('adminRulebook.title.empty')
        : t('adminRulebook.title.summary', {
            total: rows.length,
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
            value: isKnown ? format.number(rows.length) : '—',
            source: t('adminRulebook.kpi.places_note', { networks, communities }),
          },
          {
            key: 'verified',
            label: t('adminRulebook.kpi.verified'),
            value: isKnown ? format.number(verified) : '—',
            unit: isKnown ? t('adminRulebook.kpi.verified_unit', { total: rows.length }) : undefined,
            drawing:
              isKnown && rows.length > 0 ? (
                <Progress
                  label={t('adminRulebook.kpi.verified')}
                  share={verified / rows.length}
                  value={`${verified} / ${rows.length}`}
                  state="fair"
                />
              ) : undefined,
            source: t('adminRulebook.kpi.verified_src'),
          },
          {
            key: 'due',
            label: t('adminRulebook.kpi.due'),
            value: isKnown ? format.number(due) : '—',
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
            value: isKnown ? format.number(overridesCount) : '—',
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
          <ScheduleCard rows={rows} />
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
