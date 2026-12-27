/** "The screen then ends with Next and the count left." Chapter 18a section 4. */
import { Button, Link, Row, Stack, Text } from '@superseo/ui';
import { Reading } from '../answer/read.tsx';
import { useFrameWords } from '../shell/words.ts';
import type { Walk } from './steps.ts';
import { useWalk } from './use-walk.ts';

export interface WalkEndProps {
  /** The parameter of the address. Null: the page was not opened from a list, and nothing is drawn. */
  readonly walk: Walk | null;
  /** The request or the draft that is open. */
  readonly id: string;
}

/** `<WalkEnd walk={params.walk} id={params.approval} />`, as the last part of the page. */
export function WalkEnd({ walk, id }: WalkEndProps) {
  const { t } = useFrameWords();
  const now = useWalk(walk, id);
  if (now === null || walk === null) return null;
  const { next, left, isMore, list, read } = now;
  return (
    <Reading read={read}>
      {() =>
        next === null ? (
          <Stack gap={4}>
            <Text>{t('walk.end')}</Text>
            <Link href={list} anchor="walk-back">
              {t(walk === 'queue' ? 'walk.back_queue' : 'walk.back_approvals')}
            </Link>
          </Stack>
        ) : (
          <Row gap={12}>
            <Button label={t('walk.next')} kind="ink" icon="right" anchor="walk-next" href={next} />
            <Text tone="faint">{t(isMore ? 'walk.left_more' : 'walk.left', { count: left })}</Text>
          </Row>
        )
      }
    </Reading>
  );
}
