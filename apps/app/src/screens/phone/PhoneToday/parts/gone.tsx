/** What left the list with no answer of a person, and why: it expired, or its conversation went stale. 18b section 6.1. */
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, List, ListRow } from '@superseo/ui';

const { useReadPages, useGo } = screenHooks('PhoneToday');

export function LeftTheList({ since }: { since: string }) {
  const { t, format } = useWords();
  const go = useGo();
  const read = useReadPages(
    'approval.list',
    { states: ['expired', 'cancelled', 'void'], limit: 200 },
    { events: ['approval.*'] },
  );
  useEveryPage(read);
  const from = new Date(since).getTime();
  const isNew = (at: string) => new Date(at).getTime() >= from;
  return (
    <ListReading read={read} empty={null}>
      {(items) => {
        const gone = items.flatMap(({ id, title, expired_at, cancelled, voided }) => {
          // What a person withdrew is no news to them, and what something took the place of has not left.
          const why =
            expired_at !== null && isNew(expired_at)
              ? t('phoneToday.left.expired', { at: format.dateTime(expired_at) })
              : cancelled !== null &&
                  cancelled.by === null &&
                  cancelled.replaced_by_id === null &&
                  isNew(cancelled.at)
                ? t('phoneToday.left.cancelled', {
                    at: format.dateTime(cancelled.at),
                    reason: cancelled.reason,
                  })
                : voided !== null && isNew(voided.at)
                  ? t('phoneToday.left.void', { at: format.dateTime(voided.at) })
                  : null;
          return why === null ? [] : [{ id, title, why }];
        });
        return gone.length === 0 ? null : (
          <Card title={t('phoneToday.left.title')} level={2} body="flush" anchor="left-the-list">
            <List label={t('phoneToday.left.title')}>
              {gone.map(({ id, title, why }, index) => (
                <ListRow
                  key={id}
                  anchor={`gone-${id}`}
                  title={title}
                  meta={why}
                  href={go.to('PhoneApproval', { approval: id })}
                  last={index === gone.length - 1}
                />
              ))}
            </List>
          </Card>
        );
      }}
    </ListReading>
  );
}
