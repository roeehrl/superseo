/** The agents and hand-offs graph from agent.map. Chapter 18b section 2.6. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Empty, useTheme } from '@superseo/ui';
import { type DiagramLink, type DiagramNode, LinkMap } from '@superseo/ui/diagrams';

const { useGo } = screenHooks('Diagrams');

function shortDetail(text: string): string {
  const clean = text.trim();
  if (clean.length <= 24) return clean;
  const cut = clean.slice(0, 24);
  const space = cut.lastIndexOf(' ');
  return `${(space > 8 ? cut.slice(0, space) : cut).trim()}…`;
}

export function AgentsMapCard({ mapRead }: { mapRead: Read<DataOf<'main', 'agent.map'>> }) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const go = useGo();

  return (
    <Card
      level={2}
      title={t('diagrams.agents_map.title')}
      actions={
        <Button
          size="small"
          kind="ghost"
          label={t('diagrams.agents_map.open_agents')}
          href={go.to('Agents', {})}
        />
      }
      anchor="agents-map-card"
    >
      <Reading read={mapRead}>
        {(data) => {
          if (data.nodes.length === 0) {
            return <Empty>{t('diagrams.agents_map.empty')}</Empty>;
          }
          const nodes: DiagramNode[] = data.nodes.map((node) => ({
            id: node.id,
            title: node.title,
            detail: shortDetail(node.detail),
            kind: node.kind === 'person' ? 'person' : 'agent',
            column: node.level,
            ...(node.state === 'waiting'
              ? { state: 'waits_for_person' as const }
              : node.state === 'working'
                ? { state: 'agent_works' as const }
                : node.state === 'paused'
                  ? { state: 'held' as const }
                  : {}),
          }));
          const links: DiagramLink[] = data.links.map((link) => ({
            id: link.id,
            from: link.from,
            to: link.to,
            label: link.label,
            tone: link.kind === 'person' ? 'person' : link.kind === 'escalation' ? 'refused' : 'agent',
            dashed: link.kind === 'directive' || link.kind === 'escalation',
          }));

          return (
            <LinkMap
              label={t('diagrams.agents_map.label', {
                nodes: nodes.length,
                links: links.length,
              })}
              nodes={nodes}
              links={links}
              lines="bent"
              heads={{
                node: t('diagrams.agents_map.heads.node'),
                what: t('diagrams.agents_map.heads.what'),
                leads: t('diagrams.agents_map.heads.leads'),
              }}
              survey={{
                from: [
                  {
                    source: t('diagrams.agents_map.source', { at: format.dateTime(data.day_started_at) }),
                  },
                ],
              }}
              form={width === 'phone' ? 'words' : 'drawing'}
              anchor="agents-map"
            />
          );
        }}
      </Reading>
    </Card>
  );
}
