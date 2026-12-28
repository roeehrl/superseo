/** Each campaign that goes on or waits, with its state and its next dated step. */
import { stateWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { DecisionWaits } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  type ChipProps,
  Cols,
  Empty,
  Grow,
  Note,
  Row,
  SectionHead,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { Bar } from './shared.tsx';

const { useReadPages, useGo } = screenHooks('ProductOverview');

type Campaign = DataOf<'main', 'campaign.list'>['items'][number];

const looks = {
  proposed: 'magenta',
  active: 'fair',
  paused: 'watch',
  finished: 'plain',
  discarded: 'plain',
} as const satisfies Record<Campaign['state'], ChipProps['state']>;

const whyNoClicks = {
  no_placement: 'productOverview.campaign.no_placement',
  no_link: 'productOverview.campaign.no_link',
  not_connected: 'productOverview.campaign.not_connected',
} as const satisfies Record<NonNullable<Campaign['results']['clicks']['why_none']>, string>;

function Figure({ value, label }: { value: string; label: string }) {
  return (
    <Stack gap={0}>
      <Text size="heading" face="title" weight={600}>
        {value}
      </Text>
      <Text size="tiny" tone="faint">
        {label}
      </Text>
    </Stack>
  );
}

function OneCampaign({ campaign, product }: { campaign: Campaign; product: Product }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const { tasks, results, next_step: next, state, revisions_open } = campaign;
  const { clicks } = results;
  const networks = [...new Set(campaign.venues.map(({ name }) => name))];
  return (
    <Card
      title={campaign.name}
      level={3}
      anchor={`campaign-${campaign.id}`}
      actions={<Chip state={looks[state]}>{stateWord(locale, 'campaigns', state)}</Chip>}
      footer={
        <Row gap={12}>
          <Text size="small" tone="dim">
            {next === null
              ? t('productOverview.campaign.no_next')
              : t('productOverview.campaign.next', { day: format.day(next.due_date), title: next.title })}
          </Text>
          <Grow />
          <Button
            label={t('productOverview.campaign.open')}
            name={t('productOverview.campaign.open_name', { name: campaign.name })}
            kind="ink"
            size="small"
            href={go.to('Campaign', { product: product.key, campaign: campaign.id })}
          />
        </Row>
      }
    >
      <Stack gap={12}>
        {networks.length === 0 ? null : (
          <Row wrap gap={6}>
            {networks.map((name) => (
              <Tag key={name}>{name}</Tag>
            ))}
          </Row>
        )}
        {tasks.total === 0 ? null : (
          <Bar
            label={t('productOverview.campaign.tasks')}
            share={tasks.done / tasks.total}
            value={t('productOverview.campaign.tasks_done', {
              done: format.number(tasks.done),
              count: tasks.total,
            })}
          />
        )}
        <Row gap={24} align="start" wrap>
          <Figure
            value={format.number(results.placements_live)}
            label={t('productOverview.campaign.live', { count: results.placements_live })}
          />
          {clicks.value === null ? null : (
            <Figure
              value={format.number(clicks.value)}
              label={t('productOverview.campaign.clicks', { count: clicks.value })}
            />
          )}
          <Figure
            value={format.number(results.conversations)}
            label={t('productOverview.campaign.conversations', { count: results.conversations })}
          />
        </Row>
        {clicks.why_none === null ? (
          clicks.not_counted === 0 ? null : (
            <Text size="small" tone="dim">
              {t('productOverview.campaign.not_counted', { count: clicks.not_counted })}
            </Text>
          )
        ) : (
          <Text size="small" tone="dim">
            {t(whyNoClicks[clicks.why_none])}
          </Text>
        )}
        {state !== 'proposed' ? null : (
          <DecisionWaits
            would={campaign.default_action === 'accept' ? t('productOverview.campaign.would') : null}
            answer_by={campaign.answer_by}
          />
        )}
        {revisions_open === 0 ? null : (
          <Note
            state="magenta"
            icon="bulb"
            title={t('productOverview.campaign.revisions', { count: revisions_open })}
          />
        )}
      </Stack>
    </Card>
  );
}

export function Campaigns({ product }: { product: Product }) {
  const { t } = useWords();
  const go = useGo();
  const list = useReadPages(
    'campaign.list',
    { product_id: product.id, limit: 200 },
    { events: ['campaign.*', 'task.*', 'revision.*', 'placement.*'] },
  );
  const isWhole = useEveryPage(list);
  const isOpen = ({ state }: Campaign) => state === 'proposed' || state === 'active' || state === 'paused';
  const ended = list.items.filter((one) => !isOpen(one)).length;
  return (
    <Stack gap={12} anchor="campaigns" label={t('productOverview.campaign.title')}>
      <SectionHead
        title={t('productOverview.campaign.title')}
        actions={
          !isWhole || ended === 0 ? undefined : (
            <Text size="small" tone="faint">
              {t('productOverview.campaign.ended', { count: ended })}
            </Text>
          )
        }
      />
      <ListReading
        read={list}
        empty={
          <Empty
            icon="megaphone"
            action={
              <Button
                label={t('productOverview.campaign.to_campaigns')}
                href={go.to('Campaign', { product: product.key })}
              />
            }
          >
            {t('productOverview.campaign.none')}
          </Empty>
        }
      >
        {(items) => {
          const open = items.filter(isOpen);
          if (open.length === 0) {
            return (
              <Empty
                icon="megaphone"
                action={
                  <Button
                    label={t('productOverview.campaign.to_campaigns')}
                    href={go.to('Campaign', { product: product.key })}
                  />
                }
              >
                {t('productOverview.campaign.none_open')}
              </Empty>
            );
          }
          return (
            <Cols min={340}>
              {open.map((campaign) => (
                <OneCampaign key={campaign.id} campaign={campaign} product={product} />
              ))}
            </Cols>
          );
        }}
      </ListReading>
    </Stack>
  );
}
