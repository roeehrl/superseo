/** How a credential is kept, which never changes, and what the providers announced with a date. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Empty, Facts, Tag, Text, Timeline } from '@superseo/ui';
import type { Provider } from './connection.ts';
import { parseChangeWhen, surfaceLabel } from './labels.ts';

const { useRead, useGo } = screenHooks('Connections');

export function HowKept() {
  const { t } = useWords();
  return (
    <Card
      title={t('connections.kept.title')}
      actions={<Tag icon="lock">{t('connections.kpi.write_only')}</Tag>}
    >
      <Facts
        items={[
          { key: 'where', term: t('connections.kept.where'), value: t('connections.kept.where_about') },
          { key: 'who', term: t('connections.kept.who'), value: t('connections.kept.who_about') },
          { key: 'how', term: t('connections.kept.how'), value: t('connections.kept.how_about') },
          { key: 'see', term: t('connections.kept.see'), value: t('connections.kept.see_about') },
          { key: 'remove', term: t('connections.kept.remove'), value: t('connections.kept.remove_about') },
        ]}
      />
    </Card>
  );
}

/** The providers' own come with the catalog. The calendar adds the places, and says whether a plan rests on it. */
export function DatedChanges({ providers }: { providers: readonly Provider[] }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const calendar = useRead('queue.calendar', {}, { events: ['task.*'] });
  const announced = providers
    .flatMap(({ name, dated_changes }) => dated_changes.map((entry) => ({ providerName: name, ...entry })))
    // One change may stand at several providers.
    .filter((change, place, all) => all.findIndex(({ key }) => key === change.key) === place)
    .map(({ key, date, when, change, platform_does, providerName }) => {
      const parsed = parseChangeWhen(date, when, (iso) => format.date(iso), locale);
      return {
        key,
        at: parsed.sortKey,
        when: parsed.display,
        title: change,
        detail: (
          <Text size="small" tone="dim">
            {`${providerName} — ${platform_does}`}
          </Text>
        ),
      };
    });
  return (
    <Card
      title={t('connections.dated.title')}
      actions={
        <Button
          label={t('connections.dated.calendar')}
          size="small"
          kind="ghost"
          iconEnd="right"
          href={go.to('Calendar')}
        />
      }
    >
      <Reading read={calendar}>
        {({ days }) => {
          const items = [
            ...announced,
            ...days.flatMap(({ date, dated_changes }) =>
              dated_changes.map(({ id, surface, in_plans, what }) => ({
                key: id,
                at: date,
                when: format.date(date),
                title:
                  what?.title ??
                  t('connections.dated.place', {
                    name: surfaceLabel(surface, providers, (key) => t(key as never)),
                  }),
                detail: (
                  <Text size="small" tone="dim">
                    {what?.summary ??
                      t(in_plans ? 'connections.dated.in_plans' : 'connections.dated.not_in_plans')}
                  </Text>
                ),
              })),
            ),
          ].sort((one, other) => one.at.localeCompare(other.at));
          return items.length === 0 ? (
            <Empty icon="calendar">{t('connections.dated.none')}</Empty>
          ) : (
            <Timeline label={t('connections.dated.title')} items={items} />
          );
        }}
      </Reading>
    </Card>
  );
}
