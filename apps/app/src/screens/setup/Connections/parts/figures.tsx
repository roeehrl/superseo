/** The figures over the page: how many work, what needs a person, what lapses first, and how a key is kept. */
import { useWords } from '@superseo/screens/define';
import { Kpis, Progress } from '@superseo/ui';
import { type Connection, isNeedy, nameOf } from './connection.ts';
import { firstLapse } from './lapse.tsx';

export function Figures({ connections }: { connections: readonly Connection[] }) {
  const { t, format } = useWords();
  const all = connections.length;
  const healthy = connections.filter(({ state }) => state === 'healthy').length;
  const needy = connections.filter(isNeedy);
  const lapse = firstLapse(connections);
  const of = t('connections.kpi.of', { all: format.number(all) });
  return (
    <Kpis
      items={[
        {
          key: 'healthy',
          label: t('connections.kpi.healthy'),
          value: format.number(healthy),
          unit: of,
          drawing: (
            <Progress
              label={t('connections.kpi.healthy')}
              share={healthy / all}
              value={`${format.number(healthy)} ${of}`}
              state="fair"
            />
          ),
          source: t('connections.kpi.healthy_about'),
        },
        {
          key: 'needs',
          label: t('connections.kpi.needs'),
          value: format.number(needy.length),
          source:
            needy.length === 0
              ? t('connections.kpi.needs_none')
              : format.list(needy.map((one) => nameOf(one))),
        },
        {
          key: 'lapse',
          label: t('connections.kpi.lapse'),
          value: lapse === null ? t('connections.kpi.lapse_none') : format.day(lapse.at),
          source:
            lapse === null
              ? t('connections.kpi.lapse_none_about')
              : t(lapse.renews ? 'connections.kpi.lapse_renews' : 'connections.kpi.lapse_about', {
                  name: nameOf(lapse.connection),
                }),
        },
        {
          key: 'credentials',
          label: t('connections.kpi.credentials'),
          value: t('connections.kpi.write_only'),
          source: t('connections.kpi.credentials_about'),
        },
      ]}
    />
  );
}
