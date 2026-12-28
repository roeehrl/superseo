/** What became of it, each with who and when. The record keeps the last of each act, and the events the others. */
import type { EventName } from '@superseo/api-contract/manifest/events';
import { Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Card, Stack, Text, Timeline } from '@superseo/ui';
import type { Detail } from './detail.ts';

const { useRead } = screenHooks('StandingApprovalDetail');

type What = Detail['history'][number]['what'];
type HubEvent = DataOf<'main', 'event.list'>['events'][number];

const whatWord = (what: What) => {
  switch (what) {
    case 'proposed':
      return 'standingApprovalDetail.history.proposed';
    case 'given':
      return 'standingApprovalDetail.history.given';
    case 'declined':
      return 'standingApprovalDetail.history.declined';
    case 'tightened':
      return 'standingApprovalDetail.history.tightened';
    case 'renewed':
      return 'standingApprovalDetail.history.renewed';
    case 'paused':
      return 'standingApprovalDetail.history.paused';
    case 'left':
      return 'standingApprovalDetail.history.left';
    case 'rule_read':
      return 'standingApprovalDetail.history.rule_read';
    case 'resumed':
      return 'standingApprovalDetail.history.resumed';
    case 'ended':
      return 'standingApprovalDetail.history.ended';
  }
};
const eventWords = {
  'standing.proposed': 'standingApprovalDetail.history.proposed',
  'standing.given': 'standingApprovalDetail.history.given',
  'standing.declined': 'standingApprovalDetail.history.declined',
  'standing.tightened': 'standingApprovalDetail.history.tightened',
  'standing.renewed': 'standingApprovalDetail.history.renewed',
  'standing.paused': 'standingApprovalDetail.history.paused',
  'standing.resumed': 'standingApprovalDetail.history.resumed',
  'standing.ended': 'standingApprovalDetail.history.ended',
  'standing.ending_soon': 'standingApprovalDetail.history.ending_soon',
} as const satisfies Partial<Record<EventName, string>>;
const names = Object.keys(eventWords) as (keyof typeof eventWords)[];
const isNamed = (name: string): name is keyof typeof eventWords => Object.hasOwn(eventWords, name);

const byWords = {
  person: 'standingApprovalDetail.history.a_person',
  person_agent: 'standingApprovalDetail.history.an_agent',
  platform_agent: 'standingApprovalDetail.history.an_agent',
  job: 'standingApprovalDetail.history.itself',
  platform: 'standingApprovalDetail.history.itself',
} as const satisfies Record<NonNullable<HubEvent['by']>['kind'], string>;

export function History({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const recent = useRead(
    'event.list',
    { after: 0, limit: 200, names, records: [{ kind: 'standing_approval', id: detail.id }] },
    { events: ['standing.*'] },
  );
  const title = t('standingApprovalDetail.history.title');
  const more = t('standingApprovalDetail.history.more');
  return (
    <Card title={title} anchor="history">
      <Stack>
        <Timeline
          label={title}
          items={detail.history.map(({ at, what, by, reason }) => ({
            key: `${what} ${at}`,
            when: format.dateTime(at),
            title: [
              t(whatWord(what)),
              by === null
                ? t('standingApprovalDetail.history.itself')
                : t('standingApprovalDetail.history.by', { name: by.name }),
            ].join(', '),
            ...(reason === null ? {} : { detail: reason }),
          }))}
        />
        <Reading read={recent}>
          {({ events }) => {
            const shown = events.flatMap((event) =>
              isNamed(event.name) ? [{ ...event, name: event.name }] : [],
            );
            // What the record itself says already is not said twice.
            if (shown.length <= detail.history.length) return null;
            return (
              <Stack gap={8}>
                <Text weight={600}>{more}</Text>
                <Timeline
                  label={more}
                  items={shown.map(({ number, at, name, by }) => ({
                    key: String(number),
                    when: format.dateTime(at),
                    title: [t(eventWords[name]), ...(by === null ? [] : [t(byWords[by.kind])])].join(', '),
                  }))}
                />
              </Stack>
            );
          }}
        </Reading>
      </Stack>
    </Card>
  );
}
