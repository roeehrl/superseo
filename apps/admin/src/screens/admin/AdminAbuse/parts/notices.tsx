/** What the providers say about the platform's own sending. Never a customer's message. */
import { isProviderKey, provider } from '@superseo/api-contract/manifest/providers';
import { stateWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Empty, Link, List, ListRow, Text } from '@superseo/ui';
import { dot } from './abuse.ts';

const { useReadPages, useGo, useParams } = screenHooks('AdminAbuse');

const kindWords = {
  spam_rate: 'adminAbuse.notice.spam_rate',
  policy: 'adminAbuse.notice.policy',
} as const;
const isKnown = (kind: string): kind is keyof typeof kindWords => Object.hasOwn(kindWords, kind);

export function Notices() {
  const { t, format, locale } = useWords();
  const go = useGo();
  const [params] = useParams();
  const list = useReadPages(
    'abuse.notice_list',
    { limit: 10, ...(params.org === null ? {} : { org_id: params.org }) },
    { events: [] },
  );
  return (
    <Card
      title={t('adminAbuse.notice.title')}
      level={2}
      body="flush"
      note={t('adminAbuse.notice.about')}
      anchor="provider-notices"
    >
      <ListReading
        read={list}
        empty={
          <Empty icon="check" anchor="no-notice">
            {t(params.org === null ? 'adminAbuse.notice.none' : 'adminAbuse.notice.none_here')}
          </Empty>
        }
      >
        {(notices) => (
          <List label={t('adminAbuse.notice.title')}>
            {notices.map((notice, place) => (
              <ListRow
                key={notice.id}
                title={
                  isKnown(notice.kind)
                    ? t(kindWords[notice.kind])
                    : t('adminAbuse.notice.other', { kind: notice.kind })
                }
                last={place === notices.length - 1}
                anchor={`provider-notice-${notice.id}`}
                lead={
                  <Chip state={notice.state === 'new' ? 'watch' : 'plain'}>
                    {stateWord(locale, 'provider_notices', notice.state)}
                  </Chip>
                }
                meta={
                  <Text size="small" tone="dim">
                    {[
                      isProviderKey(notice.provider) ? provider(notice.provider).name : notice.provider,
                      format.date(notice.noticed_on),
                      ...(notice.mailbox === null ? [] : [notice.mailbox.label]),
                      ...(notice.read_at === null
                        ? []
                        : [
                            notice.read_by === null
                              ? t('adminAbuse.notice.read', { at: format.dateTime(notice.read_at) })
                              : t('adminAbuse.notice.read_by', {
                                  at: format.dateTime(notice.read_at),
                                  name: notice.read_by,
                                }),
                          ]),
                    ].join(dot)}
                  </Text>
                }
                trail={
                  notice.org_id === null || notice.org_name === null ? undefined : (
                    <Link href={go.to('AdminCustomers', { org: notice.org_id })} size="small">
                      {notice.org_name}
                    </Link>
                  )
                }
              />
            ))}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
