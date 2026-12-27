/** What left under it, each item with its own approval, and what was held for a person instead. */
import { ListReading } from '@superseo/screens/answer';
import type { OutsideTexts } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { HeldForYou, Outside } from '@superseo/screens/records';
import { Card, Col, Empty, Link, List, ListRow, Row, Segments, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { type Detail, type Released, slash } from './detail.ts';
import { Checked } from './examples.tsx';

const { useReadPages, useGo } = screenHooks('StandingApprovalDetail');

type ReleaseState = keyof DataOf<'main', 'standing.release_list'>['counts'];
const states = [
  {
    state: 'left',
    word: 'standingApprovalDetail.left.state.left',
    none: 'standingApprovalDetail.left.none.left',
  },
  {
    state: 'leaves_later',
    word: 'standingApprovalDetail.left.state.leaves_later',
    none: 'standingApprovalDetail.left.none.leaves_later',
  },
  {
    state: 'cancelled',
    word: 'standingApprovalDetail.left.state.cancelled',
    none: 'standingApprovalDetail.left.none.cancelled',
  },
  {
    state: 'held',
    word: 'standingApprovalDetail.left.state.held',
    none: 'standingApprovalDetail.left.none.held',
  },
] as const satisfies readonly { state: ReleaseState; word: string; none: string }[];

function Item({ item, outside, last }: { item: Released; outside: OutsideTexts; last: boolean }) {
  const { t, format } = useWords();
  const go = useGo();
  const { placement } = item;
  const removed = placement?.removed ?? null;
  const removalNote =
    item.removal_source === null ? undefined : outside.find((entry) => entry.source === item.removal_source);
  const answerNote =
    item.answers?.source === undefined || item.answers.source === null
      ? undefined
      : outside.find((entry) => entry.source === item.answers?.source);
  const when =
    item.left_at !== null
      ? t('standingApprovalDetail.left.at', { at: format.dateTime(item.left_at) })
      : item.release_state === 'leaves_later' && item.leaves_at !== null
        ? t('standingApprovalDetail.left.leaves', { at: format.dateTime(item.leaves_at) })
        : t('standingApprovalDetail.left.asked', { at: format.dateTime(item.asked.at) });
  const live =
    placement === null || removed !== null
      ? []
      : [
          placement.seen_live_at === null
            ? t('standingApprovalDetail.left.not_seen')
            : t('standingApprovalDetail.left.seen', { at: format.dateTime(placement.seen_live_at) }),
        ];
  return (
    <ListRow
      title={item.title}
      anchor={`release-${item.id}`}
      href={go.to('ApprovalDetail', { approval: item.id })}
      top
      last={last}
      meta={
        <Text size="small" tone="dim">
          {[when, ...live, t('standingApprovalDetail.left.fingerprint', { hash: item.fingerprint })].join(
            slash,
          )}
        </Text>
      }
    >
      <Stack gap={8}>
        {removed === null ? null : (
          <Col gap={4}>
            <Text tone="foul" weight={600}>
              {t('standingApprovalDetail.left.removed', { at: format.dateTime(removed.at) })}
            </Text>
            {removed.by_whom === null ? null : (
              <Text size="small" tone="dim">
                {removed.by_whom}
              </Text>
            )}
            {removalNote === undefined ? null : <Outside text={removalNote} />}
          </Col>
        )}
        {item.subject === null ? null : (
          <Text size="small" weight={600}>
            {`${t('standingApprovalDetail.left.subject')}: ${item.subject}`}
          </Text>
        )}
        {item.answers === null || answerNote === undefined ? null : (
          <Col gap={4}>
            <Text size="small" tone="dim">
              {t('standingApprovalDetail.left.answers')}
            </Text>
            <Outside text={answerNote} />
          </Col>
        )}
        {item.refused?.reason === undefined || item.refused.reason === null ? null : (
          <Text>{item.refused.reason}</Text>
        )}
        {item.cancelled === null ? null : <Text>{item.cancelled.reason}</Text>}
        {item.waits === null ? null : <HeldForYou why={item.waits.says} />}
        {item.written_to.length === 0 ? null : <Text size="small">{format.list(item.written_to)}</Text>}
        <Checked checks={item.check_results} reader={item.second_reader} />
        {placement === null ? null : (
          <Row>
            <Link href={go.to('Placements', { placement: placement.id })}>
              {t('standingApprovalDetail.left.not_live')}
            </Link>
          </Row>
        )}
      </Stack>
    </ListRow>
  );
}

export function LeftUnder({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const [state, setState] = useState<ReleaseState>('left');
  const list = useReadPages(
    'standing.release_list',
    { standing_approval_id: detail.id, state },
    { events: ['standing.*', 'approval.*', 'placement.*'] },
  );
  const counts = list.beside?.counts;
  const chosen = states.find((one) => one.state === state) ?? states[0];
  return (
    <Card title={t('standingApprovalDetail.left.title')} body="flush" anchor="left-under">
      <Stack pad={16}>
        <Segments
          label={t('standingApprovalDetail.left.filter')}
          value={state}
          onChange={setState}
          options={states.map((one) => ({
            value: one.state,
            label: t(one.word),
            count: counts === undefined ? undefined : format.number(counts[one.state]),
            anchor: `left-${one.state}`,
          }))}
        />
      </Stack>
      <ListReading read={list} empty={<Empty icon="send">{t(chosen.none)}</Empty>}>
        {(items) => (
          <List label={t(chosen.word)}>
            {items.map((item, place) => (
              <Item key={item.id} item={item} outside={list.outside} last={place === items.length - 1} />
            ))}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
