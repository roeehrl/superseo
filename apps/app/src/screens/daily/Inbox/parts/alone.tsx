/** What was done with no person: the replies that ask for none, the answers that left by themselves, and the posts. */
import { replyKindWord } from '@superseo/i18n';
import { ListReading, Reading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Outside, WentOutByItself } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Empty,
  Link,
  List,
  ListRow,
  Mono,
  Prose,
  Row,
  Stack,
  Strong,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { beginning, kindLooks, type Standing } from './inbox.ts';
import { useDone } from './threads.tsx';

const { useRead, useReadPages, useParams, useGo } = screenHooks('Inbox');

interface OfProduct {
  readonly product_id?: string;
}
type Reply = DataOf<'main', 'placement.reply_list'>['items'][number];

const inlineCode = /`([^`]+)`/g;
const rawToken = /\b(released_under|email_answer|pending_approval)\b/g;
const plainProse = (value: string): string =>
  value.replace(inlineCode, '$1').replace(rawToken, (tok) => tok.replaceAll('_', ' '));

/** One answer that left: how it begins, and all of it on request. */
function LeftItem({ item }: { item: DataOf<'main', 'standing.release_list'>['items'][number] }) {
  const { t, format } = useWords();
  const [isShown, setShown] = useState(false);
  const { id, title, text, body, left_at } = item;
  const isCut = text !== null && text.length > text.start.length;
  return (
    <Stack gap={4} anchor={`left-${id}`} label={title}>
      <Strong>{title}</Strong>
      {isShown && body !== null ? (
        <Prose>{plainProse(body)}</Prose>
      ) : text === null ? null : (
        <Text size="control">
          {isCut ? t('inbox.alone.length', { start: plainProse(text.start) }) : plainProse(text.start)}
        </Text>
      )}
      <Row wrap gap={8}>
        {left_at === null ? null : (
          <Text size="small" tone="faint">
            {t('inbox.alone.left', { at: format.dateTime(left_at) })}
          </Text>
        )}
        {body === null || !isCut ? null : (
          <Button
            label={t(isShown ? 'inbox.thread.hide' : 'inbox.thread.show')}
            name={`${t(isShown ? 'inbox.thread.hide' : 'inbox.thread.show')}: ${title}`}
            kind="ghost"
            size="small"
            anchor={`show-left-${id}`}
            onPress={() => setShown(!isShown)}
          />
        )}
      </Row>
    </Stack>
  );
}

/** The answers that left under one standing approval, each with its text. */
function LeftUnder({ standing }: { standing: Standing }) {
  const { t, format } = useWords();
  const go = useGo();
  const read = useReadPages(
    'standing.release_list',
    { standing_approval_id: standing.id, state: 'left', limit: 5 },
    { events: ['approval.*', 'standing.*'] },
  );
  const allLeft = read.beside?.counts.left;
  return (
    <Stack gap={8} anchor={`left-under-${standing.id}`}>
      <Row wrap>
        <WentOutByItself standing={{ id: standing.id, name: standing.sentence }} />
      </Row>
      {allLeft === undefined ? null : (
        <Text size="small" tone="faint">
          {t('inbox.alone.count', { count: allLeft })}
        </Text>
      )}
      <ListReading read={read} empty={null}>
        {(items) => (
          <Stack gap={8}>
            {items.map((item) => (
              <LeftItem key={item.id} item={item} />
            ))}
            {allLeft !== undefined && items.length < allLeft ? (
              <Row wrap gap={12}>
                <Text size="small" tone="faint">
                  {t('inbox.alone.part', {
                    shown: format.number(items.length),
                    all: format.number(allLeft),
                  })}
                </Text>
                <Link size="small" href={go.to('StandingApprovalDetail', { standing: standing.id })}>
                  {t('inbox.alone.see_standing')}
                </Link>
              </Row>
            ) : null}
          </Stack>
        )}
      </ListReading>
    </Stack>
  );
}

export function HandledAlone({
  ofProduct,
  standings,
}: {
  /** Null while the product that the address names is not known yet. */
  ofProduct: OfProduct | null;
  standings: ReadPages<DataOf<'main', 'standing.list'>>;
}) {
  const { t, format, locale } = useWords();
  const [params] = useParams();
  const go = useGo();
  const saysDone = useDone();
  const handled = useReadPages(
    'thread.list',
    ofProduct === null
      ? null
      : { ...ofProduct, kinds: ['unsubscribe', 'bounce', 'out_of_office'], states: ['handled'], limit: 5 },
    { events: ['thread.*', 'lead.*'] },
  );
  const suppressed = useRead('suppression.list', { limit: 1 }, { events: ['lead.*', 'thread.*'] });
  return (
    <Card
      title={t('inbox.alone.title')}
      body="flush"
      anchor="handled"
      footer={
        <Reading read={suppressed}>
          {({ counts }) => (
            <Row wrap>
              <Text size="small">{t('inbox.alone.suppressed', { count: counts.all })}</Text>
              <Text size="small" tone="faint">
                {t('inbox.alone.sources', {
                  opted: counts.by_source.opt_out_link + counts.by_source.reply,
                  bounced: counts.by_source.hard_bounce,
                  complained: counts.by_source.complaint,
                })}
              </Text>
              <Link href={go.to('Leads')} size="small">
                {t('inbox.alone.see_leads')}
              </Link>
            </Row>
          )}
        </Reading>
      }
    >
      <ListReading read={handled} empty={<Empty>{t('inbox.alone.none')}</Empty>}>
        {(items) => (
          <List label={t('inbox.alone.title')}>
            {items.map((thread) => {
              const kind = thread.reply?.reply_kind ?? null;
              return (
                <ListRow
                  key={thread.id}
                  top
                  title={thread.person?.name ?? thread.lead.name}
                  anchor={`alone-${thread.id}`}
                  href={go.to('Inbox', { ...params, thread: thread.id })}
                  meta={
                    <Text size="small" tone="dim">
                      {saysDone(thread)}
                    </Text>
                  }
                  trail={
                    kind === null ? undefined : (
                      <Chip state={kindLooks[kind]}>{replyKindWord(locale, kind)}</Chip>
                    )
                  }
                >
                  <Mono size="tiny" tone="faint">
                    {format.dateTime(thread.reply?.at ?? thread.state_since)}
                  </Mono>
                </ListRow>
              );
            })}
          </List>
        )}
      </ListReading>
      <Stack gap={12} pad={16}>
        <Strong>{t('inbox.alone.answers')}</Strong>
        <ListReading
          read={standings}
          empty={
            <Stack gap={8}>
              <Text size="control">{t('inbox.alone.no_standing')}</Text>
              <Row>
                <Button
                  label={t('inbox.alone.make_standing')}
                  size="small"
                  anchor="make-standing"
                  href={go.to('StandingApprovals')}
                />
              </Row>
            </Stack>
          }
        >
          {(items) => items.map((standing) => <LeftUnder key={standing.id} standing={standing} />)}
        </ListReading>
      </Stack>
    </Card>
  );
}

const communityKinds = {
  question: 'inbox.community.question',
  objection: 'inbox.community.objection',
  thanks: 'inbox.community.thanks',
  fault_report: 'inbox.community.fault_report',
  hostile: 'inbox.community.hostile',
  moderator_note: 'inbox.community.moderator_note',
} as const satisfies Record<NonNullable<Reply['kind']>, string>;
const communityStates = {
  new: 'inbox.community.new',
  queued: 'inbox.community.queued',
  dismissed: 'inbox.community.dismissed',
  expired: 'inbox.community.expired',
  answered: 'inbox.community.answered',
} as const satisfies Record<Reply['state'], string>;

/** What people wrote under the posts. It is answered as a conversation of its place, and never by mail. */
export function UnderPosts({ ofProduct }: { ofProduct: OfProduct | null }) {
  const { t, format } = useWords();
  const go = useGo();
  const read = useReadPages('placement.reply_list', ofProduct === null ? null : { ...ofProduct, limit: 10 }, {
    events: ['opportunity.*', 'placement.*'],
    idOf: ({ opportunity_id }) => opportunity_id,
  });
  return (
    <Card title={t('inbox.community.title')} body="flush" anchor="under-posts">
      <ListReading read={read} empty={<Empty>{t('inbox.community.none')}</Empty>}>
        {(items) => (
          <List label={t('inbox.community.title')}>
            {items.map(({ opportunity_id, placement_id, kind, state, url, posted_at, seen_at }) => {
              const said = read.outside.find(({ source }) => source === url);
              return (
                <ListRow
                  key={opportunity_id}
                  top
                  anchor={`reply-${opportunity_id}`}
                  title={t(kind === null ? 'inbox.community.unsorted' : communityKinds[kind])}
                  href={go.to('Placements', { placement: placement_id })}
                  trail={
                    <Chip state={state === 'answered' ? 'fair' : 'plain'}>{t(communityStates[state])}</Chip>
                  }
                  meta={
                    <Text size="small" tone="faint">
                      {t('inbox.community.posted', { at: format.dateTime(posted_at ?? seen_at) })}
                    </Text>
                  }
                >
                  <Stack gap={4}>
                    {said === undefined ? null : <Outside text={beginning(said)} short />}
                    <Row>
                      <Button
                        label={t('inbox.community.open')}
                        size="small"
                        kind="ghost"
                        icon="open"
                        href={url}
                      />
                    </Row>
                  </Stack>
                </ListRow>
              );
            })}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
