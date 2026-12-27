/** What became of it, each with who and when. The record keeps the last of each act, and the events the others. */
import type { EventName } from '@superseo/api-contract/manifest/events';
import { Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Card, Stack, Text, Timeline } from '@superseo/ui';
import type { Detail } from './detail.ts';

const { useRead } = screenHooks('StandingApprovalDetail');

type What = Detail['history'][number]['what'];
type HubEvent = DataOf<'main', 'event.list'>['events'][number];

const whatWords = {
  proposed: 'standingApprovalDetail.history.proposed',
  given: 'standingApprovalDetail.history.given',
  declined: 'standingApprovalDetail.history.declined',
  tightened: 'standingApprovalDetail.history.tightened',
  renewed: 'standingApprovalDetail.history.renewed',
  paused: 'standingApprovalDetail.history.paused',
  rule_read: 'standingApprovalDetail.history.rule_read',
  resumed: 'standingApprovalDetail.history.resumed',
  ended: 'standingApprovalDetail.history.ended',
} as const satisfies Record<What, string>;
const eventWords = {
  'standing.proposed': whatWords.proposed,
  'standing.given': whatWords.given,
  'standing.declined': whatWords.declined,
  'standing.tightened': whatWords.tightened,
  'standing.renewed': whatWords.renewed,
  'standing.paused': whatWords.paused,
  'standing.resumed': whatWords.resumed,
  'standing.ended': whatWords.ended,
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
              t(whatWords[what]),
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
