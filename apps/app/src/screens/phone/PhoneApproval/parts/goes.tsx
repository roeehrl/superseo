/**
 * Exactly what goes out: every text in full, everybody it goes to, and the fingerprint that the yes is bound to. What
 * is folded opens in full. Chapter 18b section 6.2.
 */
import { useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Code,
  Col,
  Eyebrow,
  Facts,
  IconButton,
  jsonParts,
  List,
  ListRow,
  Mono,
  Prose,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { type ReactNode, useState } from 'react';
import type { Payload, SequencePayload, TextPayload } from '../../../daily/ApprovalDetail/parts/payload.ts';
import { Fold } from './fold.tsx';
import type { Request } from './request.ts';
import { Whole } from './whole.tsx';

type Message = SequencePayload['messages'][number];

/** The first characters of the hash of the payload, as the desktop shows them. */
function Fingerprint({ request, binds }: { request: Request; binds: string }) {
  const { t } = useWords();
  return (
    <Col gap={2} anchor="fingerprint" label={t('phoneApproval.bound.fingerprint')}>
      <Row wrap gap={8}>
        <Text size="small" tone="dim">
          {t('phoneApproval.bound.fingerprint')}
        </Text>
        <Mono size="small" weight={600}>
          {request.fingerprint}
        </Mono>
      </Row>
      <Text size="tiny" tone="faint">
        {binds}
      </Text>
    </Col>
  );
}

function OneFile({ path, before, after }: TextPayload['files'][number]) {
  const { t } = useWords();
  return (
    <Col gap={8}>
      <Mono size="small" weight={600}>
        {path}
      </Mono>
      {[
        { key: 'before', label: t('phoneApproval.goes.before'), text: before },
        { key: 'after', label: t('phoneApproval.goes.after'), text: after },
      ].map(({ key, label, text }) => (
        <Col key={key} gap={4}>
          <Text size="small" weight={600}>
            {label}
          </Text>
          {text === null ? (
            <Text size="small" tone="faint">
              {t('phoneApproval.goes.nothing')}
            </Text>
          ) : (
            <Code label={label}>{text}</Code>
          )}
        </Col>
      ))}
    </Col>
  );
}

const person = ({ name, address }: { name: string; address: string }): ReactNode => (
  <Col gap={0}>
    <Text size="small">{name}</Text>
    <Mono size="tiny" tone="dim">
      {address}
    </Mono>
  </Col>
);

function OneText({ payload }: { payload: TextPayload }) {
  const { t } = useWords();
  const { from, to, subject, text, fields, files, changes, answers_url, link, images } = payload;
  const facts = [
    ...(from === null ? [] : [{ key: 'from', term: t('phoneApproval.goes.from'), value: person(from) }]),
    ...(to === null ? [] : [{ key: 'to', term: t('phoneApproval.goes.to'), value: person(to) }]),
    ...(subject === null
      ? []
      : [
          {
            key: 'subject',
            term: t(from === null ? 'phoneApproval.goes.heading' : 'phoneApproval.goes.subject'),
            value: <Text weight={600}>{subject}</Text>,
          },
        ]),
    ...(answers_url === null
      ? []
      : [
          {
            key: 'answers',
            term: t('phoneApproval.goes.answers'),
            value: <Mono size="tiny">{answers_url}</Mono>,
          },
        ]),
    ...(link === null
      ? []
      : [{ key: 'link', term: t('phoneApproval.goes.link'), value: <Mono size="tiny">{link}</Mono> }]),
    ...(images === 0
      ? []
      : [
          {
            key: 'images',
            term: t('phoneApproval.goes.images'),
            value: t('phoneApproval.goes.images_count', { count: images }),
          },
        ]),
  ];
  return (
    <Stack gap={12}>
      {facts.length === 0 ? null : <Facts items={facts} termWidth={80} />}
      {text === null ? null : <Prose>{text}</Prose>}
      {fields.length === 0 ? null : (
        <Fold label={t('phoneApproval.goes.fields', { count: fields.length })} anchor="open-fields">
          {fields.map(([name, value]) => (
            <Col key={name} gap={4}>
              <Text size="small" weight={600}>
                {name}
              </Text>
              <Prose>{value}</Prose>
            </Col>
          ))}
        </Fold>
      )}
      {files.length === 0 ? null : (
        <Fold label={t('phoneApproval.goes.files', { count: files.length })} anchor="open-files">
          {files.map((file) => (
            <OneFile key={file.path} {...file} />
          ))}
        </Fold>
      )}
      {changes.length === 0 ? null : (
        <Code label={t('phoneApproval.goes.changes')}>{jsonParts(changes)}</Code>
      )}
    </Stack>
  );
}

function OneEmail({ message, payload, day }: { message: Message; payload: SequencePayload; day: number }) {
  const { t, format } = useWords();
  const { subject, body, position } = message;
  return (
    <Stack gap={8}>
      <Eyebrow>
        {t('phoneApproval.goes.step', {
          n: position,
          of: payload.steps.length,
          day: format.number(day),
        })}
      </Eyebrow>
      {subject === null ? (
        <Text size="small" tone="dim">
          {t('phoneApproval.goes.same_thread')}
        </Text>
      ) : (
        <Text weight={600}>{subject}</Text>
      )}
      <Prose>{body}</Prose>
    </Stack>
  );
}

/** The first email of one person. The others, and what stops them, are one press away. */
function Emails({
  payload,
  place,
  setPlace,
}: {
  payload: SequencePayload;
  place: number;
  setPlace: (place: number) => void;
}) {
  const { t } = useWords();
  const { steps, messages, people, mailbox, opt_out_line, stop_rules } = payload;
  const enrolled = [...new Set(messages.map(({ enrollment_id }) => enrollment_id))];
  const theirs = messages.filter(({ enrollment_id }) => enrollment_id === enrolled[place]);
  const [first, ...later] = theirs;
  if (first === undefined) return <Text tone="dim">{t('phoneApproval.goes.no_emails')}</Text>;
  const to = people.find(({ address }) => address === first.to);
  /** The days since the first email, if nobody replies. */
  const dayOf = (position: number) =>
    steps
      .filter((step) => step.position <= position && step.position > 1)
      .reduce((days, step) => days + step.wait_days, 0);
  return (
    <Stack gap={12}>
      <Row justify="spread" gap={8}>
        <Text size="small" tone="dim">
          {t('phoneApproval.goes.of', { n: place + 1, count: enrolled.length })}
        </Text>
        <Row gap={4}>
          <IconButton
            icon="left"
            kind="ghost"
            label={t('phoneApproval.goes.previous')}
            anchor="previous-person"
            disabled={place === 0}
            onPress={() => setPlace(place - 1)}
          />
          <IconButton
            icon="right"
            kind="ghost"
            label={t('phoneApproval.goes.next')}
            anchor="next-person"
            disabled={place === enrolled.length - 1}
            onPress={() => setPlace(place + 1)}
          />
        </Row>
      </Row>
      <Facts
        termWidth={56}
        items={[
          {
            key: 'from',
            term: t('phoneApproval.goes.from'),
            value: person({ name: mailbox.sender_name, address: mailbox.address }),
          },
          {
            key: 'to',
            term: t('phoneApproval.goes.to'),
            value: person({ name: to?.name ?? first.to, address: first.to }),
          },
        ]}
      />
      <OneEmail message={first} payload={payload} day={dayOf(first.position)} />
      <Fold
        label={
          later.length === 0
            ? t('phoneApproval.goes.rules')
            : t('phoneApproval.goes.rest', { count: later.length, of: payload.steps.length })
        }
        anchor="open-rest"
      >
        <Stack gap={16}>
          {later.map((message) => (
            <OneEmail
              key={message.position}
              message={message}
              payload={payload}
              day={dayOf(message.position)}
            />
          ))}
          {opt_out_line === null ? null : (
            <Text size="small" tone="dim">
              {t('phoneApproval.goes.opt_out', { line: opt_out_line })}
            </Text>
          )}
          <Stack gap={4} anchor="stop-rules" label={t('phoneApproval.goes.stops')}>
            <Text weight={600}>{t('phoneApproval.goes.stops')}</Text>
            {stop_rules.map((rule) => (
              <Text key={rule} size="small">
                {rule}
              </Text>
            ))}
          </Stack>
        </Stack>
      </Fold>
    </Stack>
  );
}

/** Everybody on the list, with the public page of what is said of them. */
function Recipients({ payload, onRead }: { payload: SequencePayload; onRead: (address: string) => void }) {
  const { t } = useWords();
  const { people } = payload;
  const label = t('phoneApproval.goes.recipients', { count: people.length });
  return (
    <List label={label}>
      {people.map(({ person_id, name, address, lead, fact, personal_line }, index) => (
        <ListRow
          key={person_id}
          anchor={`recipient-${person_id}`}
          title={name}
          last={index === people.length - 1}
          meta={
            <Col gap={0}>
              <Text size="small">{lead.name}</Text>
              <Mono size="tiny" tone="dim">
                {address}
              </Mono>
            </Col>
          }
        >
          <Stack gap={4}>
            <Text size="small">{fact?.claim ?? t('phoneApproval.goes.no_fact')}</Text>
            {fact === null ? null : (
              <Mono size="tiny" tone="faint">
                {fact.source_url}
              </Mono>
            )}
            {personal_line === null ? null : (
              <Text size="small" tone="dim">
                {personal_line}
              </Text>
            )}
            <Row>
              <Button
                label={t('phoneApproval.goes.show_theirs')}
                name={t('phoneApproval.goes.show_theirs_of', { name })}
                size="small"
                kind="ghost"
                anchor={`read-${person_id}`}
                onPress={() => onRead(address)}
              />
            </Row>
          </Stack>
        </ListRow>
      ))}
    </List>
  );
}

function Sequence({ request, payload }: { request: Request; payload: SequencePayload }) {
  const { t } = useWords();
  const [place, setPlace] = useState(0);
  const [isListOpen, setListOpen] = useState(false);
  const { people, messages } = payload;
  const read = (address: string) => {
    const enrolled = [...new Set(messages.map(({ enrollment_id }) => enrollment_id))];
    const theirs = messages.find(({ to }) => to === address)?.enrollment_id;
    setPlace(Math.max(0, theirs === undefined ? 0 : enrolled.indexOf(theirs)));
    setListOpen(false);
  };
  return (
    <Card
      title={t('phoneApproval.goes.title')}
      level={2}
      anchor="payload"
      body={isListOpen ? 'flush' : undefined}
      actions={
        <Button
          label={
            isListOpen
              ? t('phoneApproval.goes.people_close')
              : t('phoneApproval.goes.people', { count: people.length })
          }
          size="small"
          kind="ghost"
          expanded={isListOpen}
          anchor="people"
          onPress={() => setListOpen(!isListOpen)}
        />
      }
      footer={
        <Fingerprint request={request} binds={t('phoneApproval.bound.sequence', { count: people.length })} />
      }
    >
      {isListOpen ? (
        <Recipients payload={payload} onRead={read} />
      ) : (
        <Emails payload={payload} place={place} setPlace={setPlace} />
      )}
    </Card>
  );
}

export function Goes({ request, payload }: { request: Request; payload: Payload }) {
  const { t } = useWords();
  if (payload.kind === 'sequence') return <Sequence request={request} payload={payload} />;
  const fingerprint = <Fingerprint request={request} binds={t('phoneApproval.bound.item')} />;
  if (payload.kind === 'text')
    return (
      <Card title={t('phoneApproval.goes.title')} level={2} anchor="payload" footer={fingerprint}>
        <OneText payload={payload} />
      </Card>
    );
  return (
    <Card title={t('phoneApproval.goes.title')} level={2} anchor="payload" footer={fingerprint}>
      <Whole payload={payload} />
    </Card>
  );
}
