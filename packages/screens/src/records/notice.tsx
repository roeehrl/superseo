/** One notice, as the bell and the page of notifications show it. Chapter 18a section 3, chapter 28 section 8. */
import { stateWord } from '@superseo/i18n';
import { Button, Col, DateInput, Field, ListRow, Row, Tag, Text } from '@superseo/ui';
import { useState } from 'react';
import { View } from 'react-native';
import { ActAnswer } from '../answer/act.tsx';
import { useActOperation } from '../data/use-act.ts';
import { useEngine } from '../define/engine.ts';
import type { DataOf } from '../define/types.ts';
import { useFrameWords } from '../shell/words.ts';
import { UrgencyMark, useLeftWords } from './chips.tsx';
import { machineOf, wordOfEnd } from './ended.ts';

export type Notice = DataOf<'main', 'notification.list'>['items'][number];

export interface NoticeRowProps {
  readonly notice: Notice;
  /** The person went to its record: the list of the bell closes. */
  readonly onOpen?: (() => void) | undefined;
  readonly last?: boolean | undefined;
  /** One more line, such as where its repair is done. */
  readonly note?: string | undefined;
}

export function NoticeRow({ notice, onOpen, last = false, note }: NoticeRowProps) {
  const engine = useEngine();
  const { words } = engine;
  const { t, locale } = useFrameWords();
  const leftWords = useLeftWords();
  const read = useActOperation('notification.read_mark', { refresh: ['notification.list'] });
  const { id, urgency, text, product, opens, left, acted, closed, ends_at, is_new, record } = notice;
  const isOpen = acted === null && closed === null;
  const address = opens === null ? null : engine.inside(opens.path);
  const machine = machineOf(record.kind);
  // The states of the record are those of its machine: the contract gives them as text.
  const answer =
    acted === null || machine === null || record.state === null
      ? null
      : stateWord(locale, machine, record.state as never);
  const end = wordOfEnd(closed?.event ?? null);
  const lines = [
    ...(isOpen && text.if_nobody_acts !== ''
      ? [t('shell.bell.if_nobody', { what: text.if_nobody_acts })]
      : []),
    ...(isOpen && ends_at !== null ? [t('shell.bell.ends', { at: words.format.dateTime(ends_at) })] : []),
    ...(acted === null
      ? []
      : [
          t('shell.bell.acted', {
            who: acted.by?.name ?? t('records.somebody'),
            when: words.format.dateTime(acted.at),
          }),
          ...(answer === null ? [] : [t('shell.bell.now', { state: answer })]),
        ]),
    ...(closed === null
      ? []
      : [
          end === null
            ? t('shell.bell.closed', { when: words.format.dateTime(closed.at) })
            : t('shell.bell.closed_by', { what: t(end), when: words.format.dateTime(closed.at) }),
        ]),
    ...(left?.is_on === true ? [leftWords(left)] : []),
    ...(record.is_gone ? [t('shell.bell.gone')] : []),
    ...(note === undefined ? [] : [note]),
  ];
  return (
    <ListRow
      title={text.subject}
      anchor={`notification-${id}`}
      last={last}
      top
      selected={is_new}
      {...(address === null
        ? {}
        : {
            href: address,
            onPress: () => {
              if (is_new) void read.act({ notification_ids: [id] });
              onOpen?.();
            },
          })}
      meta={
        <Row wrap gap={8}>
          <UrgencyMark urgency={urgency} left={left} />
          {is_new ? <Tag>{t('shell.bell.new')}</Tag> : null}
          {product === null ? null : <Text size="small">{product.name}</Text>}
          <Text size="small" tone="faint">
            {words.format.dateTime(notice.at)}
          </Text>
        </Row>
      }
    >
      <Col gap={4}>
        <Text>{text.line}</Text>
        {lines.map((line) => (
          <Text key={line} size="small" tone="dim">
            {line}
          </Text>
        ))}
        {isOpen && urgency !== 'fyi' ? <Leave notice={notice} /> : null}
        <ActAnswer act={read} label={t('shell.bell.mark_read')} />
      </Col>
    </ListRow>
  );
}

const day = 86_400_000;
/** 28 days ahead at most (28 section 8.2). */
const longest = 28;

/** "Leave it until": the nudges stop until then, and the thing stays as it is. */
function Leave({ notice }: { notice: Notice }) {
  const { clock } = useEngine();
  const { t } = useFrameWords();
  const act = useActOperation('notification.snooze', { refresh: ['notification.list'] });
  const [isAsking, setAsking] = useState(false);
  const [until, setUntil] = useState('');
  const { id, left, can_leave, why_not_leave } = notice;
  const isLeft = left?.is_on === true;
  if (!can_leave)
    return why_not_leave === null ? null : (
      <Text size="small" tone="faint">
        {why_not_leave.text}
      </Text>
    );
  const dayAhead = (days: number) => new Date(clock.now().getTime() + days * day).toISOString().slice(0, 10);
  const off = act.whyNot;
  const isDone = act.now.state === 'ok';
  if (isLeft)
    return (
      <Col gap={4}>
        <Row>
          <Button
            label={t('shell.bell.leave_end')}
            size="small"
            busy={act.isBusy}
            disabled={off !== null}
            {...(off === null ? {} : { reason: off })}
            call={{ operation: 'notification.snooze', input: { notification_id: id, until: null } }}
            onPress={() => void act.act({ notification_id: id, until: null })}
          />
        </Row>
        <ActAnswer act={act} label={t('shell.bell.leave_end')} />
      </Col>
    );
  const input = { notification_id: id, until };
  return (
    <Col gap={8}>
      {isAsking && !isDone ? (
        <Row align="end" wrap gap={8}>
          <View style={{ width: 170 }}>
            <Field label={t('shell.bell.leave_until')}>
              <DateInput value={until} onChange={setUntil} min={dayAhead(1)} max={dayAhead(longest)} />
            </Field>
          </View>
          <Button
            label={t('shell.bell.leave')}
            size="small"
            kind="ink"
            busy={act.isBusy}
            disabled={until === '' || off !== null}
            {...(off === null ? {} : { reason: off })}
            call={{ operation: 'notification.snooze', input }}
            onPress={() => void act.act(input)}
          />
        </Row>
      ) : (
        <Row>
          <Button
            label={t('shell.bell.leave_until')}
            size="small"
            kind="ghost"
            icon="clock"
            onPress={() => setAsking(true)}
          />
        </Row>
      )}
      <ActAnswer act={act} label={t('shell.bell.leave')} />
    </Col>
  );
}
