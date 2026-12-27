/** What the registry holds, counted from its lines and never typed (18b section 8, row 5), and the rule it follows. */
import { useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Eyebrow, Icon, Mono, Row, Rule, Stack, Tag, Text } from '@superseo/ui';
import { countOf, effects, type Line, releases, releaseWords } from './line.ts';

const about = {
  READ: 'operations.counts.READ',
  WRITE: 'operations.counts.WRITE',
  DANGER: 'operations.counts.DANGER',
} as const satisfies Record<Line['effect'], string>;

export function EffectTag({ effect }: { effect: Line['effect'] }) {
  return <Tag look={effect === 'DANGER' ? 'ink' : effect === 'WRITE' ? 'shallows' : 'plain'}>{effect}</Tag>;
}

/** Amber where the caller is asked to confirm, and the person's own colour where a person lets it go. */
export function ReleaseChip({ release }: { release: Line['release'] }) {
  const { t } = useWords();
  const word = t(releaseWords[release]);
  if (release === 'none') return <Text size="small">{word}</Text>;
  return <Chip state={release === 'person' ? 'magenta' : 'watch'}>{word}</Chip>;
}

export function Counts({ lines }: { lines: readonly Line[] }) {
  const { t, format } = useWords();
  const count = (is: (line: Line) => boolean) => format.number(countOf(lines, is));
  return (
    <Card
      title={t('operations.counts.effect')}
      note={t('operations.counts.effect_note')}
      level={2}
      anchor="counts"
    >
      <Stack gap={12}>
        {effects.map((effect) => (
          <Row key={effect} gap={12} align="start">
            <EffectTag effect={effect} />
            <Mono weight={600}>{count((line) => line.effect === effect)}</Mono>
            <Text size="small" tone="dim" grow>
              {t(about[effect])}
            </Text>
          </Row>
        ))}
        <Rule />
        <Eyebrow>{t('operations.counts.release')}</Eyebrow>
        <Row wrap gap={12}>
          {releases.map((release) => (
            <Row key={release} gap={4}>
              <ReleaseChip release={release} />
              <Mono size="small" weight={600}>
                {count((line) => line.release === release)}
              </Mono>
            </Row>
          ))}
        </Row>
        <Eyebrow>{t('operations.counts.agents')}</Eyebrow>
        <Row wrap gap={12}>
          {(['yes', 'never'] as const).map((agents) => (
            <Row key={agents} gap={4}>
              <Text size="small" tone="dim">
                {t(agents === 'yes' ? 'operations.counts.agents_yes' : 'operations.counts.agents_never')}
              </Text>
              <Mono size="small" weight={600}>
                {count((line) => line.agents === agents)}
              </Mono>
            </Row>
          ))}
        </Row>
      </Stack>
    </Card>
  );
}

export function TheRule() {
  const { t } = useWords();
  return (
    <Card title={t('operations.rule.title')} level={2}>
      <Stack gap={12}>
        <Text size="large" weight={600} face="title">
          {t('operations.rule.text')}
        </Text>
        <Col gap={8}>
          {(
            [
              'operations.rule.routes',
              'operations.rule.source',
              'operations.rule.person',
              'operations.rule.show',
            ] as const
          ).map((key) => (
            <Row key={key} gap={8} align="start">
              <Icon name="check" size={14} tone="faint" />
              <Text size="small" grow>
                {t(key)}
              </Text>
            </Row>
          ))}
        </Col>
      </Stack>
    </Card>
  );
}
