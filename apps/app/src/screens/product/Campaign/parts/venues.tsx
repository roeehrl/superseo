/** Venues of a campaign, enriched with account standing, standing approvals, and rule details drawer. */
import { routeWord, standingKindWord, textTierWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { RecordLink, RouteMark, TierMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Drawer,
  Empty,
  Eyebrow,
  Facts,
  List,
  ListRow,
  Mono,
  Note,
  Row,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { separator } from '../../ProductOverview/parts/shared.tsx';
import type { AccountItem, CampaignFull, CampaignVenue, StandingItem } from './campaign.ts';

const { useRead, useReadPages, useGo } = screenHooks('Campaign');

function VenueDrawer({ venueId, name, onClose }: { venueId: string; name: string; onClose: () => void }) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const go = useGo();
  useHold('dialog', true);
  const read = useRead('venue.get', { venue_id: venueId }, { events: ['venue.*'] });
  return (
    <Drawer
      open
      title={name}
      eyebrow={t('campaign.venue.drawer_rules')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      width="wide"
      anchor="venue-drawer"
    >
      <Reading read={read}>
        {(venue) => (
          <Stack gap={16}>
            <Row wrap gap={8}>
              <Text size="small" tone="dim">
                {venue.verification.last_verified_at === null
                  ? t('campaign.venue.drawer_unverified')
                  : t('campaign.venue.drawer_verified', {
                      day: format.day(venue.verification.last_verified_at),
                    })}
              </Text>
              <Button
                label={t('campaign.venue.open_page')}
                kind="ghost"
                size="small"
                iconEnd="right"
                href={go.to('VenueDetail', { venue: venue.id })}
                anchor="open-venue-detail"
              />
            </Row>
            {venue.rules_source === 'third_party' ? (
              <Note state="watch" title={t('campaign.venue.drawer_third_party')} />
            ) : null}
            {venue.reports.length === 0 ? null : (
              <Note
                state="sea"
                title={t('campaign.venue.drawer_report_pending', { count: venue.reports.length })}
              />
            )}
            <Facts
              termWidth={128}
              items={[
                ...(venue.works_there === ''
                  ? []
                  : [{ key: 'works', term: t('campaign.venue.drawer_works'), value: venue.works_there }]),
                ...(venue.gets_removed === ''
                  ? []
                  : [
                      { key: 'removed', term: t('campaign.venue.drawer_removed'), value: venue.gets_removed },
                    ]),
                ...(venue.disclosure_maker === null || !venue.disclosure_maker.required
                  ? []
                  : [
                      {
                        key: 'maker',
                        term: t('campaign.venue.drawer_maker'),
                        value: venue.disclosure_maker.how ?? t('campaign.venue.drawer_maker'),
                      },
                    ]),
              ]}
            />
            <Stack gap={6}>
              <Eyebrow>{t('campaign.venue.drawer_rules')}</Eyebrow>
              {venue.rules.length === 0 ? (
                <Text size="small" tone="dim">
                  {t('campaign.venue.drawer_no_rules')}
                </Text>
              ) : (
                <List label={t('campaign.venue.drawer_rules')}>
                  {venue.rules.map((rule, at) => (
                    <ListRow
                      key={rule.text}
                      title={rule.text}
                      last={at === venue.rules.length - 1}
                      meta={
                        rule.source_url === null ? undefined : (
                          <Mono size="tiny" tone="faint">
                            {rule.source_url}
                          </Mono>
                        )
                      }
                    />
                  ))}
                </List>
              )}
            </Stack>
            {venue.changes.length === 0 ? null : (
              <Stack gap={6}>
                <Eyebrow>{t('campaign.venue.drawer_changes')}</Eyebrow>
                <List label={t('campaign.venue.drawer_changes')}>
                  {venue.changes.map((change, at) => (
                    <ListRow
                      key={change.id}
                      title={t('campaign.venue.drawer_change_on', {
                        what: change.what,
                        day: format.day(change.at),
                      })}
                      last={at === venue.changes.length - 1}
                    />
                  ))}
                </List>
              </Stack>
            )}
          </Stack>
        )}
      </Reading>
    </Drawer>
  );
}

function usePacingText(): (pacing: CampaignVenue['pacing']) => string {
  const { t, format } = useWords();
  return (pacing) => {
    const parts: string[] = [];
    if (pacing.account_per_day !== null)
      parts.push(t('campaign.venue.pacing_day', { value: format.number(pacing.account_per_day) }));
    if (pacing.account_per_week !== null)
      parts.push(t('campaign.venue.pacing_week', { value: format.number(pacing.account_per_week) }));
    if (pacing.community !== null)
      parts.push(
        t('campaign.venue.pacing_community', {
          posts: format.number(pacing.community.posts),
          days: format.number(pacing.community.days),
        }),
      );
    if (pacing.promotional_share !== null)
      parts.push(
        t(
          pacing.promotional_share.is_under
            ? 'campaign.venue.pacing_share_under'
            : 'campaign.venue.pacing_share',
          { percent: format.number(pacing.promotional_share.percent) },
        ),
      );
    if (pacing.listing_change !== null)
      parts.push(
        t('campaign.venue.pacing_listing', {
          changes: format.number(pacing.listing_change.changes),
          days: format.number(pacing.listing_change.days),
        }),
      );
    if (pacing.open_pull_requests_most !== null)
      parts.push(t('campaign.venue.pacing_prs', { value: format.number(pacing.open_pull_requests_most) }));
    if (pacing.messages_most !== null)
      parts.push(t('campaign.venue.pacing_mail', { value: format.number(pacing.messages_most) }));
    return parts.length === 0 ? t('campaign.venue.pacing_default') : parts.join(separator);
  };
}

const standingWords = {
  good: 'campaign.venue.standing_good',
  new: 'campaign.venue.standing_new',
  limited: 'campaign.venue.standing_limited',
  restricted: 'campaign.venue.standing_restricted',
  unknown: 'campaign.venue.standing_unknown',
} as const satisfies Record<AccountItem['standing'], string>;

export function VenuesCard({ product, campaign }: { product: Product; campaign: CampaignFull }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const pacingText = usePacingText();
  const [selected, setSelected] = useState<{ id: string; name: string } | null>(null);

  const accounts = useReadPages(
    'account.list',
    { product_id: product.id, limit: 100 },
    { events: ['placement.*', 'pause.*', 'standing.*'] },
  );
  const standings = useReadPages(
    'standing.list',
    { product_id: product.id, states: ['active'], limit: 100 },
    { events: ['standing.*'] },
  );
  useEveryPage(accounts);
  useEveryPage(standings);

  const accountById = new Map<string, AccountItem>(accounts.items.map((item) => [item.id, item]));
  const standingsByVenue = (venueId: string): StandingItem[] =>
    standings.items.filter(
      (one) => one.venue_id === venueId && (one.campaign_id === null || one.campaign_id === campaign.id),
    );

  return (
    <Card
      title={t('campaign.venue.title')}
      level={2}
      note={t('campaign.venue.note')}
      body="flush"
      anchor="venues"
      actions={
        <Button
          label={t('campaign.venue.rulebook')}
          kind="ghost"
          size="small"
          iconEnd="right"
          href={go.to('Rulebook', {})}
          anchor="open-rulebook"
        />
      }
    >
      {campaign.venues.length === 0 ? (
        <Empty icon="map">{t('campaign.venue.none')}</Empty>
      ) : (
        <Table
          label={t('campaign.venue.title')}
          rows={campaign.venues}
          keyOf={({ venue }) => venue.id}
          anchorOf={({ venue }) => `venue-${venue.id}`}
          onOpen={({ venue }) => setSelected({ id: venue.id, name: venue.name })}
          selected={selected?.id}
          minWidth={680}
          columns={[
            {
              key: 'venue',
              head: t('campaign.venue.col_venue'),
              share: 2.3,
              text: ({ venue }) => venue.name,
              cell: (row) => {
                const fullAccount = row.account === null ? undefined : accountById.get(row.account.id);
                const accountLine =
                  row.account === null
                    ? t('campaign.venue.no_account')
                    : row.account.is_removed
                      ? t('campaign.venue.account_removed', { handle: row.account.handle })
                      : row.account.is_paused
                        ? t('campaign.venue.account_paused', { handle: row.account.handle })
                        : fullAccount?.age_days != null
                          ? t('campaign.venue.account_age', {
                              handle: row.account.handle,
                              days: format.number(fullAccount.age_days),
                            })
                          : fullAccount !== undefined
                            ? t('campaign.venue.account_standing', {
                                handle: row.account.handle,
                                standing: t(standingWords[fullAccount.standing]),
                              })
                            : row.account.handle;
                return (
                  <Stack gap={2}>
                    <Text weight={600}>{row.venue.name}</Text>
                    <Text size="tiny" tone="faint">
                      {accountLine}
                    </Text>
                    <Row wrap gap={4}>
                      {!row.is_connected ? (
                        <Chip state="watch">{t('campaign.venue.not_connected')}</Chip>
                      ) : null}
                      {row.is_paused ? <Chip state="watch">{t('campaign.venue.paused')}</Chip> : null}
                      {fullAccount?.stopped != null ? (
                        <Chip state="foul">{t('campaign.venue.account_stopped')}</Chip>
                      ) : null}
                      {row.rules_changed_at === null ? null : (
                        <Chip state="watch">
                          {t('campaign.venue.rules_changed', { day: format.day(row.rules_changed_at) })}
                        </Chip>
                      )}
                    </Row>
                  </Stack>
                );
              },
            },
            {
              key: 'route',
              head: t('campaign.venue.col_route'),
              share: 1.4,
              text: ({ route }) => routeWord(locale, route),
              cell: (row) => {
                const active =
                  row.standing_approvals.length > 0
                    ? row.standing_approvals
                    : standingsByVenue(row.venue.id).map((one) => ({
                        id: one.id,
                        kind: one.kind,
                        ends_at: one.ends_at,
                      }));
                return (
                  <Stack gap={4}>
                    <RouteMark route={row.route} />
                    {active.map((standing) => (
                      <RecordLink key={standing.id} kind="standing_approvals" id={standing.id}>
                        {t('campaign.venue.standing_until', {
                          kind: standingKindWord(locale, standing.kind),
                          day: format.day(standing.ends_at),
                        })}
                      </RecordLink>
                    ))}
                  </Stack>
                );
              },
            },
            {
              key: 'tier',
              head: t('campaign.venue.col_tier'),
              share: 1.2,
              text: ({ text_tier }) => textTierWord(locale, text_tier),
              cell: ({ text_tier }) => <TierMark tier={text_tier} />,
            },
            {
              key: 'pacing',
              head: t('campaign.venue.col_pacing'),
              share: 1.9,
              cell: ({ pacing }) => (
                <Text size="small" tone="dim">
                  {pacingText(pacing)}
                </Text>
              ),
            },
            {
              key: 'so_far',
              head: t('campaign.venue.col_so_far'),
              share: 1.2,
              text: ({ placements }) => t('campaign.venue.placements', { count: placements }),
              cell: ({ venue, placements }) => (
                <Stack gap={4}>
                  <Text size="small">{t('campaign.venue.placements', { count: placements })}</Text>
                  <Button
                    label={t('campaign.venue.open_rules')}
                    name={t('campaign.venue.open_rules_name', { name: venue.name })}
                    size="small"
                    kind="ghost"
                    anchor={`venue-details-${venue.id}`}
                    onPress={() => setSelected({ id: venue.id, name: venue.name })}
                  />
                </Stack>
              ),
            },
          ]}
        />
      )}
      {selected === null ? null : (
        <VenueDrawer
          key={selected.id}
          venueId={selected.id}
          name={selected.name}
          onClose={() => setSelected(null)}
        />
      )}
    </Card>
  );
}
