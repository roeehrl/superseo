/** The rows of the platform's audit log that name this organization, the newest first. */
import { effectWord, refusalWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Empty, Link, Text, Timeline } from '@superseo/ui';
import { type Change, dot } from './customer.ts';

const { useReadPages, useGo } = screenHooks('AdminCustomers');

export function Changes({ org }: { org: string }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const list = useReadPages('audit.list', { org_id: org, limit: 10 }, { events: [] });
  const total = list.beside?.counts?.total;
  const about = ({ caller, reason, record, refusal }: Change) =>
    [
      caller.client === null
        ? caller.name
        : t('adminCustomers.changes.through', { name: caller.name, client: caller.client }),
      ...(record === null || record.name === '' ? [] : [record.name]),
      ...(reason === null ? [] : [reason]),
      ...(refusal === null ? [] : [refusalWord(locale, refusal.reason)]),
    ].join(dot);
  return (
    <Card
      title={t('adminCustomers.changes.title')}
      level={2}
      note={total === undefined ? undefined : t('adminCustomers.changes.count', { count: total })}
      anchor="changes"
      footer={
        <Link href={go.to('AdminRecords', { part: 'audit', org })} size="small">
          {t('adminCustomers.changes.all')}
        </Link>
      }
    >
      <ListReading read={list} empty={<Empty icon="history">{t('adminCustomers.changes.none')}</Empty>}>
        {(changes) => (
          <Timeline
            label={t('adminCustomers.changes.title')}
            items={changes.map((change) => {
              const item = {
                key: change.id,
                when: format.dateTime(change.at),
                title: change.operation,
                anchor: `change-${change.id}`,
                detail: (
                  <Text size="small" tone="dim">
                    {[
                      ...(change.effect === null ? [] : [effectWord(locale, change.effect)]),
                      about(change),
                    ].join(dot)}
                  </Text>
                ),
              };
              return change.refusal === null
                ? item
                : { ...item, state: 'watch', stateLabel: t('adminCustomers.changes.refused') };
            })}
          />
        )}
      </ListReading>
    </Card>
  );
}
