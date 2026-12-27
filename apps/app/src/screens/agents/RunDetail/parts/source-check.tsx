/** Source inspection panel providing browser.search and browser.fetch declared on RunDetail. */
import { Reading } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import { Button, Card, Field, Input, List, ListRow, Row, Rule, Stack, Text } from '@superseo/ui';
import { useState } from 'react';

const { useRead } = screenHooks('RunDetail');

export function SourceCheckCard() {
  const { t } = useWords();
  const [queryText, setQueryText] = useState('');
  const [activeQuery, setActiveQuery] = useState<string | null>(null);
  const [urlText, setUrlText] = useState('');
  const [activeUrl, setActiveUrl] = useState<string | null>(null);

  const searchWhyNot = useWhyNot('browser.search');
  const fetchWhyNot = useWhyNot('browser.fetch');

  const searchRead = useRead(
    'browser.search',
    activeQuery === null ? null : { query: activeQuery, limit: 5 },
    { events: [] },
  );
  const fetchRead = useRead('browser.fetch', activeUrl === null ? null : { url: activeUrl }, { events: [] });

  return (
    <Card level={2} title={t('runDetail.source.title')} anchor="source-check">
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('runDetail.source.sub')}
        </Text>

        <Stack gap={8}>
          <Field label={t('runDetail.source.search.label')}>
            <Input
              label={t('runDetail.source.search.label')}
              value={queryText}
              onChange={setQueryText}
              anchor="source-search-input"
            />
          </Field>
          <Row wrap gap={8}>
            <Button
              size="small"
              label={t('runDetail.source.search.submit')}
              disabled={searchWhyNot !== null || queryText.trim().length === 0}
              reason={searchWhyNot ?? undefined}
              call={{ operation: 'browser.search', input: { query: queryText.trim(), limit: 5 } }}
              anchor="source-search-submit"
              onPress={() => {
                const q = queryText.trim();
                if (q.length > 0) setActiveQuery(q);
              }}
            />
            {activeQuery !== null ? (
              <Button
                size="small"
                kind="ghost"
                label={t('runDetail.source.fetch.clear')}
                onPress={() => setActiveQuery(null)}
              />
            ) : null}
          </Row>
          {activeQuery !== null ? (
            <Reading read={searchRead}>
              {(data) => (
                <Stack gap={8}>
                  <Text size="small" weight={600}>
                    {t('runDetail.source.search.results', { query: data.query })}
                  </Text>
                  {data.results.length === 0 ? (
                    <Text size="small" tone="faint">
                      {t('runDetail.source.search.empty')}
                    </Text>
                  ) : (
                    <List label={t('runDetail.source.search.results', { query: data.query })}>
                      {data.results.map((result) => (
                        <ListRow
                          key={`${result.position}-${result.url}`}
                          title={`${result.position}. ${result.url}`}
                          href={result.url}
                        />
                      ))}
                    </List>
                  )}
                  {searchRead.outside.map((entry, idx) => (
                    <Outside key={`${entry.source}-${idx}`} text={entry} short />
                  ))}
                </Stack>
              )}
            </Reading>
          ) : null}
        </Stack>

        <Rule />

        <Stack gap={8}>
          <Field label={t('runDetail.source.fetch.label')}>
            <Input
              label={t('runDetail.source.fetch.label')}
              value={urlText}
              onChange={setUrlText}
              anchor="source-fetch-input"
            />
          </Field>
          <Row wrap gap={8}>
            <Button
              size="small"
              label={t('runDetail.source.fetch.submit')}
              disabled={fetchWhyNot !== null || urlText.trim().length === 0}
              reason={fetchWhyNot ?? undefined}
              call={{ operation: 'browser.fetch', input: { url: urlText.trim() } }}
              anchor="source-fetch-submit"
              onPress={() => {
                const u = urlText.trim();
                if (u.length > 0) setActiveUrl(u);
              }}
            />
            {activeUrl !== null ? (
              <Button
                size="small"
                kind="ghost"
                label={t('runDetail.source.fetch.clear')}
                onPress={() => setActiveUrl(null)}
              />
            ) : null}
          </Row>
          {activeUrl !== null ? (
            <Reading read={fetchRead}>
              {(data) => (
                <Stack gap={8}>
                  <Text size="small" tone="dim">
                    {t('runDetail.source.fetch.meta', {
                      status: data.status,
                      type: data.content_type,
                      bytes: data.bytes,
                      redirects: data.redirects,
                    })}
                  </Text>
                  <Text size="small" tone="faint">
                    {t('runDetail.source.fetch.final_url', { url: data.url })}
                  </Text>
                  {fetchRead.outside.map((entry, idx) => (
                    <Outside key={`${entry.source}-${idx}`} text={entry} />
                  ))}
                </Stack>
              )}
            </Reading>
          ) : null}
        </Stack>
      </Stack>
    </Card>
  );
}
