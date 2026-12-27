/** Knowledge review: `/knowledge`. Chapter 18b section 5.12. */
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Kpis, MainAside, PageHead, Row, Stack } from '@superseo/ui';
import { useState } from 'react';
import { BrowseCard, ItemDrawer } from './parts/browse.tsx';
import { DecidedCard } from './parts/decided.tsx';
import { ProposeModal, ResearchModal } from './parts/modals.tsx';
import { ProposalPanel } from './parts/proposal.tsx';
import { HoldingsCard, OriginsCard, QueueCard } from './parts/queue.tsx';
import type { KnowledgeList } from './parts/types.ts';

const { useReadPages, useParams } = screenHooks('AdminKnowledge');

function AdminKnowledge() {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const [proposeOpen, setProposeOpen] = useState(false);
  const [researchOpen, setResearchOpen] = useState(false);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [numbers, setNumbers] = useState<KnowledgeList['numbers'] | undefined>(undefined);

  const queue = useReadPages(
    'review.list',
    {
      view: 'waiting',
      limit: 20,
      ...(params.source === 'all' ? {} : { source: params.source }),
    },
    {
      events: [
        'proposal.proposed',
        'proposal.comparing',
        'proposal.compared',
        'proposal.approved',
        'proposal.rejected',
        'proposal.asked',
        'proposal.expired',
        'proposal.rolled_back',
      ],
    },
  );

  // Also read summary numbers from knowledge.list so KPIs and holdings bars render immediately.
  const knowledgeSummary = useReadPages(
    'knowledge.list',
    { limit: 1 },
    { events: ['knowledge.changed', 'knowledge.due', 'knowledge.verified', 'knowledge.retired'] },
  );

  const beside = queue.beside;
  const waitingCounts = beside?.waiting ?? { all: 0, research: 0, results: 0, dated: 0, admin: 0 };
  const decidedCounts = beside?.decided ?? { approved: 0, rejected: 0, rolled_back: 0 };
  const nextResearch = beside?.next_research ?? null;
  const kpiNumbers = numbers ?? knowledgeSummary.beside?.numbers;

  const selectedProposalId = params.proposal ?? queue.items[0]?.id ?? null;

  const title =
    queue.state === 'loading' && beside == null
      ? t('adminKnowledge.title.loading')
      : waitingCounts.all === 0
        ? t('adminKnowledge.title.none')
        : t('adminKnowledge.title.waiting', { count: waitingCounts.all });

  const decidedTotal = decidedCounts.approved + decidedCounts.rejected + decidedCounts.rolled_back;

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('adminKnowledge.eyebrow', {
          waiting: waitingCounts.all,
          stale: kpiNumbers?.stale ?? 0,
        })}
        title={title}
        sub={t('adminKnowledge.sub')}
        actions={
          <Row wrap gap={8}>
            <Button
              label={
                kpiNumbers === undefined
                  ? t('adminKnowledge.actions.browse_plain')
                  : t('adminKnowledge.actions.browse', { count: kpiNumbers.total })
              }
              icon="library"
              anchor="browse-toggle"
              onPress={() => setBrowseOpen(!browseOpen)}
            />
            <Button
              label={t('adminKnowledge.actions.propose')}
              icon="edit"
              anchor="propose-open"
              onPress={() => setProposeOpen(true)}
            />
            <Button
              label={t('adminKnowledge.actions.research')}
              icon="search"
              anchor="research-open"
              onPress={() => setResearchOpen(true)}
            />
          </Row>
        }
      />

      <Kpis
        items={[
          {
            key: 'total',
            label: t('adminKnowledge.kpi.total'),
            value: kpiNumbers === undefined ? '—' : format.number(kpiNumbers.total),
            source: t('adminKnowledge.kpi.total_src'),
          },
          {
            key: 'waiting',
            label: t('adminKnowledge.kpi.waiting'),
            value: format.number(waitingCounts.all),
            source: t('adminKnowledge.kpi.waiting_note', {
              research: waitingCounts.research,
              results: waitingCounts.results,
              dated: waitingCounts.dated,
            }),
          },
          {
            key: 'decided',
            label: t('adminKnowledge.kpi.decided'),
            value: format.number(decidedTotal),
            source: t('adminKnowledge.kpi.decided_note', {
              approved: decidedCounts.approved,
              rejected: decidedCounts.rejected,
              rolled_back: decidedCounts.rolled_back,
            }),
          },
          {
            key: 'stale',
            label: t('adminKnowledge.kpi.stale'),
            value: kpiNumbers === undefined ? '—' : format.number(kpiNumbers.stale),
            source: t('adminKnowledge.kpi.stale_note'),
          },
        ]}
      />

      <MainAside
        aside={
          <Stack gap={16}>
            <QueueCard
              items={queue.items}
              more={queue.hasMore}
              onMore={() => queue.more()}
              waitingCounts={waitingCounts}
              nextResearch={nextResearch}
              selectedId={selectedProposalId}
              sourceFilter={params.source}
            />
            <OriginsCard waitingCounts={waitingCounts} nextResearch={nextResearch} />
            <HoldingsCard numbers={kpiNumbers} />
          </Stack>
        }
      >
        <ProposalPanel proposalId={selectedProposalId} queue={queue.items} />
      </MainAside>

      {browseOpen ? <BrowseCard onNumbers={setNumbers} /> : null}

      <DecidedCard />

      <ProposeModal open={proposeOpen} onClose={() => setProposeOpen(false)} />
      <ResearchModal open={researchOpen} onClose={() => setResearchOpen(false)} />

      {params.item === null ? null : (
        <ItemDrawer itemId={params.item} onClose={() => setParams({ item: null })} />
      )}
    </Stack>
  );
}

export default defineScreen('AdminKnowledge', {
  Component: AdminKnowledge,
  title: (t) => t('screen.AdminKnowledge'),
});
