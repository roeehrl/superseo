/** Replies seen under placements. Chapter 18b section 6.5. */
import { ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import { Avatar, Button, Card, Chip, Empty, List, ListRow, Row, Stack, Text } from '@superseo/ui';
import { beginning, type PlacementReply } from './inbox.ts';

const { useReadPages, useGo } = screenHooks('PhoneInbox');

const communityKinds = {
  question: 'phoneInbox.community.question',
  objection: 'phoneInbox.community.objection',
  thanks: 'phoneInbox.community.thanks',
  fault_report: 'phoneInbox.community.fault_report',
  hostile: 'phoneInbox.community.hostile',
  moderator_note: 'phoneInbox.community.moderator_note',
} as const satisfies Record<NonNullable<PlacementReply['kind']>, string>;

const communityStates = {
  new: 'phoneInbox.community.new',
  queued: 'phoneInbox.community.queued',
  dismissed: 'phoneInbox.community.dismissed',
  expired: 'phoneInbox.community.expired',
  answered: 'phoneInbox.community.answered',
} as const satisfies Record<PlacementReply['state'], string>;

export function CommunityReplies() {
  const { t, format } = useWords();
  const go = useGo();
  const read = useReadPages(
    'placement.reply_list',
    { limit: 10 },
    {
      events: ['opportunity.*', 'placement.*'],
      idOf: ({ opportunity_id }) => opportunity_id,
    },
  );
  return (
    <Card
      title={t('phoneInbox.group.communities')}
      note={t('phoneInbox.group.communities_note')}
      level={2}
      body="flush"
      anchor="community-replies"
    >
      <ListReading read={read} empty={<Empty>{t('phoneInbox.community.none')}</Empty>}>
        {(items) => (
          <List label={t('phoneInbox.group.communities')}>
            {items.map((reply, index) => {
              const said = read.outside.find(({ source }) => source === reply.url);
              return (
                <ListRow
                  key={reply.opportunity_id}
                  top
                  last={index === items.length - 1}
                  anchor={`reply-${reply.opportunity_id}`}
                  lead={<Avatar name={t('phoneInbox.group.communities')} size="small" />}
                  title={t(
                    reply.kind === null ? 'phoneInbox.community.unsorted' : communityKinds[reply.kind],
                  )}
                  href={go.to('Placements', { placement: reply.placement_id })}
                  meta={
                    <Row wrap gap={6}>
                      <Chip state={reply.state === 'answered' ? 'fair' : 'plain'}>
                        {t(communityStates[reply.state])}
                      </Chip>
                      <Text size="tiny" tone="faint">
                        {t('phoneInbox.community.posted', {
                          at: format.dateTime(reply.posted_at ?? reply.seen_at),
                        })}
                      </Text>
                    </Row>
                  }
                  trail={
                    <Button
                      label={t('phoneInbox.community.open')}
                      size="small"
                      kind="ghost"
                      icon="open"
                      href={reply.url}
                    />
                  }
                >
                  {said === undefined ? null : (
                    <Stack gap={4}>
                      <Outside text={beginning(said)} short />
                    </Stack>
                  )}
                </ListRow>
              );
            })}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
