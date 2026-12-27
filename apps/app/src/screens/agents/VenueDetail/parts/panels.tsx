/** Rules, routes, pacing, verification, accounts, tasks, and placements cards for VenueDetail. */
import { ListReading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Empty,
  List,
  ListRow,
  Note,
  RouteChip,
  Row,
  Stack,
  Text,
  TierTag,
} from '@superseo/ui';
import {
  accountStandingWords,
  checkResultWords,
  placementStateWords,
  routeWords,
  taskStateWords,
  tierWords,
  type VenueData,
  verifyStateTone,
  verifyWords,
} from './shared.ts';

const { useGo } = screenHooks('VenueDetail');

type ListReadLike<Data> = Parameters<typeof ListReading<Data>>[0]['read'];

export function RulesCard({ venue }: { venue: VenueData }) {
  const { t, format } = useWords();
  return (
    <Card level={2} title={t('venueDetail.rules.title')}>
      <Stack gap={12}>
        {venue.rules_source === 'third_party' ? (
          <Note state="watch" title={t('venueDetail.rules.third_party')} />
        ) : null}
        {venue.self_promotion === 'banned' ? (
          <Note state="foul" title={t('venueDetail.rules.no_product_posts')} />
        ) : null}
        {venue.rules.length === 0 ? (
          <Empty>{t('venueDetail.rules.no_rules')}</Empty>
        ) : (
          <List label={t('venueDetail.rules.title')}>
            {venue.rules.map((rule, index) => (
              <ListRow
                key={`${index}-${rule.text.slice(0, 20)}`}
                title={rule.text}
                anchor={`rule-${index + 1}`}
                meta={
                  rule.source_url === null ? null : (
                    <Text size="small" tone="dim">
                      {t('venueDetail.rules.source', { url: rule.source_url })}
                    </Text>
                  )
                }
              />
            ))}
          </List>
        )}
        <Stack gap={4}>
          <Text size="small" weight={600}>
            {t('venueDetail.rules.works_there')}
          </Text>
          <Text size="small">{venue.works_there}</Text>
        </Stack>
        <Stack gap={4}>
          <Text size="small" weight={600}>
            {t('venueDetail.rules.gets_removed')}
          </Text>
          <Text size="small">{venue.gets_removed}</Text>
        </Stack>
        {venue.unexplained_removals.count > 0 && venue.unexplained_removals.last_on !== null ? (
          <Text size="small" tone="dim">
            {t('venueDetail.rules.unexplained_removals', {
              count: venue.unexplained_removals.count,
              date: format.day(venue.unexplained_removals.last_on),
            })}
          </Text>
        ) : null}
      </Stack>
    </Card>
  );
}

export function RoutesAndTierCard({ venue, focusAction }: { venue: VenueData; focusAction?: string | null }) {
  const { t } = useWords();
  const isPostFocus = focusAction === 'post';
  const isReplyFocus = focusAction === 'reply';
  const isListenFocus = focusAction === 'listen';
  return (
    <Card level={2} title={t('venueDetail.routes.title')}>
      <Stack gap={12}>
        {venue.override?.routes ? (
          <Note state="watch" title={t('venueDetail.routes.override_banner')} />
        ) : null}
        <List label={t('venueDetail.routes.title')}>
          <ListRow
            title={t('venueDetail.routes.post')}
            anchor="route-post"
            meta={isPostFocus ? <Chip state="magenta">{t('venueDetail.routes.selected_action')}</Chip> : null}
            trail={<RouteChip route={venue.post_route}>{t(routeWords[venue.post_route])}</RouteChip>}
          />
          <ListRow
            title={t('venueDetail.routes.reply')}
            anchor="route-reply"
            meta={
              isReplyFocus ? <Chip state="magenta">{t('venueDetail.routes.selected_action')}</Chip> : null
            }
            trail={<RouteChip route={venue.reply_route}>{t(routeWords[venue.reply_route])}</RouteChip>}
          />
          <ListRow
            title={t('venueDetail.routes.listen')}
            anchor="route-listen"
            meta={
              isListenFocus ? <Chip state="magenta">{t('venueDetail.routes.selected_action')}</Chip> : null
            }
            trail={<RouteChip route={venue.listen_route}>{t(routeWords[venue.listen_route])}</RouteChip>}
          />
          <ListRow
            title={t('venueDetail.routes.tier_label')}
            anchor="tier"
            meta={
              <Text size="small" tone="dim">
                {venue.tier_reason}
              </Text>
            }
            trail={<TierTag tier={venue.text_tier}>{t(tierWords[venue.text_tier])}</TierTag>}
          />
        </List>
      </Stack>
    </Card>
  );
}

export function PacingCard({ venue }: { venue: VenueData }) {
  const { t, format } = useWords();
  return (
    <Card level={2} title={t('venueDetail.pacing.title')} anchor="pacing">
      {venue.pace_left === null ? (
        <Empty>{t('venueDetail.pacing.none')}</Empty>
      ) : (
        <Stack gap={12}>
          {venue.pacing.is_stated ? null : (
            <Text size="small" tone="dim">
              {t('venueDetail.pacing.default_note')}
            </Text>
          )}
          {venue.pace_left.community === null ? null : (
            <Stack gap={2}>
              <Text size="small">
                {t('venueDetail.pacing.community', {
                  used: venue.pace_left.community.used,
                  most: venue.pace_left.community.most,
                  days: venue.pace_left.community.days,
                })}
              </Text>
              {venue.pace_left.community.free_at === null ? null : (
                <Text size="small" tone="dim">
                  {t('venueDetail.pacing.free_at', {
                    at: format.dateTime(venue.pace_left.community.free_at),
                  })}
                </Text>
              )}
            </Stack>
          )}
          {venue.pace_left.community_links === null ? null : (
            <Stack gap={2}>
              <Text size="small">
                {t('venueDetail.pacing.community_links', {
                  used: venue.pace_left.community_links.used,
                  most: venue.pace_left.community_links.most,
                  days: venue.pace_left.community_links.days,
                })}
              </Text>
              {venue.pace_left.community_links.free_at === null ? null : (
                <Text size="small" tone="dim">
                  {t('venueDetail.pacing.free_at', {
                    at: format.dateTime(venue.pace_left.community_links.free_at),
                  })}
                </Text>
              )}
            </Stack>
          )}
          {venue.pace_left.accounts.length === 0 ? null : (
            <List label={t('venueDetail.pacing.title')}>
              {venue.pace_left.accounts.map((acc) => {
                const nextRoomAt =
                  acc.per_day.free_at ?? acc.per_week.free_at ?? acc.posts_as_you?.free_at ?? null;
                return (
                  <ListRow
                    key={acc.account.id}
                    title={acc.account.handle}
                    meta={
                      <Stack gap={4}>
                        <Text size="small" tone="dim">
                          {`${t('venueDetail.pacing.day', {
                            used: acc.per_day.used,
                            most: acc.per_day.most,
                          })} · ${t('venueDetail.pacing.week', {
                            used: acc.per_week.used,
                            most: acc.per_week.most,
                          })}`}
                        </Text>
                        {acc.posts_as_you === null ? null : (
                          <Text size="small" tone="dim">
                            {t('venueDetail.pacing.posts_as_you', {
                              used: acc.posts_as_you.used,
                              most: acc.posts_as_you.most,
                              days: acc.posts_as_you.days,
                            })}
                          </Text>
                        )}
                        <Text size="small" tone="dim">
                          {acc.share_percent === null
                            ? t('venueDetail.pacing.share_unknown')
                            : t('venueDetail.pacing.share', {
                                percent: acc.share_percent,
                                most: acc.share_percent_most,
                              })}
                        </Text>
                        {nextRoomAt === null ? null : (
                          <Text size="small" tone="dim">
                            {t('venueDetail.pacing.free_at', { at: format.dateTime(nextRoomAt) })}
                          </Text>
                        )}
                        {acc.gap_until === null ? null : (
                          <Text size="small" tone="dim">
                            {t('venueDetail.pacing.gap_until', { at: format.dateTime(acc.gap_until) })}
                          </Text>
                        )}
                      </Stack>
                    }
                  />
                );
              })}
            </List>
          )}
        </Stack>
      )}
    </Card>
  );
}

export function VerifiedCard({ venue }: { venue: VenueData }) {
  const { t, format } = useWords();
  const go = useGo();
  const v = venue.verification;
  return (
    <Card level={2} title={t('venueDetail.verified.title')}>
      <Stack gap={8}>
        <Row wrap gap={8}>
          <Chip state={verifyStateTone[v.state]}>{t(verifyWords[v.state])}</Chip>
          <Text size="small" tone="dim">
            {t('venueDetail.verified.every', { days: v.every_days })}
          </Text>
        </Row>
        {v.state === 'unverified' ? <Note state="watch" title={t('venueDetail.verified.fallback')} /> : null}
        {v.provisional_since === null ? null : (
          <Note
            state="watch"
            title={t('venueDetail.verified.provisional', { at: format.dateTime(v.provisional_since) })}
          />
        )}
        <Text size="small">
          {v.last_verified_at === null
            ? t('venueDetail.verified.never')
            : t('venueDetail.verified.at', { at: format.dateTime(v.last_verified_at) })}
        </Text>
        {v.next_at === null ? null : (
          <Text size="small" tone="dim">
            {t('venueDetail.verified.next', { at: format.dateTime(v.next_at) })}
          </Text>
        )}
        {venue.last_check === null ? null : (
          <Row wrap gap={8}>
            <Text size="small" tone="dim">
              {`${t(checkResultWords[venue.last_check.result])} · ${format.dateTime(venue.last_check.at)}`}
            </Text>
            {venue.last_check.run_id === null ? null : (
              <Button
                label={t('venueDetail.verified.open_run')}
                size="small"
                kind="ghost"
                href={go.to('RunDetail', { run: venue.last_check.run_id })}
              />
            )}
          </Row>
        )}
      </Stack>
    </Card>
  );
}

export function AccountsCard({
  venue,
  read,
}: {
  venue: VenueData;
  read: ListReadLike<DataOf<'main', 'account.list'>>;
}) {
  const { t } = useWords();
  const go = useGo();
  const gates = venue.account_gates;
  return (
    <Card
      level={2}
      title={t('venueDetail.accounts.title')}
      actions={
        <Button
          label={t('venueDetail.accounts.manage')}
          size="small"
          kind="ghost"
          href={go.to('Accounts', {})}
        />
      }
    >
      <Stack gap={12}>
        <Row wrap gap={12}>
          <Text size="small" tone="dim">
            {gates.age_days === undefined || gates.age_days === 'unknown'
              ? `${t('venueDetail.accounts.gate_age', { value: t('venueDetail.accounts.gate_unknown') })}`
              : t('venueDetail.accounts.gate_age', { value: gates.age_days })}
          </Text>
          <Text size="small" tone="dim">
            {gates.karma === undefined || gates.karma === 'unknown'
              ? `${t('venueDetail.accounts.gate_karma', { value: t('venueDetail.accounts.gate_unknown') })}`
              : t('venueDetail.accounts.gate_karma', { value: gates.karma })}
          </Text>
          <Text size="small" tone="dim">
            {gates.community_karma === undefined || gates.community_karma === 'unknown'
              ? `${t('venueDetail.accounts.gate_community_karma', { value: t('venueDetail.accounts.gate_unknown') })}`
              : t('venueDetail.accounts.gate_community_karma', { value: gates.community_karma })}
          </Text>
        </Row>
        <ListReading read={read} empty={<Empty>{t('venueDetail.accounts.empty')}</Empty>}>
          {(rows) => (
            <List label={t('venueDetail.accounts.title')}>
              {rows.map((acc) => (
                <ListRow
                  key={acc.id}
                  title={acc.label || acc.handle}
                  meta={
                    <Stack gap={2}>
                      <Text size="small" tone="dim">
                        {acc.handle}
                      </Text>
                      {acc.age_days !== null || acc.karma !== null ? (
                        <Text size="small" tone="dim">
                          {[
                            acc.age_days !== null
                              ? t('venueDetail.accounts.age', { days: acc.age_days })
                              : null,
                            acc.karma !== null ? t('venueDetail.accounts.karma', { karma: acc.karma }) : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      ) : null}
                    </Stack>
                  }
                  trail={
                    <Chip
                      state={
                        acc.standing === 'good'
                          ? 'sea'
                          : acc.standing === 'new' || acc.standing === 'unknown'
                            ? 'plain'
                            : 'foul'
                      }
                    >
                      {t(accountStandingWords[acc.standing])}
                    </Chip>
                  }
                />
              ))}
            </List>
          )}
        </ListReading>
      </Stack>
    </Card>
  );
}

export function NextTasksCard({
  venue,
  read,
}: {
  venue: VenueData;
  read: ListReadLike<DataOf<'main', 'task.list'>>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Card
      level={2}
      title={t('venueDetail.tasks.title')}
      actions={
        <Button
          label={t('venueDetail.tasks.open_opportunities')}
          size="small"
          kind="ghost"
          href={go.to('Opportunities', {})}
        />
      }
    >
      <ListReading read={read} empty={<Empty>{t('venueDetail.tasks.empty')}</Empty>}>
        {(rows) => (
          <List label={t('venueDetail.tasks.title')}>
            {rows.map((task) => (
              <ListRow
                key={task.id}
                title={task.title}
                meta={
                  <Text size="small" tone="dim">
                    {task.due_date
                      ? `${t('venueDetail.tasks.due', { day: format.day(task.due_date) })} · ${t(taskStateWords[task.state])}`
                      : t(taskStateWords[task.state])}
                  </Text>
                }
                trail={
                  task.draft_id === null ? null : (
                    <Button
                      label={t(
                        venue.text_tier === 'brief_only'
                          ? 'venueDetail.tasks.open_brief'
                          : 'venueDetail.tasks.open_draft',
                      )}
                      size="small"
                      href={go.to(venue.text_tier === 'brief_only' ? 'Brief' : 'Draft', {
                        draft: task.draft_id,
                      })}
                    />
                  )
                }
              />
            ))}
          </List>
        )}
      </ListReading>
    </Card>
  );
}

export function PlacementsCard({ read }: { read: ListReadLike<DataOf<'main', 'placement.list'>> }) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Card
      level={2}
      title={t('venueDetail.placements.title')}
      actions={
        <Button
          label={t('venueDetail.placements.open_all')}
          size="small"
          kind="ghost"
          href={go.to('Placements', {})}
        />
      }
    >
      <ListReading read={read} empty={<Empty>{t('venueDetail.placements.empty')}</Empty>}>
        {(rows) => (
          <List label={t('venueDetail.placements.title')}>
            {rows.map((p) => (
              <ListRow
                key={p.id}
                title={p.title || t('venueDetail.placements.untitled')}
                anchor={`placement-${p.id}`}
                href={go.to('Placements', { placement: p.id })}
                meta={
                  <Text size="small" tone="dim">
                    {p.posted_at ? format.day(p.posted_at) : p.url}
                  </Text>
                }
                trail={
                  <Chip state={p.state === 'live' ? 'sea' : p.state === 'removed' ? 'foul' : 'plain'}>
                    {t(placementStateWords[p.state])}
                  </Chip>
                }
              />
            ))}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
