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
          const items = cal.days.flatMap((day) =>
            day.gates.map((gate) => ({
              key: `${day.date}-${gate.task_id}-${gate.key}`,
              date: day.date,
              title: gate.says,
              holds: gate.holds,
            })),
          );
          if (items.length === 0) return <Empty>{t('rulebook.dated.empty')}</Empty>;
          return (
            <List label={t('rulebook.dated.title')}>
              {items.slice(0, 8).map((item) => (
                <ListRow
                  key={item.key}
                  title={item.title}
                  meta={
                    <Text size="small" tone="dim">
                      {`${format.day(item.date)} · ${t('rulebook.dated.holds', { what: item.holds })}`}
                    </Text>
                  }
                />
              ))}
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
                <Row wrap gap={8}>
                  <Chip state={change.what === 'tightened' ? 'magenta' : 'plain'}>
                    {t(changeWhatWords[change.what])}
                  </Chip>
                  {change.in_review ? <Tag look="land">{t('rulebook.changes.in_review')}</Tag> : null}
                  <Text size="small" tone="dim">
                    {`${format.dateTime(change.at)} · ${t('rulebook.changes.fields', { count: change.fields.length })}`}
                  </Text>
                </Row>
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
            const setMeta = venue.override?.tightened ?? venue.override?.routes_set ?? venue.override?.paused;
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
                    {setMeta ? (
                      <Row wrap gap={4}>
                        <Text size="small" tone="dim">
                          {format.dateTime(setMeta.at)}
                        </Text>
                        {setMeta.by ? <ActorName actor={setMeta.by} /> : null}
                      </Row>
                    ) : null}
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
