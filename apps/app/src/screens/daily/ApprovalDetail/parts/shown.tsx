/** Exactly what would go out. Nothing here is a summary, and nothing is cut. */
import { useWords } from '@superseo/screens/define';
import {
  Card,
  Code,
  Col,
  Facts,
  jsonParts,
  List,
  ListRow,
  Mono,
  Prose,
  Row,
  SectionHead,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import type {
  DeletionPayload,
  Payload,
  PlanEndPayload,
  PlanPayload,
  PromptsPayload,
  StartPayload,
  StopPayload,
  TextPayload,
} from './payload.ts';
import { noonOf, type Request } from './request.ts';
import { Sequence } from './sequence.tsx';

const separator = ' · ';

/** A text before and after, one beside the other on a wide page. */
function BeforeAfter({ before, after }: { before: string | null; after: string | null }) {
  const { t } = useWords();
  return (
    <Stack gap={8}>
      {[
        { key: 'before', label: t('approvalDetail.payload.before'), text: before },
        { key: 'after', label: t('approvalDetail.payload.after'), text: after },
      ].map(({ key, label, text }) => (
        <Col key={key} gap={4}>
          <Text size="small" weight={600}>
            {label}
          </Text>
          {text === null ? (
            <Text size="small" tone="faint">
              {t('approvalDetail.payload.nothing')}
            </Text>
          ) : (
            <Code label={label}>{text}</Code>
          )}
        </Col>
      ))}
    </Stack>
  );
}

function OneText({ payload }: { payload: TextPayload }) {
  const { t } = useWords();
  const { from, to, subject, text, fields, files, changes, answers_url, link, images } = payload;
  const facts = [
    ...(from === null
      ? []
      : [{ key: 'from', term: t('approvalDetail.payload.from'), value: `${from.name} <${from.address}>` }]),
    ...(to === null
      ? []
      : [{ key: 'to', term: t('approvalDetail.payload.to'), value: `${to.name} <${to.address}>` }]),
    ...(subject === null
      ? []
      : [
          {
            key: 'subject',
            term: t(from === null ? 'approvalDetail.payload.heading' : 'approvalDetail.payload.subject'),
            value: <Text weight={600}>{subject}</Text>,
          },
        ]),
    ...(answers_url === null
      ? []
      : [
          {
            key: 'answers',
            term: t('approvalDetail.payload.answers'),
            value: <Mono size="small">{answers_url}</Mono>,
          },
        ]),
    ...(link === null
      ? []
      : [{ key: 'link', term: t('approvalDetail.payload.link'), value: <Mono size="small">{link}</Mono> }]),
    ...(images === 0
      ? []
      : [
          {
            key: 'images',
            term: t('approvalDetail.payload.images'),
            value: t('approvalDetail.payload.images_count', { count: images }),
          },
        ]),
  ];
  return (
    <Stack>
      {facts.length === 0 ? null : <Facts items={facts} />}
      {text === null ? null : <Prose>{text}</Prose>}
      {fields.map(([name, value]) => (
        <Col key={name} gap={4}>
          <Text size="small" weight={600}>
            {name}
          </Text>
          <Prose>{value}</Prose>
        </Col>
      ))}
      {files.map(({ path, before, after }) => (
        <Col key={path} gap={8}>
          <Mono weight={600}>{path}</Mono>
          <BeforeAfter before={before} after={after} />
        </Col>
      ))}
      {changes.length === 0 ? null : (
        <Code label={t('approvalDetail.payload.changes')}>{jsonParts(changes)}</Code>
      )}
    </Stack>
  );
}

const cents = 10_000;

function usePrice() {
  const { t, format } = useWords();
  return (prices: PlanPayload['before']['prices']) => {
    if (prices.length === 0) return t('approvalDetail.plan.no_price');
    const formatted = prices.map(({ amount_cents, currency, per, tax }) => {
      const base = t(per === 'month' ? 'approvalDetail.plan.per_month' : 'approvalDetail.plan.per_year', {
        amount: format.money(amount_cents * cents, currency.toUpperCase()),
      });
      if (tax === 'included') return t('approvalDetail.plan.tax_included', { amount: base });
      if (tax === 'added') return t('approvalDetail.plan.tax_added', { amount: base });
      return base;
    });
    return formatted.length === 1 ? (formatted[0] ?? '') : format.list(formatted, 'disjunction');
  };
}

const gigabyte = 1_000_000_000;

function useLimit() {
  const { t, format } = useWords();
  return (value: number | null, unit: PlanPayload['limits'][number]['unit']) => {
    if (value === null) return t('approvalDetail.plan.no_limit');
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
    { key: 'plan', name: t('approvalDetail.plan.plan'), before: before.name, after: after.name },
    {
      key: 'price',
      name: t('approvalDetail.plan.price'),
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
      <Text tone="dim">{t('approvalDetail.plan.of', { organization })}</Text>
      <Text size="small" tone="dim">
        {t(does === 'resume' ? 'approvalDetail.plan.does.resume' : 'approvalDetail.plan.does.pay')}
      </Text>
      <Table
        label={t('approvalDetail.plan.table')}
        rows={rows}
        keyOf={({ key }) => key}
        columns={[
          { key: 'name', head: t('approvalDetail.plan.what'), cell: ({ name }) => name, share: 2 },
          { key: 'before', head: t('approvalDetail.payload.before'), cell: (row) => row.before },
          {
            key: 'after',
            head: t('approvalDetail.payload.after'),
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
          { key: 'organization', term: t('approvalDetail.plan.organization'), value: organization },
          { key: 'plan', term: t('approvalDetail.plan.ends'), value: before.name },
          { key: 'price', term: t('approvalDetail.plan.price'), value: price(before.prices) },
          {
            key: 'ends_on',
            term: t('approvalDetail.plan.last_day'),
            value: ends_on === null ? t('approvalDetail.plan.no_day') : format.date(noonOf(ends_on)),
          },
        ]}
      />
      {at_once ? (
        <Text size="small" tone="watch">
          {t('approvalDetail.plan.at_once')}
        </Text>
      ) : null}
    </Stack>
  );
}

const deletionKindWords = {
  recordings: 'approvalDetail.deletion.kinds.recordings',
  raw_files: 'approvalDetail.deletion.kinds.raw_files',
  answer_mentions: 'approvalDetail.deletion.kinds.answer_mentions',
  answer_citations: 'approvalDetail.deletion.kinds.answer_citations',
  samples: 'approvalDetail.deletion.kinds.samples',
  metric_values: 'approvalDetail.deletion.kinds.metric_values',
  search_rows: 'approvalDetail.deletion.kinds.search_rows',
  link_clicks: 'approvalDetail.deletion.kinds.link_clicks',
  run_content: 'approvalDetail.deletion.kinds.run_content',
  mail_files: 'approvalDetail.deletion.kinds.mail_files',
  mail_messages: 'approvalDetail.deletion.kinds.mail_messages',
  mail_threads: 'approvalDetail.deletion.kinds.mail_threads',
  lead_files: 'approvalDetail.deletion.kinds.lead_files',
  sequence_messages: 'approvalDetail.deletion.kinds.sequence_messages',
  lead_events: 'approvalDetail.deletion.kinds.lead_events',
  lead_facts: 'approvalDetail.deletion.kinds.lead_facts',
  lead_people: 'approvalDetail.deletion.kinds.lead_people',
  leads: 'approvalDetail.deletion.kinds.leads',
  chat_messages: 'approvalDetail.deletion.kinds.chat_messages',
  chat_threads: 'approvalDetail.deletion.kinds.chat_threads',
  files: 'approvalDetail.deletion.kinds.files',
  people: 'approvalDetail.deletion.kinds.people',
  products: 'approvalDetail.deletion.kinds.products',
  campaigns: 'approvalDetail.deletion.kinds.campaigns',
  tasks: 'approvalDetail.deletion.kinds.tasks',
  drafts: 'approvalDetail.deletion.kinds.drafts',
  placements: 'approvalDetail.deletion.kinds.placements',
  accounts: 'approvalDetail.deletion.kinds.accounts',
  connections: 'approvalDetail.deletion.kinds.connections',
  runs: 'approvalDetail.deletion.kinds.runs',
} as const;
const isKnownDeletionKind = (kind: string): kind is keyof typeof deletionKindWords =>
  Object.hasOwn(deletionKindWords, kind);

const megabyte = 1_000_000;

function Deletion({ payload }: { payload: DeletionPayload }) {
  const { t, format } = useWords();
  const { what, organization, counts } = payload;
  return (
    <Stack>
      <Text weight={600}>{what}</Text>
      <Text tone="dim">{t('approvalDetail.deletion.of', { organization })}</Text>
      <Table
        label={t('approvalDetail.deletion.table')}
        rows={counts}
        keyOf={({ kind }) => kind}
        empty={<Text>{t('approvalDetail.deletion.nothing')}</Text>}
        columns={[
          {
            key: 'kind',
            head: t('approvalDetail.deletion.kind'),
            cell: ({ kind }) => (isKnownDeletionKind(kind) ? t(deletionKindWords[kind]) : kind),
            share: 2,
          },
          {
            key: 'rows',
            head: t('approvalDetail.deletion.rows'),
            numeric: true,
            cell: ({ row_count }) => format.number(row_count),
          },
          {
            key: 'size',
            head: t('approvalDetail.deletion.size'),
            numeric: true,
            cell: ({ size_bytes }) =>
              size_bytes === null
                ? t('approvalDetail.deletion.no_files')
                : format.number(size_bytes / megabyte, {
                    style: 'unit',
                    unit: 'megabyte',
                    maximumFractionDigits: 1,
                  }),
          },
        ]}
      />
      <Text size="small" tone="dim">
        {t('approvalDetail.deletion.for_ever')}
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
          { key: 'version', term: t('approvalDetail.prompts.version'), value: format.number(version) },
          {
            key: 'engines',
            term: t('approvalDetail.prompts.engines'),
            value: format.list(
              engines.map(({ engine, accounts }) =>
                accounts.length === 0
                  ? engine
                  : t('approvalDetail.prompts.signed_in', {
                      engine,
                      accounts: format.list(accounts.map(({ handle }) => handle)),
                    }),
              ),
            ),
          },
          { key: 'runs', term: t('approvalDetail.prompts.runs'), value: format.number(runs_per_round) },
          { key: 'ends', term: t('approvalDetail.prompts.ends'), value: format.date(noonOf(ends_on)) },
        ]}
      />
      {changes_from === null ? null : (
        <Col gap={4}>
          <Text size="small" weight={600}>
            {t('approvalDetail.prompts.against', { version: changes_from.version })}
          </Text>
          {changes_from.added.map((text) => (
            <Row key={`added ${text}`} wrap gap={8}>
              <Tag look="shallows">{t('approvalDetail.prompts.added')}</Tag>
              <Text size="small">{text}</Text>
            </Row>
          ))}
          {changes_from.retired.map((text) => (
            <Row key={`retired ${text}`} wrap gap={8}>
              <Tag>{t('approvalDetail.prompts.retired')}</Tag>
              <Text size="small">{text}</Text>
            </Row>
          ))}
        </Col>
      )}
      <List label={t('approvalDetail.prompts.all', { count: prompts.length })}>
        {prompts.map(({ id, text, runs }, index) => (
          <ListRow
            key={id}
            title={text}
            last={index === prompts.length - 1}
            trail={<Mono size="tiny">{t('approvalDetail.prompts.times', { count: runs })}</Mono>}
          />
        ))}
      </List>
    </Stack>
  );
}

const elementWords = {
  icon: 'approvalDetail.experiment.elements.icon',
  screenshots: 'approvalDetail.experiment.elements.screenshots',
  video: 'approvalDetail.experiment.elements.video',
  description: 'approvalDetail.experiment.elements.description',
} as const satisfies Record<StartPayload['element'], string>;

function Experiment({
  payload,
}: {
  payload: ({ kind: 'start' } & StartPayload) | ({ kind: 'stop' } & StopPayload);
}) {
  const { t, format } = useWords();
  const common = [
    {
      key: 'store',
      term: t('approvalDetail.experiment.store'),
      value: [payload.store, payload.store_item_id, payload.locale]
        .filter((one) => one !== null)
        .join(separator),
    },
    {
      key: 'element',
      term: t('approvalDetail.experiment.element'),
      value: t(elementWords[payload.element]),
    },
  ];
  if (payload.kind === 'stop')
    return (
      <Stack>
        <Facts
          items={[
            ...common,
            { key: 'variant', term: t('approvalDetail.experiment.variant'), value: payload.variant_name },
            {
              key: 'since',
              term: t('approvalDetail.experiment.since'),
              value:
                payload.started_on === null
                  ? t('approvalDetail.experiment.in_review')
                  : format.date(noonOf(payload.started_on)),
            },
          ]}
        />
        <Text size="small" tone="dim">
          {t('approvalDetail.experiment.stop_about')}
        </Text>
      </Stack>
    );
  const { variant, share_percent, days, start_on, size_that_matters, current_text } = payload;
  return (
    <Stack>
      <Facts
        items={[
          ...common,
          { key: 'variant', term: t('approvalDetail.experiment.variant'), value: variant.name },
          {
            key: 'share',
            term: t('approvalDetail.experiment.share'),
            value: format.percent(share_percent / 100),
          },
          {
            key: 'days',
            term: t('approvalDetail.experiment.days'),
            value: t('approvalDetail.experiment.days_about', { least: days.read_after, most: days.most }),
          },
          ...(start_on === null
            ? []
            : [
                {
                  key: 'start',
                  term: t('approvalDetail.experiment.start'),
                  value: format.date(noonOf(start_on)),
                },
              ]),
          { key: 'size', term: t('approvalDetail.experiment.size'), value: size_that_matters },
          ...(variant.app_icon_name === null
            ? []
            : [
                {
                  key: 'icon',
                  term: t('approvalDetail.experiment.icon'),
                  value: <Mono size="small">{variant.app_icon_name}</Mono>,
                },
              ]),
          ...(variant.assets.length === 0
            ? []
            : [
                {
                  key: 'assets',
                  term: t('approvalDetail.experiment.assets'),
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

const titles = {
  text: 'approvalDetail.payload.title.text',
  sequence: 'approvalDetail.payload.title.sequence',
  plan: 'approvalDetail.payload.title.plan',
  plan_end: 'approvalDetail.payload.title.plan',
  deletion: 'approvalDetail.payload.title.deletion',
  prompts: 'approvalDetail.payload.title.prompts',
  start: 'approvalDetail.payload.title.experiment',
  stop: 'approvalDetail.payload.title.experiment',
  other: 'approvalDetail.payload.title.other',
} as const satisfies Record<Payload['kind'], string>;

function Whole({ payload }: { payload: Exclude<Payload, { kind: 'sequence' }> }) {
  const { t } = useWords();
  switch (payload.kind) {
    case 'text':
      return <OneText payload={payload} />;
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
            {t('approvalDetail.payload.stored')}
          </Text>
          <Code label={t('approvalDetail.payload.title.other')}>{jsonParts(payload.stored)}</Code>
        </Stack>
      );
  }
}

export function Shown({
  request,
  payload,
  selectedPersonIds,
  onTogglePerson,
}: {
  request: Request;
  payload: Payload;
  selectedPersonIds?: readonly string[];
  onTogglePerson?: (personId: string, checked: boolean) => void;
}) {
  const { t } = useWords();
  const { language, place } = request;
  return (
    <Stack>
      <SectionHead
        index="01"
        title={t(titles[payload.kind])}
        actions={
          <Row wrap gap={8}>
            {place === null ? null : <Tag>{place.name}</Tag>}
            {language === null ? null : <Tag>{language}</Tag>}
          </Row>
        }
      />
      <Col gap={16} anchor="payload" label={t(titles[payload.kind])}>
        {payload.kind === 'sequence' ? (
          <Sequence
            request={request}
            payload={payload}
            {...(selectedPersonIds === undefined ? {} : { selectedPersonIds })}
            {...(onTogglePerson === undefined ? {} : { onTogglePerson })}
          />
        ) : (
          <Card label={t(titles[payload.kind])}>
            <Whole payload={payload} />
          </Card>
        )}
      </Col>
    </Stack>
  );
}
