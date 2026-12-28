/** What would go out that is neither a text nor emails: a plan, a deletion, a set of questions, an experiment. */
import type { experimentElementSchema } from '@superseo/api-contract/ops/main/store';
import { useWords } from '@superseo/screens/define';
import { Code, Col, Facts, jsonParts, List, ListRow, Mono, Row, Stack, Table, Tag, Text } from '@superseo/ui';
import type { z } from 'zod';
import type {
  DeletionPayload,
  Payload,
  PlanEndPayload,
  PlanPayload,
  PromptsPayload,
  StartPayload,
  StopPayload,
} from '../../../daily/ApprovalDetail/parts/payload.ts';
import { noonOf } from './request.ts';

const separator = ' · ';

/** A text before and after. */
function BeforeAfter({ before, after }: { before: string | null; after: string | null }) {
  const { t } = useWords();
  return (
    <Stack gap={8}>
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
    </Stack>
  );
}

const cents = 10_000;

function usePrice() {
  const { t, format } = useWords();
  return (prices: PlanPayload['before']['prices']) => {
    if (prices.length === 0) return t('phoneApproval.plan.no_price');
    return format.list(
      prices.map((price) => {
        const amount = format.money(price.amount_cents * cents, price.currency.toUpperCase());
        const base = t(
          price.per === 'month' ? 'phoneApproval.plan.per_month' : 'phoneApproval.plan.per_year',
          { amount },
        );
        if (price.tax === 'included') return t('phoneApproval.plan.tax_included', { price: base });
        if (price.tax === 'added') return t('phoneApproval.plan.tax_added', { price: base });
        return base;
      }),
      'disjunction',
    );
  };
}

const gigabyte = 1_000_000_000;

function useLimit() {
  const { t, format } = useWords();
  return (value: number | null, unit: PlanPayload['limits'][number]['unit']) => {
    if (value === null) return t('phoneApproval.plan.no_limit');
    if (unit === 'micros') return format.money(value);
    if (unit === 'bytes')
      return format.number(value / gigabyte, { style: 'unit', unit: 'gigabyte', maximumFractionDigits: 1 });
    return format.number(value);
  };
}

function PlanChange({ payload }: { payload: PlanPayload }) {
  const { t } = useWords();
  const price = usePrice();
  const limit = useLimit();
  const { before, after, limits, organization, what, does } = payload;
  const rows = [
    { key: 'plan', name: t('phoneApproval.plan.plan'), before: before.name, after: after.name },
    {
      key: 'price',
      name: t('phoneApproval.plan.price'),
      before: price(before.prices),
      after: price(after.prices),
    },
    ...limits.map(({ key, name, unit, before: was, after: is }) => ({
      key,
      name,
      before: limit(was, unit),
      after: limit(is, unit),
    })),
  ];
  return (
    <Stack>
      <Text weight={600}>{what}</Text>
      <Text tone="dim">{t('phoneApproval.plan.of', { organization })}</Text>
      <Text size="small" tone="dim">
        {t(does === 'resume' ? 'phoneApproval.plan.does.resume' : 'phoneApproval.plan.does.pay')}
      </Text>
      <Table
        label={t('phoneApproval.plan.table')}
        rows={rows}
        keyOf={({ key }) => key}
        columns={[
          { key: 'name', head: t('phoneApproval.plan.what'), cell: ({ name }) => name, share: 2 },
          { key: 'before', head: t('phoneApproval.goes.before'), cell: (row) => row.before },
          {
            key: 'after',
            head: t('phoneApproval.goes.after'),
            cell: (row) => <Text weight={row.before === row.after ? 400 : 600}>{row.after}</Text>,
            text: (row) => row.after,
          },
        ]}
      />
    </Stack>
  );
}

function PlanEnd({ payload }: { payload: PlanEndPayload }) {
  const { t, format } = useWords();
  const price = usePrice();
  const { before, ends_on, at_once, organization, what } = payload;
  return (
    <Stack>
      <Text weight={600}>{what}</Text>
      <Facts
        items={[
          { key: 'organization', term: t('phoneApproval.plan.organization'), value: organization },
          { key: 'plan', term: t('phoneApproval.plan.ends'), value: before.name },
          { key: 'price', term: t('phoneApproval.plan.price'), value: price(before.prices) },
          {
            key: 'ends_on',
            term: t('phoneApproval.plan.last_day'),
            value: ends_on === null ? t('phoneApproval.plan.no_day') : format.date(noonOf(ends_on)),
          },
        ]}
      />
      {at_once ? (
        <Text size="small" tone="watch">
          {t('phoneApproval.plan.at_once')}
        </Text>
      ) : null}
    </Stack>
  );
}

const megabyte = 1_000_000;

/** The record kinds emitted by `app.data_parts()` (migration 0201). */
const deletionKinds = {
  recordings: 'phoneApproval.deletion.kind.recordings',
  raw_files: 'phoneApproval.deletion.kind.raw_files',
  answer_mentions: 'phoneApproval.deletion.kind.answer_mentions',
  answer_citations: 'phoneApproval.deletion.kind.answer_citations',
  samples: 'phoneApproval.deletion.kind.samples',
  metric_values: 'phoneApproval.deletion.kind.metric_values',
  search_rows: 'phoneApproval.deletion.kind.search_rows',
  link_clicks: 'phoneApproval.deletion.kind.link_clicks',
  run_content: 'phoneApproval.deletion.kind.run_content',
  mail_files: 'phoneApproval.deletion.kind.mail_files',
  mail_messages: 'phoneApproval.deletion.kind.mail_messages',
  mail_threads: 'phoneApproval.deletion.kind.mail_threads',
  lead_files: 'phoneApproval.deletion.kind.lead_files',
  sequence_messages: 'phoneApproval.deletion.kind.sequence_messages',
  lead_events: 'phoneApproval.deletion.kind.lead_events',
  lead_facts: 'phoneApproval.deletion.kind.lead_facts',
  lead_people: 'phoneApproval.deletion.kind.lead_people',
  leads: 'phoneApproval.deletion.kind.leads',
  chat_messages: 'phoneApproval.deletion.kind.chat_messages',
  chat_threads: 'phoneApproval.deletion.kind.chat_threads',
  files: 'phoneApproval.deletion.kind.files',
  people: 'phoneApproval.deletion.kind.people',
  products: 'phoneApproval.deletion.kind.products',
  campaigns: 'phoneApproval.deletion.kind.campaigns',
  tasks: 'phoneApproval.deletion.kind.tasks',
  drafts: 'phoneApproval.deletion.kind.drafts',
  placements: 'phoneApproval.deletion.kind.placements',
  accounts: 'phoneApproval.deletion.kind.accounts',
  connections: 'phoneApproval.deletion.kind.connections',
  runs: 'phoneApproval.deletion.kind.runs',
} as const;
const isDeletionKind = (kind: string): kind is keyof typeof deletionKinds =>
  Object.hasOwn(deletionKinds, kind);

const experimentElements = {
  icon: 'phoneApproval.experiment.element.icon',
  screenshots: 'phoneApproval.experiment.element.screenshots',
  video: 'phoneApproval.experiment.element.video',
  description: 'phoneApproval.experiment.element.description',
} as const satisfies Record<z.infer<typeof experimentElementSchema>, string>;

function Deletion({ payload }: { payload: DeletionPayload }) {
  const { t, format } = useWords();
  const { what, organization, counts } = payload;
  return (
    <Stack>
      <Text weight={600}>{what}</Text>
      <Text tone="dim">{t('phoneApproval.deletion.of', { organization })}</Text>
      <Table
        label={t('phoneApproval.deletion.table')}
        rows={counts}
        keyOf={({ kind }) => kind}
        empty={<Text>{t('phoneApproval.deletion.nothing')}</Text>}
        columns={[
          {
            key: 'kind',
            head: t('phoneApproval.deletion.kind'),
            cell: ({ kind }) => (isDeletionKind(kind) ? t(deletionKinds[kind]) : kind),
            share: 2,
          },
          {
            key: 'rows',
            head: t('phoneApproval.deletion.rows'),
            numeric: true,
            cell: ({ row_count }) => format.number(row_count),
          },
          {
            key: 'size',
            head: t('phoneApproval.deletion.size'),
            numeric: true,
            cell: ({ size_bytes }) =>
              size_bytes === null
                ? t('phoneApproval.deletion.no_files')
                : format.number(size_bytes / megabyte, {
                    style: 'unit',
                    unit: 'megabyte',
                    maximumFractionDigits: 1,
                  }),
          },
        ]}
      />
      <Text size="small" tone="dim">
        {t('phoneApproval.deletion.for_ever')}
      </Text>
    </Stack>
  );
}

function Prompts({ payload }: { payload: PromptsPayload }) {
  const { t, format } = useWords();
  const { version, prompts, engines, runs_per_round, ends_on, changes_from } = payload;
  return (
    <Stack>
      <Facts
        items={[
          { key: 'version', term: t('phoneApproval.prompts.version'), value: format.number(version) },
          {
            key: 'engines',
            term: t('phoneApproval.prompts.engines'),
            value: format.list(
              engines.map(({ engine, accounts }) =>
                accounts.length === 0
                  ? engine
                  : t('phoneApproval.prompts.signed_in', {
                      engine,
                      accounts: format.list(accounts.map(({ handle }) => handle)),
                    }),
              ),
            ),
          },
          { key: 'runs', term: t('phoneApproval.prompts.runs'), value: format.number(runs_per_round) },
          { key: 'ends', term: t('phoneApproval.prompts.ends'), value: format.date(noonOf(ends_on)) },
        ]}
      />
      {changes_from === null ? null : (
        <Col gap={4}>
          <Text size="small" weight={600}>
            {t('phoneApproval.prompts.against', { version: changes_from.version })}
          </Text>
          {changes_from.added.map((text) => (
            <Row key={`added ${text}`} wrap gap={8}>
              <Tag look="shallows">{t('phoneApproval.prompts.added')}</Tag>
              <Text size="small">{text}</Text>
            </Row>
          ))}
          {changes_from.retired.map((text) => (
            <Row key={`retired ${text}`} wrap gap={8}>
              <Tag>{t('phoneApproval.prompts.retired')}</Tag>
              <Text size="small">{text}</Text>
            </Row>
          ))}
        </Col>
      )}
      <List label={t('phoneApproval.prompts.all', { count: prompts.length })}>
        {prompts.map(({ id, text, runs }, index) => (
          <ListRow
            key={id}
            title={text}
            last={index === prompts.length - 1}
            trail={<Mono size="tiny">{t('phoneApproval.prompts.times', { count: runs })}</Mono>}
          />
        ))}
      </List>
    </Stack>
  );
}

function Experiment({
  payload,
}: {
  payload: ({ kind: 'start' } & StartPayload) | ({ kind: 'stop' } & StopPayload);
}) {
  const { t, format } = useWords();
  const common = [
    {
      key: 'store',
      term: t('phoneApproval.experiment.store'),
      value: [payload.store, payload.store_item_id, payload.locale]
        .filter((one) => one !== null)
        .join(separator),
    },
    {
      key: 'element',
      term: t('phoneApproval.experiment.element'),
      value: t(experimentElements[payload.element]),
    },
  ];
  if (payload.kind === 'stop')
    return (
      <Stack>
        <Facts
          items={[
            ...common,
            { key: 'variant', term: t('phoneApproval.experiment.variant'), value: payload.variant_name },
            {
              key: 'since',
              term: t('phoneApproval.experiment.since'),
              value:
                payload.started_on === null
                  ? t('phoneApproval.experiment.in_review')
                  : format.date(noonOf(payload.started_on)),
            },
          ]}
        />
        <Text size="small" tone="dim">
          {t('phoneApproval.experiment.stop_about')}
        </Text>
      </Stack>
    );
  const { variant, share_percent, days, start_on, size_that_matters, current_text } = payload;
  return (
    <Stack>
      <Facts
        items={[
          ...common,
          { key: 'variant', term: t('phoneApproval.experiment.variant'), value: variant.name },
          {
            key: 'share',
            term: t('phoneApproval.experiment.share'),
            value: format.percent(share_percent / 100),
          },
          {
            key: 'days',
            term: t('phoneApproval.experiment.days'),
            value: t('phoneApproval.experiment.days_about', { least: days.read_after, most: days.most }),
          },
          ...(start_on === null
            ? []
            : [
                {
                  key: 'start',
                  term: t('phoneApproval.experiment.start'),
                  value: format.date(noonOf(start_on)),
                },
              ]),
          { key: 'size', term: t('phoneApproval.experiment.size'), value: size_that_matters },
          ...(variant.app_icon_name === null
            ? []
            : [
                {
                  key: 'icon',
                  term: t('phoneApproval.experiment.icon'),
                  value: <Mono size="small">{variant.app_icon_name}</Mono>,
                },
              ]),
          ...(variant.assets.length === 0
            ? []
            : [
                {
                  key: 'assets',
                  term: t('phoneApproval.experiment.assets'),
                  value: format.list(variant.assets.map(({ name }) => name)),
                },
              ]),
        ]}
      />
      {variant.text === null && current_text === null ? null : (
        <BeforeAfter before={current_text} after={variant.text} />
      )}
    </Stack>
  );
}

export function Whole({ payload }: { payload: Exclude<Payload, { kind: 'sequence' | 'text' }> }) {
  const { t } = useWords();
  switch (payload.kind) {
    case 'plan':
      return <PlanChange payload={payload} />;
    case 'plan_end':
      return <PlanEnd payload={payload} />;
    case 'deletion':
      return <Deletion payload={payload} />;
    case 'prompts':
      return <Prompts payload={payload} />;
    case 'start':
    case 'stop':
      return <Experiment payload={payload} />;
    case 'other':
      return (
        <Stack gap={8}>
          <Text size="small" tone="dim">
            {t('phoneApproval.goes.stored')}
          </Text>
          <Code label={t('phoneApproval.goes.title')}>{jsonParts(payload.stored)}</Code>
        </Stack>
      );
  }
}
