/** The lines that match, by group, each with what an agent can choose by. */
import type { MainRole } from '@superseo/api-contract/manifest/access';
import { needsRole, roleWord } from '@superseo/i18n';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Icon, Link, Mono, Note, Row, Stack, Table, Text } from '@superseo/ui';
import { EffectTag, ReleaseChip } from './counts.tsx';
import { countOf, effects, type Group, type Line, releaseWords } from './line.ts';
import { usePlaceOf } from './place.ts';

const { useParams } = screenHooks('Operations');

/** Who may call it. One above the person's own role says which it needs. */
export function useRoleWords(): (line: Pick<Line, 'role' | 'in_role'>) => string {
  const { t, locale } = useWords();
  return ({ role, in_role }) => {
    if (role === 'signed_in') return t('operations.line.signed_in');
    return in_role ? roleWord(locale, role as MainRole) : needsRole(locale, role as MainRole);
  };
}

export function LinesByGroup({ lines, groups }: { lines: readonly Line[]; groups: readonly Group[] }) {
  const { t } = useWords();
  return (
    <Stack>
      {groups.flatMap((group) => {
        const own = lines.filter((line) => line.group === group.name);
        return own.length === 0 ? [] : [<GroupCard key={group.name} group={group} lines={own} />];
      })}
      <Note state="plain">{t('operations.line.same')}</Note>
    </Stack>
  );
}

function GroupCard({ group: { name, covers }, lines }: { group: Group; lines: readonly Line[] }) {
  const { t, format } = useWords();
  const [{ operation }, setParams] = useParams();
  const placeOf = usePlaceOf();
  const roleOf = useRoleWords();
  const byEffect = effects.flatMap((effect) => {
    const count = countOf(lines, (line) => line.effect === effect);
    return count === 0 ? [] : [`${format.number(count)} ${effect}`];
  });
  return (
    <Card
      title={name}
      level={2}
      note={`${t('operations.line.count', { count: lines.length })} · ${byEffect.join(' · ')}`}
      body="flush"
      anchor={`group-${name}`}
      footer={<Text size="small">{covers}</Text>}
    >
      <Table
        label={covers}
        dense
        rows={lines}
        keyOf={(line) => line.name}
        anchorOf={(line) => `operation-${line.name}`}
        selected={operation ?? undefined}
        onOpen={(line) => setParams({ operation: line.name }, { push: true })}
        minWidth={820}
        columns={[
          {
            key: 'name',
            head: t('operations.line.name'),
            share: 2.4,
            text: (line) => line.name,
            cell: (line) => (
              <Mono size="small" weight={600}>
                {line.name}
              </Mono>
            ),
          },
          {
            key: 'effect',
            head: t('operations.line.effect'),
            share: 0.8,
            text: (line) => line.effect,
            cell: (line) => <EffectTag effect={line.effect} />,
          },
          {
            key: 'release',
            head: t('operations.line.release'),
            share: 0.9,
            text: (line) => t(releaseWords[line.release]),
            cell: (line) => <ReleaseChip release={line.release} />,
          },
          {
            key: 'agents',
            head: t('operations.line.agents'),
            share: 0.7,
            text: (line) =>
              t(line.agents === 'yes' ? 'operations.line.agents_yes' : 'operations.line.agents_never'),
            cell: (line) =>
              line.agents === 'yes' ? (
                t('operations.line.agents_yes')
              ) : (
                <Row gap={4}>
                  <Icon name="lock" size={12} tone="faint" />
                  <Text size="small" weight={600}>
                    {t('operations.line.agents_never')}
                  </Text>
                </Row>
              ),
          },
          {
            key: 'role',
            head: t('operations.line.role'),
            share: 1,
            text: roleOf,
            cell: (line) =>
              line.in_role ? (
                roleOf(line)
              ) : (
                <Chip plain state="watch">
                  {roleOf(line)}
                </Chip>
              ),
          },
          {
            key: 'sentence',
            head: t('operations.line.sentence'),
            share: 3.4,
            text: (line) => line.sentence,
            cell: (line) => (
              <Col>
                <Text size="small">{line.sentence}</Text>
              </Col>
            ),
          },
          {
            key: 'screen',
            head: t('operations.line.screen'),
            share: 1.2,
            text: (line) => placeOf(line.screen).label,
            cell: (line) => {
              const { label, href } = placeOf(line.screen);
              return href === null ? label : <Link href={href}>{label}</Link>;
            },
          },
        ]}
      />
    </Card>
  );
}
