/** ProductCommunities: `/p/:product/communities`. Chapter 18a section 10.8. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { useEveryPage, useWhyNot } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Outside, RouteMark, TierMark, useStandingName } from '@superseo/screens/records';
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
  Progress,
  Row,
  Stack,
  Table,
  Text,
  useTheme,
} from '@superseo/ui';
import {
  clamp,
  DataTable,
  Drawing,
  label as drawLabel,
  Legend,
  line,
  linearScale,
  type Shape,
  SurveyMark,
  tones,
  useWidth,
} from '@superseo/ui/charts';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import {
  type AccountRow,
  ListenDialog,
  OverrideDialog,
  ProposeStandingDialog,
  ReportDialog,
  RequestPlaceDialog,
  TieDialog,
  type VenueRow,
} from './parts/dialogs.tsx';
import { OfProduct, useVerificationLabel } from './parts/shared.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('ProductCommunities');

const standingStateWords = {
  good: 'productCommunities.standing_state.good',
  new: 'productCommunities.standing_state.new',
  limited: 'productCommunities.standing_state.limited',
  restricted: 'productCommunities.standing_state.restricted',
  unknown: 'productCommunities.standing_state.unknown',
} as const;

const tripWords = {
  account_warning: 'productCommunities.trip.account_warning',
  complaint: 'productCommunities.trip.complaint',
  mail_health: 'productCommunities.trip.mail_health',
  sent_back: 'productCommunities.trip.sent_back',
  fact_changed: 'productCommunities.trip.fact_changed',
  rule_changed: 'productCommunities.trip.rule_changed',
  budget: 'productCommunities.trip.budget',
  paused: 'productCommunities.trip.paused',
  removed: 'productCommunities.trip.removed',
} as const;

function lookupOf<const MapType extends Record<string, string>>(
  map: MapType,
  key: string,
): MapType[keyof MapType] | undefined {
  return Object.hasOwn(map, key) ? map[key as keyof MapType] : undefined;
}

function VerifyBadge({ state, lastVerifiedAt }: { state: string; lastVerifiedAt: string | null }) {
  const label = useVerificationLabel(state, lastVerifiedAt);
  const chipState = state === 'verified' ? 'fair' : 'watch';
  return <Chip state={chipState}>{label}</Chip>;
}

interface MapSpot {
  readonly id: string;
  readonly name: string;
  readonly fit: number | null;
  readonly openness: number | null;
  readonly kind: 'part' | 'none' | 'ours';
  readonly detail: string;
}

function CommunityScatter({
  label,
  places,
  corners,
  axes,
  legend,
  heads,
}: {
  label: string;
  places: readonly MapSpot[];
  corners: { topStart: string; topEnd: string; bottomStart: string; bottomEnd: string };
  axes: { fit: string; openness: string };
  legend: readonly { mark: 'dot' | 'ring'; tone: 'ink' | 'ours'; label: string }[];
  heads: { place: string; what: string };
}) {
  const { width: screenWidth } = useTheme();
  const [width, onLayout] = useWidth(720);
  const drawn = useMemo(() => {
    const height = 400;
    const left = 44;
    const top = 12;
    const right = width - 20;
    const bottom = height - 42;
    const cx = (left + right) / 2;
    const cy = (top + bottom) / 2;
    const x = linearScale([0, 1], [left + 26, right - 26]);
    const y = linearScale([0, 1], [bottom - 26, top + 26]);
    const ticks = [0, 0.25, 0.5, 0.75, 1];
    const plotted = places
      .filter((p): p is MapSpot & { fit: number; openness: number } => p.fit !== null && p.openness !== null)
      .map((place, index, all) => {
        const dupIndex = all
          .slice(0, index)
          .filter(
            (other) =>
              Math.abs(other.openness - place.openness) < 0.04 && Math.abs(other.fit - place.fit) < 0.04,
          ).length;
        const offsetX = dupIndex > 0 ? (dupIndex % 2 === 0 ? 1 : -1) * 14 : 0;
        const offsetY = dupIndex > 0 ? -Math.ceil(dupIndex / 2) * 12 : 0;
        const px = clamp(x.at(place.openness) + offsetX, left + 18, right - 24);
        const py = clamp(y.at(place.fit) + offsetY, top + 22, bottom - 22);
        return { ...place, px, py };
      });

    const shapes: Shape[] = [
      { kind: 'rect', x: cx, y: top, w: right - cx, h: cy - top, fill: 'land' },
      { kind: 'rect', x: left, y: top, w: right - left, h: bottom - top, stroke: 'line2', width: 1 },
      line(
        [
          [cx, top],
          [cx, bottom],
        ],
        { stroke: 'line2', width: 1 },
      ),
      line(
        [
          [left, cy],
          [right, cy],
        ],
        { stroke: 'line2', width: 1 },
      ),
      ...ticks.flatMap((tick): Shape[] => [
        drawLabel(String(Math.round(tick * 100)), x.at(tick), bottom + 14, {
          anchor: 'middle',
          fill: 'ink3',
        }),
        drawLabel(String(Math.round(tick * 100)), left - 8, y.at(tick) + 3, {
          anchor: 'end',
          fill: 'ink3',
        }),
      ]),
      drawLabel(corners.topStart, left + 10, top + 18, { anchor: 'start', fill: 'ink3' }),
      drawLabel(corners.topEnd, right - 10, top + 18, { anchor: 'end', fill: 'ink3' }),
      drawLabel(corners.bottomStart, left + 10, bottom - 10, { anchor: 'start', fill: 'ink3' }),
      drawLabel(corners.bottomEnd, right - 10, bottom - 10, { anchor: 'end', fill: 'ink3' }),
      drawLabel(axes.openness, right, height - 8, { anchor: 'end', fill: 'ink2' }),
      drawLabel(axes.fit, left, height - 8, { anchor: 'start', fill: 'ink2' }),
      ...plotted.flatMap((spot): Shape[] => {
        const labelOnLeft = spot.px > right - 150;
        const markShapes: Shape[] =
          spot.kind === 'ours'
            ? [
                { kind: 'circle', x: spot.px, y: spot.py, r: 9, fill: tones.ours.wash },
                { kind: 'circle', x: spot.px, y: spot.py, r: 5, fill: tones.ours.mark },
              ]
            : [
                {
                  kind: 'circle',
                  x: spot.px,
                  y: spot.py,
                  r: 5.5,
                  fill: spot.kind === 'part' ? 'ink' : 'card',
                  stroke: 'ink',
                  width: 1.5,
                },
              ];
        return [
          ...markShapes,
          drawLabel(spot.name, labelOnLeft ? spot.px - 10 : spot.px + 10, spot.py + 4, {
            anchor: labelOnLeft ? 'end' : 'start',
            fill: 'ink',
            halo: 'card',
          }),
        ];
      }),
    ];
    return { height, shapes };
  }, [places, corners, axes, width]);

  return (
    <Stack gap={8} label={label}>
      {screenWidth === 'phone' ? (
        <Text tone="dim">{label}</Text>
      ) : (
        <>
          <Legend entries={legend} />
          <View onLayout={onLayout} style={{ minHeight: drawn.height, overflow: 'hidden' }}>
            <Drawing shapes={drawn.shapes} width={width} height={drawn.height} label={label} />
          </View>
        </>
      )}
      <DataTable
        caption={label}
        shown={false}
        columns={[{ head: heads.place }, { head: heads.what }]}
        rows={places.map((p) => ({ id: p.id, cells: [p.name, p.detail] }))}
      />
      <SurveyMark from={[{ source: label }]} />
    </Stack>
  );
}

function OneProduct({ product }: { product: Product }) {
  const { t, format } = useWords();
  const go = useGo();
  const standingName = useStandingName();
  const [tieVenue, setTieVenue] = useState<VenueRow | null>(null);
  const [listenVenue, setListenVenue] = useState<VenueRow | null>(null);
  const [overrideVenue, setOverrideVenue] = useState<VenueRow | null>(null);
  const [reportVenue, setReportVenue] = useState<VenueRow | null>(null);
  const [proposeVenue, setProposeVenue] = useState<VenueRow | null>(null);
  const [showRequest, setShowRequest] = useState(false);

  const whyNotTie = useWhyNot('venue.product_set');
  const whyNotListen = useWhyNot('venue.listen_set');
  const whyNotOverride = useWhyNot('venue.override_set');
  const whyNotPropose = useWhyNot('standing.propose');
  const whyNotReport = useWhyNot('venue.report');
  const whyNotRequest = useWhyNot('venue.request_add');

  const diagram = useRead(
    'product.diagram_get',
    { product_id: product.id, diagram: 'communities' },
    { events: ['venue.*', 'product.*'] },
  );
  const venues = useReadPages(
    'venue.list',
    { product_id: product.id, tied: true, limit: 100 },
    { events: ['venue.*', 'standing.*'] },
  );
  useEveryPage(venues);
  const accounts = useReadPages(
    'account.list',
    { product_id: product.id, limit: 50 },
    { events: ['placement.*'] },
  );
  const placements = useRead(
    'placement.list',
    { product_id: product.id, limit: 50 },
    { events: ['placement.*'] },
  );
  const standings = useRead(
    'standing.list',
    { product_id: product.id, limit: 100 },
    { events: ['standing.*'] },
  );
  const opportunities = useRead(
    'venue.opportunity_list',
    { product_id: product.id, limit: 10 },
    { events: ['opportunity.*'] },
  );
  const isArchived = product.state === 'archived';
  const archivedReason = isArchived ? t('productCommunities.archived.about') : undefined;
  const checkStanding = useAct('account.standing_check', {
    refresh: ['account.list'],
  });

  const emailVenueIds = new Set(venues.items.filter((v) => v.network === 'email').map((v) => v.id));
  const allVenues = venues.items.filter((v) => v.network !== 'email');
  const fitOf = (venue: VenueRow): number =>
    venue.ties.find((one) => one.product_id === product.id)?.fit ?? -1;
  const activeVenues = allVenues
    .filter((venue) => {
      const tie = venue.ties.find((one) => one.product_id === product.id);
      return tie !== undefined && (tie.state === 'active' || tie.state === 'watching');
    })
    .toSorted((a, b) => fitOf(b) - fitOf(a));
  const closedVenues = allVenues
    .filter((venue) => {
      const tie = venue.ties.find((one) => one.product_id === product.id);
      return tie === undefined || tie.state === 'closed' || tie.state === 'paused';
    })
    .toSorted((a, b) => fitOf(b) - fitOf(a));

  const standingFor = (venueId: string) =>
    standings.state === 'ready'
      ? (standings.data.items.find(
          (item) => item.venue_id === venueId && (item.state === 'active' || item.state === 'paused'),
        ) ?? null)
      : null;

  const lastPlacementFor = (venueId: string) =>
    placements.state === 'ready'
      ? (placements.data.items.find((item) => item.venue_id === venueId) ?? null)
      : null;

  const mapSpots: MapSpot[] =
    diagram.state === 'ready'
      ? diagram.data.nodes
          .filter(
            (node) =>
              !emailVenueIds.has(node.id) &&
              !(node.title ?? '').toLowerCase().includes('email to a buyer') &&
              !(node.title ?? '').toLowerCase().includes('email to an editor'),
          )
          .map((node) => ({
            id: node.id,
            name: node.title ?? node.id,
            fit: node.community?.fit ?? null,
            openness: node.community?.openness ?? null,
            kind: node.community?.taking ?? ('none' as const),
            detail: node.detail ?? '',
          }))
      : [];

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('productCommunities.eyebrow.counts', {
          mapped: allVenues.length,
          active: activeVenues.length,
          closed: closedVenues.length,
        })}
        title={
          venues.state !== 'ready'
            ? t('productCommunities.title.loading', { product: product.name })
            : allVenues.length === 0
              ? t('productCommunities.title.none', { product: product.name })
              : t('productCommunities.title.summary', {
                  product: product.name,
                  mapped: allVenues.length,
                  active: activeVenues.length,
                })
        }
        sub={t('productCommunities.sub')}
        actions={
          <>
            <Button
              label={t('productCommunities.action.rulebook')}
              icon="book"
              href={go.to('Rulebook', {})}
              anchor="open-rulebook"
            />
            <Button
              label={t('productCommunities.action.accounts')}
              icon="key"
              href={go.to('Accounts', {})}
              anchor="open-accounts"
            />
            <Button
              label={t('productCommunities.action.ask_place')}
              icon="plus"
              disabled={isArchived || whyNotRequest !== null}
              reason={archivedReason ?? whyNotRequest ?? undefined}
              onPress={() => setShowRequest(true)}
              anchor="ask-place"
            />
            <Button
              label={t('productCommunities.action.opportunities')}
              kind="ink"
              icon="radar"
              href={go.to('Opportunities', { product: product.key })}
              anchor="open-opportunities"
            />
          </>
        }
      />

      {isArchived ? (
        <Note state="watch" title={t('productCommunities.archived.title')} anchor="archived-readonly">
          {t('productCommunities.archived.about')}
        </Note>
      ) : null}

      <Kpis
        items={[
          {
            key: 'mapped',
            label: t('productCommunities.kpi.mapped'),
            value: venues.hasMore ? `${format.number(allVenues.length)}+` : format.number(allVenues.length),
            source: venues.hasMore
              ? t('productCommunities.kpi.at_least', { count: allVenues.length })
              : t('productCommunities.kpi.mapped'),
          },
          {
            key: 'active',
            label: t('productCommunities.kpi.active'),
            value: venues.hasMore
              ? `${format.number(activeVenues.length)}+`
              : format.number(activeVenues.length),
            source: venues.hasMore
              ? t('productCommunities.kpi.at_least', { count: activeVenues.length })
              : t('productCommunities.kpi.active'),
          },
          {
            key: 'closed',
            label: t('productCommunities.kpi.closed'),
            value: venues.hasMore
              ? `${format.number(closedVenues.length)}+`
              : format.number(closedVenues.length),
            source: venues.hasMore
              ? t('productCommunities.kpi.at_least', { count: closedVenues.length })
              : t('productCommunities.kpi.closed'),
          },
          {
            key: 'conversations',
            label: t('productCommunities.kpi.conversations'),
            value:
              opportunities.state === 'ready'
                ? opportunities.data.next_cursor !== null
                  ? `${format.number(opportunities.data.items.length)}+`
                  : format.number(opportunities.data.items.length)
                : '–',
            source:
              opportunities.state === 'ready' && opportunities.data.next_cursor !== null
                ? t('productCommunities.kpi.showing', { count: opportunities.data.items.length })
                : t('productCommunities.kpi.conversations'),
          },
          {
            key: 'placements',
            label: t('productCommunities.kpi.placements'),
            value:
              placements.state === 'ready'
                ? placements.data.next_cursor !== null
                  ? `${format.number(placements.data.items.length)}+`
                  : format.number(placements.data.items.length)
                : '–',
            source:
              placements.state === 'ready' && placements.data.next_cursor !== null
                ? t('productCommunities.kpi.showing', { count: placements.data.items.length })
                : t('productCommunities.kpi.placements'),
          },
        ]}
      />

      <MainAside
        width="wide"
        aside={
          <Card
            title={t('productCommunities.accounts.title')}
            level={2}
            actions={
              <Button
                label={t('productCommunities.action.add_account')}
                size="small"
                kind="ghost"
                href={go.to('Accounts', {})}
                anchor="add-account"
              />
            }
          >
            <ActAnswer
              act={checkStanding}
              label={t('productCommunities.action.check_standing')}
              done={t('productCommunities.accounts.checked')}
            />
            <ListReading
              read={accounts}
              empty={
                <Empty
                  icon="key"
                  action={
                    <Button
                      label={t('productCommunities.action.add_account')}
                      href={go.to('Accounts', {})}
                      anchor="empty-add-account"
                    />
                  }
                >
                  {t('productCommunities.accounts.empty')}
                </Empty>
              }
            >
              {(items) => (
                <Stack gap={12}>
                  {items.map((acc: AccountRow) => {
                    const usedPct =
                      acc.promotional_share === null ? null : Math.round(acc.promotional_share * 100);
                    const isOver = acc.promotional_limit.is_over;
                    const limit = Math.max(acc.promotional_limit.percent, usedPct ?? 0, 1);
                    return (
                      <Card key={acc.id} level={3} anchor={`account-${acc.id}`}>
                        <Stack gap={6}>
                          <Row wrap gap={8}>
                            <Text size="small" face="mono" weight={600}>
                              {acc.handle}
                            </Text>
                            <Text size="small" tone="dim">
                              {acc.place.name}
                            </Text>
                            <Grow />
                            {isOver ? (
                              <Chip state="foul">{t('productCommunities.accounts.over_limit')}</Chip>
                            ) : (
                              <Chip state={acc.standing === 'good' ? 'fair' : 'watch'}>
                                {t('productCommunities.accounts.standing', {
                                  standing: (() => {
                                    const w = lookupOf(standingStateWords, acc.standing);
                                    return w !== undefined ? t(w) : acc.standing;
                                  })(),
                                })}
                              </Chip>
                            )}
                          </Row>
                          {usedPct === null ? (
                            <Text size="small" tone="dim">
                              {t('productCommunities.accounts.promo_unknown')}
                            </Text>
                          ) : (
                            <Stack gap={4}>
                              <Text size="small" face="mono">
                                {t('productCommunities.accounts.promo', {
                                  used: usedPct,
                                  limit: acc.promotional_limit.percent,
                                })}
                              </Text>
                              <Progress
                                label={acc.handle}
                                share={usedPct / limit}
                                value={t('productCommunities.accounts.promo', {
                                  used: usedPct,
                                  limit: acc.promotional_limit.percent,
                                })}
                                state={isOver ? 'foul' : 'plain'}
                              />
                            </Stack>
                          )}
                          <Row wrap gap={6}>
                            {acc.pacing.held_by.includes('too_young') ? (
                              <Chip state="watch">
                                {acc.pacing.young_until !== null
                                  ? t('productCommunities.accounts.young_until', {
                                      day: format.day(acc.pacing.young_until),
                                    })
                                  : t('productCommunities.accounts.young')}
                              </Chip>
                            ) : null}
                            {acc.paused !== null ? (
                              <Chip state="watch">{t('productCommunities.accounts.paused')}</Chip>
                            ) : null}
                            <Grow />
                            <ActButton
                              act={checkStanding}
                              input={{ account_id: acc.id }}
                              label={t('productCommunities.action.check_standing')}
                              size="small"
                              disabled={isArchived}
                              reason={archivedReason}
                              anchor={`check-standing-${acc.id}`}
                              elsewhere
                            />
                          </Row>
                          {acc.stopped !== null ? (
                            <Text size="small" tone="foul">
                              {t('productCommunities.accounts.warning')}
                            </Text>
                          ) : null}
                        </Stack>
                      </Card>
                    );
                  })}
                </Stack>
              )}
            </ListReading>
          </Card>
        }
      >
        <Card
          title={t('productCommunities.map.title')}
          level={2}
          note={t('productCommunities.map.note')}
          anchor="map"
        >
          <Reading read={diagram}>
            {() =>
              mapSpots.length === 0 ? (
                <Empty icon="compass">{t('productCommunities.map.empty')}</Empty>
              ) : (
                <CommunityScatter
                  label={t('productCommunities.map.title')}
                  places={mapSpots}
                  corners={{
                    topStart: t('productCommunities.map.corner_top_start'),
                    topEnd: t('productCommunities.map.corner_top_end'),
                    bottomStart: t('productCommunities.map.corner_bottom_start'),
                    bottomEnd: t('productCommunities.map.corner_bottom_end'),
                  }}
                  axes={{
                    fit: t('productCommunities.map.axis_fit'),
                    openness: t('productCommunities.map.axis_openness'),
                  }}
                  legend={[
                    { mark: 'dot', tone: 'ink', label: t('productCommunities.map.legend_part') },
                    { mark: 'ring', tone: 'ink', label: t('productCommunities.map.legend_none') },
                    { mark: 'dot', tone: 'ours', label: t('productCommunities.map.legend_ours') },
                  ]}
                  heads={{
                    place: t('productCommunities.map.head_place'),
                    what: t('productCommunities.map.head_what'),
                  }}
                />
              )
            }
          </Reading>
        </Card>
      </MainAside>

      <Card
        title={t('productCommunities.active.title', { product: product.name })}
        level={2}
        body="flush"
        actions={
          <Button
            label={t('productCommunities.action.placements')}
            size="small"
            kind="ghost"
            href={go.to('Placements', { product: product.key })}
            anchor="open-placements"
          />
        }
      >
        <ListReading read={venues} empty={<Empty icon="book">{t('productCommunities.active.empty')}</Empty>}>
          {() =>
            activeVenues.length === 0 ? (
              <Empty icon="book">{t('productCommunities.active.empty')}</Empty>
            ) : (
              <Table
                label={t('productCommunities.active.title', { product: product.name })}
                rows={activeVenues}
                keyOf={(row) => row.id}
                anchorOf={(row) => `venue-${row.id}`}
                minWidth={1020}
                columns={[
                  {
                    key: 'community',
                    head: t('productCommunities.col.community'),
                    share: 1.8,
                    text: (row) => row.name,
                    cell: (row) => (
                      <Stack gap={4}>
                        <Text size="small" weight={600}>
                          {row.name}
                        </Text>
                        <VerifyBadge
                          state={row.verification.state}
                          lastVerifiedAt={row.verification.last_verified_at}
                        />
                        {row.waiting_for_reading.length > 0 ? (
                          <Chip state="watch">{t('productCommunities.rule_changed')}</Chip>
                        ) : null}
                      </Stack>
                    ),
                  },
                  {
                    key: 'fit',
                    head: t('productCommunities.col.fit'),
                    share: 0.55,
                    numeric: true,
                    text: (row) => {
                      const tie = row.ties.find((one) => one.product_id === product.id);
                      return tie?.fit === null || tie?.fit === undefined
                        ? '–'
                        : String(Math.round(tie.fit * 100));
                    },
                    cell: (row) => {
                      const tie = row.ties.find((one) => one.product_id === product.id);
                      return (
                        <Text size="small" face="mono" weight={600}>
                          {tie?.fit === null || tie?.fit === undefined
                            ? '–'
                            : format.number(Math.round(tie.fit * 100))}
                        </Text>
                      );
                    },
                  },
                  {
                    key: 'rule',
                    head: t('productCommunities.col.rule'),
                    share: 1.3,
                    cell: (row) => {
                      const promoWords = {
                        welcome: 'productCommunities.self_promo.welcome',
                        case_by_case: 'productCommunities.self_promo.case_by_case',
                        limited: 'productCommunities.self_promo.limited',
                        banned: 'productCommunities.self_promo.banned',
                      } as const;
                      const summary =
                        row.rules[0]?.text ??
                        (row.self_promotion !== null ? t(promoWords[row.self_promotion]) : null);
                      return (
                        <Text size="small" tone={summary === null ? 'faint' : 'dim'} lines={2}>
                          {summary ?? '–'}
                        </Text>
                      );
                    },
                  },
                  {
                    key: 'route',
                    head: t('productCommunities.col.route'),
                    share: 1.2,
                    text: (row) => `${row.post_route} ${row.text_tier}`,
                    cell: (row) => (
                      <Stack gap={4}>
                        <RouteMark route={row.post_route} postsAsYou={row.posts_as_you === true} />
                        <TierMark tier={row.text_tier} />
                      </Stack>
                    ),
                  },
                  {
                    key: 'pacing',
                    head: t('productCommunities.col.pacing'),
                    share: 1.1,
                    cell: (row) => {
                      const halved = row.posts_as_you === true;
                      const baseDay = row.pacing.account_per_day;
                      const effectiveDay = halved ? 1 : baseDay !== null ? baseDay : null;
                      return (
                        <Text size="small" tone="dim">
                          {halved
                            ? t('productCommunities.pacing_halved')
                            : effectiveDay !== null
                              ? t('productCommunities.pacing_day', { count: effectiveDay })
                              : row.pacing.account_per_week !== null
                                ? t('productCommunities.pacing_week', {
                                    count: row.pacing.account_per_week,
                                  })
                                : t('productCommunities.pacing_default')}
                        </Text>
                      );
                    },
                  },
                  {
                    key: 'account',
                    head: t('productCommunities.col.account'),
                    share: 1.0,
                    text: (row) =>
                      row.ties.find((one) => one.product_id === product.id)?.account?.handle ?? '',
                    cell: (row) => {
                      const tie = row.ties.find((one) => one.product_id === product.id);
                      return tie?.account ? (
                        <Text size="small" face="mono">
                          {tie.account.handle}
                        </Text>
                      ) : (
                        <Button
                          label={t('productCommunities.no_account')}
                          size="small"
                          kind="ghost"
                          href={go.to('Accounts', {})}
                        />
                      );
                    },
                  },
                  {
                    key: 'this_week',
                    head: t('productCommunities.col.this_week'),
                    share: 0.7,
                    numeric: true,
                    cell: (row) => {
                      const tie = row.ties.find((one) => one.product_id === product.id);
                      return (
                        <Text size="small" face="mono">
                          {format.number(tie?.posts_this_week ?? 0)}
                        </Text>
                      );
                    },
                  },
                  {
                    key: 'last_there',
                    head: t('productCommunities.col.last_there'),
                    share: 0.85,
                    cell: (row) => {
                      const last = lastPlacementFor(row.id);
                      return (
                        <Text size="small" tone={last === null ? 'faint' : 'dim'}>
                          {last === null ? '–' : format.day(last.posted_at)}
                        </Text>
                      );
                    },
                  },
                  {
                    key: 'standing',
                    head: t('productCommunities.col.standing'),
                    share: 1.35,
                    text: (row) => {
                      const standing = standingFor(row.id);
                      return standing ? standingName(standing) : row.post_route;
                    },
                    cell: (row) => {
                      const standing = standingFor(row.id);
                      return (
                        <Stack gap={4}>
                          {standing !== null ? (
                            standing.state === 'paused' ? (
                              <Row wrap gap={4}>
                                <Chip state="watch">
                                  {t('productCommunities.by_itself_paused', {
                                    trip: t(
                                      lookupOf(tripWords, standing.paused?.trip ?? 'paused') ??
                                        'productCommunities.trip.paused',
                                    ),
                                  })}
                                </Chip>
                                <Button
                                  label={t('productCommunities.action.standing')}
                                  size="small"
                                  kind="ghost"
                                  href={go.to('StandingApprovalDetail', { standing: standing.id })}
                                />
                              </Row>
                            ) : (
                              <Button
                                label={t('productCommunities.by_itself', {
                                  day: standing.ends_at ? format.day(standing.ends_at) : '–',
                                })}
                                size="small"
                                kind="ghost"
                                href={go.to('StandingApprovalDetail', { standing: standing.id })}
                              />
                            )
                          ) : row.post_route === 'by_hand' ? (
                            <Text size="small" tone="dim">
                              {t('productCommunities.by_hand_optional')}
                            </Text>
                          ) : (
                            <Text size="small" tone="dim">
                              {t('productCommunities.yes_each_item')}
                            </Text>
                          )}
                        </Stack>
                      );
                    },
                  },
                  {
                    key: 'actions',
                    head: t('productCommunities.col.actions'),
                    share: 1.6,
                    quiet: true,
                    cell: (row) => (
                      <Row wrap gap={4}>
                        <Button
                          label={t('productCommunities.action.manage_short')}
                          name={t('productCommunities.action.manage', { name: row.name })}
                          size="small"
                          disabled={isArchived || whyNotTie !== null}
                          reason={archivedReason ?? whyNotTie ?? undefined}
                          onPress={() => setTieVenue(row)}
                          anchor={`manage-${row.id}`}
                        />
                        <Button
                          label={t('productCommunities.action.tighten_short')}
                          name={t('productCommunities.action.tighten')}
                          size="small"
                          kind="ghost"
                          disabled={isArchived || whyNotOverride !== null}
                          reason={archivedReason ?? whyNotOverride ?? undefined}
                          onPress={() => setOverrideVenue(row)}
                          anchor={`override-${row.id}`}
                        />
                        <Button
                          label={t('productCommunities.action.propose_short')}
                          name={t('productCommunities.action.propose_standing')}
                          size="small"
                          kind="ghost"
                          disabled={isArchived || whyNotPropose !== null}
                          reason={archivedReason ?? whyNotPropose ?? undefined}
                          onPress={() => setProposeVenue(row)}
                          anchor={`propose-${row.id}`}
                        />
                        <Button
                          label={t('productCommunities.action.listen_short')}
                          name={t('productCommunities.action.listen')}
                          size="small"
                          kind="ghost"
                          disabled={isArchived || whyNotListen !== null}
                          reason={archivedReason ?? whyNotListen ?? undefined}
                          onPress={() => setListenVenue(row)}
                          anchor={`listen-${row.id}`}
                        />
                        <Button
                          label={t('productCommunities.action.report_short')}
                          name={t('productCommunities.action.report')}
                          size="small"
                          kind="ghost"
                          disabled={isArchived || whyNotReport !== null}
                          reason={archivedReason ?? whyNotReport ?? undefined}
                          onPress={() => setReportVenue(row)}
                          anchor={`report-${row.id}`}
                        />
                        <Button
                          label={
                            row.posts_as_you !== null ||
                            /reddit|hacker news|product hunt|\bx\b/i.test(`${row.name} ${row.network}`)
                              ? t('productCommunities.action.autopost')
                              : t('productCommunities.action.venue_detail_short')
                          }
                          name={t('productCommunities.action.venue_detail')}
                          size="small"
                          kind="ghost"
                          href={go.to('VenueDetail', { venue: row.id })}
                          anchor={`detail-${row.id}`}
                        />
                      </Row>
                    ),
                  },
                ]}
              />
            )
          }
        </ListReading>
      </Card>

      <MainAside
        width="wide"
        aside={
          <Card
            title={t('productCommunities.opps.title')}
            level={2}
            actions={
              <Button
                label={t('productCommunities.opps.open_all')}
                size="small"
                kind="ghost"
                href={go.to('Opportunities', { product: product.key })}
                anchor="open-all-opps"
              />
            }
          >
            <Reading read={opportunities}>
              {(data) =>
                data.items.length === 0 ? (
                  <Empty icon="radar">{t('productCommunities.opps.empty')}</Empty>
                ) : (
                  <List label={t('productCommunities.opps.title')}>
                    {data.items.map((opp) => {
                      const outside = opportunities.outside.find(
                        (entry) => entry.source === `opportunity:${opp.id}`,
                      );
                      return (
                        <ListRow
                          key={opp.id}
                          anchor={`opportunity-${opp.id}`}
                          lead={
                            <Text size="small" face="mono" weight={600}>
                              {opp.fit === null ? '–' : format.number(opp.fit)}
                            </Text>
                          }
                          title={opp.venue.name}
                          meta={
                            <Row wrap gap={6}>
                              <RouteMark route={opp.route} />
                              <TierMark tier={opp.text_tier} />
                            </Row>
                          }
                          href={go.to('Opportunities', { opportunity: opp.id, product: product.key })}
                        >
                          {outside ? <Outside text={outside} short /> : null}
                        </ListRow>
                      );
                    })}
                  </List>
                )
              }
            </Reading>
          </Card>
        }
      >
        <Card title={t('productCommunities.closed.title')} level={2} body="flush">
          {closedVenues.length === 0 ? (
            <Empty icon="shield">{t('productCommunities.closed.empty')}</Empty>
          ) : (
            <Table
              label={t('productCommunities.closed.title')}
              rows={closedVenues}
              keyOf={(row) => row.id}
              anchorOf={(row) => `venue-${row.id}`}
              minWidth={620}
              columns={[
                {
                  key: 'community',
                  head: t('productCommunities.col.community'),
                  share: 1.4,
                  text: (row) => row.name,
                  cell: (row) => (
                    <Text size="small" weight={600}>
                      {row.name}
                    </Text>
                  ),
                },
                {
                  key: 'fit',
                  head: t('productCommunities.closed.col_fit'),
                  share: 0.6,
                  numeric: true,
                  cell: (row) => {
                    const tie = row.ties.find((one) => one.product_id === product.id);
                    return (
                      <Text size="small" face="mono">
                        {tie?.fit === null || tie?.fit === undefined
                          ? '–'
                          : format.number(Math.round(tie.fit * 100))}
                      </Text>
                    );
                  },
                },
                {
                  key: 'reason',
                  head: t('productCommunities.closed.col_reason'),
                  share: 1.6,
                  text: (row) => row.ties.find((one) => one.product_id === product.id)?.state_reason ?? '',
                  cell: (row) => (
                    <Text size="small" tone="dim">
                      {row.ties.find((one) => one.product_id === product.id)?.state_reason ?? '–'}
                    </Text>
                  ),
                },
                {
                  key: 'open',
                  head: t('productCommunities.closed.col_open'),
                  share: 1.4,
                  cell: (row) => {
                    const ruleHint = row.rules[0]?.text ?? null;
                    return (
                      <Text size="small" tone="dim">
                        {ruleHint ?? t('productCommunities.closed.open_unknown')}
                      </Text>
                    );
                  },
                },
                {
                  key: 'actions',
                  head: t('productCommunities.col.actions'),
                  share: 0.9,
                  quiet: true,
                  cell: (row) => (
                    <Button
                      label={t('productCommunities.action.manage_short')}
                      name={t('productCommunities.action.manage', { name: row.name })}
                      size="small"
                      kind="ghost"
                      disabled={isArchived || whyNotTie !== null}
                      reason={archivedReason ?? whyNotTie ?? undefined}
                      onPress={() => setTieVenue(row)}
                    />
                  ),
                },
              ]}
            />
          )}
        </Card>
      </MainAside>

      {tieVenue !== null ? (
        <TieDialog
          productId={product.id}
          venue={tieVenue}
          accounts={accounts.items}
          onClose={() => setTieVenue(null)}
        />
      ) : null}
      {listenVenue !== null ? (
        <ListenDialog productId={product.id} venue={listenVenue} onClose={() => setListenVenue(null)} />
      ) : null}
      {overrideVenue !== null ? (
        <OverrideDialog venue={overrideVenue} onClose={() => setOverrideVenue(null)} />
      ) : null}
      {reportVenue !== null ? (
        <ReportDialog venue={reportVenue} onClose={() => setReportVenue(null)} />
      ) : null}
      {proposeVenue !== null ? (
        <ProposeStandingDialog
          productId={product.id}
          venue={proposeVenue}
          onClose={() => setProposeVenue(null)}
        />
      ) : null}
      {showRequest ? <RequestPlaceDialog onClose={() => setShowRequest(false)} /> : null}
    </Stack>
  );
}

function ProductCommunities() {
  const { t } = useWords();
  const [{ product }] = useParams();
  const go = useGo();
  return (
    <OfProduct
      address={product}
      title={t('screen.ProductCommunities')}
      gone={{
        says: t('productCommunities.gone', { product }),
        action: t('productCommunities.all_products'),
        href: go.to('Products', {}),
      }}
    >
      {(one) => <OneProduct key={one.id} product={one} />}
    </OfProduct>
  );
}

export default defineScreen('ProductCommunities', {
  Component: ProductCommunities,
  title: (t) => t('screen.ProductCommunities'),
});
