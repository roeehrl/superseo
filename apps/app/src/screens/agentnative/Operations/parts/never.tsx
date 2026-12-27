/** The lines that no agent may call, by the kind of reason, and what a plain call cannot carry (chapter 20 sections 5 and 6). */
import { type NeverReason, neverReasons } from '@superseo/api-contract/registry';
import { neverReasonWord } from '@superseo/i18n';
import { useWords } from '@superseo/screens/define';
import { Card, Col, Empty, Link, List, ListRow, Mono, Row, Stack, Text } from '@superseo/ui';
import type { Line } from './line.ts';
import { type Place, usePlaceOf } from './place.ts';

export function NeverLines({ lines }: { lines: readonly Line[] }) {
  const { t, format, locale } = useWords();
  const placeOf = usePlaceOf();
  const never = lines.filter((line) => line.never !== null);
  const kinds = neverReasons.flatMap((reason): { reason: NeverReason; places: readonly Place[] }[] => {
    const own = never.flatMap((line) =>
      line.never !== null && line.never.reason === reason ? [placeOf(line.never.screen)] : [],
    );
    const places = [...new Map(own.map((place) => [place.label, place])).values()];
    return places.length === 0 ? [] : [{ reason, places }];
  });
  return (
    <Card
      title={t('operations.never.title')}
      level={2}
      note={format.number(never.length)}
      body="flush"
      footer={<Text size="small">{t('operations.never.about')}</Text>}
      anchor="never"
    >
      {kinds.length === 0 ? (
        <Empty>{t('operations.never.none')}</Empty>
      ) : (
        <List label={t('operations.never.count', { count: never.length })}>
          {kinds.map(({ reason, places }, index) => (
            <ListRow
              key={reason}
              title={neverReasonWord(locale, reason)}
              last={index === kinds.length - 1}
              meta={
                <Row wrap gap={8}>
                  {places.map(({ label, href }) =>
                    href === null ? (
                      <Text key={label} size="small" tone="dim">
                        {label}
                      </Text>
                    ) : (
                      <Link key={label} href={href}>
                        {label}
                      </Link>
                    ),
                  )}
                </Row>
              }
            />
          ))}
        </List>
      )}
    </Card>
  );
}

const others = [
  { key: 'events', what: 'operations.other.events', tool: 'superseo_watch' },
  { key: 'files', what: 'operations.other.files', tool: 'superseo_file' },
  { key: 'wait', what: 'operations.other.wait', tool: 'superseo_wait' },
  { key: 'chat', what: 'operations.other.chat', how: 'operations.other.chat_how' },
  { key: 'browser', what: 'operations.other.browser', how: 'operations.other.browser_how' },
] as const;

export function NoPlainCall() {
  const { t } = useWords();
  return (
    <Card title={t('operations.other.title')} level={2}>
      <Stack gap={12}>
        {others.map((one) => (
          <Col key={one.key} gap={2}>
            <Text size="small" weight={600}>
              {t(one.what)}
            </Text>
            {'tool' in one ? (
              <Mono size="small">{one.tool}</Mono>
            ) : (
              <Text size="small" tone="dim">
                {t(one.how)}
              </Text>
            )}
          </Col>
        ))}
      </Stack>
    </Card>
  );
}
