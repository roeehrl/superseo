/** The groups by area, each with how many lines it has. */
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Col, List, ListRow, Mono, NavItem, Stack } from '@superseo/ui';
import { areasOf, countOf, type Group, type Line, linesOf } from './line.ts';

const { useParams } = screenHooks('Operations');

const none = { q: null, group: null, effect: null, release: null, agents: null, operation: null };

export function GroupMenu({ groups, lines }: { groups: readonly Group[]; lines: readonly Line[] }) {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const { group, agents, release, effect, q } = params;
  const isAlone = group === null && effect === null && q === null;
  return (
    <Card body="tight" label={t('operations.groups.title')}>
      <Stack gap={4}>
        <NavItem
          label={t('operations.groups.all')}
          count={format.number(lines.length)}
          current={isAlone && agents === null && release === null}
          anchor="all-operations"
          onPress={() => setParams(none)}
        />
        <NavItem
          label={t('operations.groups.never')}
          count={format.number(countOf(lines, (line) => line.agents === 'never'))}
          current={isAlone && agents === 'never' && release === null}
          anchor="agents-never"
          onPress={() => setParams({ ...none, agents: 'never' })}
        />
        <NavItem
          label={t('operations.groups.person')}
          count={format.number(countOf(lines, (line) => line.release === 'person'))}
          current={isAlone && release === 'person' && agents === null}
          anchor="person-releases"
          onPress={() => setParams({ ...none, release: 'person' })}
        />
        {areasOf(groups).map((area) => (
          <Stack key={area.name} gap={2}>
            <NavItem
              label={t(area.name)}
              count={format.number(linesOf(area))}
              current={group === area.key}
              anchor={`to-area-${area.key}`}
              onPress={() => setParams({ group: area.key, operation: null })}
            />
            <Col padX={8} gap={2}>
              {area.groups.map(({ name, count }) => (
                <NavItem
                  key={name}
                  label={name}
                  count={format.number(count)}
                  current={group === name}
                  anchor={`to-group-${name}`}
                  onPress={() => setParams({ group: name, operation: null })}
                />
              ))}
            </Col>
          </Stack>
        ))}
      </Stack>
    </Card>
  );
}

/** What stands in the middle while nobody asked for anything: each group closed, with what it covers. */
export function ClosedGroups({ groups }: { groups: readonly Group[] }) {
  const { t, format } = useWords();
  const [, setParams] = useParams();
  return (
    <Stack>
      {areasOf(groups).map((area) => (
        <Card key={area.name} title={t(area.name)} level={2} body="flush" note={format.number(linesOf(area))}>
          <List label={t(area.name)}>
            {area.groups.map(({ name, covers, count }, index) => (
              <ListRow
                key={name}
                title={name}
                anchor={`group-${name}`}
                last={index === area.groups.length - 1}
                meta={covers}
                trail={<Mono size="small">{t('operations.line.count', { count })}</Mono>}
                onPress={() => setParams({ group: name }, { push: true })}
              />
            ))}
          </List>
        </Card>
      ))}
    </Stack>
  );
}
