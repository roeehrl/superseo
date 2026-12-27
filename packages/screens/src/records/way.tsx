/** The way of a piece of work: what is done, what goes on now, what lies ahead. */
import { stateWord } from '@superseo/i18n';
import { Way, type WayStep } from '@superseo/ui';
import { useEngine } from '../define/engine.ts';
import type { DataOf } from '../define/types.ts';
import { useFrameWords } from '../shell/words.ts';

export interface RecordWayProps {
  readonly label: string;
  readonly steps: readonly WayStep[];
  readonly tall?: boolean | undefined;
}

/** For a draft, a request, a product: the caller says where it stands. */
export function RecordWay({ label, steps, tall = false }: RecordWayProps) {
  const { t } = useFrameWords();
  return (
    <Way
      label={label}
      steps={steps}
      tall={tall}
      words={{
        done: t('records.way.done'),
        now: t('records.way.now'),
        ahead: t('records.way.ahead'),
        failed: t('records.way.failed'),
      }}
    />
  );
}

export type RunStep = Pick<
  DataOf<'main', 'run.step_get'>,
  'seq' | 'name' | 'state' | 'started_at' | 'finished_at' | 'summary'
>;

const wayStates = { running: 'now', waiting: 'now', done: 'done', failed: 'failed' } as const;

/** The steps of a run, read from the run itself and never from the button that started it. */
export function RunWay({ label, steps, tall }: { label: string; steps: readonly RunStep[]; tall?: boolean }) {
  const { words, locale } = useEngine();
  return (
    <RecordWay
      label={label}
      tall={tall}
      steps={steps.map(({ seq, name, state, started_at, finished_at }) => ({
        key: String(seq),
        label: name,
        state: wayStates[state],
        note: `${stateWord(locale.key, 'run_steps', state)} · ${words.format.time(finished_at ?? started_at)}`,
        anchor: `step-${seq}`,
      }))}
    />
  );
}
