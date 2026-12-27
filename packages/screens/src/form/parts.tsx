import { Button, Mono, Note, Stack, Strong, Text } from '@superseo/ui';
import { useEngine } from '../define/engine.ts';
import type { Changed } from './use-form.ts';

const shown = (value: unknown): string =>
  typeof value === 'string' ? value : value === undefined || value === null ? '' : JSON.stringify(value);

/**
 * "Changed while you were editing", with both versions. `labels` are the names of the fields as the page shows
 * them. A field without one is not listed, because it is no field that the person sees.
 */
export function ChangedNote<Input>({
  changed,
  labels,
}: {
  changed: Changed<Input> | null;
  labels: Readonly<Partial<Record<keyof Input & string, string>>>;
}) {
  const { words } = useEngine();
  if (changed === null) return null;
  const title = changed.by === null ? words('form.changed') : words('form.changed_by', { name: changed.by });
  return (
    <Note
      state="watch"
      title={title}
      told
      anchor="changed-while-editing"
      actions={
        <>
          <Button label={words('form.take_theirs')} onPress={changed.takeTheirs} />
          <Button label={words('form.keep_mine')} onPress={changed.keepMine} />
        </>
      }
    >
      <Stack gap={8}>
        <Text>{words('form.changed_about')}</Text>
        {changed.fields.map(({ name, theirs, yours }) => {
          const label = labels[name];
          if (label === undefined) return null;
          return (
            <Stack key={name} gap={4}>
              <Strong>{label}</Strong>
              <Text tone="dim">{words('form.theirs')}</Text>
              <Mono>{shown(theirs)}</Mono>
              <Text tone="dim">{words('form.yours')}</Text>
              <Mono>{shown(yours)}</Mono>
            </Stack>
          );
        })}
      </Stack>
    </Note>
  );
}
