/** What the registry holds, counted from its lines and never typed (18b section 8, row 5), and the rule it follows. */
import { useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Eyebrow, Icon, Mono, Row, Rule, Stack, Tag, Text } from '@superseo/ui';
import { Split, type Tone } from '@superseo/ui/charts';
import { countOf, effects, type Line, type LineList, releases, releaseWords } from './line.ts';

const about = {
  READ: 'operations.counts.READ',
  WRITE: 'operations.counts.WRITE',
  DANGER: 'operations.counts.DANGER',
} as const satisfies Record<Line['effect'], string>;

const tones = { READ: 'quiet', WRITE: 'ink', DANGER: 'foul' } as const satisfies Record<Line['effect'], Tone>;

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
        <Split
          label={t('operations.counts.effect')}
          nameWidth={72}
          parts={effects.map((effect) => ({
            id: effect,
            label: effect,
            value: countOf(lines, (line) => line.effect === effect),
            says: count((line) => line.effect === effect),
            tone: tones[effect],
          }))}
        />
        {effects.map((effect) => (
          <Row key={effect} gap={12} align="start">
            <EffectTag effect={effect} />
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

type Build = LineList['build'];

/** The build that was deployed last, and whether the test passed that fails one whose routes and lines differ. */
export function Parity({ build, total }: { build: Build; total: number }) {
  const { t, format } = useWords();
  const passed = build?.parity_passed_at ?? null;
  return (
    <Card
      title={t('operations.rule.title')}
      level={2}
      anchor="parity"
      actions={
        <Chip state={passed === null ? 'plain' : 'fair'}>
          {t(passed === null ? 'operations.rule.not_recorded' : 'operations.rule.passed')}
        </Chip>
      }
      footer={
        <Text size="small" tone="dim">
          {build == null
            ? t('operations.rule.no_build')
            : passed === null
              ? t('operations.rule.build_only', {
                  version: build.version,
                  released: format.dateTime(build.released_at),
                })
              : t('operations.rule.build', {
                  version: build.version,
                  passed: format.dateTime(passed),
                  released: format.dateTime(build.released_at),
                })}
        </Text>
      }
    >
      <Stack gap={12}>
        <Text size="large" weight={600} face="title">
          {t('operations.rule.text')}
        </Text>
        <Col gap={8}>
          {[
            t('operations.rule.routes', { total: format.number(total) }),
            t('operations.rule.source'),
            t('operations.rule.person'),
            t('operations.rule.show'),
          ].map((says) => (
            <Row key={says} gap={8} align="start">
              <Icon name="check" size={14} tone="faint" />
              <Text size="small" grow>
                {says}
              </Text>
            </Row>
          ))}
        </Col>
      </Stack>
    </Card>
  );
}
