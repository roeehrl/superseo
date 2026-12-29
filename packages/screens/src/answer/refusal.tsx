/** Why something did not happen, and what to do next. Chapter 20 section 2, chapter 18a section 5. */
import type { ApiFault } from '@superseo/api-client';
import type { Refusal } from '@superseo/api-contract/primitives';
import { observabilityWord } from '@superseo/i18n';
import { Button, Link, Note, Placeholder, Row, Stack, Text } from '@superseo/ui';
import { NotNow } from '../data/cache.ts';
import type { Placeholders } from '../data/read.ts';
import { addressOf } from '../define/address.ts';
import { screenOf } from '../define/app.ts';
import { type Engine, useEngine } from '../define/engine.ts';

/** The address that a refusal points to: a link, or a screen that opens without a record. */
function nextAddress(engine: Engine, { next }: Refusal): string | null {
  if (next?.link !== undefined) return engine.inside(next.link);
  const screen = next?.screen === undefined ? undefined : screenOf(engine.app, next.screen);
  if (screen === undefined || screen.params.some(({ required }) => required === true)) return null;
  return addressOf(screen);
}

export function RefusalNote({ refusal, anchor = 'refusal' }: { refusal: Refusal; anchor?: string }) {
  const engine = useEngine();
  const { words } = engine;
  const { reason, needs, next } = refusal;
  const address = nextAddress(engine, refusal);
  const text = next?.text ?? words(reason === 'not_found' ? 'refused.not_found' : 'refused.no_reason');
  const title =
    reason === 'role' && needs !== undefined ? words('refused.role', { role: words.role(needs) }) : text;
  return (
    <Note
      state={reason === 'limit' || reason === 'switch' || reason === 'state' ? 'watch' : 'foul'}
      title={title}
      told
      anchor={anchor}
    >
      <Stack gap={4}>
        {title === text ? null : <Text>{text}</Text>}
        {reason === 'state' && next?.text === undefined ? <Text>{words('refused.changed')}</Text> : null}
        {next?.retry_at === undefined ? null : (
          <Text>{words('refused.try_at', { at: words.format.dateTime(next.retry_at) })}</Text>
        )}
        {address === null ? null : <Link href={address}>{words('refused.next')}</Link>}
      </Stack>
    </Note>
  );
}

/** The time, with its day where that is another one: what a phone kept may be from last week. */
export function whenRead({ words, clock }: Engine, at: string): string {
  const { format } = words;
  const isToday = format.date(at) === format.date(clock.now().toISOString());
  return isToday ? format.time(at) : format.dateTime(at);
}

/** What stands where a reading, or the next part of it, did not come. */
export function NoReading({ fault, onRetry }: { fault: ApiFault; onRetry: () => void }) {
  const { words } = useEngine();
  if (!(fault instanceof NotNow)) return <FaultNote fault={fault} onRetry={onRetry} />;
  return (
    <Stack gap={8}>
      <RefusalNote refusal={fault.refusal} />
      <Row>
        <Button label={words('fault.retry')} size="small" onPress={onRetry} />
      </Row>
    </Stack>
  );
}

/** Nothing came back, so nobody knows whether it happened. The request id finds it in the logs. */
export function FaultNote({
  fault,
  about,
  onRetry,
}: {
  fault: ApiFault;
  about?: string;
  onRetry: () => void;
}) {
  const { words } = useEngine();
  return (
    <Note
      state="foul"
      title={words('fault.title')}
      told
      anchor="fault"
      actions={<Button label={words('fault.retry')} size="small" onPress={onRetry} />}
    >
      <Stack gap={4}>
        {about === undefined ? null : <Text>{about}</Text>}
        {fault.requestId === null ? null : (
          <Text tone="dim" selectable>
            {words('fault.request', { id: fault.requestId })}
          </Text>
        )}
      </Stack>
    </Note>
  );
}

type Hidden = Placeholders[number];
/** Whether a block of an answer is what stands in its place (chapter 05 section 4). */
export const isHidden = (block: unknown): block is Hidden =>
  typeof block === 'object' && block !== null && 'level_needed' in block && 'subject' in block;

/** The striped box in place of a block that the level hides. */
export function LevelPlaceholder({ hidden, height }: { hidden: Hidden; height?: number }) {
  const { words, locale } = useEngine();
  const level = observabilityWord(locale.key, hidden.level_needed);
  return (
    <Placeholder anchor={`hidden-${hidden.subject}`} {...(height === undefined ? {} : { height })}>
      {words('refused.hidden', { level })}
    </Placeholder>
  );
}
