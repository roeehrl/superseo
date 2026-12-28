/** Ask for a place form and recent requests. Chapter 18b section 2.7. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Field, Input, List, ListRow, Stack, Text, Textarea } from '@superseo/ui';
import { useEffect } from 'react';
import { requestStateWords, type VenueRequest } from './shared.ts';

const { useForm } = screenHooks('Rulebook');

export function RequestPlaceCard({
  requests,
  prefill,
}: {
  requests: readonly VenueRequest[];
  prefill?: { readonly name: string; readonly count: number } | null;
}) {
  const { t, format } = useWords();
  const form = useForm('venue.request_add', {
    initial: { name: '', detail: '' },
    refresh: ['venue.list'],
  });

  const nameField = form.field('name');
  const urlField = form.field('url');
  const detailField = form.field('detail');

  useEffect(() => {
    if (!prefill) return;
    form.set({ name: prefill.name });
  }, [prefill, form.set]);

  return (
    <Card level={2} title={t('rulebook.request.title')} note={t('rulebook.request.sub')} anchor="ask-place">
      <Stack gap={16}>
        <Stack gap={12}>
          <Field label={t('rulebook.request.name')} error={nameField.error}>
            <Input
              value={nameField.value ?? ''}
              onChange={nameField.onChange}
              placeholder={t('rulebook.request.name.placeholder')}
              anchor="request-name"
            />
          </Field>
          <Field label={t('rulebook.request.url')} error={urlField.error}>
            <Input
              value={urlField.value ?? ''}
              onChange={(next) => urlField.onChange(next === '' ? undefined : next)}
              placeholder={t('rulebook.request.url.placeholder')}
              anchor="request-url"
            />
          </Field>
          <Field label={t('rulebook.request.detail')} error={detailField.error}>
            <Textarea
              value={detailField.value ?? ''}
              onChange={detailField.onChange}
              anchor="request-detail"
            />
          </Field>
          <ActButton
            form={form}
            label={t('rulebook.request.submit')}
            kind="ink"
            anchor="request-submit"
            done={
              form.act.now.state === 'ok'
                ? t('rulebook.request.done', { name: form.act.now.data.name })
                : undefined
            }
          />
        </Stack>

        {requests.length === 0 ? null : (
          <Stack gap={8}>
            <Text size="small" weight={600}>
              {t('rulebook.request.history')}
            </Text>
            <List label={t('rulebook.request.history')}>
              {requests.map((req) => (
                <ListRow
                  key={req.id}
                  title={req.name}
                  anchor={`request-${req.id}`}
                  meta={
                    <Stack gap={4}>
                      <Text size="small" tone="dim">
                        {format.dateTime(req.asked.at)}
                      </Text>
                      {req.answer === null ? null : (
                        <Text size="small">{t('rulebook.request.answer', { answer: req.answer })}</Text>
                      )}
                    </Stack>
                  }
                  trail={
                    <Chip state={req.state === 'answered' ? 'sea' : 'watch'}>
                      {t(requestStateWords[req.state])}
                    </Chip>
                  }
                />
              ))}
            </List>
          </Stack>
        )}
      </Stack>
    </Card>
  );
}
