/** Pause all agents, and let them go on. An Admin does it, and it asks first. Chapter 18b section 6.7. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Row, Stack, Text } from '@superseo/ui';
import { useState } from 'react';

const { useAct } = screenHooks('PhoneStatus');

const refresh = ['org.get', 'agent.list', 'queue.runway_get'] as const;

/** `read` is what the agents say of it. Null: there is no agent to say it, and the last answer here does. */
export function Pause({ read }: { read: boolean | null }) {
  const { t } = useWords();
  const [answered, setAnswered] = useState(false);
  const onDone = ({ agents }: { agents: { is_on: boolean } }) => setAnswered(agents.is_on);
  const isPaused = read ?? answered;
  const pause = useAct('org.agents_pause', { refresh: [...refresh], onDone });
  const resume = useAct('org.agents_resume', { refresh: [...refresh], onDone });
  const said = (first: string, second: string | null) =>
    [first, ...(second === null ? [] : [second])].join(' ');
  return (
    <Stack gap={8}>
      <Row wrap justify="spread" gap={8}>
        <Text size="tiny" tone="faint">
          {t('phoneStatus.pause.about')}
        </Text>
        {isPaused ? (
          <ActButton
            act={resume}
            input={{}}
            label={t('phoneStatus.resume')}
            icon="play"
            anchor="resume"
            elsewhere
          />
        ) : (
          <ActButton
            act={pause}
            input={{}}
            label={t('phoneStatus.pause')}
            icon="pause"
            anchor="pause"
            elsewhere
          />
        )}
      </Row>
      {/* The answer stays once the button has changed, and goes when the other one has undone it. */}
      {pause.now.state === 'ok' && !isPaused ? null : (
        <ActAnswer
          act={pause}
          label={t('phoneStatus.pause')}
          done={said(
            t('phoneStatus.paused'),
            pause.now.state === 'ok'
              ? t('phoneStatus.paused.runs', { count: pause.now.data.runs_stopped })
              : null,
          )}
        />
      )}
      {resume.now.state === 'ok' && isPaused ? null : (
        <ActAnswer
          act={resume}
          label={t('phoneStatus.resume')}
          done={said(
            t('phoneStatus.resumed'),
            resume.now.state === 'ok'
              ? t('phoneStatus.resumed.runs', { count: resume.now.data.runs_resumed })
              : null,
          )}
        />
      )}
      <Text size="tiny" tone="faint">
        {t('phoneStatus.pause.outbound')}
      </Text>
    </Stack>
  );
}
