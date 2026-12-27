/** Sequences: `/sequences`. Chapter 18a section 11.5. */
import { stateWord } from '@superseo/i18n';
import { useEveryPage, useWhyNot } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, Card, MainAside, PageHead, Row, Segments, Select, Stack } from '@superseo/ui';
import { useState } from 'react';
import { SequencesAside } from './parts/aside.tsx';
import { DecisionCards } from './parts/decisions.tsx';
import { CreateSequenceModal, ProposeStandingModal } from './parts/modals.tsx';
import { RulesAndDefaults } from './parts/rules.tsx';
import { type SequenceState, sequenceStates } from './parts/shared.ts';
import { SequencesTable } from './parts/table.tsx';

const { useReadPages, useParams, useGo } = screenHooks('Sequences');

function Sequences() {
  const { t, format, locale } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const products = useProducts();
  const productItems = products.state === 'ready' ? products.data.items : [];

  const [createOpen, setCreateOpen] = useState(false);
  const [standingOpen, setStandingOpen] = useState(false);

  const chosenProduct =
    params.product === null ? null : (productItems.find((p) => p.key === params.product) ?? null);

  const list = useReadPages(
    'outreach.sequence_list',
    {
      limit: 50,
      ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }),
      ...(params.state === null ? {} : { states: [params.state] }),
    },
    { events: ['sequence.*', 'approval.*', 'standing.*', 'mailbox.*'] },
  );
  const allSequencesReady = useEveryPage(list);

  const standings = useReadPages(
    'standing.list',
    {
      limit: 50,
      kinds: ['email_first'],
      with_choices: true,
      ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }),
    },
    { events: ['standing.*'] },
  );
  const allStandingsReady = useEveryPage(standings);

  const mailboxes = useReadPages('outreach.mailbox_list', { limit: 50 }, { events: ['mailbox.*'] });
  useEveryPage(mailboxes);
  const threads = useReadPages(
    'thread.list',
    {
      limit: 1,
      ...(chosenProduct === null ? {} : { product_id: chosenProduct.id }),
    },
    { events: ['thread.*'] },
  );

  const createWhyNot = useWhyNot('outreach.sequence_create');
  const proposeWhyNot = useWhyNot('standing.propose');

  const byState = list.beside?.by_state ?? null;
  const totalCount =
    byState === null
      ? 0
      : byState.draft +
        byState.waiting_for_approval +
        byState.running +
        byState.paused_itself +
        byState.paused +
        byState.finished +
        byState.stopped;

  const title =
    byState === null
      ? t('screen.Sequences')
      : totalCount === 0
        ? t('sequences.title.none')
        : byState.waiting_for_approval > 0 || byState.paused_itself > 0
          ? t('sequences.title.summary', {
              running: t('sequences.title.running', { count: byState.running }),
              waiting: t('sequences.title.waiting', { count: byState.waiting_for_approval }),
              paused: t('sequences.title.paused', { count: byState.paused_itself }),
            })
          : t('sequences.title.all_calm', { count: totalCount });

  const eyebrow = t('sequences.eyebrow', {
    scope: chosenProduct === null ? t('sequences.eyebrow.all') : chosenProduct.name,
  });

  const waiting = allSequencesReady ? list.items.filter((s) => s.state === 'waiting_for_approval') : [];
  const pausedItself = allSequencesReady ? list.items.filter((s) => s.state === 'paused_itself') : [];
  const proposedStanding = allStandingsReady ? standings.items.filter((s) => s.state === 'proposed') : [];
  const choices = standings.beside?.choices ?? null;
  const hasChoices =
    Boolean(choices?.from.some((c) => c.kind === 'email_first' && c.mailbox !== null)) &&
    (choices?.products.length ?? 0) > 0;

  const hasFilters = params.product !== null || params.state !== null;
  const defaultProductId = chosenProduct?.id ?? productItems[0]?.id ?? '';

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        sub={t('sequences.sub')}
        actions={
          <Row wrap gap={8}>
            <Button
              label={t('sequences.mailboxes')}
              icon="mail"
              href={go.to('Mailboxes', {})}
              anchor="open-mailboxes"
            />
            <Button
              label={t('sequences.new_sequence')}
              kind="ink"
              icon="plus"
              disabled={createWhyNot !== null}
              reason={createWhyNot ?? undefined}
              call={{
                operation: 'outreach.sequence_create',
                input: { product_id: defaultProductId, lead_kind: 'buyer' },
              }}
              onPress={() => setCreateOpen(true)}
              anchor="new-sequence"
            />
          </Row>
        }
      />

      <DecisionCards
        waiting={waiting}
        pausedItself={pausedItself}
        proposedStanding={proposedStanding}
        standingsRead={standings}
      />

      <Card level={2} title={t('sequences.table.title')} body="flush">
        <Stack gap={12}>
          <Row wrap gap={12}>
            <Segments<SequenceState | 'all'>
              label={t('sequences.table.filter.state')}
              value={params.state ?? 'all'}
              onChange={(next) => setParams({ state: next === 'all' ? null : next })}
              options={[
                {
                  value: 'all',
                  label: t('sequences.table.filter.all_states'),
                  ...(byState === null ? {} : { count: format.number(totalCount) }),
                },
                ...sequenceStates.map((state) => ({
                  value: state,
                  label: stateWord(locale, 'sequences', state),
                  ...(byState === null ? {} : { count: format.number(byState[state]) }),
                })),
              ]}
              anchor="filter-state"
            />
            <Select
              label={t('sequences.table.filter.product')}
              value={params.product ?? 'all'}
              onChange={(next) => setParams({ product: next === 'all' ? null : next })}
              options={[
                { value: 'all', label: t('sequences.table.filter.all_products') },
                ...productItems.map((p) => ({ value: p.key, label: p.name })),
              ]}
              closeLabel={t('sequences.close')}
              anchor="filter-product"
            />
          </Row>
          <SequencesTable
            list={list}
            standings={standings.items}
            allLoaded={allSequencesReady}
            hasFilters={hasFilters}
            onClearFilters={() => setParams({ product: null, state: null })}
            onNew={() => setCreateOpen(true)}
          />
        </Stack>
      </Card>

      <MainAside width="wide" aside={<SequencesAside mailboxes={mailboxes} threads={threads} />}>
        <RulesAndDefaults
          proposedCount={proposedStanding.length}
          hasChoices={hasChoices}
          onPropose={() => setStandingOpen(true)}
          canPropose={proposeWhyNot === null}
          proposeReason={proposeWhyNot}
        />
      </MainAside>

      <CreateSequenceModal
        open={createOpen}
        defaultProductId={defaultProductId}
        mailboxes={mailboxes.items}
        onClose={() => setCreateOpen(false)}
      />

      <ProposeStandingModal
        open={standingOpen}
        choices={choices}
        defaultProductId={defaultProductId}
        onClose={() => setStandingOpen(false)}
      />
    </Stack>
  );
}

export default defineScreen('Sequences', {
  Component: Sequences,
  title: (t) => t('screen.Sequences'),
});
