/**
 * Why a route of the sign-in said no. They are no acts on a record: nothing "changed in the meantime", and the role
 * that an invitation asks for is an address. So the page says what happened, and the server what to do.
 */
import type { Refusal, RefusalReason } from '@superseo/api-contract/primitives';
import { Note, Stack, Text } from '@superseo/ui';
import { useEngine } from '../../define/engine.ts';

/** What the page calls a refusal, by its reason. Without it the sentence of the server stands alone. */
export type RefusalTitles = Partial<Readonly<Record<RefusalReason, string>>>;

const areForNow: readonly RefusalReason[] = ['limit', 'switch', 'state', 'expired'];

export function SignInRefused({
  refusal: { reason, next },
  titles = {},
  anchor,
}: {
  refusal: Refusal;
  titles?: RefusalTitles | undefined;
  anchor: string;
}) {
  const { words } = useEngine();
  const text = next?.text ?? words('refused.no_reason');
  const title = titles[reason];
  const until = next?.retry_at;
  return (
    <Note state={areForNow.includes(reason) ? 'watch' : 'foul'} title={title ?? text} told anchor={anchor}>
      {title === undefined && until === undefined ? undefined : (
        <Stack gap={4}>
          {title === undefined ? null : <Text>{text}</Text>}
          {until === undefined ? null : (
            <Text>{words('refused.try_at', { at: words.format.dateTime(until) })}</Text>
          )}
        </Stack>
      )}
    </Note>
  );
}
