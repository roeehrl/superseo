/** The payload on a card: whole where it is short, and otherwise its first part with how much more there is. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import type { DataOf } from '@superseo/screens/define';
import { useWords } from '@superseo/screens/define';
import { Chip, Col, Del, Facts, Ins, Panel, Prose, Row, Stack, Tag, Text } from '@superseo/ui';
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

const uuidLike = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const internalKey = /(?:^id$|_id$|^connection_id$|^experiment_id$|^product_id$|^source_id$)/i;

function humanKey(key: string): string {
  const spaced = key.replaceAll('_', ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : null;
}

function StoreDiff({
  field,
  locale,
  before,
  after,
  variantName,
  sharePercent,
  startOn,
  endOn,
}: {
  field: string | null;
  locale: string | null;
  before: string | null;
  after: string | null;
  variantName: string | null;
  sharePercent: number | null;
  startOn: string | null;
  endOn: string | null;
}) {
  const { t, format } = useWords();
  const fieldLabel = field !== null ? humanKey(field) : t('approvals.card.listing_field');
  return (
    <Stack gap={8}>
      <Row gap={8} wrap align="center">
        <Text size="small" weight={600}>
          {fieldLabel}
        </Text>
        {variantName !== null ? (
          <Chip state="sea">{t('approvals.card.variant', { name: variantName })}</Chip>
        ) : null}
        {locale !== null ? <Tag>{locale}</Tag> : null}
        {sharePercent !== null ? <Tag>{t('approvals.card.share', { percent: sharePercent })}</Tag> : null}
      </Row>
      <Facts
        termWidth={64}
        items={[
          {
            key: 'now',
            term: t('approvals.card.now'),
            value:
              before !== null ? (
                <Del>{before}</Del>
              ) : (
                <Text size="small" tone="faint">
                  {t('approvals.card.no_text')}
                </Text>
              ),
          },
          {
            key: 'new',
            term: t('approvals.card.new'),
            value:
              after !== null ? (
                <Ins>{after}</Ins>
              ) : (
                <Text size="small" tone="faint">
                  {t('approvals.card.no_text')}
                </Text>
              ),
          },
          ...(startOn !== null || endOn !== null
            ? [
                {
                  key: 'dates',
                  term: t('approvals.card.dates'),
                  value: [
                    ...(startOn !== null ? [t('approvals.card.starts', { day: format.day(startOn) })] : []),
                    ...(endOn !== null ? [t('approvals.card.ends', { day: format.day(endOn) })] : []),
                  ].join(' · '),
                },
              ]
            : []),
        ]}
      />
    </Stack>
  );
}

function ReadableOther({ stored }: { stored: Readonly<Record<string, unknown>> }) {
  const { t } = useWords();
  const variant = asRecord(stored.variant);
  const hasExperimentDiff =
    variant !== null && ('current_text' in stored || 'field' in stored || 'element' in stored);
  if (hasExperimentDiff) {
    const startOn = asString(stored.start_on) ?? asString(stored.starts_at);
    const endOn = asString(stored.end_on) ?? asString(stored.ends_at);
    const sharePercent = typeof stored.share_percent === 'number' ? stored.share_percent : null;
    return (
      <StoreDiff
        field={asString(stored.field) ?? asString(stored.element)}
        locale={asString(stored.locale)}
        before={asString(stored.current_text)}
        after={asString(variant.text) ?? asString(variant.name)}
        variantName={asString(variant.name)}
        sharePercent={sharePercent}
        startOn={startOn}
        endOn={endOn}
      />
    );
  }
  const items = Object.entries(stored).flatMap(([key, value]) => {
    if (internalKey.test(key) || value === null || value === undefined) return [];
    if (typeof value === 'string') {
      if (uuidLike.test(value)) return [];
      return [{ key, term: humanKey(key), value }];
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
      return [{ key, term: humanKey(key), value: String(value) }];
    }
    const obj = asRecord(value);
    if (obj !== null) {
      const display = asString(obj.handle) ?? asString(obj.name) ?? asString(obj.label) ?? asString(obj.text);
      if (display !== null) return [{ key, term: humanKey(key), value: display }];
    }
    return [];
  });
  if (items.length === 0)
    return (
      <Text size="small" tone="dim">
        {t('approvals.card.no_details')}
      </Text>
    );
  return <Facts items={items} termWidth={112} />;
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
        <StoreDiff
          field={payload.field}
          locale={null}
          before={payload.current_text}
          after={payload.variant.text ?? payload.variant.name}
          variantName={payload.variant.name}
          sharePercent={payload.share_percent}
          startOn={payload.start_on}
          endOn={null}
        />
      );
    case 'stop':
      return <Text>{payload.variant_name}</Text>;
    case 'other':
      return <ReadableOther stored={payload.stored} />;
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
