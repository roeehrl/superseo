/** A reading on the page: loading, refused, not reached, older than it should be, or there. 18a section 5. */
import { Announce, Button, Note, Stack, Text, Waiting } from '@superseo/ui';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { NotNow } from '../data/cache.ts';
import type { Read, ReadPages } from '../data/read.ts';
import { useEngine } from '../define/engine.ts';
import { FaultNote, NoReading, RefusalNote, whenRead } from './refusal.tsx';

type About = Pick<
  Read<unknown>,
  'state' | 'readAt' | 'isKept' | 'refusal' | 'fault' | 'notRefreshed' | 'part' | 'retry'
>;

/** "Could not refresh. This is from 09:41.", with Retry. The last data stays under it, also what a phone kept. */
export function NotRefreshed({
  read,
}: {
  read: Pick<About, 'readAt' | 'notRefreshed' | 'retry'> & { readonly isKept?: boolean };
}) {
  const engine = useEngine();
  const { words } = engine;
  if ((read.notRefreshed === null && read.isKept !== true) || read.readAt === null) return null;
  const refusal = read.notRefreshed instanceof NotNow ? read.notRefreshed.refusal : null;
  return (
    <Note
      state="watch"
      title={words('fault.read', { at: whenRead(engine, read.readAt) })}
      told
      anchor="not-refreshed"
      actions={<Button label={words('fault.retry')} size="small" onPress={read.retry} />}
    >
      {refusal?.next === undefined ? null : (
        <Stack gap={4}>
          <Text>{refusal.next.text}</Text>
          {refusal.next.retry_at === undefined ? null : (
            <Text>{words('refused.try_at', { at: words.format.dateTime(refusal.next.retry_at) })}</Text>
          )}
        </Stack>
      )}
    </Note>
  );
}

function PartNote({ part }: { part: NonNullable<About['part']> }) {
  const { words } = useEngine();
  return <Note title={words('list.part', { n: part.n, of: part.of, narrow: part.narrow })} anchor="part" />;
}

export interface ReadingProps {
  readonly read: About;
  /** Grey rows in the shape of the part. */
  readonly loading?: ReactNode;
  readonly children: ReactNode;
}

function Around({ read, loading, children }: ReadingProps) {
  const { words } = useEngine();
  switch (read.state) {
    case 'idle':
      return null;
    case 'loading':
      return loading ?? <Waiting label={words('page.opening')} />;
    case 'refused':
      return read.refusal === null ? null : <RefusalNote refusal={read.refusal} />;
    case 'failed':
      return read.fault === null ? null : <FaultNote fault={read.fault} onRetry={read.retry} />;
    case 'ready':
      return (
        <Stack gap={12}>
          <NotRefreshed read={read} />
          {children}
          {read.part === null ? null : <PartNote part={read.part} />}
        </Stack>
      );
  }
}

/** `<Reading read={lesson}>{(data) => <Prose>{data.text}</Prose>}</Reading>` */
export function Reading<Data>({
  read,
  loading,
  children,
}: {
  readonly read: Read<Data>;
  readonly loading?: ReactNode;
  readonly children: (data: Data) => ReactNode;
}) {
  return (
    <Around read={read} loading={loading}>
      {read.state === 'ready' ? children(read.data) : null}
    </Around>
  );
}

/**
 * A list with its two lines: "3 new" over it, which a person presses to see them, and "Show more" under it. `empty`
 * stands in place of the rows when there is none.
 */
export function ListReading<Data>({
  read,
  loading,
  empty,
  children,
}: {
  readonly read: ReadPages<Data>;
  readonly loading?: ReactNode;
  readonly empty: ReactNode;
  readonly children: (items: ReadPages<Data>['items']) => ReactNode;
}) {
  const { words } = useEngine();
  return (
    <>
      <Announce>
        {read.state === 'ready' && read.waiting > 0 ? (
          <View style={{ marginBottom: 12 }}>
            <Button
              label={words('list.new', { count: read.waiting })}
              size="small"
              anchor="new-rows"
              onPress={read.showWaiting}
            />
          </View>
        ) : null}
      </Announce>
      <Around read={read} loading={loading}>
        {read.items.length === 0 && read.waiting === 0 ? empty : children(read.items)}
        {read.moreFault === null ? null : <NoReading fault={read.moreFault} onRetry={read.more} />}
        {read.hasMore && read.moreFault === null ? (
          <Button
            label={words('list.more')}
            kind="ghost"
            anchor="more-rows"
            busy={read.isReadingMore}
            onPress={read.more}
          />
        ) : null}
      </Around>
    </>
  );
}
