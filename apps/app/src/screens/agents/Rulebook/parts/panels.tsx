/** Supporting cards for Rulebook: dated changes, re-verification changes, checks, overrides, schedule. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ActorName } from '@superseo/screens/records';
import { Button, Card, Chip, Empty, List, ListRow, Row, Stack, Tag, Text } from '@superseo/ui';
import {
  type CalendarData,
  changeWhatWords,
  type DraftSummary,
  type SettingsData,
  type VenueRow,
} from './shared.ts';

const { useGo } = screenHooks('Rulebook');

type ReadLike<T> = Parameters<typeof Reading<T>>[0]['read'];

function formatChangeValue(value: unknown, emptyLabel: string): string {
  if (value === null || value === undefined || value === '') return emptyLabel;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return JSON.stringify(value);
}

export function DatedChangesCard({ read }: { read: ReadLike<CalendarData> }) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Card
      level={2}
      title={t('rulebook.dated.title')}
      actions={
        <Button
          label={t('rulebook.dated.open_calendar')}
          size="small"
          kind="ghost"
          href={go.to('Calendar', {})}
        />
      }
    >
      <Reading read={read}>
        {(cal) => {
          const datedChanges = cal.days.flatMap((day) =>
            day.dated_changes.map((dc) => ({
              key: `dc-${day.date}-${dc.id}`,
              date: day.date,
              title: dc.what?.title ?? t('rulebook.dated.change_label', { surface: dc.surface }),
              summary: dc.what?.summary ?? t('rulebook.dated.change_platform'),
              surface: dc.surface,
              inPlans: dc.in_plans,
              isDatedChange: true as const,
            })),
          );
          const gates = cal.days.flatMap((day) =>
            day.gates.map((gate) => ({
              key: `gate-${day.date}-${gate.task_id}-${gate.key}`,
              date: day.date,
              title: gate.says,
              holds: gate.holds,
              isDatedChange: false as const,
            })),
          );
          const items = [...datedChanges, ...gates];
          if (items.length === 0) return <Empty>{t('rulebook.dated.empty')}</Empty>;
          return (
            <List label={t('rulebook.dated.title')}>
              {items.slice(0, 8).map((item) =>
                item.isDatedChange ? (
                  <ListRow
                    key={item.key}
                    title={item.title}
                    meta={
                      <Stack gap={2}>
                        <Row wrap gap={8}>
                          <Text size="small" tone="dim">
                            {`${format.day(item.date)} · ${item.surface}`}
                          </Text>
                          {item.inPlans ? (
                            <Chip state="watch">{t('rulebook.dated.change_in_plans')}</Chip>
                          ) : null}
                        </Row>
                        <Text size="small" tone="dim">
                          {item.summary}
                        </Text>
                      </Stack>
                    }
                  />
                ) : (
                  <ListRow
                    key={item.key}
                    title={item.title}
                    meta={
                      <Text size="small" tone="dim">
                        {`${format.day(item.date)} · ${t('rulebook.dated.holds', { what: item.holds })}`}
                      </Text>
                    }
                  />
                ),
              )}
            </List>
          );
        }}
      </Reading>
    </Card>
  );
}

export function RecentChangesCard({ venues }: { venues: readonly VenueRow[] }) {
  const { t, format } = useWords();
  const go = useGo();
  const changes = venues.flatMap((venue) => venue.changes.map((change) => ({ venue, change })));

  return (
    <Card level={2} title={t('rulebook.changes.title')} note={t('rulebook.changes.sub')}>
      {changes.length === 0 ? (
        <Empty>{t('rulebook.changes.empty')}</Empty>
      ) : (
        <List label={t('rulebook.changes.title')}>
          {changes.map(({ venue, change }) => (
            <ListRow
              key={change.id}
              title={venue.name}
              href={go.to('VenueDetail', { venue: venue.id })}
              anchor={`change-${change.id}`}
              meta={
                <Stack gap={4}>
                  <Row wrap gap={8}>
                    <Chip state={change.what === 'tightened' ? 'magenta' : 'plain'}>
                      {t(changeWhatWords[change.what])}
                    </Chip>
                    {change.in_review ? <Tag look="land">{t('rulebook.changes.in_review')}</Tag> : null}
                    <Text size="small" tone="dim">
                      {`${format.dateTime(change.at)} · ${t('rulebook.changes.fields', { count: change.fields.length })}`}
                    </Text>
                  </Row>
                  {change.fields.map((f) => (
                    <Text key={`${change.id}-${f.field}`} size="small" tone="dim">
                      {t('rulebook.changes.field_diff', {
                        field: f.field,
                        before: formatChangeValue(f.before, t('rulebook.changes.value_empty')),
                        after: formatChangeValue(f.after, t('rulebook.changes.value_empty')),
                      })}
                    </Text>
                  ))}
                </Stack>
              }
            />
          ))}
        </List>
      )}
    </Card>
  );
}

export function RulebookChecksCard({ read }: { read: ReadLike<DraftSummary> }) {
  const { t } = useWords();
  const go = useGo();
  return (
    <Card
      level={2}
      title={t('rulebook.checks.title')}
      note={t('rulebook.checks.sub')}
      actions={
        <Button
          label={t('rulebook.checks.open_placements')}
          size="small"
          kind="ghost"
          href={go.to('Placements', {})}
        />
      }
    >
      <Reading read={read}>
        {(summary) =>
          summary.drafts === 0 ? (
            <Empty>{t('rulebook.checks.empty')}</Empty>
          ) : (
            <Stack gap={8}>
              <Text size="small" tone="dim">
                {t('rulebook.checks.drafts', { count: summary.drafts })}
              </Text>
              <List label={t('rulebook.checks.title')}>
                {summary.checks.map((check) => (
                  <ListRow
                    key={check.key}
                    title={t('rulebook.checks.check_label', {
                      number: check.number,
                      name: check.name,
                    })}
                    trail={
                      <Row wrap gap={8}>
                        {check.key === 'rulebook' ? (
                          <Chip state="sea">{t('rulebook.checks.rulebook_mark')}</Chip>
                        ) : null}
                        <Text size="small" tone={check.stopped > 0 ? 'ink' : 'dim'}>
                          {t('rulebook.checks.stopped', { count: check.stopped })}
                        </Text>
                      </Row>
                    }
                  />
                ))}
              </List>
            </Stack>
          )
        }
      </Reading>
    </Card>
  );
}

export function OverridesCard({
  venues,
  settingsRead,
}: {
  venues: readonly VenueRow[];
  settingsRead: ReadLike<SettingsData>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const overriddenVenues = venues.filter((v) => v.override !== null || v.posts_as.length > 0 || v.is_paused);
  const routeOverrides = settingsRead.state === 'ready' ? settingsRead.data.route_overrides : [];

  const hasAny = overriddenVenues.length > 0 || routeOverrides.length > 0;

  return (
    <Card
      level={2}
      title={t('rulebook.overrides.title')}
      note={t('rulebook.overrides.sub')}
      actions={
        <Button
          label={t('rulebook.overrides.open_standing')}
          size="small"
          kind="ghost"
          href={go.to('StandingApprovals', {})}
        />
      }
    >
      {!hasAny ? (
        <Empty>{t('rulebook.overrides.empty')}</Empty>
      ) : (
        <List label={t('rulebook.overrides.title')}>
          {overriddenVenues.map((venue) => {
            const tightenedMeta = venue.override?.tightened ?? null;
            const routesMeta = venue.override?.routes_set ?? null;
            const pausedMeta = venue.override?.paused ?? null;
            return (
              <ListRow
                key={venue.id}
                title={venue.name}
                href={go.to('VenueDetail', { venue: venue.id })}
                anchor={`override-${venue.id}`}
                meta={
                  <Stack gap={4}>
                    <Row wrap gap={8}>
                      {venue.override?.text_tier || venue.override?.pacing ? (
                        <Tag>{t('rulebook.overrides.tightened')}</Tag>
                      ) : null}
                      {venue.override?.routes ? <Tag>{t('rulebook.overrides.route')}</Tag> : null}
                      {venue.is_paused ? <Chip state="watch">{t('rulebook.overrides.paused')}</Chip> : null}
                      {venue.posts_as.length > 0 ? (
                        <Chip state="magenta">
                          {t('rulebook.overrides.autopost', {
                            accounts: venue.posts_as.map((a) => a.account.handle).join(', '),
                          })}
                        </Chip>
                      ) : null}
                    </Row>
                    {tightenedMeta ? (
                      <Row wrap gap={4}>
                        <Text size="small" tone="dim">
                          {t('rulebook.overrides.tightened_at', { at: format.dateTime(tightenedMeta.at) })}
                        </Text>
                        {tightenedMeta.by ? <ActorName actor={tightenedMeta.by} /> : null}
                      </Row>
                    ) : null}
                    {routesMeta ? (
                      <Row wrap gap={4}>
                        <Text size="small" tone="dim">
                          {t('rulebook.overrides.routes_set_at', { at: format.dateTime(routesMeta.at) })}
                        </Text>
                        {routesMeta.by ? <ActorName actor={routesMeta.by} /> : null}
                      </Row>
                    ) : null}
                    {pausedMeta ? (
                      <Row wrap gap={4}>
                        <Text size="small" tone="dim">
                          {t('rulebook.overrides.paused_at', { at: format.dateTime(pausedMeta.at) })}
                        </Text>
                        {pausedMeta.by ? <ActorName actor={pausedMeta.by} /> : null}
                      </Row>
                    ) : null}
                    {venue.posts_as.map((entry) => (
                      <Text key={entry.account.id} size="small" tone="dim">
                        {entry.set_by
                          ? t('rulebook.overrides.autopost_by', {
                              account: entry.account.handle,
                              who: entry.set_by.name,
                              at: format.dateTime(entry.set_at),
                            })
                          : t('rulebook.overrides.autopost_at', {
                              account: entry.account.handle,
                              at: format.dateTime(entry.set_at),
                            })}
                      </Text>
                    ))}
                  </Stack>
                }
              />
            );
          })}
          {routeOverrides
            .filter((ro) => !overriddenVenues.some((v) => v.id === ro.venue_id))
            .map((ro) => (
              <ListRow
                key={ro.venue_id}
                title={ro.venue}
                href={go.to('VenueDetail', { venue: ro.venue_id })}
                anchor={`override-${ro.venue_id}`}
                meta={
                  <Row wrap gap={8}>
                    <Tag>{t('rulebook.overrides.route')}</Tag>
                    <Text size="small" tone="dim">
                      {format.dateTime(ro.set_at)}
                    </Text>
                    {ro.set_by ? <ActorName actor={ro.set_by} /> : null}
                  </Row>
                }
              />
            ))}
        </List>
      )}
    </Card>
  );
}

export function ReverifyScheduleCard() {
  const { t } = useWords();
  return (
    <Card level={2} title={t('rulebook.schedule.title')}>
      <Stack gap={8}>
        <Text size="small">{t('rulebook.schedule.by_hand')}</Text>
        <Text size="small">{t('rulebook.schedule.other')}</Text>
      </Stack>
    </Card>
  );
}
