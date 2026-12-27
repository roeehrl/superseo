/** The notices on a phone: `/notifications`. Chapter 18b section 6.8. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { type Notice, NoticeRow } from '@superseo/screens/records';
import { PhonePage } from '@superseo/screens/shell';
import { Card, Empty, List, Row, Text } from '@superseo/ui';
import { PushHere } from './parts/push.tsx';

const { useAct, useParams, useRead, useReadPages } = screenHooks('PhoneNotifications');

/** What a person sets right on a computer: the phone has no setup (18b section 6.0). */
const onComputer: ReadonlySet<string> = new Set([
  'mailbox.paused_itself',
  'mailbox.access_lost',
  'connection.lost',
  'pause.started',
]);

const isOpenStop = ({ urgency, acted, closed }: Notice) =>
  urgency === 'stop' && acted === null && closed === null;

function Rows({ notices, label }: { notices: readonly Notice[]; label: string }) {
  const { t } = useWords();
  return (
    <List label={label}>
      {notices.map((notice, place) => (
        <NoticeRow
          key={notice.id}
          notice={notice}
          note={
            onComputer.has(notice.event) && isOpenStop(notice)
              ? t('phoneNotifications.on_computer')
              : undefined
          }
          last={place === notices.length - 1}
        />
      ))}
    </List>
  );
}

/** The one that a push was about. It stands before all others, also where it is on no page that was read. */
function Opened({ id }: { id: string }) {
  const { t } = useWords();
  const read = useRead('notification.list', { notification_id: id }, { events: ['notice.*'] });
  return (
    <Card title={t('phoneNotifications.one.title')} level={2} body="flush" anchor="opened">
      <Reading read={read}>
        {({ items }) =>
          items.length === 0 ? (
            <Empty icon="bell">{t('phoneNotifications.one.gone')}</Empty>
          ) : (
            <Rows notices={items} label={t('phoneNotifications.one.title')} />
          )
        }
      </Reading>
    </Card>
  );
}

function PhoneNotifications() {
  const { t } = useWords();
  const [params] = useParams();
  const opened = params.notice ?? null;
  // What was done about its record changes a notice too, and that has the event of the notice.
  const list = useReadPages('notification.list', { limit: 50 }, { events: ['notice.*'] });
  const readAll = useAct('notification.read_mark', {
    refresh: ['notification.list'],
    // Reading is one of the few acts whose result shows before the server says so.
    shows: () => [
      {
        operation: 'notification.list',
        change: (data) => ({
          ...data,
          counts: { ...data.counts, new: 0 },
          items: data.items.map((one) => ({ ...one, is_new: false })),
        }),
      },
    ],
  });

  const counts = list.beside?.counts ?? null;
  const title =
    counts === null
      ? t('screen.PhoneNotifications')
      : counts.open.stop > 0
        ? t('phoneNotifications.title.stops', { count: counts.open.stop })
        : counts.open.needs_you > 0
          ? t('phoneNotifications.title.asks', { count: counts.open.needs_you })
          : t('phoneNotifications.title.quiet');
  const isAllRead = counts !== null && counts.new === 0;
  const said =
    counts === null || isAllRead
      ? t('phoneNotifications.new.none')
      : t('phoneNotifications.new', { count: counts.new });

  return (
    <PhonePage title={title} sub={counts === null ? undefined : said}>
      {opened === null ? null : <Opened key={opened} id={opened} />}
      <ListReading
        read={list}
        empty={
          <Card>
            <Empty icon="bell">{t('phoneNotifications.none')}</Empty>
          </Card>
        }
      >
        {(all) => {
          const items = all.filter(({ id }) => id !== opened);
          const stops = items.filter(isOpenStop);
          const rest = items.filter((one) => !isOpenStop(one));
          return (
            <>
              {isAllRead ? null : (
                <Row wrap gap={8}>
                  <ActButton
                    act={readAll}
                    input={{ all: true }}
                    label={t('shell.bell.mark_all')}
                    icon="check"
                    size="small"
                    anchor="mark-all"
                    elsewhere
                  />
                </Row>
              )}
              <ActAnswer act={readAll} label={t('shell.bell.mark_all')} />
              {stops.length === 0 ? null : (
                <Card
                  title={t('phoneNotifications.stops')}
                  note={t('phoneNotifications.stops.about')}
                  level={2}
                  body="flush"
                  edge="magenta"
                  anchor="stops"
                >
                  <Rows notices={stops} label={t('phoneNotifications.stops')} />
                </Card>
              )}
              <Card
                title={t(stops.length === 0 ? 'phoneNotifications.rest.all' : 'phoneNotifications.rest')}
                level={2}
                body="flush"
                anchor="rest"
                footer={
                  <Text size="small" tone="dim">
                    {t('phoneNotifications.read_about')}
                  </Text>
                }
              >
                {rest.length === 0 ? (
                  <Empty icon="bell">{t('phoneNotifications.none.rest')}</Empty>
                ) : (
                  <Rows notices={rest} label={t('phoneNotifications.rest')} />
                )}
              </Card>
            </>
          );
        }}
      </ListReading>
      <PushHere />
    </PhonePage>
  );
}

export default defineScreen('PhoneNotifications', {
  Component: PhoneNotifications,
  title: (t) => t('screen.PhoneNotifications'),
});
