/** One campaign whole: `/p/:product/campaigns` and `/p/:product/campaigns/:campaign`. Chapter 18a section 9.4. */
import { stateWord } from '@superseo/i18n';
import { ListReading, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { DecidedWithoutYou, DecisionWaits } from '@superseo/screens/records';
import { type Product, useCrumbs } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Empty,
  Facts,
  Grow,
  type Kpi,
  Kpis,
  Link,
  MainAside,
  Note,
  PageHead,
  Row,
  Segments,
  Stack,
} from '@superseo/ui';
import { useState } from 'react';
import { OfProduct, separator, useTold } from '../ProductOverview/parts/shared.tsx';
import { AudienceCard } from './parts/audience.tsx';
import { CalendarCard } from './parts/calendar.tsx';
import {
  type CampaignFull,
  campaignLooks,
  chooseCampaign,
  type DecisionItem,
  refresh,
} from './parts/campaign.ts';
import { CampaignControls } from './parts/controls.tsx';
import { CampaignForm } from './parts/form.tsx';
import { ResultsCard } from './parts/results.tsx';
import { RevisionsCard } from './parts/revisions.tsx';
import { TasksCard } from './parts/tasks.tsx';
import { VenuesCard } from './parts/venues.tsx';
import { WorkCard } from './parts/work.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('Campaign');

const whyNoClicks = {
  no_placement: 'campaign.kpi.clicks_none_placement',
  no_link: 'campaign.kpi.clicks_none_link',
  not_connected: 'campaign.kpi.clicks_none_connected',
} as const satisfies Record<NonNullable<CampaignFull['results']['clicks']['why_none']>, string>;

function CampaignKpis({ campaign }: { campaign: CampaignFull }) {
  const { t, format } = useWords();
  const { results, tasks } = campaign;
  const { clicks } = results;
  const items: Kpi[] = [
    {
      key: 'live',
      label: t('campaign.kpi.live'),
      value: format.number(results.placements_live),
      source:
        results.placements > 0
          ? t('campaign.kpi.of_total', { value: format.number(results.placements) })
          : results.first_due_on !== null
            ? t('campaign.kpi.first_due', { day: format.day(results.first_due_on) })
            : t('campaign.kpi.none_yet'),
      anchor: 'kpi-live',
    },
    {
      key: 'clicks',
      label: t('campaign.kpi.clicks'),
      value: clicks.value === null ? '' : format.number(clicks.value),
      ...(clicks.value === null ? { gap: t(whyNoClicks[clicks.why_none ?? 'no_link']) } : {}),
      source:
        clicks.value === null
          ? ''
          : clicks.not_counted > 0
            ? t('campaign.kpi.clicks_not_counted', { count: clicks.not_counted })
            : undefined,
      anchor: 'kpi-clicks',
    },
    {
      key: 'conversations',
      label: t('campaign.kpi.conversations'),
      value: format.number(results.conversations),
      source: t('campaign.kpi.conversations_about'),
      anchor: 'kpi-conversations',
    },
    {
      key: 'tasks',
      label: t('campaign.kpi.tasks'),
      value: format.number(tasks.done),
      source:
        tasks.total === 0
          ? t('campaign.kpi.tasks_none')
          : [
              t('campaign.kpi.tasks_of', { value: format.number(tasks.total) }),
              ...(tasks.needs_person === 0
                ? []
                : [t('campaign.kpi.tasks_waiting', { count: tasks.needs_person })]),
            ].join(' '),
      anchor: 'kpi-tasks',
    },
  ];
  return <Kpis items={items} />;
}

function useCampaignTitle(campaign: CampaignFull): string {
  const { t, format } = useWords();
  if (campaign.state === 'proposed') {
    return t('campaign.title_proposed', { name: campaign.name });
  }
  const { placements_live, clicks, conversations } = campaign.results;
  const lead =
    placements_live === 0
      ? t('campaign.title_none_live')
      : t('campaign.title_active', { count: placements_live });
  const tail =
    clicks.value === null
      ? t('campaign.title_conversations', { count: conversations })
      : t('campaign.title_brought', {
          clicks: format.number(clicks.value),
          conversations: format.number(conversations),
        });
  return `${lead} ${tail}`;
}

function CampaignBody({
  product,
  campaign,
  decisions,
  onEdit,
  onDone,
}: {
  product: Product;
  campaign: CampaignFull;
  decisions: readonly DecisionItem[];
  onEdit: () => void;
  onDone: (says: string) => void;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  useCrumbs([
    { label: campaign.name, href: go.to('Campaign', { product: product.key, campaign: campaign.id }) },
  ]);

  const decision = decisions.find(
    ({ record_kind, record_id }) => record_kind === 'campaign' && record_id === campaign.id,
  );
  const meta = [
    t('campaign.eyebrow'),
    t(campaign.kind === 'launch' ? 'campaign.kind_launch' : 'campaign.kind_ongoing'),
    t('campaign.proposed_by', {
      name: campaign.proposed.by?.name ?? t('campaign.platform'),
      day: format.day(campaign.proposed.at),
    }),
    ...(campaign.confirmed === null
      ? []
      : [
          t('campaign.confirmed_by', {
            name: campaign.confirmed.by?.name ?? t('campaign.platform'),
            day: format.day(campaign.confirmed.at),
          }),
        ]),
    ...(campaign.paused === null
      ? []
      : [
          t('campaign.paused_by', {
            name: campaign.paused.by?.name ?? t('campaign.somebody'),
            day: format.day(campaign.paused.at),
          }),
        ]),
    ...(campaign.finished_at === null
      ? []
      : [t('campaign.finished_on', { day: format.day(campaign.finished_at) })]),
    ...(campaign.discarded === null
      ? []
      : [
          t('campaign.discarded_by', {
            name: campaign.discarded.by?.name ?? t('campaign.somebody'),
            day: format.day(campaign.discarded.at),
          }),
        ]),
  ].join(separator);

  const openRevisions = campaign.revisions_open;
  const firstProposedRev = campaign.revisions.find(({ state }) => state === 'proposed');

  return (
    <Stack gap={16}>
      <PageHead
        eyebrow={meta}
        title={useCampaignTitle(campaign)}
        lead={
          <Chip state={campaignLooks[campaign.state]}>{stateWord(locale, 'campaigns', campaign.state)}</Chip>
        }
        sub={campaign.brief === '' ? undefined : campaign.brief}
        actions={
          <>
            {openRevisions > 0 && firstProposedRev !== undefined ? (
              <Button
                label={t('campaign.review_revisions', { count: openRevisions })}
                kind="primary"
                iconEnd="arrow"
                href={go.to('Revision', { revision: firstProposedRev.id })}
                anchor="review-revisions"
              />
            ) : null}
            {campaign.sequence_id === null ? null : (
              <Button
                label={t('campaign.open_sequence')}
                icon="mail"
                href={go.to('SequenceDetail', { sequence: campaign.sequence_id })}
                anchor="open-sequence"
              />
            )}
            <Button label={t('campaign.discuss')} icon="chat" href={go.to('Chats', {})} anchor="discuss" />
            <Button
              label={t('campaign.show_work')}
              icon="pulse"
              href={go.to('Runs', { product: product.key })}
              anchor="show-work"
            />
          </>
        }
      />
      {campaign.state === 'proposed' ? (
        <DecisionWaits
          would={campaign.default_action === 'accept' ? t('campaign.would_confirm') : null}
          answer_by={campaign.answer_by}
        />
      ) : null}
      {campaign.defaulted_at === null ? null : (
        <DecidedWithoutYou
          decision={{
            id: decision?.id ?? `campaign:${campaign.id}`,
            at: campaign.defaulted_at,
            can_undo: decision?.can_undo ?? false,
          }}
          name={campaign.name}
          refresh={[...refresh]}
        />
      )}
      <CampaignControls
        campaign={campaign}
        isArchived={product.state === 'archived'}
        onEdit={onEdit}
        onDone={onDone}
      />
      <CampaignKpis campaign={campaign} />
      {campaign.goal !== null ||
      campaign.language !== null ||
      campaign.short_name !== null ||
      campaign.plan_items.length > 0 ? (
        <Card label={t('campaign.brief_label')}>
          <Facts
            termWidth={104}
            items={[
              ...(campaign.goal === null
                ? []
                : [{ key: 'goal', term: t('campaign.goal_label'), value: campaign.goal }]),
              ...(campaign.language === null
                ? []
                : [{ key: 'lang', term: t('campaign.language_label'), value: campaign.language }]),
              ...(campaign.short_name === null
                ? []
                : [{ key: 'short', term: t('campaign.short_name_label'), value: campaign.short_name }]),
              ...(campaign.plan_items.length === 0
                ? []
                : [
                    {
                      key: 'plan',
                      term: t('campaign.plan_items_label'),
                      value: (
                        <Row wrap gap={8}>
                          {campaign.plan_items.map((item) => (
                            <Link
                              key={item.id}
                              size="small"
                              href={go.to('ProductPlan', { product: product.key, item: item.id })}
                              anchor={`plan-item-link-${item.id}`}
                            >
                              {item.title}
                            </Link>
                          ))}
                        </Row>
                      ),
                    },
                  ]),
            ]}
          />
        </Card>
      ) : null}
      <MainAside
        width="wide"
        aside={
          <Stack>
            <AudienceCard product={product} campaign={campaign} decisions={decisions} onDone={onDone} />
            <RevisionsCard
              campaign={campaign}
              decisions={decisions}
              isArchived={product.state === 'archived'}
              onDone={onDone}
            />
            <WorkCard product={product} campaign={campaign} />
          </Stack>
        }
      >
        <VenuesCard product={product} campaign={campaign} />
        <TasksCard product={product} campaign={campaign} />
      </MainAside>
      <CalendarCard product={product} campaign={campaign} />
      <ResultsCard product={product} campaign={campaign} />
    </Stack>
  );
}

function OneProduct({ product }: { product: Product }) {
  const { t } = useWords();
  const [params, setParams] = useParams();
  const [told, tell] = useTold();
  const isArchived = product.state === 'archived';
  const [formState, setFormState] = useState<'new' | 'edit' | null>(null);
  const { whyNot: saveWhyNot } = useAct('campaign.save');
  const cannotSave = isArchived ? t('campaign.archived.about') : saveWhyNot;

  const list = useReadPages(
    'campaign.list',
    { product_id: product.id, limit: 100 },
    { events: ['campaign.*', 'task.*', 'revision.*', 'placement.*'] },
  );
  useEveryPage(list);

  const decisions = useReadPages(
    'decision.list',
    { product_id: product.id, limit: 100 },
    { events: ['decision.*'] },
  );
  useEveryPage(decisions);

  const chosenId = chooseCampaign(list.items, params.campaign);
  const full = useRead('campaign.get', chosenId === null ? null : { campaign_id: chosenId }, {
    events: ['campaign.*', 'task.*', 'revision.*', 'placement.*', 'decision.*'],
  });

  const currentCampaign = full.state === 'ready' ? full.data : null;

  return (
    <Stack gap={16}>
      {isArchived ? (
        <Note state="watch" title={t('campaign.archived.title')} anchor="archived-readonly">
          {t('campaign.archived.about')}
        </Note>
      ) : null}
      {told}
      <ListReading
        read={list}
        empty={
          <Empty
            icon="megaphone"
            anchor="no-campaign"
            action={
              <Button
                label={t('campaign.new_campaign')}
                icon="plus"
                kind="ink"
                anchor="campaign-new"
                disabled={cannotSave !== null}
                reason={cannotSave ?? undefined}
                call={{ operation: 'campaign.save', input: { product_id: product.id } }}
                onPress={() => setFormState('new')}
              />
            }
          >
            {[t('campaign.none_title', { product: product.name }), t('campaign.none_body')].join(' ')}
          </Empty>
        }
      >
        {(items) => (
          <Stack gap={16}>
            <Row wrap gap={12}>
              <Segments
                label={t('campaign.switcher', { product: product.name })}
                value={chosenId ?? items[0]?.id ?? ''}
                onChange={(next) => setParams({ campaign: next })}
                options={items.map((one) => ({
                  value: one.id,
                  label: one.name,
                }))}
                anchor="campaign-switcher"
              />
              <Grow />
              <Button
                label={t('campaign.new_campaign')}
                icon="plus"
                size="small"
                anchor="campaign-new"
                disabled={cannotSave !== null}
                reason={cannotSave ?? undefined}
                call={{ operation: 'campaign.save', input: { product_id: product.id } }}
                onPress={() => setFormState('new')}
              />
            </Row>
            {chosenId === null ? null : (
              <Reading read={full}>
                {(campaign) => (
                  <CampaignBody
                    product={product}
                    campaign={campaign}
                    decisions={decisions.items}
                    onEdit={() => setFormState('edit')}
                    onDone={tell}
                  />
                )}
              </Reading>
            )}
          </Stack>
        )}
      </ListReading>
      {formState === 'new' ? (
        <CampaignForm
          product={product}
          campaign={null}
          onClose={() => setFormState(null)}
          onSaved={(id, says) => {
            setFormState(null);
            tell(says);
            setParams({ campaign: id });
          }}
        />
      ) : formState === 'edit' && currentCampaign !== null ? (
        <CampaignForm
          product={product}
          campaign={currentCampaign}
          onClose={() => setFormState(null)}
          onSaved={(id, says) => {
            setFormState(null);
            tell(says);
            setParams({ campaign: id });
          }}
        />
      ) : null}
    </Stack>
  );
}

function Campaign() {
  const { t } = useWords();
  const [{ product }] = useParams();
  const go = useGo();
  return (
    <OfProduct
      address={product}
      title={t('screen.Campaign')}
      gone={{
        says: t('campaign.gone', { product }),
        action: t('campaign.all_products'),
        href: go.to('Products', {}),
      }}
    >
      {(one) => <OneProduct key={one.id} product={one} />}
    </OfProduct>
  );
}

export default defineScreen('Campaign', {
  Component: Campaign,
  title: (t) => t('screen.Campaign'),
});
