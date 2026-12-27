/** The four route KPI cards on Placements. Chapter 18a section 11.2. */
import { useWords } from '@superseo/screens/define';
import { RouteMark } from '@superseo/screens/records';
import { Col, Kpis, Progress, Row, Text } from '@superseo/ui';
import { type PlacementSummary, routes, routeWords } from './shared.ts';

export function RouteKpis({ summary }: { summary: PlacementSummary }) {
  const { t, format } = useWords();
  const byRoute = new Map(summary.routes.map((entry) => [entry.route, entry]));
  const total = summary.total;

  return (
    <Kpis
      items={routes.map((route) => {
        const entry = byRoute.get(route) ?? {
          route,
          total: 0,
          recorded: 0,
          live: 0,
          not_found: 0,
          removed: 0,
          clicks: null,
          conversations: 0,
        };
        const share = total > 0 ? entry.total / total : 0;
        const pct = Math.round(share * 100);
        return {
          key: route,
          anchor: `route-${route}`,
          label: t(routeWords[route]),
          value: format.number(entry.total),
          drawing: (
            <Col gap={8}>
              <Row wrap gap={8}>
                <RouteMark route={route} />
                <Text size="small" tone="faint">
                  {t('placements.kpi.share', { percent: format.number(pct) })}
                </Text>
              </Row>
              <Progress
                label={t(routeWords[route])}
                share={share}
                value={t('placements.kpi.share', { percent: format.number(pct) })}
              />
              <Row wrap gap={8}>
                <Text size="small" tone="fair">
                  {t('placements.kpi.live_count', { count: entry.live })}
                </Text>
                {entry.recorded > 0 ? (
                  <Text size="small" tone="watch">
                    {t('placements.kpi.waiting_count', { count: entry.recorded })}
                  </Text>
                ) : null}
                {entry.not_found > 0 ? (
                  <Text size="small" tone="watch">
                    {t('placements.kpi.not_found_count', { count: entry.not_found })}
                  </Text>
                ) : null}
                {entry.removed > 0 ? (
                  <Text size="small" tone="foul">
                    {t('placements.kpi.removed_count', { count: entry.removed })}
                  </Text>
                ) : null}
              </Row>
            </Col>
          ),
          source: (
            <Col gap={4}>
              <Row gap={8}>
                <Text size="small" tone="dim">
                  {t('placements.kpi.clicks')}
                </Text>
                <Text size="small" face="mono">
                  {entry.clicks === null ? t('placements.kpi.clicks_none') : format.number(entry.clicks)}
                </Text>
              </Row>
              <Row gap={8}>
                <Text size="small" tone="dim">
                  {t('placements.kpi.conversations')}
                </Text>
                <Text size="small" face="mono">
                  {format.number(entry.conversations)}
                </Text>
              </Row>
            </Col>
          ),
        };
      })}
    />
  );
}
