/** The payload on a card: whole where it is short, and otherwise its first part with how much more there is. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import type { DataOf } from '@superseo/screens/define';
import { useWords } from '@superseo/screens/define';
import { Code, Col, Facts, jsonParts, Panel, Prose, Row, Stack, Tag, Text } from '@superseo/ui';
import { firstOf, type Payload, readPayload } from '../../ApprovalDetail/parts/payload.ts';
import type { Listed } from './request.ts';

const most = 600;

/** The first words of a long text, up to the end of one. */
function cut(text: string): { readonly shown: string; readonly rest: number } {
  if (text.length <= most) return { shown: text, rest: 0 };
  const shown = text.slice(0, most).replace(/\s+\S*$/, '');
  return { shown, rest: text.length - shown.length };
}

function Words({ children }: { children: string }) {
  const { t } = useWords();
  const { shown, rest } = cut(children);
  return (
    <Stack gap={8}>
      <Prose>{shown}</Prose>
      {rest === 0 ? null : (
        <Text size="small" weight={600}>
          {t('approvals.card.more_text', { count: rest })}
        </Text>
      )}
    </Stack>
  );
}

function Sequence({ payload }: { payload: Extract<Payload, { kind: 'sequence' }> }) {
  const { t } = useWords();
  const first = firstOf(payload);
  const [email] = first?.emails ?? [];
  return (
    <Stack gap={8}>
      {email === undefined ? null : (
        <>
          <Text size="small" tone="dim">
            {t('approvals.card.step', { of: payload.steps.length, name: first?.name ?? first?.to ?? '' })}
          </Text>
          {email.subject === null ? null : <Text weight={600}>{email.subject}</Text>}
          <Words>{email.body}</Words>
        </>
      )}
      <Row wrap gap={8}>
        <Tag>{t('approvals.card.texts', { count: payload.steps.length })}</Tag>
        <Tag>{t('approvals.card.recipients', { count: payload.people.length })}</Tag>
        <Tag>{t('approvals.card.emails', { count: payload.messages.length })}</Tag>
        <Tag>{t('approvals.card.a_day', { count: payload.cap_per_day })}</Tag>
      </Row>
    </Stack>
  );
}

function Item({ payload }: { payload: Extract<Payload, { kind: 'text' }> }) {
  const { t } = useWords();
  const { subject, text, fields, files, changes, to } = payload;
  const [field, ...moreFields] = fields;
  const [file, ...moreFiles] = files;
  const rest = moreFields.length + moreFiles.length + changes.length;
  return (
    <Stack gap={8}>
      {to === null ? null : (
        <Text size="small" tone="dim">
          {t('approvals.card.to', { name: to.name, address: to.address })}
        </Text>
      )}
      {subject === null ? null : <Text weight={600}>{subject}</Text>}
      {text === null ? null : <Words>{text}</Words>}
      {field === undefined ? null : (
        <Col gap={4}>
          <Text size="small" weight={600}>
            {field[0]}
          </Text>
          <Words>{field[1]}</Words>
        </Col>
      )}
      {file === undefined ? null : (
        <Facts
          items={[
            { key: 'file', term: t('approvals.card.file'), value: file.path },
            { key: 'before', term: t('approvals.card.before'), value: cut(file.before ?? '').shown },
            { key: 'after', term: t('approvals.card.after'), value: cut(file.after ?? '').shown },
          ]}
        />
      )}
      {rest === 0 ? null : (
        <Text size="small" weight={600}>
          {t('approvals.card.more_parts', { count: rest })}
        </Text>
      )}
    </Stack>
  );
}

function Shown({ payload }: { payload: Payload }) {
  const { t } = useWords();
  switch (payload.kind) {
    case 'sequence':
      return <Sequence payload={payload} />;
    case 'text':
      return <Item payload={payload} />;
    case 'plan':
    case 'plan_end':
    case 'deletion':
      return <Text>{payload.what}</Text>;
    case 'prompts': {
      const [first] = payload.prompts;
      return (
        <Stack gap={4}>
          {first === undefined ? null : <Text>{first.text}</Text>}
          <Text size="small" weight={600}>
            {t('approvals.card.questions', { count: payload.prompts.length, runs: payload.runs_per_round })}
          </Text>
        </Stack>
      );
    }
    case 'start':
      return (
        <Facts
          items={[
            {
              key: 'before',
              term: t('approvals.card.before'),
              value: payload.current_text ?? t('approvals.card.no_text'),
            },
            {
              key: 'after',
              term: t('approvals.card.after'),
              value: payload.variant.text ?? payload.variant.name,
            },
          ]}
        />
      );
    case 'stop':
      return <Text>{payload.variant_name}</Text>;
    case 'other':
      return <Code label={t('approvals.card.what')}>{jsonParts(payload.stored)}</Code>;
  }
}

export function Start({ request, read }: { request: Listed; read: Read<DataOf<'main', 'approval.get'>> }) {
  const { t } = useWords();
  return (
    <Panel label={t('approvals.card.what')}>
      <Stack gap={8}>
        <Text size="small" tone="faint">
          {request.draft_version === null
            ? t('approvals.card.what')
            : t('approvals.card.what_version', { version: request.draft_version })}
        </Text>
        <Reading read={read}>
          {({ operation, payload }) => <Shown payload={readPayload(operation, payload)} />}
        </Reading>
      </Stack>
    </Panel>
  );
}
