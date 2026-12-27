/** How much an agent shows in the person's own page. It is theirs, and holds at once (D44). */
import { type ShowingLevel, showingWord } from '@superseo/i18n';
import { ActAnswer, Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Col, Segments, Text } from '@superseo/ui';

const { useRead, useAct } = screenHooks('AgentLogins');

const about = {
  off: 'agentLogins.showing.about.off',
  result: 'agentLogins.showing.about.result',
  checkpoints: 'agentLogins.showing.about.checkpoints',
  steps: 'agentLogins.showing.about.steps',
} as const satisfies Record<ShowingLevel, string>;
const levels = ['off', 'result', 'checkpoints', 'steps'] as const satisfies readonly ShowingLevel[];

export function Showing() {
  const { t, locale } = useWords();
  const read = useRead('gui.prefs_get', {}, { events: [] });
  // One of the four acts whose effect the page shows before the answer.
  const set = useAct('gui.prefs_set', {
    refresh: ['gui.prefs_get'],
    shows: (change) => [
      { operation: 'gui.prefs_get', change: (now) => ({ ...now, ...change }) as typeof now },
    ],
  });
  return (
    <Card title={t('agentLogins.showing.title')}>
      <Reading read={read}>
        {({ showing_level }) => (
          <Col gap={12}>
            <Segments
              label={t('agentLogins.showing.title')}
              anchor="showing-level"
              value={showing_level}
              options={levels.map((level) => ({ value: level, label: showingWord(locale, level) }))}
              disabled={set.whyNot !== null}
              onChange={(level) => void set.act({ showing_level: level })}
            />
            <Text>{t(about[showing_level])}</Text>
            <Text size="small" tone="dim">
              {set.whyNot ?? t('agentLogins.showing.yours')}
            </Text>
          </Col>
        )}
      </Reading>
      <ActAnswer act={set} label={t('agentLogins.showing.title')} />
    </Card>
  );
}
